import { describe, expect, it } from 'vitest';
import { applicableLevels } from '../src/components/location-picker';

describe('applicableLevels', () => {
  it('treats a level whose list has not loaded as applying', () => {
    expect(applicableLevels(undefined, undefined)).toEqual({ state: true, city: true });
  });

  it('keeps both levels when both lists have options', () => {
    expect(applicableLevels(3, 5)).toEqual({ state: true, city: true });
  });

  it('drops the state level when the country ships no states, and the city level with it', () => {
    expect(applicableLevels(0, undefined)).toEqual({ state: false, city: false });
    expect(applicableLevels(0, 0)).toEqual({ state: false, city: false });
  });

  it('keeps the state level but drops the city level when the state ships no cities', () => {
    expect(applicableLevels(2, 0)).toEqual({ state: true, city: false });
  });
});
