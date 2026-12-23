import { Box, Button, Divider, Rating, Stack, Typography } from '@mui/material';
import type { ReactElement } from 'react';
import { useReviews } from '../api/review';
import { ErrorState, LoadingState } from './page-state';
import { ReviewAuthor } from './review-author';

export interface ReviewListProps {
  restaurantId: number;
  // The viewer's own review is pinned above this list, so it is skipped here to avoid
  // showing it twice (spec 06).
  excludeReviewId?: number;
}

// Newest-first review list backed by an infinite query. "Load more" fetches the next
// server page; the button is disabled while that request is in flight.
export function ReviewList({ restaurantId, excludeReviewId }: ReviewListProps): ReactElement {
  const {
    data,
    isPending,
    isError,
    error,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useReviews(restaurantId);

  if (isPending) {
    return <LoadingState />;
  }

  if (isError) {
    return (
      <ErrorState
        message={error?.message ?? 'Something went wrong'}
        onRetry={() => void refetch()}
      />
    );
  }

  const all = data.pages.flatMap((page) => page.items);

  // No reviews at all: the pinned own review (if any) is rendered by the page, not here.
  if (all.length === 0) {
    return (
      <Typography variant="body2" color="text.secondary">
        No reviews yet
      </Typography>
    );
  }

  const reviews =
    excludeReviewId === undefined ? all : all.filter((review) => review.id !== excludeReviewId);

  return (
    <Stack spacing={2} divider={<Divider flexItem />}>
      {reviews.map((review) => (
        <Box key={review.id}>
          <Stack
            direction="row"
            spacing={1}
            sx={{ alignItems: 'center', justifyContent: 'space-between' }}
          >
            <ReviewAuthor author={review.author} />
            <Typography variant="caption" color="text.secondary">
              {new Date(review.createdAt).toLocaleDateString()}
            </Typography>
          </Stack>
          <Rating value={review.rating} readOnly size="small" sx={{ color: 'rating.main' }} />
          <Typography variant="body2" sx={{ mt: 0.5, whiteSpace: 'pre-wrap' }}>
            {review.comment}
          </Typography>
        </Box>
      ))}
      {hasNextPage && (
        <Button
          onClick={() => void fetchNextPage()}
          disabled={isFetchingNextPage}
          sx={{ alignSelf: 'center' }}
        >
          {isFetchingNextPage ? 'Loading…' : 'Load more'}
        </Button>
      )}
    </Stack>
  );
}
