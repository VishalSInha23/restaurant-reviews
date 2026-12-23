import { z } from 'zod';
import { CUISINES, DEFAULT_SORT, LIMITS, SORT_OPTIONS } from '../constants';

// Shape of the JSON blob saved in localStorage under `rr:listPrefs:<userId>`.
// Values come from JSON.parse, so they are already typed: no coercion, no
// empty-string handling. Invalid stored data is rejected wholesale.
export const listPrefsSchema = z.object({
  cuisine: z.enum(CUISINES).optional(),
  minRating: z.number().int().min(LIMITS.ratingMin).max(LIMITS.ratingMax).optional(),
  sort: z.enum(SORT_OPTIONS).default(DEFAULT_SORT),
});
export type ListPrefs = z.infer<typeof listPrefsSchema>;
