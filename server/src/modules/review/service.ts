import {
  ERROR_CODES,
  isWithinEditWindow,
  type CreateReviewBody,
  type ListReviewsQuery,
  type MyReviewDto,
  type MyReviewsQuery,
  type Paginated,
  type ReviewDto,
  type UpdateReviewBody,
} from '@restaurants/core';
import type { Db, DbHandle } from '../../db/client';
import { appError, conflict, notFound } from '../../lib/errors';
import { isUniqueViolation } from '../../db/errors';
import { runInTransaction } from '../../db/transaction';
import type { AuthUser } from '../../security/sessions';
import type { ImageService } from '../../storage/images';
import { addRating, removeRating, replaceRating } from './rating';
import { editableUntil } from './editable';
import {
  deleteReviewById,
  insertReview,
  listReviews,
  listReviewsByUser,
  lockOwnReview,
  lockRestaurantForReview,
  restaurantExists,
  setRatingAggregate,
  updateReviewContent,
  type InsertedReview,
  type MyReviewRow,
  type ReviewListRow,
} from './repository';

export interface ReviewContext {
  user: AuthUser;
}

export interface ReviewServiceDeps {
  db: Db;
  images: ImageService;
  // Minutes after posting during which the author may edit or delete their review.
  reviewEditWindowMinutes: number;
}

export interface ReviewService {
  list(
    ctx: ReviewContext,
    restaurantId: number,
    query: ListReviewsQuery,
  ): Promise<Paginated<ReviewDto>>;
  listMine(ctx: ReviewContext, query: MyReviewsQuery): Promise<Paginated<MyReviewDto>>;
  create(ctx: ReviewContext, restaurantId: number, body: CreateReviewBody): Promise<ReviewDto>;
  update(
    ctx: ReviewContext,
    restaurantId: number,
    reviewId: number,
    body: UpdateReviewBody,
  ): Promise<ReviewDto>;
  remove(ctx: ReviewContext, restaurantId: number, reviewId: number): Promise<void>;
}

interface ReviewAuthorDto {
  id: number;
  name: string;
  avatarThumbnailUrl: string | null;
}

function toDto(
  row: InsertedReview,
  author: ReviewAuthorDto,
  editableUntilIso: string | null,
): ReviewDto {
  return {
    id: row.id,
    rating: row.rating,
    comment: row.comment,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    editableUntil: editableUntilIso,
    author,
  };
}

function authorFromUser(images: ImageService, user: AuthUser): ReviewAuthorDto {
  return {
    id: user.id,
    name: user.name,
    avatarThumbnailUrl: images.imageUrls('user', user.avatarKey).thumbnailUrl,
  };
}

function fromInsert(
  images: ImageService,
  row: InsertedReview,
  user: AuthUser,
  editWindowMinutes: number,
): ReviewDto {
  return toDto(row, authorFromUser(images, user), editableUntil(row.createdAt, editWindowMinutes));
}

function fromListRow(
  images: ImageService,
  row: ReviewListRow,
  viewerId: number,
  editWindowMinutes: number,
): ReviewDto {
  return toDto(
    row,
    {
      id: row.authorId,
      name: row.authorName,
      avatarThumbnailUrl: images.imageUrls('user', row.authorAvatarKey).thumbnailUrl,
    },
    row.authorId === viewerId ? editableUntil(row.createdAt, editWindowMinutes) : null,
  );
}

function toMyReviewDto(images: ImageService, row: MyReviewRow): MyReviewDto {
  return {
    id: row.id,
    rating: row.rating,
    comment: row.comment,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    restaurant: {
      id: row.restaurantId,
      title: row.restaurantTitle,
      thumbnailUrl: images.imageUrls('restaurant', row.restaurantImageKey).thumbnailUrl,
    },
  };
}

// Creates a review: locks the restaurant first (404 when it is gone), rejects the owner's
// own restaurant, then inserts and updates the aggregate. Callers wrap it in a transaction.
export async function addReview(
  tx: DbHandle,
  input: { restaurantId: number; userId: number; rating: number; comment: string },
): Promise<InsertedReview> {
  const locked = await lockRestaurantForReview(tx, input.restaurantId);
  if (locked === null) {
    throw notFound();
  }
  if (locked.ownerId === input.userId) {
    throw appError(ERROR_CODES.CANNOT_REVIEW_OWN, 'You cannot review your own restaurant');
  }
  const inserted = await insertReview(tx, {
    restaurantId: input.restaurantId,
    userId: input.userId,
    rating: input.rating,
    comment: input.comment,
  });
  await setRatingAggregate(
    tx,
    input.restaurantId,
    addRating({ ratingSum: locked.ratingSum, reviewCount: locked.reviewCount }, input.rating),
  );
  return inserted;
}

// Throws 403 when the review is past its edit window (or editing is disabled with a
// zero-minute window). Shared by edit and delete; core owns the strict-deadline rule.
function assertWithinEditWindow(createdAt: Date, windowMinutes: number, nowMs: number): void {
  const deadline = editableUntil(createdAt, windowMinutes);
  if (deadline === null || !isWithinEditWindow(deadline, nowMs)) {
    throw appError(
      ERROR_CODES.REVIEW_EDIT_WINDOW_CLOSED,
      'The edit window for this review has closed',
    );
  }
}

export function createReviewService({
  db,
  images,
  reviewEditWindowMinutes,
}: ReviewServiceDeps): ReviewService {
  return {
    async list(ctx, restaurantId, query): Promise<Paginated<ReviewDto>> {
      const { page, pageSize } = query;
      if (!(await restaurantExists(db, restaurantId))) {
        throw notFound();
      }
      const { rows, total } = await listReviews(db, restaurantId, {
        limit: pageSize,
        offset: (page - 1) * pageSize,
      });
      return {
        items: rows.map((row) => fromListRow(images, row, ctx.user.id, reviewEditWindowMinutes)),
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      };
    },

    async listMine(ctx, query): Promise<Paginated<MyReviewDto>> {
      const { page, pageSize } = query;
      const { rows, total } = await listReviewsByUser(db, ctx.user.id, {
        limit: pageSize,
        offset: (page - 1) * pageSize,
      });
      return {
        items: rows.map((row) => toMyReviewDto(images, row)),
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      };
    },

    async create(ctx, restaurantId, body): Promise<ReviewDto> {
      let inserted: InsertedReview;
      try {
        inserted = await runInTransaction(db, async (tx) => {
          return addReview(tx, {
            restaurantId,
            userId: ctx.user.id,
            rating: body.rating,
            comment: body.comment,
          });
        });
      } catch (error) {
        if (isUniqueViolation(error, 'review_restaurant_user_unique')) {
          throw conflict(ERROR_CODES.ALREADY_REVIEWED, 'You have already reviewed this restaurant');
        }
        throw error;
      }

      return fromInsert(images, inserted, ctx.user, reviewEditWindowMinutes);
    },

    async update(ctx, restaurantId, reviewId, body): Promise<ReviewDto> {
      const updated = await runInTransaction(db, async (tx) => {
        // Lock order (restaurant then review) matches review creation, so concurrent
        // create/edit/delete on one restaurant serialize without deadlocks.
        const locked = await lockRestaurantForReview(tx, restaurantId);
        if (locked === null) {
          throw notFound();
        }
        const existing = await lockOwnReview(tx, restaurantId, reviewId, ctx.user.id);
        if (existing === null) {
          // Missing reviews and other people's reviews look the same.
          throw notFound();
        }
        assertWithinEditWindow(existing.createdAt, reviewEditWindowMinutes, Date.now());
        const saved = await updateReviewContent(tx, reviewId, {
          rating: body.rating,
          comment: body.comment,
          updatedBy: ctx.user.id,
        });
        // The aggregate only changes when the rating did; a comment-only edit leaves it.
        if (body.rating !== undefined && body.rating !== existing.rating) {
          await setRatingAggregate(
            tx,
            restaurantId,
            replaceRating(
              { ratingSum: locked.ratingSum, reviewCount: locked.reviewCount },
              existing.rating,
              body.rating,
            ),
          );
        }
        return saved;
      });

      return fromInsert(images, updated, ctx.user, reviewEditWindowMinutes);
    },

    async remove(ctx, restaurantId, reviewId): Promise<void> {
      await runInTransaction(db, async (tx) => {
        const locked = await lockRestaurantForReview(tx, restaurantId);
        if (locked === null) {
          throw notFound();
        }
        const existing = await lockOwnReview(tx, restaurantId, reviewId, ctx.user.id);
        if (existing === null) {
          throw notFound();
        }
        assertWithinEditWindow(existing.createdAt, reviewEditWindowMinutes, Date.now());
        await deleteReviewById(tx, reviewId);
        await setRatingAggregate(
          tx,
          restaurantId,
          removeRating(
            { ratingSum: locked.ratingSum, reviewCount: locked.reviewCount },
            existing.rating,
          ),
        );
      });
    },
  };
}
