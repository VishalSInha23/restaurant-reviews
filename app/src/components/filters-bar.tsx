import {
  Button,
  FormControl,
  FormHelperText,
  InputLabel,
  Link as MuiLink,
  MenuItem,
  Select,
  Stack,
} from '@mui/material';
import {
  CUISINES,
  CUISINE_LABELS,
  DEFAULT_SORT,
  SORT_LABELS,
  SORT_OPTIONS,
  type Cuisine,
  type SortOption,
} from '@restaurants/core';
import type { ReactElement } from 'react';
import { Link } from 'react-router';
import type { ListState } from '../lib/list-prefs';
import type { ListFilters } from '../lib/use-list-params';

// Minimum average rating choices, highest first ("Any, 5, 4+, 3+, 2+, 1+").
const RATING_OPTIONS = [5, 4, 3, 2, 1] as const;

// A viewer without a home location cannot sort by distance; the option stays in the menu,
// disabled, with this label so the reason travels with it.
const NEAREST_WITHOUT_LOCATION_LABEL = 'Nearest first (set your location in your profile)';

function ratingLabel(rating: (typeof RATING_OPTIONS)[number]): string {
  return rating === 5 ? '5' : `${rating}+`;
}

export interface FiltersBarProps {
  state: ListState;
  // The sort the list actually uses. It differs from `state.sort` while a stored `nearest`
  // falls back to the default because the viewer has no location, so the select shows the
  // effective value instead of one the results do not use.
  sort: SortOption;
  // Whether the signed-in user has a location on their profile: only they can sort by
  // distance.
  hasLocation: boolean;
  onChange: (partial: ListFilters) => void;
  onReset: () => void;
}

// Cuisine, minimum rating and sort pickers plus a Reset shown only when a filter or the
// sort differs from the default. Stacks vertically on small screens.
export function FiltersBar({
  state,
  sort,
  hasLocation,
  onChange,
  onReset,
}: FiltersBarProps): ReactElement {
  const isDefault =
    state.cuisine === undefined && state.minRating === undefined && state.sort === DEFAULT_SORT;

  return (
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      spacing={2}
      sx={{ alignItems: { sm: 'center' } }}
    >
      <FormControl size="small" sx={{ minWidth: 180, flex: 1 }}>
        <InputLabel id="filter-cuisine-label">Cuisine</InputLabel>
        <Select<Cuisine | ''>
          labelId="filter-cuisine-label"
          label="Cuisine"
          value={state.cuisine ?? ''}
          onChange={(event) =>
            onChange({ cuisine: event.target.value === '' ? undefined : event.target.value })
          }
        >
          <MenuItem value="">Any</MenuItem>
          {CUISINES.map((cuisine) => (
            <MenuItem key={cuisine} value={cuisine}>
              {CUISINE_LABELS[cuisine]}
            </MenuItem>
          ))}
        </Select>
      </FormControl>

      <FormControl size="small" sx={{ minWidth: 180, flex: 1 }}>
        <InputLabel id="filter-rating-label">Minimum rating</InputLabel>
        <Select<number | ''>
          labelId="filter-rating-label"
          label="Minimum rating"
          value={state.minRating ?? ''}
          onChange={(event) =>
            onChange({ minRating: event.target.value === '' ? undefined : event.target.value })
          }
        >
          <MenuItem value="">Any</MenuItem>
          {RATING_OPTIONS.map((rating) => (
            <MenuItem key={rating} value={rating}>
              {ratingLabel(rating)}
            </MenuItem>
          ))}
        </Select>
      </FormControl>

      <FormControl size="small" sx={{ minWidth: 220, flex: 1 }}>
        <InputLabel id="filter-sort-label">Sort</InputLabel>
        <Select<SortOption>
          labelId="filter-sort-label"
          label="Sort"
          value={sort}
          onChange={(event) => onChange({ sort: event.target.value })}
        >
          {SORT_OPTIONS.map((option) => {
            const unavailable = option === 'nearest' && !hasLocation;
            return (
              <MenuItem key={option} value={option} disabled={unavailable}>
                {unavailable ? NEAREST_WITHOUT_LOCATION_LABEL : SORT_LABELS[option]}
              </MenuItem>
            );
          })}
        </Select>
        {!hasLocation && (
          <FormHelperText>
            Set your{' '}
            <MuiLink component={Link} to="/profile" underline="hover">
              location
            </MuiLink>{' '}
            on your profile to sort by distance.
          </FormHelperText>
        )}
      </FormControl>

      {!isDefault && (
        <Button onClick={onReset} sx={{ flexShrink: 0 }}>
          Reset
        </Button>
      )}
    </Stack>
  );
}
