import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  emailField,
  idParamSchema,
  isoDateTime,
  pageField,
  pageSizeField,
  paginatedSchema,
  queryDefault,
  queryOptional,
  requiredText,
  reviewDtoSchema,
} from '../src/index';
import { fieldMessages } from './helpers';

describe('requiredText', () => {
  it('trims and accepts non-empty text', () => {
    expect(requiredText(10).parse('  hi  ')).toBe('hi');
  });

  it('rejects missing, non-string and whitespace-only input as Required', () => {
    expect(fieldMessages(requiredText(10), undefined)).toEqual({ '': 'Required' });
    expect(fieldMessages(requiredText(10), 42)).toEqual({ '': 'Required' });
    expect(fieldMessages(requiredText(10), '    ')).toEqual({ '': 'Required' });
  });

  it('rejects text longer than max with the max message', () => {
    expect(fieldMessages(requiredText(5), 'abcdef')).toEqual({
      '': 'Must be at most 5 characters',
    });
  });
});

describe('emailField', () => {
  it('trims, lowercases and accepts a valid email', () => {
    expect(emailField().parse('  Foo@Example.COM ')).toBe('foo@example.com');
  });

  it('rejects invalid email and missing input', () => {
    expect(fieldMessages(emailField(), 'nope')).toEqual({ '': 'Enter a valid email' });
    expect(fieldMessages(emailField(), undefined)).toEqual({ '': 'Required' });
  });
});

describe('queryOptional / queryDefault', () => {
  it('treats an empty string as absent for optional fields', () => {
    const schema = queryOptional(z.coerce.number().int());
    expect(schema.parse('')).toBeUndefined();
    expect(schema.parse('4')).toBe(4);
  });

  it('falls back to the default for missing and empty values', () => {
    const schema = queryDefault(z.enum(['a', 'b']), 'a');
    expect(schema.parse('')).toBe('a');
    expect(schema.parse(undefined)).toBe('a');
    expect(schema.parse('b')).toBe('b');
  });
});

describe('pageField / pageSizeField', () => {
  it('defaults page to 1 and coerces strings', () => {
    const page = pageField();
    expect(page.parse(undefined)).toBe(1);
    expect(page.parse('3')).toBe(3);
  });

  it('enforces page bounds', () => {
    const page = pageField();
    expect(page.safeParse('0').success).toBe(false);
    expect(page.safeParse('10001').success).toBe(false);
  });

  it('applies the given pageSize default and maximum', () => {
    const pageSize = pageSizeField(10, 50);
    expect(pageSize.parse(undefined)).toBe(10);
    expect(pageSize.parse('50')).toBe(50);
    expect(pageSize.safeParse('51').success).toBe(false);
    expect(pageSize.safeParse('0').success).toBe(false);
  });
});

describe('idParamSchema', () => {
  it('coerces a digit string to a positive integer', () => {
    expect(idParamSchema.parse({ id: '12' })).toEqual({ id: 12 });
  });

  it('rejects malformed ids', () => {
    for (const id of ['abc', '0', '-1', '1.5', '', '1e3', '01', '+1', ' 12']) {
      expect(idParamSchema.safeParse({ id }).success, `id ${JSON.stringify(id)}`).toBe(false);
    }
  });

  it('rejects ids above Number.MAX_SAFE_INTEGER', () => {
    expect(idParamSchema.safeParse({ id: String(Number.MAX_SAFE_INTEGER + 1) }).success).toBe(
      false,
    );
  });
});

describe('isoDateTime', () => {
  it('accepts ISO strings and rejects free text', () => {
    expect(isoDateTime.parse('2026-01-02T03:04:05.000Z')).toBe('2026-01-02T03:04:05.000Z');
    expect(isoDateTime.safeParse('yesterday').success).toBe(false);
  });
});

describe('paginatedSchema', () => {
  it('parses a valid page of reviews', () => {
    const pageSchema = paginatedSchema(reviewDtoSchema);
    const parsed = pageSchema.parse({
      items: [
        {
          id: 7,
          rating: 4,
          comment: 'Nice',
          createdAt: '2026-01-02T03:04:05.000Z',
          updatedAt: '2026-01-02T03:04:05.000Z',
          editableUntil: null,
          author: { id: 9, name: 'Ann', avatarThumbnailUrl: null },
        },
      ],
      page: 1,
      pageSize: 10,
      total: 1,
      totalPages: 1,
    });
    expect(parsed.items).toHaveLength(1);
    expect(parsed.totalPages).toBe(1);
  });

  it('rejects page/pageSize below 1 and negative totals', () => {
    const pageSchema = paginatedSchema(reviewDtoSchema);
    expect(
      pageSchema.safeParse({ items: [], page: 0, pageSize: 10, total: 0, totalPages: 0 }).success,
    ).toBe(false);
    expect(
      pageSchema.safeParse({ items: [], page: 1, pageSize: 10, total: -1, totalPages: 0 }).success,
    ).toBe(false);
  });
});
