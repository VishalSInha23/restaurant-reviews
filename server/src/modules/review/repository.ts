import { and, asc, count, desc, eq, sql } from 'drizzle-orm';
import type { DbHandle } from '../../db/client';
import { appUser, restaurant, review } from '../../db/schema';

export interface PageOptions {
  limit: number;
  offset: number;
}

// The row the insert returns; the author comes from the session, not this query.
export interface InsertedReview {
  id: number;
  rating: number;
  comment: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ReviewListRow extends InsertedReview {
  authorId: number;
  authorName: string;
  authorAvatarKey: string | null;
}

// A review joined to its restaurant, for the caller's own profile (`GET /me/reviews`).
export interface MyReviewRow extends InsertedReview {
  restaurantId: number;
  restaurantTitle: string;
  restaurantImageKey: string | null;
}

export interface InsertReviewValues {
  restaurantId: number;
  userId: number;
  rating: number;
  comment: string;
}

// A review locked for an edit or delete, scoped to its author.
export interface LockedReview {
  id: number;
  rating: number;
  createdAt: Date;
}

export interface UpdateReviewContentValues {
  rating?: number;
  comment?: string;
  updatedBy: number;
}

export async function restaurantExists(db: DbHandle, id: number): Promise<boolean> {
  const rows = await db
    .select({ id: restaurant.id })
    .from(restaurant)
    .where(eq(restaurant.id, id))
    .limit(1);
  return rows.length > 0;
}

// Locks the restaurant for the duration of the review transaction.
export async function lockRestaurantForReview(
  tx: DbHandle,
  id: number,
): Promise<{ ownerId: number; ratingSum: number; reviewCount: number } | null> {
  const rows = await tx
    .select({
      ownerId: restaurant.ownerId,
      ratingSum: restaurant.ratingSum,
      reviewCount: restaurant.reviewCount,
    })
    .from(restaurant)
    .where(eq(restaurant.id, id))
    .for('update');
  return rows[0] ?? null;
}

// Locks the viewer's own review. A null result means it does not exist, belongs to another
// restaurant, or was written by someone else; all render as 404. Locked after the
// restaurant so the lock order matches review creation.
export async function lockOwnReview(
  tx: DbHandle,
  restaurantId: number,
  reviewId: number,
  userId: number,
): Promise<LockedReview | null> {
  const rows = await tx
    .select({ id: review.id, rating: review.rating, createdAt: review.createdAt })
    .from(review)
    .where(
      and(
        eq(review.id, reviewId),
        eq(review.restaurantId, restaurantId),
        eq(review.userId, userId),
      ),
    )
    .for('update');
  return rows[0] ?? null;
}

export async function insertReview(
  tx: DbHandle,
  values: InsertReviewValues,
): Promise<InsertedReview> {
  const rows = await tx
    .insert(review)
    .values({
      restaurantId: values.restaurantId,
      userId: values.userId,
      rating: values.rating,
      comment: values.comment,
      createdBy: values.userId,
      updatedBy: values.userId,
    })
    .returning({
      id: review.id,
      rating: review.rating,
      comment: review.comment,
      createdAt: review.createdAt,
      updatedAt: review.updatedAt,
    });

  const inserted = rows[0];
  if (inserted === undefined) {
    throw new Error('insert review returned no row');
  }

  return inserted;
}

// Applies a content edit and records the audit user. `updated_at` is set explicitly here
// (the schema has no onUpdate hook) so it marks content edits only.
export async function updateReviewContent(
  tx: DbHandle,
  reviewId: number,
  values: UpdateReviewContentValues,
): Promise<InsertedReview> {
  const rows = await tx
    .update(review)
    .set({
      ...(values.rating === undefined ? {} : { rating: values.rating }),
      ...(values.comment === undefined ? {} : { comment: values.comment }),
      updatedAt: sql`now()`,
      updatedBy: values.updatedBy,
    })
    .where(eq(review.id, reviewId))
    .returning({
      id: review.id,
      rating: review.rating,
      comment: review.comment,
      createdAt: review.createdAt,
      updatedAt: review.updatedAt,
    });

  const updated = rows[0];
  if (updated === undefined) {
    throw new Error('update review returned no row');
  }

  return updated;
}

export async function deleteReviewById(tx: DbHandle, reviewId: number): Promise<void> {
  await tx.delete(review).where(eq(review.id, reviewId));
}

export interface RatingAggregateValues {
  ratingSum: number;
  reviewCount: number;
  avgRating: number | null;
}

export async function setRatingAggregate(
  tx: DbHandle,
  restaurantId: number,
  aggregate: RatingAggregateValues,
): Promise<void> {
  await tx
    .update(restaurant)
    .set({
      ratingSum: aggregate.ratingSum,
      reviewCount: aggregate.reviewCount,
      avgRating: aggregate.avgRating,
    })
    .where(eq(restaurant.id, restaurantId));
}

export async function listReviews(
  db: DbHandle,
  restaurantId: number,
  options: PageOptions,
): Promise<{ rows: ReviewListRow[]; total: number }> {
  const where = eq(review.restaurantId, restaurantId);

  const [rows, totals] = await Promise.all([
    db
      .select({
        id: review.id,
        rating: review.rating,
        comment: review.comment,
        createdAt: review.createdAt,
        updatedAt: review.updatedAt,
        authorId: appUser.id,
        authorName: appUser.name,
        authorAvatarKey: appUser.avatarKey,
      })
      .from(review)
      .innerJoin(appUser, eq(appUser.id, review.userId))
      .where(where)
      .orderBy(desc(review.createdAt), asc(review.id))
      .limit(options.limit)
      .offset(options.offset),
    db.select({ value: count() }).from(review).where(where),
  ]);

  return { rows, total: totals[0]?.value ?? 0 };
}

// The caller's own reviews, newest first, joined to the restaurant they belong to. The
// author is always the caller, so the row carries the restaurant instead.
export async function listReviewsByUser(
  db: DbHandle,
  userId: number,
  options: PageOptions,
): Promise<{ rows: MyReviewRow[]; total: number }> {
  const where = eq(review.userId, userId);

  const [rows, totals] = await Promise.all([
    db
      .select({
        id: review.id,
        rating: review.rating,
        comment: review.comment,
        createdAt: review.createdAt,
        updatedAt: review.updatedAt,
        restaurantId: restaurant.id,
        restaurantTitle: restaurant.title,
        restaurantImageKey: restaurant.imageKey,
      })
      .from(review)
      .innerJoin(restaurant, eq(restaurant.id, review.restaurantId))
      .where(where)
      .orderBy(desc(review.createdAt), asc(review.id))
      .limit(options.limit)
      .offset(options.offset),
    db.select({ value: count() }).from(review).where(where),
  ]);

  return { rows, total: totals[0]?.value ?? 0 };
}
