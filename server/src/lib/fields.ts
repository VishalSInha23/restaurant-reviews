import type { z } from 'zod';
import { badRequest } from './errors';

// Validates multipart text fields against a Zod schema. Fastify's schema validation cannot
// see multipart bodies, so upload routes call this instead. `extra` lets the caller add
// cross-field errors (e.g. a missing required image) to the same 400 response, so the client
// gets every problem at once. Nested paths are joined with `.` and the first message per
// field wins, matching the error handler's JSON-body behaviour.
export function parseFields<T extends z.ZodType>(
  schema: T,
  fields: unknown,
  extra: Record<string, string> = {},
): z.output<T> {
  const result = schema.safeParse(fields);
  const errors: Record<string, string> = { ...extra };
  if (!result.success) {
    for (const issue of result.error.issues) {
      const key = issue.path.map(String).join('.');
      if (!(key in errors)) {
        errors[key] = issue.message;
      }
    }
  }

  if (!result.success || Object.keys(errors).length > 0) {
    throw badRequest('Invalid input', errors);
  }
  return result.data;
}
