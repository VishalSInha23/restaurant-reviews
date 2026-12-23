import {
  DEFAULT_SORT,
  listPrefsSchema,
  listRestaurantsQuerySchema,
  type Cuisine,
  type ListPrefs,
  type SortOption,
} from '@restaurants/core';
import type { z } from 'zod';

// The list view state carried in the URL. `page` is deliberately not part of the saved
// preferences: the list always reopens on the first page.
export interface ListState {
  cuisine?: Cuisine;
  minRating?: number;
  sort: SortOption;
  page: number;
}

// Keys whose presence means the URL already expresses a list view.
const LIST_PARAM_KEYS = ['cuisine', 'minRating', 'sort', 'page'] as const;

// localStorage key for one user's saved list preferences.
export function prefsKey(userId: number): string {
  return `rr:listPrefs:${userId}`;
}

// Reads and validates the stored preferences. Storage can be unavailable (disabled,
// private mode, quota) and the stored JSON can be missing or stale: every failure is
// treated as "no saved preferences".
export function loadPrefs(storage: Storage | undefined, userId: number): ListPrefs | null {
  if (storage === undefined) {
    return null;
  }
  try {
    const raw = storage.getItem(prefsKey(userId));
    if (raw === null) {
      return null;
    }
    const result = listPrefsSchema.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

// Saves preferences best-effort: a storage failure (quota, private mode) must never
// break the page.
export function savePrefs(storage: Storage | undefined, userId: number, prefs: ListPrefs): void {
  if (storage === undefined) {
    return;
  }
  try {
    storage.setItem(prefsKey(userId), JSON.stringify(prefs));
  } catch {
    // Ignored on purpose: preferences are a convenience, not required state.
  }
}

// Parses one raw URL value with its field schema. Invalid values (and absent ones) yield
// undefined so the caller can fall back to the field default.
function parseParam<T>(schema: z.ZodType<T>, value: string | null): T | undefined {
  if (value === null) {
    return undefined;
  }
  const result = schema.safeParse(value);
  return result.success ? result.data : undefined;
}

// Validates each URL param independently against the matching field of the list query
// schema: one bad value is dropped, the others survive. Unknown params are ignored.
export function parseListParams(params: URLSearchParams): ListState {
  const shape = listRestaurantsQuerySchema.shape;
  return {
    cuisine: parseParam(shape.cuisine, params.get('cuisine')),
    minRating: parseParam(shape.minRating, params.get('minRating')),
    sort: parseParam(shape.sort, params.get('sort')) ?? DEFAULT_SORT,
    page: parseParam(shape.page, params.get('page')) ?? 1,
  };
}

// Serialises the state, omitting defaults so the plain list has an empty query string.
export function toSearchParams(state: ListState): URLSearchParams {
  const params = new URLSearchParams();
  if (state.cuisine !== undefined) {
    params.set('cuisine', state.cuisine);
  }
  if (state.minRating !== undefined) {
    params.set('minRating', String(state.minRating));
  }
  if (state.sort !== DEFAULT_SORT) {
    params.set('sort', state.sort);
  }
  if (state.page !== 1) {
    params.set('page', String(state.page));
  }
  return params;
}

export function hasListParams(params: URLSearchParams): boolean {
  return LIST_PARAM_KEYS.some((key) => params.has(key));
}

// Strips `page`: the saved preferences only remember the filters and the sort.
export function prefsFromState(state: ListState): ListPrefs {
  const prefs: ListPrefs = { sort: state.sort };
  if (state.cuisine !== undefined) {
    prefs.cuisine = state.cuisine;
  }
  if (state.minRating !== undefined) {
    prefs.minRating = state.minRating;
  }
  return prefs;
}
