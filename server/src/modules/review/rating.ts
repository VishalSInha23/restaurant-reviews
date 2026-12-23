export interface RatingState {
  ratingSum: number;
  reviewCount: number;
}

export interface RatingAggregate {
  ratingSum: number;
  reviewCount: number;
  avgRating: number | null;
}

// The integer numerator (sum * 100) keeps exact halves exact, so 201/200 rounds to 1.01;
// Math.round((sum / count) * 100) would give 1.00 due to floating point.
function average(ratingSum: number, reviewCount: number): number {
  return Math.round((ratingSum * 100) / reviewCount) / 100;
}

export function addRating(current: RatingState, rating: number): RatingAggregate {
  const ratingSum = current.ratingSum + rating;
  const reviewCount = current.reviewCount + 1;
  return {
    ratingSum,
    reviewCount,
    avgRating: average(ratingSum, reviewCount),
  };
}

// Replaces one review's rating. The caller only invokes this when the stored rating actually
// changed, so the review count stays the same and is always at least 1.
export function replaceRating(
  current: RatingState,
  oldRating: number,
  newRating: number,
): RatingAggregate {
  const ratingSum = current.ratingSum - oldRating + newRating;
  const reviewCount = current.reviewCount;
  return {
    ratingSum,
    reviewCount,
    avgRating: average(ratingSum, reviewCount),
  };
}

// Removes one review's rating. An empty restaurant must satisfy the rating-consistency
// CHECK, so the last removal resets the aggregate to the zero state (null average).
export function removeRating(current: RatingState, oldRating: number): RatingAggregate {
  const ratingSum = current.ratingSum - oldRating;
  const reviewCount = current.reviewCount - 1;
  if (reviewCount === 0) {
    return { ratingSum: 0, reviewCount: 0, avgRating: null };
  }
  return {
    ratingSum,
    reviewCount,
    avgRating: average(ratingSum, reviewCount),
  };
}
