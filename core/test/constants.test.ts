import { describe, expect, it } from 'vitest';
import {
  CUISINES,
  CUISINE_LABELS,
  DEFAULT_SORT,
  ERROR_CODES,
  ERROR_HTTP_STATUS,
  LIMITS,
  PAGINATION,
  PERMISSION_KEYS,
  PERMISSIONS,
  ROLE_LABELS,
  ROLES,
  SELF_ASSIGNABLE_ROLES,
  SORT_LABELS,
  SORT_OPTIONS,
} from '../src/index';

describe('constants', () => {
  it('PERMISSION_KEYS equals Object.values(PERMISSIONS)', () => {
    expect(Array.from(PERMISSION_KEYS)).toEqual(Object.values(PERMISSIONS));
  });

  it('every permission value is a string', () => {
    for (const key of PERMISSION_KEYS) {
      expect(typeof key).toBe('string');
    }
  });

  it('every cuisine has a label', () => {
    for (const cuisine of CUISINES) {
      expect(CUISINE_LABELS[cuisine]).toBeTruthy();
    }
  });

  it('every role has a label', () => {
    for (const role of ROLES) {
      expect(ROLE_LABELS[role]).toBeTruthy();
    }
  });

  it('every sort option has a label', () => {
    for (const sort of SORT_OPTIONS) {
      expect(SORT_LABELS[sort]).toBeTruthy();
    }
  });

  it('self-assignable roles are a subset of all roles', () => {
    for (const role of SELF_ASSIGNABLE_ROLES) {
      expect(ROLES).toContain(role);
    }
  });

  it('DEFAULT_SORT is a known sort option', () => {
    expect(SORT_OPTIONS).toContain(DEFAULT_SORT);
  });

  it('ERROR_HTTP_STATUS has an entry for every code', () => {
    for (const code of Object.values(ERROR_CODES)) {
      expect(typeof ERROR_HTTP_STATUS[code]).toBe('number');
    }
  });

  it('exposes pagination defaults from the spec', () => {
    expect(PAGINATION.restaurants.defaultPageSize).toBe(12);
    expect(PAGINATION.reviews.defaultPageSize).toBe(10);
    expect(PAGINATION.maxPage).toBe(10000);
  });

  it('exposes the field limits from the spec', () => {
    expect(LIMITS.passwordMin).toBe(8);
    expect(LIMITS.passwordMax).toBe(128);
    expect(LIMITS.ratingMin).toBe(1);
    expect(LIMITS.ratingMax).toBe(5);
  });
});
