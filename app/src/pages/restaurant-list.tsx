import {
  Button,
  Card,
  CardContent,
  Grid,
  Pagination,
  Skeleton,
  Stack,
  Typography,
} from '@mui/material';
import { DEFAULT_SORT, PAGINATION, type ListRestaurantsQuery } from '@restaurants/core';
import { useEffect, useMemo, type ReactElement } from 'react';
import { useRestaurants } from '../api/restaurant';
import { useAuthenticatedUser } from '../auth/use-current-user';
import { FiltersBar } from '../components/filters-bar';
import { EmptyState, ErrorState, RefreshWarning } from '../components/page-state';
import { RestaurantCard } from '../components/restaurant-card';
import { useListParams } from '../lib/use-list-params';
import { usePageTitle } from '../lib/use-page-title';

const SKELETON_COUNT = 6;

function SkeletonCard(): ReactElement {
  return (
    <Card>
      <Skeleton variant="rectangular" sx={{ width: '100%', aspectRatio: '16 / 9' }} />
      <CardContent>
        <Skeleton variant="text" width="70%" />
        <Skeleton variant="text" width="40%" />
        <Skeleton variant="text" width="90%" />
      </CardContent>
    </Card>
  );
}

export function RestaurantListPage(): ReactElement {
  const { user } = useAuthenticatedUser();
  const { state, setFilters, setPage, reset } = useListParams(user.id);

  // "Nearest first" needs the viewer's profile location; without one the server answers as
  // if the default sort were chosen, so the query (and the URL, which keeps the explicit
  // `sort=nearest`) agree by falling back here.
  const effectiveSort =
    state.sort === 'nearest' && user.location === null ? DEFAULT_SORT : state.sort;

  // `ListRestaurantsQuery` keeps the optional filters as explicit (possibly undefined)
  // keys, so they are spelled out here rather than spread from the optional ListState.
  const query = useMemo<ListRestaurantsQuery>(
    () => ({
      cuisine: state.cuisine,
      minRating: state.minRating,
      sort: effectiveSort,
      page: state.page,
      pageSize: PAGINATION.restaurants.defaultPageSize,
    }),
    [state, effectiveSort],
  );
  const { data, isPending, isError, error, refetch } = useRestaurants(query);

  usePageTitle('Restaurants');

  // A page past the end (for example after restaurants were deleted) falls back to the
  // first page instead of showing an empty grid.
  useEffect(() => {
    if (data !== undefined && data.total > 0 && data.items.length === 0 && state.page > 1) {
      setPage(1, { replace: true });
    }
  }, [data, state.page, setPage]);

  const hasFilters = state.cuisine !== undefined || state.minRating !== undefined;
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = data?.totalPages ?? 0;

  let content: ReactElement;
  if (isPending) {
    content = (
      <Grid container spacing={3}>
        {Array.from({ length: SKELETON_COUNT }, (_, index) => (
          <Grid key={index} size={{ xs: 12, sm: 6, md: 4 }}>
            <SkeletonCard />
          </Grid>
        ))}
      </Grid>
    );
  } else if (isError && data === undefined) {
    content = (
      <ErrorState
        message={error?.message ?? 'Something went wrong'}
        onRetry={() => void refetch()}
      />
    );
  } else if (total === 0) {
    content = hasFilters ? (
      <EmptyState
        title="No restaurants match these filters"
        action={
          <Button onClick={reset} variant="contained">
            Clear filters
          </Button>
        }
      />
    ) : (
      <EmptyState title="No restaurants yet" />
    );
  } else {
    content = (
      <Stack spacing={3}>
        <Grid container spacing={3}>
          {items.map((restaurant) => (
            <Grid key={restaurant.id} size={{ xs: 12, sm: 6, md: 4 }}>
              <RestaurantCard restaurant={restaurant} />
            </Grid>
          ))}
        </Grid>
        {totalPages > 1 && (
          <Pagination
            count={totalPages}
            page={state.page}
            onChange={(_, page) => {
              setPage(page);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            sx={{ alignSelf: 'center' }}
          />
        )}
      </Stack>
    );
  }

  return (
    <Stack spacing={3}>
      <Typography variant="h4" component="h1">
        Restaurants
      </Typography>
      <FiltersBar
        state={state}
        sort={effectiveSort}
        hasLocation={user.location !== null}
        onChange={setFilters}
        onReset={reset}
      />
      {/* A failed refetch keeps the previous page on screen; warn instead of replacing it. */}
      {isError && data !== undefined && <RefreshWarning onRetry={() => void refetch()} />}
      {content}
    </Stack>
  );
}
