import { z } from 'zod';

// First Zod error message per (possibly nested) field path, for compact assertions.
export function fieldMessages(schema: z.ZodType, input: unknown): Record<string, string> {
  const result = schema.safeParse(input);
  if (result.success) {
    return {};
  }
  const messages: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join('.');
    if (messages[key] === undefined) {
      messages[key] = issue.message;
    }
  }
  return messages;
}
