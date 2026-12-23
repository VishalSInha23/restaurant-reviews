import { describe, expect, it } from 'vitest';
import { listPrefsSchema } from '../src/index';
import { fieldMessages } from './helpers';

describe('listPrefsSchema', () => {
  it('parses a fully specified valid object', () => {
    const prefs = { cuisine: 'italian', minRating: 4, sort: 'rating_asc' };
    expect(listPrefsSchema.parse(prefs)).toEqual(prefs);
  });

  it('defaults sort when it is missing', () => {
    const parsed = listPrefsSchema.parse({ cuisine: 'thai' });
    expect(parsed.sort).toBe('rating_desc');
    expect(parsed.cuisine).toBe('thai');
    expect(parsed.minRating).toBeUndefined();
  });

  it('accepts an empty object', () => {
    expect(listPrefsSchema.parse({})).toMatchObject({ sort: 'rating_desc' });
  });

  it('rejects an unknown cuisine', () => {
    expect(listPrefsSchema.safeParse({ cuisine: 'pizza' }).success).toBe(false);
  });

  it('rejects an out-of-range numeric minRating', () => {
    expect(fieldMessages(listPrefsSchema, { minRating: 7 }).minRating).toBeDefined();
    expect(listPrefsSchema.safeParse({ minRating: 0 }).success).toBe(false);
  });

  it('rejects a string minRating (stored JSON is already typed)', () => {
    expect(listPrefsSchema.safeParse({ minRating: '4' }).success).toBe(false);
  });

  it('accepts a fractional minRating as invalid', () => {
    expect(listPrefsSchema.safeParse({ minRating: 2.5 }).success).toBe(false);
  });
});
