import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AuthResponse, ErrorBody } from '@restaurants/core';
import { buildApp, type BuildAppDeps } from '../src/app';
import { appUser } from '../src/db/schema';
import { createKeyStore } from '../src/security/keystore';
import { createPasswordService } from '../src/security/passwords';
import { makeTestConfig } from './helpers/config';
import { createTestDb, truncateData } from './helpers/db';
import { createUser } from './helpers/factories';
import { extractSessionCookie, ORIGIN, registerUser, sessionCookieHeader } from './helpers/auth';

const { db, pool } = createTestDb();

afterAll(async () => {
  await pool.end();
});

beforeEach(async () => {
  await truncateData(db);
});

const openApps: FastifyInstance[] = [];

afterEach(async () => {
  await Promise.all(openApps.splice(0).map(async (app) => app.close()));
});

function makeApp(overrides: Record<string, string> = {}, deps: BuildAppDeps = {}): FastifyInstance {
  const app = buildApp(makeTestConfig(overrides), { db, ...deps });
  openApps.push(app);
  return app;
}

function registerPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    password: 'password123',
    role: 'REVIEWER',
    ...overrides,
  };
}

describe('POST /api/auth/register', () => {
  it('returns 201 with the user (roles and permissions) and never a password hash', async () => {
    const app = makeApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: registerPayload(),
      headers: { origin: ORIGIN },
    });

    expect(response.statusCode).toBe(201);
    const body = response.json<AuthResponse>();
    expect(body.user).toEqual({
      id: expect.any(Number),
      email: 'ada@example.com',
      name: 'Ada Lovelace',
      roles: ['REVIEWER'],
      permissions: ['restaurant.read', 'review.create', 'review.delete.own', 'review.update.own'],
      avatarUrl: null,
      avatarThumbnailUrl: null,
      location: null,
    });
    expect(response.body).not.toContain('passwordHash');
    expect(response.body).not.toContain('password_hash');
    expect(response.body).not.toContain('$argon2');
  });

  it('sets an HttpOnly, SameSite=Strict, Path=/ cookie with the absolute TTL', async () => {
    const app = makeApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: registerPayload(),
      headers: { origin: ORIGIN },
    });

    const cookie = sessionCookieHeader(response);
    expect(cookie).toContain('sid=');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('Max-Age=604800');
  });

  it('rejects a duplicate email regardless of case with 409 EMAIL_TAKEN', async () => {
    const app = makeApp();
    await registerUser(app, { email: 'dup@example.com' });

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: registerPayload({ email: 'DUP@example.com' }),
      headers: { origin: ORIGIN },
    });

    expect(response.statusCode).toBe(409);
    const body = response.json<ErrorBody>();
    expect(body.error.code).toBe('EMAIL_TAKEN');
    expect(body.error.fields?.email).toBeTruthy();
  });

  it('rejects a non-self-assignable role with 400 on the role field', async () => {
    const app = makeApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: registerPayload({ role: 'MODERATOR' }),
      headers: { origin: ORIGIN },
    });

    expect(response.statusCode).toBe(400);
    const body = response.json<ErrorBody>();
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.fields?.role).toBeTruthy();
  });

  it('rejects missing fields with 400 and per-field messages', async () => {
    const app = makeApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {},
      headers: { origin: ORIGIN },
    });

    expect(response.statusCode).toBe(400);
    const body = response.json<ErrorBody>();
    expect(body.error.code).toBe('VALIDATION_ERROR');
    for (const field of ['name', 'email', 'password', 'role']) {
      expect(body.error.fields?.[field], field).toBeTruthy();
    }
  });
});

describe('POST /api/auth/login', () => {
  it('logs in, sets a new session cookie and rotates the previous one', async () => {
    const app = makeApp();
    const registered = await registerUser(app, { email: 'login@example.com' });

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'login@example.com', password: registered.password },
      headers: { origin: ORIGIN, cookie: registered.cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json<AuthResponse>().user).toEqual(registered.user);
    const fresh = extractSessionCookie(response);
    expect(fresh.startsWith('sid=')).toBe(true);
    expect(fresh).not.toBe(registered.cookie);

    const old = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: registered.cookie },
    });
    expect(old.statusCode).toBe(401);
  });

  it('gives identical 401 bodies for a wrong password and an unknown email', async () => {
    const app = makeApp();
    await registerUser(app, { email: 'known@example.com' });

    const wrongPassword = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'known@example.com', password: 'not-the-password' },
      headers: { origin: ORIGIN },
    });
    const unknownEmail = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'nobody@example.com', password: 'password123' },
      headers: { origin: ORIGIN },
    });

    expect(wrongPassword.statusCode).toBe(401);
    expect(unknownEmail.statusCode).toBe(401);
    expect(wrongPassword.json()).toEqual(unknownEmail.json());
    expect(wrongPassword.json<ErrorBody>().error.code).toBe('INVALID_CREDENTIALS');
  });

  it('rejects a suspended user only after a correct password with 403 ACCOUNT_SUSPENDED', async () => {
    const app = makeApp();
    const registered = await registerUser(app, { email: 'suspended@example.com' });
    await db.update(appUser).set({ status: 'suspended' }).where(eq(appUser.id, registered.user.id));

    const withWrongPassword = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'suspended@example.com', password: 'wrong-password' },
      headers: { origin: ORIGIN },
    });
    expect(withWrongPassword.statusCode).toBe(401);

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'suspended@example.com', password: registered.password },
      headers: { origin: ORIGIN },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json<ErrorBody>().error.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('lazily re-seals the password under the active key and still logs in afterwards', async () => {
    const k1 = randomBytes(32);
    const k2 = randomBytes(32);
    const k1Only = JSON.stringify({ k1: k1.toString('base64') });
    const bothKeys = JSON.stringify({ k1: k1.toString('base64'), k2: k2.toString('base64') });

    const k1Config = makeTestConfig({ KEYSTORE_KEYS: k1Only, KEYSTORE_ACTIVE_KEY_ID: 'k1' });
    const created = await createUser(db, createPasswordService(createKeyStore(k1Config)), {
      email: 'upgrade@example.com',
      password: 'password123',
      role: 'REVIEWER',
    });

    const keyStore = createKeyStore(
      makeTestConfig({ KEYSTORE_KEYS: bothKeys, KEYSTORE_ACTIVE_KEY_ID: 'k2' }),
    );
    const app = makeApp(
      { KEYSTORE_KEYS: bothKeys, KEYSTORE_ACTIVE_KEY_ID: 'k2' },
      { keyStore, passwords: createPasswordService(keyStore) },
    );

    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: created.user.email, password: created.password },
      headers: { origin: ORIGIN },
    });
    expect(login.statusCode).toBe(200);

    const stored = (await db.select().from(appUser).where(eq(appUser.id, created.user.id)))[0]
      ?.passwordHash;
    expect(stored).toBeDefined();
    if (stored === undefined) {
      throw new Error('password hash missing after upgrade');
    }
    expect(keyStore.keyIdOf(stored)).toBe('k2');

    const again = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: created.user.email, password: created.password },
      headers: { origin: ORIGIN },
    });
    expect(again.statusCode).toBe(200);
  });

  it('still enforces CSRF: no Origin is rejected with 403', async () => {
    const app = makeApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'x@example.com', password: 'password123' },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json<ErrorBody>().error.code).toBe('CSRF_REJECTED');
  });
});

describe('GET /api/auth/me', () => {
  it('returns the current user with a session cookie and 401 without', async () => {
    const app = makeApp();
    const registered = await registerUser(app, { role: 'OWNER' });

    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: registered.cookie },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json<AuthResponse>().user).toEqual(registered.user);

    const anonymous = await app.inject({ method: 'GET', url: '/api/auth/me' });
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.json<ErrorBody>().error.code).toBe('UNAUTHENTICATED');
  });

  it('rejects a tampered secret and clears the cookie', async () => {
    const app = makeApp();
    const registered = await registerUser(app);
    const equals = registered.cookie.indexOf('=');
    const name = registered.cookie.slice(0, equals);
    const value = registered.cookie.slice(equals + 1);
    const dot = value.indexOf('.');
    const id = value.slice(0, dot);
    const secret = value.slice(dot + 1);
    const tamperedSecret = (secret[0] === 'A' ? 'B' : 'A') + secret.slice(1);
    const tampered = `${name}=${id}.${tamperedSecret}`;

    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: tampered },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json<ErrorBody>().error.code).toBe('UNAUTHENTICATED');
    expect(sessionCookieHeader(response).toLowerCase()).toContain('max-age=0');
  });
});

describe('POST /api/auth/logout', () => {
  it('returns 204, clears the cookie and invalidates the session', async () => {
    const app = makeApp();
    const registered = await registerUser(app);

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { origin: ORIGIN, cookie: registered.cookie },
    });

    expect(response.statusCode).toBe(204);
    expect(sessionCookieHeader(response).toLowerCase()).toContain('max-age=0');

    const after = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: registered.cookie },
    });
    expect(after.statusCode).toBe(401);
  });

  it('works without a session and still returns 204', async () => {
    const app = makeApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { origin: ORIGIN },
    });
    expect(response.statusCode).toBe(204);
    expect(response.headers['clear-site-data']).toBeUndefined();
  });
});

describe('session rotation on register', () => {
  it('revokes the incoming session when registering while holding one', async () => {
    const app = makeApp();
    const first = await registerUser(app, { email: 'first@example.com' });

    const second = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: registerPayload({ email: 'second@example.com' }),
      headers: { origin: ORIGIN, cookie: first.cookie },
    });
    expect(second.statusCode).toBe(201);

    const old = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: first.cookie },
    });
    expect(old.statusCode).toBe(401);

    const fresh = extractSessionCookie(second);
    const me = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: fresh },
    });
    expect(me.statusCode).toBe(200);
  });
});
