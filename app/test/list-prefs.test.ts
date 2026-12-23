import { DEFAULT_SORT } from '@restaurants/core';
import { describe, expect, it } from 'vitest';
import {
  hasListParams,
  loadPrefs,
  parseListParams,
  prefsFromState,
  prefsKey,
  savePrefs,
  toSearchParams,
} from '../src/lib/list-prefs';

// Minimal in-memory Storage: enough to exercise the persistence helpers without a DOM.
function createFakeStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length(): number {
      return store.size;
    },
    clear(): void {
      store.clear();
    },
    getItem(key: string): string | null {
      return store.get(key) ?? null;
    },
    key(index: number): string | null {
      return [...store.keys()][index] ?? null;
    },
    removeItem(key: string): void {
      store.delete(key);
    },
    setItem(key: string, value: string): void {
      store.set(key, value);
    },
  };
}

describe('prefsKey', () => {
  it('namespaces the key by user', () => {
    expect(prefsKey(1)).toBe('rr:listPrefs:1');
    expect(prefsKey(2)).toBe('rr:listPrefs:2');
  });
});

describe('savePrefs / loadPrefs', () => {
  it('round-trips per user', () => {
    const storage = createFakeStorage();

    savePrefs(storage, 1, { cuisine: 'italian', minRating: 4, sort: 'rating_asc' });

    expect(loadPrefs(storage, 1)).toEqual({
      cuisine: 'italian',
      minRating: 4,
      sort: 'rating_asc',
    });
    // User 2 has no saved preferences.
    expect(loadPrefs(storage, 2)).toBeNull();
  });

  it('defaults the sort when only filters were saved', () => {
    const storage = createFakeStorage();
    storage.setItem(prefsKey(1), JSON.stringify({ cuisine: 'thai' }));

    expect(loadPrefs(storage, 1)).toEqual({ cuisine: 'thai', sort: DEFAULT_SORT });
  });

  it('returns null for invalid JSON', () => {
    const storage = createFakeStorage();
    storage.setItem(prefsKey(1), '{not json');

    expect(loadPrefs(storage, 1)).toBeNull();
  });

  it('returns null for valid JSON with invalid values', () => {
    const storage = createFakeStorage();

    storage.setItem(prefsKey(1), JSON.stringify({ sort: 'name' }));
    expect(loadPrefs(storage, 1)).toBeNull();

    storage.setItem(prefsKey(1), JSON.stringify({ minRating: 7, sort: DEFAULT_SORT }));
    expect(loadPrefs(storage, 1)).toBeNull();
  });

  it('treats undefined storage as nothing saved and never throws on save', () => {
    expect(loadPrefs(undefined, 1)).toBeNull();
    expect(() => savePrefs(undefined, 1, { sort: DEFAULT_SORT })).not.toThrow();
  });

  it('survives storage that throws', () => {
    const storage = createFakeStorage();
    storage.getItem = () => {
      throw new Error('storage disabled');
    };
    storage.setItem = () => {
      throw new Error('quota exceeded');
    };

    expect(loadPrefs(storage, 1)).toBeNull();
    expect(() => savePrefs(storage, 1, { sort: DEFAULT_SORT })).not.toThrow();
  });
});

describe('parseListParams', () => {
  it('parses valid params, coercing minRating to a number', () => {
    const state = parseListParams(
      new URLSearchParams('cuisine=italian&minRating=4&sort=rating_asc&page=3'),
    );

    expect(state).toEqual({
      cuisine: 'italian',
      minRating: 4,
      sort: 'rating_asc',
      page: 3,
    });
    expect(typeof state.minRating).toBe('number');
  });

  it('drops one invalid value and keeps the rest', () => {
    const state = parseListParams(new URLSearchParams('cuisine=pizza&sort=rating_asc'));

    expect(state.cuisine).toBeUndefined();
    expect(state.sort).toBe('rating_asc');
    expect(state.page).toBe(1);
  });

  it('falls back to page 1 for invalid pages', () => {
    expect(parseListParams(new URLSearchParams('page=0')).page).toBe(1);
    expect(parseListParams(new URLSearchParams('page=abc')).page).toBe(1);
  });

  it('treats empty values as absent', () => {
    const state = parseListParams(new URLSearchParams('cuisine=&minRating=&sort=&page='));

    expect(state).toEqual({ sort: DEFAULT_SORT, page: 1 });
  });

  it('ignores unknown params', () => {
    expect(parseListParams(new URLSearchParams('foo=bar'))).toEqual({
      sort: DEFAULT_SORT,
      page: 1,
    });
  });
});

describe('toSearchParams', () => {
  it('omits defaults so the default view has a clean URL', () => {
    expect(toSearchParams({ sort: DEFAULT_SORT, page: 1 }).toString()).toBe('');
  });

  it('serialises non-default values and round-trips through parseListParams', () => {
    const params = toSearchParams({ cuisine: 'thai', minRating: 3, sort: 'rating_asc', page: 2 });

    expect(parseListParams(params)).toEqual({
      cuisine: 'thai',
      minRating: 3,
      sort: 'rating_asc',
      page: 2,
    });
  });
});

describe('hasListParams', () => {
  it('detects each list key', () => {
    expect(hasListParams(new URLSearchParams(''))).toBe(false);
    expect(hasListParams(new URLSearchParams('foo=bar'))).toBe(false);
    expect(hasListParams(new URLSearchParams('cuisine=italian'))).toBe(true);
    expect(hasListParams(new URLSearchParams('minRating=4'))).toBe(true);
    expect(hasListParams(new URLSearchParams('sort=rating_asc'))).toBe(true);
    expect(hasListParams(new URLSearchParams('page=2'))).toBe(true);
  });
});

describe('prefsFromState', () => {
  it('drops the page and keeps filters and sort', () => {
    expect(prefsFromState({ cuisine: 'greek', minRating: 2, sort: 'rating_asc', page: 4 })).toEqual(
      { cuisine: 'greek', minRating: 2, sort: 'rating_asc' },
    );
  });
});
