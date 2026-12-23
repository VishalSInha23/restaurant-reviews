import { describe, expect, it } from 'vitest';
import {
  createReviewBodySchema,
  listReviewsQuerySchema,
  myReviewDtoSchema,
  myReviewsQuerySchema,
  reviewDtoSchema,
  reviewParamSchema,
  updateReviewBodySchema,
} from '../src/index';
import { fieldMessages } from './helpers';

const REVIEW_ID = 7;
const AUTHOR_ID = 9;

describe('createReviewBodySchema', () => {
  it('parses a valid review', () => {
    expect(createReviewBodySchema.parse({ rating: 4, comment: 'Nice' })).toEqual({
      rating: 4,
      comment: 'Nice',
    });
  });

  it('rejects out-of-range, fractional and string ratings', () => {
    for (const rating of [0, 6, 4.5, '4']) {
      expect(createReviewBodySchema.safeParse({ rating, comment: 'Nice' }).success).toBe(false);
    }
  });

  it('uses the range message for rating errors', () => {
    expect(fieldMessages(createReviewBodySchema, { rating: 9, comment: 'Nice' }).rating).toBe(
      'Rating must be between 1 and 5',
    );
    expect(fieldMessages(createReviewBodySchema, { rating: '4', comment: 'Nice' }).rating).toBe(
      'Rating must be between 1 and 5',
    );
  });

  it('trims the comment and requires it', () => {
    expect(createReviewBodySchema.parse({ rating: 5, comment: '  Great  ' }).comment).toBe('Great');
    expect(createReviewBodySchema.safeParse({ rating: 5, comment: '   ' }).success).toBe(false);
    expect(createReviewBodySchema.safeParse({ rating: 5 }).success).toBe(false);
  });
});

describe('updateReviewBodySchema', () => {
  it('accepts a rating-only or comment-only change', () => {
    expect(updateReviewBodySchema.parse({ rating: 5 })).toEqual({ rating: 5 });
    expect(updateReviewBodySchema.parse({ comment: ' Better ' })).toEqual({ comment: 'Better' });
  });

  it('accepts both fields together', () => {
    expect(updateReviewBodySchema.parse({ rating: 2, comment: 'Worse' })).toEqual({
      rating: 2,
      comment: 'Worse',
    });
  });

  it('rejects an empty body with "Nothing to update"', () => {
    expect(fieldMessages(updateReviewBodySchema, {})['']).toBe('Nothing to update');
  });

  it('still applies the create rules to provided fields', () => {
    expect(updateReviewBodySchema.safeParse({ rating: 6 }).success).toBe(false);
    expect(updateReviewBodySchema.safeParse({ rating: 4.5 }).success).toBe(false);
    expect(updateReviewBodySchema.safeParse({ comment: '   ' }).success).toBe(false);
  });
});

describe('listReviewsQuerySchema', () => {
  it('applies review pagination defaults', () => {
    const parsed = listReviewsQuerySchema.parse({});
    expect(parsed.page).toBe(1);
    expect(parsed.pageSize).toBe(10);
  });

  it('coerces and bounds pageSize', () => {
    expect(listReviewsQuerySchema.parse({ pageSize: '25' }).pageSize).toBe(25);
    expect(listReviewsQuerySchema.safeParse({ pageSize: '51' }).success).toBe(false);
    expect(listReviewsQuerySchema.safeParse({ page: '0' }).success).toBe(false);
  });
});

describe('myReviewsQuerySchema', () => {
  it('applies the same review pagination defaults', () => {
    const parsed = myReviewsQuerySchema.parse({});
    expect(parsed.page).toBe(1);
    expect(parsed.pageSize).toBe(10);
  });

  it('coerces and bounds pageSize', () => {
    expect(myReviewsQuerySchema.parse({ pageSize: '25' }).pageSize).toBe(25);
    expect(myReviewsQuerySchema.safeParse({ pageSize: '51' }).success).toBe(false);
  });
});

describe('reviewParamSchema', () => {
  it('coerces both ids from digit strings', () => {
    expect(reviewParamSchema.parse({ id: '12', reviewId: '34' })).toEqual({ id: 12, reviewId: 34 });
  });

  it('rejects malformed restaurant or review ids', () => {
    for (const id of ['abc', '0', '-1', '1.5', '1e3', '01']) {
      expect(reviewParamSchema.safeParse({ id, reviewId: '1' }).success, `id ${id}`).toBe(false);
      expect(reviewParamSchema.safeParse({ id: '1', reviewId: id }).success, `reviewId ${id}`).toBe(
        false,
      );
    }
  });
});

describe('reviewDtoSchema', () => {
  const review = {
    id: REVIEW_ID,
    rating: 4,
    comment: 'Nice',
    createdAt: '2026-01-02T03:04:05.000Z',
    updatedAt: '2026-01-02T03:04:05.000Z',
    editableUntil: '2026-01-02T03:19:05.000Z',
    author: { id: AUTHOR_ID, name: 'Ann', avatarThumbnailUrl: null },
  };

  it('parses a valid review DTO', () => {
    expect(reviewDtoSchema.parse(review)).toEqual(review);
  });

  it('allows a null editableUntil', () => {
    expect(reviewDtoSchema.parse({ ...review, editableUntil: null }).editableUntil).toBeNull();
  });

  it('rejects a non-ISO createdAt or updatedAt', () => {
    expect(reviewDtoSchema.safeParse({ ...review, createdAt: 'last week' }).success).toBe(false);
    expect(reviewDtoSchema.safeParse({ ...review, updatedAt: 'last week' }).success).toBe(false);
    expect(reviewDtoSchema.safeParse({ ...review, editableUntil: 'last week' }).success).toBe(
      false,
    );
  });
});

describe('myReviewDtoSchema', () => {
  const review = {
    id: REVIEW_ID,
    rating: 5,
    comment: 'Lovely',
    createdAt: '2026-01-02T03:04:05.000Z',
    updatedAt: '2026-01-02T03:04:05.000Z',
    restaurant: { id: 12, title: 'Trattoria', thumbnailUrl: null },
  };

  it('parses a valid own-review DTO', () => {
    expect(myReviewDtoSchema.parse(review)).toEqual(review);
  });

  it('rejects a missing restaurant or a non-ISO date', () => {
    const { restaurant: _restaurant, ...withoutRestaurant } = review;
    expect(myReviewDtoSchema.safeParse(withoutRestaurant).success).toBe(false);
    expect(myReviewDtoSchema.safeParse({ ...review, createdAt: 'yesterday' }).success).toBe(false);
  });
});
