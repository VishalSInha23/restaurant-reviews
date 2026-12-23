import { Rating, Stack, Typography } from '@mui/material';
import type { ReactElement } from 'react';

export interface RatingDisplayProps {
  avgRating: number | null;
  reviewCount: number;
}

// Read-only stars plus the numeric score, e.g. "4.3 (12)". Shared by the list, detail
// and owner dashboard so every score looks the same.
export function RatingDisplay({ avgRating, reviewCount }: RatingDisplayProps): ReactElement {
  if (avgRating === null) {
    return (
      <Typography variant="body2" color="text.secondary">
        No reviews yet
      </Typography>
    );
  }

  const score = avgRating.toFixed(1);

  return (
    <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
      <Rating
        value={avgRating}
        readOnly
        precision={0.1}
        size="small"
        getLabelText={(value) => `Rated ${value} out of 5`}
        sx={{ color: 'rating.main' }}
      />
      <Typography variant="body2" color="text.secondary">
        {score} ({reviewCount})
      </Typography>
    </Stack>
  );
}
