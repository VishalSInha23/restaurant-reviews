import { describe, expect, it } from 'vitest';
import {
  authResponseSchema,
  loginBodySchema,
  registerBodySchema,
  updateProfileBodySchema,
  userDtoSchema,
} from '../src/index';
import { fieldMessages } from './helpers';

describe('registerBodySchema', () => {
  it('parses a valid body', () => {
    const parsed = registerBodySchema.parse({
      name: 'Ann',
      email: 'ann@example.com',
      password: 'password123',
      role: 'REVIEWER',
    });
    expect(parsed).toEqual({
      name: 'Ann',
      email: 'ann@example.com',
      password: 'password123',
      role: 'REVIEWER',
    });
  });

  it('trims the name and normalises the email', () => {
    const parsed = registerBodySchema.parse({
      name: '  Ann  ',
      email: '  Foo@Example.COM ',
      password: 'password123',
      role: 'OWNER',
    });
    expect(parsed.name).toBe('Ann');
    expect(parsed.email).toBe('foo@example.com');
  });

  it('does not trim passwords and applies length rules to the raw value', () => {
    // ' short ' is 7 characters, so it fails the 8 character minimum.
    expect(
      registerBodySchema.safeParse({
        name: 'Ann',
        email: 'ann@example.com',
        password: ' short ',
        role: 'REVIEWER',
      }).success,
    ).toBe(false);

    const parsed = registerBodySchema.parse({
      name: 'Ann',
      email: 'ann@example.com',
      password: ' 1234567 ',
      role: 'REVIEWER',
    });
    expect(parsed.password).toBe(' 1234567 ');
  });

  it('rejects admin-only roles', () => {
    for (const role of ['MODERATOR', 'ADMIN']) {
      const messages = fieldMessages(registerBodySchema, {
        name: 'Ann',
        email: 'ann@example.com',
        password: 'password123',
        role,
      });
      expect(messages.role).toBe('Choose a valid role');
    }
  });

  it('reports Required for missing fields', () => {
    const messages = fieldMessages(registerBodySchema, {});
    expect(messages.name).toBe('Required');
    expect(messages.email).toBe('Required');
    expect(messages.password).toBe('Required');
  });

  it('rejects an overlong name with the max message', () => {
    const messages = fieldMessages(registerBodySchema, {
      name: 'a'.repeat(101),
      email: 'ann@example.com',
      password: 'password123',
      role: 'REVIEWER',
    });
    expect(messages.name).toBe('Must be at most 100 characters');
  });

  it('rejects a too-short password and a too-long password', () => {
    expect(
      fieldMessages(registerBodySchema, {
        name: 'Ann',
        email: 'ann@example.com',
        password: 'short',
        role: 'REVIEWER',
      }).password,
    ).toBe('Password must be at least 8 characters');

    expect(
      fieldMessages(registerBodySchema, {
        name: 'Ann',
        email: 'ann@example.com',
        password: 'a'.repeat(129),
        role: 'REVIEWER',
      }).password,
    ).toBe('Password must be at most 128 characters');
  });
});

describe('loginBodySchema', () => {
  it('normalises the email', () => {
    const parsed = loginBodySchema.parse({ email: '  Foo@Example.COM ', password: 'secret' });
    expect(parsed.email).toBe('foo@example.com');
  });

  it('rejects an empty password as Required', () => {
    expect(
      fieldMessages(loginBodySchema, { email: 'ann@example.com', password: '' }).password,
    ).toBe('Required');
  });
});

describe('userDtoSchema / authResponseSchema', () => {
  it('parses a user and wraps it in an auth response', () => {
    const user = {
      id: 7,
      email: 'ann@example.com',
      name: 'Ann',
      roles: ['REVIEWER'],
      permissions: ['restaurant.read', 'review.create'],
      avatarUrl: null,
      avatarThumbnailUrl: null,
      location: null,
    };
    expect(userDtoSchema.parse(user)).toEqual(user);
    expect(authResponseSchema.parse({ user })).toEqual({ user });
  });

  it('requires the avatar URL fields and the location field', () => {
    expect(
      userDtoSchema.safeParse({
        id: 7,
        email: 'ann@example.com',
        name: 'Ann',
        roles: ['REVIEWER'],
        permissions: ['restaurant.read'],
      }).success,
    ).toBe(false);
    expect(
      userDtoSchema.safeParse({
        id: 7,
        email: 'ann@example.com',
        name: 'Ann',
        roles: ['REVIEWER'],
        permissions: ['restaurant.read'],
        avatarUrl: null,
        avatarThumbnailUrl: null,
      }).success,
    ).toBe(false);
  });

  it('rejects an unknown role or permission', () => {
    const base = {
      id: 7,
      email: 'ann@example.com',
      name: 'Ann',
      roles: ['REVIEWER'],
      permissions: ['restaurant.read'],
      avatarUrl: null,
      avatarThumbnailUrl: null,
      location: null,
    };
    expect(userDtoSchema.safeParse({ ...base, roles: ['MODERATOR'] }).success).toBe(false);
    expect(userDtoSchema.safeParse({ ...base, permissions: ['nope'] }).success).toBe(false);
  });
});

describe('updateProfileBodySchema', () => {
  it('trims the name', () => {
    expect(updateProfileBodySchema.parse({ name: '  Ann  ' })).toEqual({ name: 'Ann' });
  });

  it('accepts a structured location', () => {
    expect(
      updateProfileBodySchema.parse({
        location: { countryCode: 'in', stateCode: 'WB', cityId: 142001 },
      }),
    ).toEqual({ location: { countryCode: 'IN', stateCode: 'WB', cityId: 142001 } });
  });

  it('accepts a null location to clear it', () => {
    expect(updateProfileBodySchema.parse({ location: null })).toEqual({ location: null });
  });

  it('accepts an empty body (the service rejects "nothing to update")', () => {
    expect(updateProfileBodySchema.parse({})).toEqual({});
  });

  it('validates a provided name and reports the max message', () => {
    expect(fieldMessages(updateProfileBodySchema, { name: '   ' }).name).toBe('Required');
    expect(fieldMessages(updateProfileBodySchema, { name: 'a'.repeat(101) }).name).toBe(
      'Must be at most 100 characters',
    );
  });
});
