import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  IconButton,
  Link as MuiLink,
  Pagination,
  Skeleton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from '@mui/material';
import {
  CUISINE_LABELS,
  formatLocation,
  pageField,
  type RestaurantSummaryDto,
} from '@restaurants/core';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useDeleteRestaurant, useMyRestaurants } from '../api/restaurant';
import { ConfirmDialog } from '../components/confirm-dialog';
import { useNotify } from '../components/notification-provider';
import { EmptyState, ErrorState, RefreshWarning } from '../components/page-state';
import { RatingDisplay } from '../components/rating-display';
import { RestaurantImage } from '../components/restaurant-image';
import { usePageTitle } from '../lib/use-page-title';
import { AddIcon, DeleteIcon, EditIcon } from '../components/icons';

const SKELETON_ROWS = 4;
const ADD_PATH = '/owner/restaurants/new';

// Reused to read the `page` search param: anything invalid falls back to page 1.
const pageSchema = pageField();

function DashboardSkeleton(): ReactElement {
  return (
    <Stack spacing={2}>
      {Array.from({ length: SKELETON_ROWS }, (_, index) => (
        <Skeleton key={index} variant="rounded" height={64} />
      ))}
    </Stack>
  );
}

interface RowActionsProps {
  restaurant: RestaurantSummaryDto;
  onDelete: (restaurant: RestaurantSummaryDto) => void;
}

// Edit/Delete icon actions with the tooltip's text as the aria-label. Each stops propagation
// so the action click does not also open the restaurant row.
function RowActions({ restaurant, onDelete }: RowActionsProps): ReactElement {
  return (
    <Stack direction="row" spacing={0.5}>
      <Tooltip title="Edit">
        <IconButton
          aria-label="Edit"
          component={Link}
          to={`/owner/restaurants/${restaurant.id}/edit`}
          size="small"
          onClick={(event) => event.stopPropagation()}
        >
          <EditIcon />
        </IconButton>
      </Tooltip>
      <Tooltip title="Delete">
        <IconButton
          aria-label="Delete"
          color="error"
          size="small"
          onClick={(event) => {
            event.stopPropagation();
            onDelete(restaurant);
          }}
        >
          <DeleteIcon />
        </IconButton>
      </Tooltip>
    </Stack>
  );
}

export function OwnerDashboardPage(): ReactElement {
  const notify = useNotify();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const removeRestaurant = useDeleteRestaurant();
  const [pendingDelete, setPendingDelete] = useState<RestaurantSummaryDto | null>(null);

  // The URL is the source of truth for the page; an invalid value means page 1.
  const parsedPage = pageSchema.safeParse(searchParams.get('page'));
  const page = parsedPage.success ? parsedPage.data : 1;
  const { data, isPending, isError, error, refetch } = useMyRestaurants(page);

  usePageTitle('My restaurants');

  const goToPage = useCallback(
    (next: number) => {
      const params = new URLSearchParams(searchParams);
      if (next <= 1) {
        params.delete('page');
      } else {
        params.set('page', String(next));
      }
      setSearchParams(params, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  // Deleting the last item of a page leaves it past the end: fall back to page 1.
  useEffect(() => {
    if (data !== undefined && data.total > 0 && data.items.length === 0 && page > 1) {
      goToPage(1);
    }
  }, [data, page, goToPage]);

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = data?.totalPages ?? 0;

  const handleDelete = async (): Promise<void> => {
    if (pendingDelete === null) {
      return;
    }
    try {
      await removeRestaurant.mutateAsync(pendingDelete.id);
      notify('Restaurant deleted');
    } catch {
      notify('Could not delete the restaurant. Please try again.', 'error');
    } finally {
      setPendingDelete(null);
    }
  };

  let content: ReactElement;
  if (isPending) {
    content = <DashboardSkeleton />;
  } else if (isError && data === undefined) {
    content = (
      <ErrorState
        message={error?.message ?? 'Something went wrong'}
        onRetry={() => void refetch()}
      />
    );
  } else if (total === 0) {
    content = (
      <EmptyState
        title="You have not added any restaurants yet"
        action={
          <Button component={Link} to={ADD_PATH} variant="contained">
            Add restaurant
          </Button>
        }
      />
    );
  } else {
    content = (
      <Stack spacing={3}>
        {/* Table on md+; a stacked card list on smaller screens. */}
        <Box sx={{ display: { xs: 'none', md: 'block' } }}>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Restaurant</TableCell>
                <TableCell>Cuisine</TableCell>
                <TableCell>City</TableCell>
                <TableCell>Rating</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((restaurant) => (
                <TableRow
                  key={restaurant.id}
                  hover
                  onClick={() => void navigate(`/restaurants/${restaurant.id}`)}
                  sx={{ cursor: 'pointer' }}
                >
                  <TableCell>
                    <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                      <RestaurantImage
                        url={restaurant.thumbnailUrl}
                        alt={restaurant.title}
                        sx={{
                          width: 56,
                          height: 42,
                          objectFit: 'cover',
                          borderRadius: 1,
                          flexShrink: 0,
                        }}
                      />
                      {/* A real link so keyboard and screen-reader users can open the row. */}
                      <MuiLink
                        component={Link}
                        to={`/restaurants/${restaurant.id}`}
                        underline="hover"
                        color="inherit"
                        onClick={(event) => event.stopPropagation()}
                      >
                        {restaurant.title}
                      </MuiLink>
                    </Stack>
                  </TableCell>
                  <TableCell>{CUISINE_LABELS[restaurant.cuisine]}</TableCell>
                  <TableCell>{formatLocation(restaurant.location)}</TableCell>
                  <TableCell>
                    <RatingDisplay
                      avgRating={restaurant.avgRating}
                      reviewCount={restaurant.reviewCount}
                    />
                  </TableCell>
                  <TableCell align="right">
                    <Stack sx={{ alignItems: 'flex-end' }}>
                      <RowActions restaurant={restaurant} onDelete={setPendingDelete} />
                    </Stack>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>

        <Stack spacing={2} sx={{ display: { xs: 'flex', md: 'none' } }}>
          {items.map((restaurant) => (
            <Card
              key={restaurant.id}
              onClick={() => void navigate(`/restaurants/${restaurant.id}`)}
              sx={{ cursor: 'pointer', '&:hover': { bgcolor: 'action.hover' } }}
            >
              <CardContent>
                <Stack direction="row" spacing={2}>
                  <RestaurantImage
                    url={restaurant.thumbnailUrl}
                    alt={restaurant.title}
                    sx={{
                      width: 88,
                      height: 66,
                      objectFit: 'cover',
                      borderRadius: 1,
                      flexShrink: 0,
                    }}
                  />
                  <Stack spacing={1} sx={{ flexGrow: 1, minWidth: 0 }}>
                    <Typography variant="h6" component="h2" noWrap>
                      <MuiLink
                        component={Link}
                        to={`/restaurants/${restaurant.id}`}
                        underline="hover"
                        color="inherit"
                        onClick={(event) => event.stopPropagation()}
                      >
                        {restaurant.title}
                      </MuiLink>
                    </Typography>
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
                      <Chip size="small" label={CUISINE_LABELS[restaurant.cuisine]} />
                      <Typography variant="body2" color="text.secondary" noWrap>
                        {formatLocation(restaurant.location)}
                      </Typography>
                    </Stack>
                    <RatingDisplay
                      avgRating={restaurant.avgRating}
                      reviewCount={restaurant.reviewCount}
                    />
                    <RowActions restaurant={restaurant} onDelete={setPendingDelete} />
                  </Stack>
                </Stack>
              </CardContent>
            </Card>
          ))}
        </Stack>

        {totalPages > 1 && (
          <Pagination
            count={totalPages}
            page={page}
            onChange={(_, next) => {
              goToPage(next);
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
      <Stack
        direction="row"
        spacing={2}
        sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}
      >
        <Typography variant="h4" component="h1">
          My restaurants
        </Typography>
        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
          <Button component={Link} to="/restaurants" variant="outlined">
            Browse all restaurants
          </Button>
          <Button component={Link} to={ADD_PATH} variant="contained" startIcon={<AddIcon />}>
            Add restaurant
          </Button>
        </Stack>
      </Stack>

      {/* A failed refetch keeps the cached list on screen; warn instead of replacing it. */}
      {isError && data !== undefined && <RefreshWarning onRetry={() => void refetch()} />}

      {content}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete restaurant"
        message={`Delete "${pendingDelete?.title ?? ''}"? This also removes its reviews and cannot be undone.`}
        confirmLabel="Delete"
        destructive
        pending={removeRestaurant.isPending}
        onConfirm={handleDelete}
        onClose={() => setPendingDelete(null)}
      />
    </Stack>
  );
}
