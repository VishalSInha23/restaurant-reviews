import { z } from 'zod';
import { LIMITS, PAGINATION } from '../constants';
import { idParamSchema, isoDateTime, pageField, pageSizeField, requiredText } from './common';

// Shared rating rule: an integer 1..5. JSON bodies are not coerced, so a string is rejected.
const ratingField = z
  .number({ error: 'Rating must be between 1 and 5' })
  .int('Rating must be between 1 and 5')
  .min(LIMITS.ratingMin, 'Rating must be between 1 and 5')
  .max(LIMITS.ratingMax, 'Rating must be between 1 and 5');

export const createReviewBodySchema = z.object({
  rating: ratingField,
  comment: requiredText(LIMITS.commentMax),
});
export type CreateReviewBody = z.infer<typeof createReviewBodySchema>;

// Editing may change the rating, the comment or both. Each provided field follows the
// create rules; an empty body is rejected with "Nothing to update" (spec 05).
export const updateReviewBodySchema = z
  .object({
    rating: ratingField.optional(),
    comment: requiredText(LIMITS.commentMax).optional(),
  })
  .refine((value) => value.rating !== undefined || value.comment !== undefined, {
    message: 'Nothing to update',
  });
export type UpdateReviewBody = z.infer<typeof updateReviewBodySchema>;

export const listReviewsQuerySchema = z.object({
  page: pageField(),
  pageSize: pageSizeField(PAGINATION.reviews.defaultPageSize, PAGINATION.reviews.maxPageSize),
});
export type ListReviewsQuery = z.infer<typeof listReviewsQuerySchema>;

// The caller's own reviews (GET /me/reviews). Same pagination rules as a restaurant's reviews.
export const myReviewsQuerySchema = z.object({
  page: pageField(),
  pageSize: pageSizeField(PAGINATION.reviews.defaultPageSize, PAGINATION.reviews.maxPageSize),
});
export type MyReviewsQuery = z.infer<typeof myReviewsQuerySchema>;

// Both review endpoints are scoped to a restaurant, so their params carry the restaurant id
// and the review id. Reusing the id field keeps the digit-string rule in one place.
export const reviewParamSchema = z.object({
  id: idParamSchema.shape.id,
  reviewId: idParamSchema.shape.id,
});
export type ReviewParam = z.infer<typeof reviewParamSchema>;

export const reviewDtoSchema = z.object({
  id: z.number().int().positive(),
  rating: z.number().int().min(LIMITS.ratingMin).max(LIMITS.ratingMax),
  comment: z.string(),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
  // ISO deadline until which the viewer may edit this review, or null when the viewer is
  // not its author (or editing is disabled with a zero-minute window).
  editableUntil: isoDateTime.nullable(),
  author: z.object({
    id: z.number().int().positive(),
    name: z.string(),
    // The author's avatar thumbnail, or null. The full-size avatar is not needed in a list.
    avatarThumbnailUrl: z.string().nullable(),
  }),
});
export type ReviewDto = z.infer<typeof reviewDtoSchema>;

// A review as shown on the caller's own profile: the restaurant it belongs to instead of the
// author (the caller is always the author).
export const myReviewDtoSchema = z.object({
  id: z.number().int().positive(),
  rating: z.number().int().min(LIMITS.ratingMin).max(LIMITS.ratingMax),
  comment: z.string(),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
  restaurant: z.object({
    id: z.number().int().positive(),
    title: z.string(),
    thumbnailUrl: z.string().nullable(),
  }),
});
export type MyReviewDto = z.infer<typeof myReviewDtoSchema>;
