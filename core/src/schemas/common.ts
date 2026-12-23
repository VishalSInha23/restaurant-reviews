import { z } from 'zod';
import { LIMITS, PAGINATION } from '../constants';

// Trimmed non-empty text with a maximum length. Missing/non-string and blank input
// share the same 'Required' message because both mean "nothing usable was sent".
export function requiredText(max: number): z.ZodString {
  return z
    .string({ error: 'Required' })
    .trim()
    .min(1, 'Required')
    .max(max, `Must be at most ${max} characters`);
}

// Email is normalised (trimmed + lowercased) before format validation.
export function emailField(): z.ZodType<string, string> {
  return z
    .string({ error: 'Required' })
    .trim()
    .toLowerCase()
    .max(LIMITS.emailMax, `Must be at most ${LIMITS.emailMax} characters`)
    .pipe(z.email('Enter a valid email'));
}

// Query values arrive as strings; an empty string means the caller sent no value.
// The schema is optional, so missing and empty both yield undefined.
export function queryOptional<T extends z.ZodType>(schema: T): z.ZodType<z.infer<T> | undefined> {
  return z.preprocess((value) => (value === '' ? undefined : value), schema.optional());
}

// Same empty-string handling, but a missing value falls back to `value`.
export function queryDefault<T extends z.ZodType>(
  schema: T,
  value: z.output<T>,
): z.ZodType<z.output<T>> {
  return z.preprocess(
    (input) => (input === '' ? undefined : input),
    schema.optional().transform((parsed) => parsed ?? value),
  );
}

// `page` query param: a coerced integer in 1..max, defaulting to 1.
export function pageField(max: number = PAGINATION.maxPage): z.ZodType<number> {
  return queryDefault(z.coerce.number().int().min(1).max(max), 1);
}

// `pageSize` query param: a coerced integer in 1..max with a per-resource default.
export function pageSizeField(defaultValue: number, max: number): z.ZodType<number> {
  return queryDefault(z.coerce.number().int().min(1).max(max), defaultValue);
}

// Path ids are plain digit strings (no sign, exponent, decimal point or padding) coerced
// to a positive integer. The regex guards the raw value before coercion so that forms
// like '1e3' and '1.5' are rejected instead of silently becoming numbers.
export const idParamSchema = z.object({
  id: z
    .string()
    .regex(/^[1-9][0-9]*$/, 'Must be a positive integer')
    .transform(Number)
    .pipe(z.number().int().positive().max(Number.MAX_SAFE_INTEGER)),
});
export type IdParam = z.infer<typeof idParamSchema>;

// ISO 8601 timestamp with timezone, as stored/serialized by the server.
export const isoDateTime = z.iso.datetime();

// Envelope every paginated list endpoint returns.
export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

// Wraps an item schema in the `{ items, page, pageSize, total, totalPages }` envelope.
export function paginatedSchema<T extends z.ZodType>(item: T): z.ZodType<Paginated<z.infer<T>>> {
  return z.object({
    items: z.array(item),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
    total: z.number().int().min(0),
    totalPages: z.number().int().min(0),
  });
}
