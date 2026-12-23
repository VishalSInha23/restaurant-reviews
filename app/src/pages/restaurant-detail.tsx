import {
  Box,
  Chip,
  Divider,
  Grid,
  IconButton,
  Skeleton,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import { CUISINE_LABELS, formatLocation, idParamSchema } from '@restaurants/core';
import { useState, type ReactElement } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { isApiError } from '../api/client';
import { useDeleteRestaurant, useRestaurant } from '../api/restaurant';
import { ConfirmDialog } from '../components/confirm-dialog';
import { MyReviewCard } from '../components/my-review-card';
import { useNotify } from '../components/notification-provider';
import { ErrorState, RefreshWarning } from '../components/page-state';
import { RatingDisplay } from '../components/rating-display';
import { RestaurantImage } from '../components/restaurant-image';
import { ReviewForm } from '../components/review-form';
import { ReviewList } from '../components/review-list';
import { usePageTitle } from '../lib/use-page-title';
import { NotFoundPage } from './not-found';
import { BackIcon, DeleteIcon, EditIcon } from '../components/icons';

// A malformed id can never name a restaurant: answer with the not-found page and do not
// issue a request. The parsed id is handed to the inner component so its hooks (and
// queries) are only mounted for a valid restaurant.
export function RestaurantDetailPage(): ReactElement {
  const { id } = useParams();
  const parsed = idParamSchema.safeParse({ id });
  if (!parsed.success) {
    return <NotFoundPage />;
  }
  return <RestaurantDetail id={parsed.data.id} />;
}

interface RestaurantDetailProps {
  id: number;
}

function DetailSkeleton(): ReactElement {
  return (
    <Stack spacing={3}>
      <Skeleton variant="text" width={140} />
      <Grid container spacing={3}>
        <Grid size={{ xs: 12, md: 7 }}>
          <Skeleton variant="rectangular" sx={{ width: '100%', aspectRatio: '16 / 9' }} />
        </Grid>
        <Grid size={{ xs: 12, md: 5 }}>
          <Stack spacing={1}>
            <Skeleton variant="text" width="70%" sx={{ fontSize: '2rem' }} />
            <Skeleton variant="text" width="40%" />
            <Skeleton variant="text" width="55%" />
            <Skeleton variant="text" width="90%" />
          </Stack>
        </Grid>
      </Grid>
    </Stack>
  );
}

function RestaurantDetail({ id }: RestaurantDetailProps): ReactElement {
  const navigate = useNavigate();
  const location = useLocation();
  const notify = useNotify();
  const query = useRestaurant(id);
  const removeRestaurant = useDeleteRestaurant();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const title = query.data?.title;
  const gone = query.isError && isApiError(query.error, 404);
  // The not-found render sets "Page not found"; keep this page's title the same while gone.
  usePageTitle(gone ? 'Page not found' : (title ?? 'Restaurant'));

  if (query.isPending) {
    return <DetailSkeleton />;
  }

  // A 404 means the restaurant is gone: it wins even over still-cached data.
  if (gone) {
    return <NotFoundPage message="This restaurant does not exist or was removed" />;
  }

  // Other errors only replace the page when there is nothing cached to show.
  if (query.isError && query.data === undefined) {
    return (
      <ErrorState
        message={query.error?.message ?? 'Something went wrong'}
        onRetry={() => void query.refetch()}
      />
    );
  }

  // With `isPending` and the error-without-data case handled above, data is defined here;
  // the guard keeps the type narrow for the success render.
  const restaurant = query.data;
  if (restaurant === undefined) {
    return <DetailSkeleton />;
  }

  // A real "back": if this page was reached by an in-app navigation there is history to pop
  // (keeping the list's filters and scroll position). A direct load or refresh has no such
  // entry, so fall back to the home redirect rather than leaving the app.
  const canGoBack = location.key !== 'default';

  const handleDelete = async (): Promise<void> => {
    try {
      await removeRestaurant.mutateAsync(id);
      notify('Restaurant deleted');
      void navigate('/owner/restaurants', { replace: true });
    } catch {
      setConfirmOpen(false);
      notify('Could not delete the restaurant. Please try again.', 'error');
    }
  };

  return (
    <Stack spacing={3}>
      <Tooltip title="Back">
        <IconButton
          aria-label="Back"
          onClick={() => {
            if (canGoBack) {
              void navigate(-1);
            } else {
              void navigate('/');
            }
          }}
          sx={{ alignSelf: 'flex-start' }}
        >
          <BackIcon />
        </IconButton>
      </Tooltip>

      {/* A failed background refetch keeps the cached restaurant on screen. */}
      {query.isError && <RefreshWarning onRetry={() => void query.refetch()} />}

      <Grid container spacing={3}>
        <Grid size={{ xs: 12, md: 7 }}>
          <RestaurantImage
            url={restaurant.imageUrl}
            alt={restaurant.title}
            sx={{
              width: '100%',
              aspectRatio: '16 / 9',
              objectFit: 'cover',
              display: 'block',
              borderRadius: 1,
            }}
          />
        </Grid>
        <Grid size={{ xs: 12, md: 5 }}>
          <Stack spacing={1.5}>
            <Box
              sx={{
                display: 'flex',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                gap: 1,
              }}
            >
              <Typography variant="h4" component="h1">
                {restaurant.title}
              </Typography>
              {restaurant.viewer.isOwner && (
                <Stack direction="row" spacing={0.5} sx={{ flexShrink: 0 }}>
                  <Tooltip title="Edit">
                    <IconButton
                      aria-label="Edit"
                      component={Link}
                      to={`/owner/restaurants/${restaurant.id}/edit`}
                    >
                      <EditIcon />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title="Delete">
                    <IconButton
                      aria-label="Delete"
                      color="error"
                      onClick={() => setConfirmOpen(true)}
                    >
                      <DeleteIcon />
                    </IconButton>
                  </Tooltip>
                </Stack>
              )}
            </Box>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
              <Chip size="small" label={CUISINE_LABELS[restaurant.cuisine]} />
              <RatingDisplay
                avgRating={restaurant.avgRating}
                reviewCount={restaurant.reviewCount}
              />
            </Stack>
            {restaurant.address !== null && (
              <Typography variant="body1">{restaurant.address}</Typography>
            )}
            {restaurant.location !== null && (
              <Typography variant="body2" color="text.secondary">
                {formatLocation(restaurant.location, { includeCountry: true })}
              </Typography>
            )}
            <Typography variant="body2" color="text.secondary">
              Owned by {restaurant.owner.name}
            </Typography>
            <Typography variant="body1" sx={{ whiteSpace: 'pre-wrap' }}>
              {restaurant.description}
            </Typography>
          </Stack>
        </Grid>
      </Grid>

      <Divider />

      <Box>
        <Typography variant="h5" component="h2" gutterBottom>
          Reviews
        </Typography>
        <Stack spacing={2}>
          {/* The reviewer's own review is pinned first and highlighted. */}
          {restaurant.viewer.myReview !== null && (
            <MyReviewCard
              restaurantId={id}
              review={restaurant.viewer.myReview}
              onRestaurantRefetch={() => void query.refetch()}
            />
          )}
          {restaurant.viewer.canReview && (
            <ReviewForm restaurantId={id} onRestaurantRefetch={() => void query.refetch()} />
          )}
          {/* Owners simply see no review form; the viewer's own review is skipped so it is
              not shown twice. */}
          <ReviewList restaurantId={id} excludeReviewId={restaurant.viewer.myReview?.id} />
        </Stack>
      </Box>

      <ConfirmDialog
        open={confirmOpen}
        title="Delete restaurant"
        message={`Delete "${restaurant.title}"? This also removes its reviews and cannot be undone.`}
        confirmLabel="Delete"
        destructive
        pending={removeRestaurant.isPending}
        onConfirm={handleDelete}
        onClose={() => setConfirmOpen(false)}
      />
    </Stack>
  );
}
