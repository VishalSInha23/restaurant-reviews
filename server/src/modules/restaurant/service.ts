import {
  DEFAULT_SORT,
  PERMISSIONS,
  type ListRestaurantsQuery,
  type MyRestaurantsQuery,
  type Paginated,
  type RestaurantCreateFields,
  type RestaurantDetailDto,
  type RestaurantSummaryDto,
  type RestaurantUpdateFields,
  type ReviewDto,
} from '@restaurants/core';
import type { Db } from '../../db/client';
import { runInTransaction } from '../../db/transaction';
import { toLocationDto } from '../../location/location-row';
import type { LocationDirectory } from '../../location/location-directory';
import { badRequest, notFound } from '../../lib/errors';
import { hasPermission } from '../../security/permissions';
import type { AuthUser } from '../../security/sessions';
import type { ImageService } from '../../storage/images';
import { editableUntil } from '../review/editable';
import { findOrCreateLocation } from '../location/repository';
import {
  deleteOwnedRestaurant,
  findRestaurantDetail,
  insertRestaurant,
  listOwnedRestaurants,
  listRestaurants,
  lockOwnedRestaurant,
  updateRestaurant,
  type RestaurantDetailRow,
  type RestaurantSummaryRow,
} from './repository';

// Minimal logging surface the service needs, so it stays free of Fastify types. Routes pass
// `request.log`, which satisfies this structurally and already carries the request id.
export interface ServiceLogger {
  warn(obj: Record<string, unknown>, message: string): void;
  error(obj: Record<string, unknown>, message: string): void;
}

// Everything a user-scoped method needs: who is acting and where to log.
export interface RestaurantContext {
  user: AuthUser;
  log: ServiceLogger;
}

export interface RestaurantServiceDeps {
  db: Db;
  images: ImageService;
  // The countries/states/cities dataset used to resolve picked locations before they are
  // stored (names and coordinates are denormalized onto the row).
  locations: LocationDirectory;
  // Minutes after posting during which a review's author may still edit it; used to fill
  // `viewer.myReview.editableUntil`. Null deadline when zero.
  reviewEditWindowMinutes: number;
}

export interface RestaurantService {
  list(
    ctx: RestaurantContext,
    query: ListRestaurantsQuery,
  ): Promise<Paginated<RestaurantSummaryDto>>;
  listMine(
    ctx: RestaurantContext,
    query: MyRestaurantsQuery,
  ): Promise<Paginated<RestaurantSummaryDto>>;
  get(ctx: RestaurantContext, id: number): Promise<RestaurantDetailDto>;
  create(
    ctx: RestaurantContext,
    fields: RestaurantCreateFields,
    image: Buffer | null,
  ): Promise<RestaurantDetailDto>;
  update(
    ctx: RestaurantContext,
    id: number,
    fields: RestaurantUpdateFields,
    image: Buffer | null,
  ): Promise<{ restaurant: RestaurantDetailDto; imageReplaced: boolean }>;
  remove(ctx: RestaurantContext, id: number): Promise<void>;
}

function toSummary(images: ImageService, row: RestaurantSummaryRow): RestaurantSummaryDto {
  const urls = images.imageUrls('restaurant', row.imageKey);
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    cuisine: row.cuisine,
    location: toLocationDto(row),
    imageUrl: urls.imageUrl,
    thumbnailUrl: urls.thumbnailUrl,
    avgRating: row.avgRating,
    reviewCount: row.reviewCount,
  };
}

function toDetail(
  images: ImageService,
  user: AuthUser,
  row: RestaurantDetailRow,
  reviewEditWindowMinutes: number,
): RestaurantDetailDto {
  const isOwner = row.ownerId === user.id;
  const myReview = viewerReview(images, row, user, reviewEditWindowMinutes);
  return {
    ...toSummary(images, row),
    address: row.address,
    owner: { id: row.ownerId, name: row.ownerName },
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    viewer: {
      isOwner,
      hasReviewed: myReview !== null,
      canReview: hasPermission(user, PERMISSIONS.REVIEW_CREATE) && !isOwner && myReview === null,
      myReview,
    },
  };
}

// Builds the viewer's own review from the left-joined columns. Every review column is null
// together when there is no row, so guarding the id column is enough to satisfy the types.
function viewerReview(
  images: ImageService,
  row: RestaurantDetailRow,
  user: AuthUser,
  reviewEditWindowMinutes: number,
): ReviewDto | null {
  if (
    row.myReviewId === null ||
    row.myReviewRating === null ||
    row.myReviewComment === null ||
    row.myReviewCreatedAt === null ||
    row.myReviewUpdatedAt === null
  ) {
    return null;
  }
  return {
    id: row.myReviewId,
    rating: row.myReviewRating,
    comment: row.myReviewComment,
    createdAt: row.myReviewCreatedAt.toISOString(),
    updatedAt: row.myReviewUpdatedAt.toISOString(),
    editableUntil: editableUntil(row.myReviewCreatedAt, reviewEditWindowMinutes),
    author: {
      id: user.id,
      name: user.name,
      avatarThumbnailUrl: images.imageUrls('user', user.avatarKey).thumbnailUrl,
    },
  };
}

export function createRestaurantService({
  db,
  images,
  locations,
  reviewEditWindowMinutes,
}: RestaurantServiceDeps): RestaurantService {
  async function get(ctx: RestaurantContext, id: number): Promise<RestaurantDetailDto> {
    const row = await findRestaurantDetail(db, id, ctx.user.id);
    if (row === null) {
      throw notFound();
    }
    return toDetail(images, ctx.user, row, reviewEditWindowMinutes);
  }

  // Best-effort cleanup: the original failure is what the caller must see, but a leaked
  // file is worth a warning line.
  function cleanupImage(ctx: RestaurantContext, imageKey: string, reason: string): Promise<void> {
    return images.deleteImage('restaurant', imageKey).catch((error: unknown) => {
      ctx.log.warn({ err: error, imageKey }, reason);
    });
  }

  function paginate(
    rows: RestaurantSummaryRow[],
    total: number,
    page: number,
    pageSize: number,
  ): Paginated<RestaurantSummaryDto> {
    return {
      items: rows.map((row) => toSummary(images, row)),
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  return {
    async list(
      ctx: RestaurantContext,
      query: ListRestaurantsQuery,
    ): Promise<Paginated<RestaurantSummaryDto>> {
      const { page, pageSize } = query;
      const viewerLocation = ctx.user.location;
      // "Nearest first" needs a home location: without one the viewer sees the default
      // order (the app disables the option, but a direct API call must still be sensible).
      const sort = query.sort === 'nearest' && viewerLocation === null ? DEFAULT_SORT : query.sort;
      const { rows, total } = await listRestaurants(db, {
        cuisine: query.cuisine,
        minRating: query.minRating,
        sort,
        viewerLocation,
        limit: pageSize,
        offset: (page - 1) * pageSize,
      });
      return paginate(rows, total, page, pageSize);
    },

    async listMine(
      ctx: RestaurantContext,
      query: MyRestaurantsQuery,
    ): Promise<Paginated<RestaurantSummaryDto>> {
      const { page, pageSize } = query;
      const { rows, total } = await listOwnedRestaurants(db, ctx.user.id, {
        limit: pageSize,
        offset: (page - 1) * pageSize,
      });
      return paginate(rows, total, page, pageSize);
    },

    get,

    async create(
      ctx: RestaurantContext,
      fields: RestaurantCreateFields,
      image: Buffer | null,
    ): Promise<RestaurantDetailDto> {
      // Resolve and persist the location first: a bad location must not leave an image behind.
      const location = await locations.resolve(fields.location);
      const locationId = await findOrCreateLocation(db, location);
      // The image is optional: without one the restaurant keeps a null key and the app shows
      // its placeholder everywhere.
      const imageKey = image === null ? null : await images.saveImage('restaurant', image);
      let id: number;
      try {
        id = await insertRestaurant(db, {
          title: fields.title,
          description: fields.description,
          cuisine: fields.cuisine,
          address: fields.address,
          locationId,
          imageKey,
          ownerId: ctx.user.id,
          createdBy: ctx.user.id,
          updatedBy: ctx.user.id,
        });
      } catch (error) {
        if (imageKey !== null) {
          await cleanupImage(ctx, imageKey, 'failed to delete image after create failed');
        }
        throw error;
      }
      return get(ctx, id);
    },

    async update(
      ctx: RestaurantContext,
      id: number,
      fields: RestaurantUpdateFields,
      image: Buffer | null,
    ): Promise<{ restaurant: RestaurantDetailDto; imageReplaced: boolean }> {
      if (Object.keys(fields).length === 0 && image === null) {
        throw badRequest('Nothing to update');
      }

      // Resolve a changed location before any image work (spec 05-api). An omitted location
      // leaves the stored one untouched; the shared row is created inside the transaction.
      const { location: locationInput, ...content } = fields;
      const resolved = locationInput === undefined ? null : await locations.resolve(locationInput);

      // Save before the DB write (spec 05-api): a bad image must not touch the row.
      const newKey = image === null ? null : await images.saveImage('restaurant', image);

      let oldKey: string | null;
      try {
        oldKey = await runInTransaction(db, async (tx) => {
          const locked = await lockOwnedRestaurant(tx, id, ctx.user.id);
          if (locked === null) {
            // Missing and not-owned are indistinguishable by design.
            throw notFound();
          }
          const locationId =
            resolved === null ? undefined : await findOrCreateLocation(tx, resolved);
          await updateRestaurant(tx, id, ctx.user.id, {
            ...content,
            ...(locationId === undefined ? {} : { locationId }),
            ...(newKey === null ? {} : { imageKey: newKey }),
            updatedBy: ctx.user.id,
          });
          return locked.imageKey;
        });
      } catch (error) {
        if (newKey !== null) {
          await cleanupImage(ctx, newKey, 'failed to delete image after update failed');
        }
        throw error;
      }

      // Old image is deleted only after a successful commit; a leftover file beats a failed
      // edit, so a delete error never fails the response.
      const imageReplaced = newKey !== null;
      if (newKey !== null && oldKey !== null) {
        await cleanupImage(ctx, oldKey, 'failed to delete replaced image');
      }

      return { restaurant: await get(ctx, id), imageReplaced };
    },

    async remove(ctx: RestaurantContext, id: number): Promise<void> {
      const deleted = await deleteOwnedRestaurant(db, id, ctx.user.id);
      if (deleted === null) {
        throw notFound();
      }
      if (deleted.imageKey !== null) {
        await cleanupImage(ctx, deleted.imageKey, 'failed to delete image after delete');
      }
    },
  };
}
