import { describe, expect, it } from 'vitest';
import { addRating, removeRating, replaceRating } from '../src/modules/review/rating';

describe('addRating', () => {
  it('first rating', () => {
    expect(addRating({ ratingSum: 0, reviewCount: 0 }, 5)).toEqual({
      ratingSum: 5,
      reviewCount: 1,
      avgRating: 5,
    });
  });

  it('adds to existing average', () => {
    expect(addRating({ ratingSum: 9, reviewCount: 2 }, 4)).toEqual({
      ratingSum: 13,
      reviewCount: 3,
      avgRating: 4.33,
    });
  });

  it('rounds to cents correctly', () => {
    expect(addRating({ ratingSum: 29, reviewCount: 7 }, 4)).toEqual({
      ratingSum: 33,
      reviewCount: 8,
      avgRating: 4.13,
    });
  });

  it('rounds .005 up', () => {
    expect(addRating({ ratingSum: 196, reviewCount: 199 }, 5)).toEqual({
      ratingSum: 201,
      reviewCount: 200,
      avgRating: 1.01,
    });
  });

  it('keeps common fractions', () => {
    expect(addRating({ ratingSum: 6, reviewCount: 3 }, 1)).toEqual({
      ratingSum: 7,
      reviewCount: 4,
      avgRating: 1.75,
    });
  });
});

describe('replaceRating', () => {
  it('swaps one rating, keeping the count', () => {
    expect(replaceRating({ ratingSum: 9, reviewCount: 2 }, 4, 5)).toEqual({
      ratingSum: 10,
      reviewCount: 2,
      avgRating: 5,
    });
  });

  it('rounds to cents with the integer numerator', () => {
    expect(replaceRating({ ratingSum: 201, reviewCount: 50 }, 1, 5)).toEqual({
      ratingSum: 205,
      reviewCount: 50,
      avgRating: 4.1,
    });
  });
});

describe('removeRating', () => {
  it('drops one rating from a non-empty aggregate', () => {
    expect(removeRating({ ratingSum: 13, reviewCount: 3 }, 5)).toEqual({
      ratingSum: 8,
      reviewCount: 2,
      avgRating: 4,
    });
  });

  it('resets to the zero state when the last rating is removed', () => {
    expect(removeRating({ ratingSum: 4, reviewCount: 1 }, 4)).toEqual({
      ratingSum: 0,
      reviewCount: 0,
      avgRating: null,
    });
  });
});
