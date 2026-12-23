import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AuthResponse } from '@restaurants/core';
import { buildApp } from '../src/app';
import { userRole } from '../src/db/schema';
import { changeUserRole } from '../src/scripts/user-role';
import { makeTestConfig } from './helpers/config';
import { createTestDb, truncateData } from './helpers/db';
import { grantTestRole, registerUser } from './helpers/auth';

const { db, pool } = createTestDb();
const openApps: FastifyInstance[] = [];

afterAll(async () => {
  await pool.end();
});

beforeEach(async () => {
  await truncateData(db);
});

afterEach(async () => {
  await Promise.all(openApps.splice(0).map(async (app) => app.close()));
});

function makeApp(): FastifyInstance {
  const app = buildApp(
    makeTestConfig({ KEYSTORE_KEYS: JSON.stringify({ k1: randomBytes(32).toString('base64') }) }),
  );
  openApps.push(app);
  return app;
}

async function me(app: FastifyInstance, cookie: string): Promise<AuthResponse['user']> {
  const response = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
  return response.json<AuthResponse>().user;
}

describe('user:role', () => {
  it('grants a role whose permissions show on the next /auth/me, and twice is a no-op', async () => {
    const app = makeApp();
    const reviewer = await registerUser(app, { role: 'REVIEWER' });
    expect((await me(app, reviewer.cookie)).permissions).not.toContain('restaurant.create');

    expect(await changeUserRole(db, ['grant', reviewer.email, 'OWNER'])).toBe(
      `Granted OWNER to ${reviewer.email}`,
    );
    const after = await me(app, reviewer.cookie);
    expect(after.roles).toEqual(['OWNER', 'REVIEWER']);
    expect(after.permissions).toContain('restaurant.create');

    expect(await changeUserRole(db, ['grant', reviewer.email, 'OWNER'])).toBe(
      `${reviewer.email} already has OWNER`,
    );
    expect(
      await db.select().from(userRole).where(eq(userRole.userId, reviewer.user.id)),
    ).toHaveLength(2);
  });

  it('revokes a role', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    await grantTestRole(db, owner.user.id, 'REVIEWER');

    expect(await changeUserRole(db, ['revoke', owner.email, 'REVIEWER'])).toBe(
      `Revoked REVIEWER from ${owner.email}`,
    );
    expect((await me(app, owner.cookie)).roles).toEqual(['OWNER']);
  });

  it('accepts a mixed-case email and a lowercase role name', async () => {
    const app = makeApp();
    const reviewer = await registerUser(app, { role: 'REVIEWER' });
    const typed = ` ${reviewer.email.toUpperCase()} `;

    expect(await changeUserRole(db, ['grant', typed, 'owner'])).toBe(
      `Granted OWNER to ${reviewer.email}`,
    );
    expect(await changeUserRole(db, ['revoke', typed, 'owner'])).toBe(
      `Revoked OWNER from ${reviewer.email}`,
    );
  });

  it('fails on an unknown role, unknown email, unknown command and last-role revoke', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });

    await expect(changeUserRole(db, ['grant', owner.email, 'ADMIN'])).rejects.toThrow(
      /Unknown role "ADMIN".*OWNER, REVIEWER/,
    );
    await expect(changeUserRole(db, ['grant', 'nobody@example.com', 'OWNER'])).rejects.toThrow(
      /Unknown email/,
    );
    await expect(changeUserRole(db, ['promote', owner.email, 'OWNER'])).rejects.toThrow(/Usage/);
    await expect(changeUserRole(db, ['revoke', owner.email, 'OWNER'])).rejects.toThrow(/last role/);
    expect((await me(app, owner.cookie)).roles).toEqual(['OWNER']);
  });
});
