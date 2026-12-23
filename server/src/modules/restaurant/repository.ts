import { and, asc, count, desc, eq, sql, type SQL } from 'drizzle-orm';
import type { Cuisine, LocationDto, SortOption } from '@restaurants/core';
import type { DbHandle } from '../../db/client';
import { appUser, location, restaurant, review } from '../../db/schema';
import type { LocationRow } from '../../location/location-row';
import { locationSelection } from '../location/repository';

// Summary columns shared by the list queries. `rating_sum` is deliberately absent: it is an
// internal aggregate, never part of a DTO. The joined location columns let `toSummary`
// rebuild the `location` DTO (and let "Nearest first" order by them).
const summaryColumns = {
  id: restaurant.id,
  title: restaurant.title,
  description: restaurant.description,
  cuisine: restaurant.cuisine,
  imageKey: restaurant.imageKey,
  avgRating: restaurant.avgRating,
  reviewCount: restaurant.reviewCount,
  ...locationSelection,
} as const;

export interface RestaurantSummaryRow extends LocationRow {
  id: number;
  title: string;
  description: string;
  cuisine: Cuisine;
  imageKey: string | null;
  avgRating: number | null;
  reviewCount: number;
}

export interface RestaurantDetailRow extends RestaurantSummaryRow {
  address: string | null;
  ownerId: number;
  ownerName: string;
  createdAt: Date;
  updatedAt: Date;
  // The viewer's own review, left-joined. Null when they have not reviewed it.
  myReviewId: number | null;
  myReviewRating: number | null;
  myReviewComment: string | null;
  myReviewCreatedAt: Date | null;
  myReviewUpdatedAt: Date | null;
}

export interface ListRestaurantsFilters {
  cuisine?: Cuisine | undefined;
  minRating?: number | undefined;
  sort: SortOption;
  // The viewer's home location, used only by the `nearest` sort. Null means no location.
  viewerLocation: LocationDto | null;
  limit: number;
  offset: number;
}

export interface PageOptions {
  limit: number;
  offset: number;
}

export interface RestaurantContent {
  title?: string;
  description?: string;
  cuisine?: Cuisine;
  // `null` clears the address; `undefined` leaves it untouched.
  address?: string | null;
  imageKey?: string;
}

export interface InsertRestaurantValues {
  title: string;
  description: string;
  cuisine: Cuisine;
  address: string | null;
  locationId: number;
  imageKey: string | null;
  ownerId: number;
  createdBy: number;
  updatedBy: number;
}

export interface UpdateRestaurantValues extends RestaurantContent {
  locationId?: number;
  updatedBy: number;
}

// NULL placement differs by sort direction (and by engine), so both orders state NULLS LAST
// explicitly, matching the list indexes.
function ratingOrder(sort: SortOption): SQL {
  return sort === 'rating_asc'
    ? sql`${restaurant.avgRating} asc nulls last, ${restaurant.id} asc`
    : sql`${restaurant.avgRating} desc nulls last, ${restaurant.id} asc`;
}

// The haversine "a" term between the viewer and a restaurant, as portable SQL. Ordering by
// `a` ranks rows exactly like the full distance: `sqrt` and `asin` are monotonic on the
// values involved, so dropping them keeps the expression to plain arithmetic. A row without
// a location yields NULL and sorts last.
function distanceRank(viewer: LocationDto): SQL {
  return sql`power(sin(radians(${location.latitude} - ${viewer.latitude}) / 2), 2) +
    cos(radians(${viewer.latitude})) * cos(radians(${location.latitude})) *
    power(sin(radians(${location.longitude} - ${viewer.longitude}) / 2), 2)`;
}

// "Nearest first" ranks rows by how much of the viewer's location they share, coarse to fine:
// same city, then same state and country, then same country, then anywhere with a location
// (ordered by real distance), then rows without a location. A null part of the viewer's own
// location simply never matches (a comparison with NULL is not true). Rating breaks any
// remaining ties.
function nearestOrder(viewer: LocationDto): SQL {
  const tier = sql`case
    when ${location.cityId} = ${viewer.cityId} then 0
    when ${location.countryCode} = ${viewer.countryCode}
      and ${location.stateCode} = ${viewer.stateCode} then 1
    when ${location.countryCode} = ${viewer.countryCode} then 2
    when ${location.id} is not null then 3
    else 4
  end`;
  return sql`${tier} asc, ${distanceRank(viewer)} asc nulls last, ${restaurant.avgRating} desc nulls last, ${restaurant.id} asc`;
}

function listOrder(sort: SortOption, viewerLocation: LocationDto | null): SQL {
  return sort === 'nearest' && viewerLocation !== null
    ? nearestOrder(viewerLocation)
    : ratingOrder(sort);
}

// Filters shared by the page query and the matching count query.
function listFilter(cuisine?: Cuisine, minRating?: number) {
  const conditions = [];
  if (cuisine !== undefined) {
    conditions.push(eq(restaurant.cuisine, cuisine));
  }
  if (minRating !== undefined) {
    conditions.push(sql`${restaurant.avgRating} >= ${minRating}`);
  }
  return conditions.length > 0 ? and(...conditions) : undefined;
}

// Every restaurant read joins `location` on the left, so a row with no `location_id` still
// comes back (with all-null location columns).
export async function listRestaurants(
  db: DbHandle,
  filters: ListRestaurantsFilters,
): Promise<{ rows: RestaurantSummaryRow[]; total: number }> {
  const where = listFilter(filters.cuisine, filters.minRating);

  const [rows, totals] = await Promise.all([
    db
      .select(summaryColumns)
      .from(restaurant)
      .leftJoin(location, eq(location.id, restaurant.locationId))
      .where(where)
      .orderBy(listOrder(filters.sort, filters.viewerLocation))
      .limit(filters.limit)
      .offset(filters.offset),
    db.select({ value: count() }).from(restaurant).where(where),
  ]);

  return { rows, total: totals[0]?.value ?? 0 };
}

export async function listOwnedRestaurants(
  db: DbHandle,
  ownerId: number,
  options: PageOptions,
): Promise<{ rows: RestaurantSummaryRow[]; total: number }> {
  const where = eq(restaurant.ownerId, ownerId);

  const [rows, totals] = await Promise.all([
    db
      .select(summaryColumns)
      .from(restaurant)
      .leftJoin(location, eq(location.id, restaurant.locationId))
      .where(where)
      .orderBy(desc(restaurant.createdAt), asc(restaurant.id))
      .limit(options.limit)
      .offset(options.offset),
    db.select({ value: count() }).from(restaurant).where(where),
  ]);

  return { rows, total: totals[0]?.value ?? 0 };
}

// Detail plus the owner name and the viewer's own review, in one query. The left join keeps
// the restaurant when the viewer has not reviewed, so it replaces both the old EXISTS and a
// second lookup for `hasReviewed`.
export async function findRestaurantDetail(
  db: DbHandle,
  id: number,
  userId: number,
): Promise<RestaurantDetailRow | null> {
  const rows = await db
    .select({
      ...summaryColumns,
      address: restaurant.address,
      ownerId: restaurant.ownerId,
      ownerName: appUser.name,
      createdAt: restaurant.createdAt,
      updatedAt: restaurant.updatedAt,
      myReviewId: review.id,
      myReviewRating: review.rating,
      myReviewComment: review.comment,
      myReviewCreatedAt: review.createdAt,
      myReviewUpdatedAt: review.updatedAt,
    })
    .from(restaurant)
    .innerJoin(appUser, eq(appUser.id, restaurant.ownerId))
    .leftJoin(location, eq(location.id, restaurant.locationId))
    .leftJoin(review, and(eq(review.restaurantId, restaurant.id), eq(review.userId, userId)))
    .where(eq(restaurant.id, id))
    .limit(1);

  return rows[0] ?? null;
}

export async function insertRestaurant(
  tx: DbHandle,
  values: InsertRestaurantValues,
): Promise<number> {
  const rows = await tx.insert(restaurant).values(values).returning({ id: restaurant.id });
  const id = rows[0]?.id;
  if (id === undefined) {
    throw new Error('insert restaurant returned no row');
  }
  return id;
}

// Locks the owned row for the duration of the update transaction. A null result means the
// restaurant does not exist or belongs to someone else; both render as 404.
export async function lockOwnedRestaurant(
  tx: DbHandle,
  id: number,
  ownerId: number,
): Promise<{ imageKey: string | null } | null> {
  const rows = await tx
    .select({ imageKey: restaurant.imageKey })
    .from(restaurant)
    .where(and(eq(restaurant.id, id), eq(restaurant.ownerId, ownerId)))
    .for('update');

  return rows[0] ?? null;
}

export async function updateRestaurant(
  tx: DbHandle,
  id: number,
  ownerId: number,
  values: UpdateRestaurantValues,
): Promise<void> {
  await tx
    .update(restaurant)
    .set({ ...values, updatedAt: sql`now()` })
    .where(and(eq(restaurant.id, id), eq(restaurant.ownerId, ownerId)));
}

export async function deleteOwnedRestaurant(
  db: DbHandle,
  id: number,
  ownerId: number,
): Promise<{ imageKey: string | null } | null> {
  const rows = await db
    .delete(restaurant)
    .where(and(eq(restaurant.id, id), eq(restaurant.ownerId, ownerId)))
    .returning({ imageKey: restaurant.imageKey });
  return rows[0] ?? null;
}
