import { describe, expect, it } from 'vitest';
import { ERROR_CODES, ERROR_HTTP_STATUS, errorBodySchema } from '../src/index';

describe('errors', () => {
  it('maps every error code to an HTTP status', () => {
    for (const code of Object.values(ERROR_CODES)) {
      expect(ERROR_HTTP_STATUS[code]).toBeGreaterThanOrEqual(400);
    }
  });

  it('maps the documented codes to their statuses', () => {
    expect(ERROR_HTTP_STATUS.VALIDATION_ERROR).toBe(400);
    expect(ERROR_HTTP_STATUS.UNAUTHENTICATED).toBe(401);
    expect(ERROR_HTTP_STATUS.INVALID_CREDENTIALS).toBe(401);
    expect(ERROR_HTTP_STATUS.FORBIDDEN).toBe(403);
    expect(ERROR_HTTP_STATUS.NOT_FOUND).toBe(404);
    expect(ERROR_HTTP_STATUS.EMAIL_TAKEN).toBe(409);
    expect(ERROR_HTTP_STATUS.PAYLOAD_TOO_LARGE).toBe(413);
    expect(ERROR_HTTP_STATUS.INTERNAL_ERROR).toBe(500);
  });

  it('parses a minimal error body', () => {
    const parsed = errorBodySchema.parse({ error: { code: 'NOT_FOUND', message: 'Nope' } });
    expect(parsed.error.code).toBe('NOT_FOUND');
    expect(parsed.error.message).toBe('Nope');
    expect(parsed.error.fields).toBeUndefined();
    expect(parsed.error.requestId).toBeUndefined();
  });

  it('parses a validation body with fields and requestId', () => {
    const parsed = errorBodySchema.parse({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Bad input',
        fields: { title: 'Required', 'address.city': 'Required' },
        requestId: 'abc-123',
      },
    });
    expect(parsed.error.fields).toEqual({ title: 'Required', 'address.city': 'Required' });
    expect(parsed.error.requestId).toBe('abc-123');
  });

  it('accepts unknown error codes as plain strings', () => {
    expect(
      errorBodySchema.safeParse({ error: { code: 'SOMETHING_NEW', message: 'x' } }).success,
    ).toBe(true);
  });

  it('rejects a body without a message', () => {
    expect(errorBodySchema.safeParse({ error: { code: 'NOT_FOUND' } }).success).toBe(false);
  });
});
