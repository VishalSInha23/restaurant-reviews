import { DEFAULT_SORT, type Cuisine, type SortOption } from '@restaurants/core';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router';
import {
  hasListParams,
  loadPrefs,
  parseListParams,
  prefsFromState,
  savePrefs,
  toSearchParams,
  type ListState,
} from './list-prefs';

export interface ListFilters {
  cuisine?: Cuisine;
  minRating?: number;
  sort?: SortOption;
}

export interface SetPageOptions {
  replace?: boolean;
}

export interface ListParamsResult {
  state: ListState;
  setFilters: (partial: ListFilters) => void;
  setPage: (page: number, options?: SetPageOptions) => void;
  reset: () => void;
}

// Accessing window.localStorage can throw (storage disabled by policy), so it is guarded.
function safeLocalStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

// The URL is the single source of truth for the list view, which makes it shareable and
// keeps Back/Forward working. Saved preferences only seed the URL on first mount.
export function useListParams(userId: number): ListParamsResult {
  const [searchParams, setSearchParams] = useSearchParams();
  const state = useMemo(() => parseListParams(searchParams), [searchParams]);

  // Restore saved preferences once, on mount, and only when the URL carries none of the
  // list params: an explicit URL always wins. `replace` keeps Back from bouncing through
  // the restored URL.
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) {
      return;
    }
    restored.current = true;
    if (hasListParams(searchParams)) {
      return;
    }
    const prefs = loadPrefs(safeLocalStorage(), userId);
    if (prefs !== null) {
      setSearchParams(toSearchParams({ ...prefs, page: 1 }), { replace: true });
    }
  }, [searchParams, setSearchParams, userId]);

  // Filter changes reset to page 1 and persist the filters (never the page). Saving here
  // rather than in an effect means restoring preferences cannot overwrite what was saved.
  const setFilters = useCallback(
    (partial: ListFilters) => {
      const next: ListState = { ...state, ...partial, page: 1 };
      setSearchParams(toSearchParams(next));
      savePrefs(safeLocalStorage(), userId, prefsFromState(next));
    },
    [state, setSearchParams, userId],
  );

  // Paging only moves the URL; it is not a saved preference.
  const setPage = useCallback(
    (page: number, options?: SetPageOptions) => {
      setSearchParams(toSearchParams({ ...state, page }), { replace: options?.replace });
    },
    [state, setSearchParams],
  );

  const reset = useCallback(() => {
    const next: ListState = { sort: DEFAULT_SORT, page: 1 };
    setSearchParams(toSearchParams(next));
    savePrefs(safeLocalStorage(), userId, prefsFromState(next));
  }, [setSearchParams, userId]);

  return { state, setFilters, setPage, reset };
}
