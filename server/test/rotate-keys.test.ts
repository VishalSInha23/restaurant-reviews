import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { appUser } from '../src/db/schema';
import { replacePasswordHash } from '../src/modules/auth/repository';
import { rotateKeys } from '../src/scripts/rotate-keys';
import { EnvKeyStore } from '../src/security/keystore';
import { createPasswordService } from '../src/security/passwords';
import { makeTestConfig } from './helpers/config';
import { createTestDb, truncateData } from './helpers/db';
import { createUser } from './helpers/factories';
import { ORIGIN } from './helpers/auth';

const { db, pool } = createTestDb();

const k1 = randomBytes(32);
const k2 = randomBytes(32);
const k0 = randomBytes(32);
const k1Store = new EnvKeyStore({ k1 }, 'k1');
const activeStore = new EnvKeyStore({ k1, k2 }, 'k2');
const k1Passwords = createPasswordService(k1Store);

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

async function passwordHashOf(userId: number): Promise<string> {
  const rows = await db
    .select({ passwordHash: appUser.passwordHash })
    .from(appUser)
    .where(eq(appUser.id, userId));
  const hash = rows[0]?.passwordHash;
  if (hash === undefined) {
    throw new Error(`user ${userId} not found`);
  }
  return hash;
}

describe('rotateKeys', () => {
  it('re-encrypts every envelope with the active key and login still works', async () => {
    const first = await createUser(db, k1Passwords, { email: 'first@example.com' });
    const second = await createUser(db, k1Passwords, { email: 'second@example.com' });

    const result = await rotateKeys({ db, keyStore: activeStore });
    expect(result).toEqual({ scanned: 2, rotated: 2, skipped: 0, failed: 0 });

    expect(activeStore.keyIdOf(await passwordHashOf(first.user.id))).toBe('k2');
    expect(activeStore.keyIdOf(await passwordHashOf(second.user.id))).toBe('k2');

    // The app is built with the rotation keystore, as production would be after the restart.
    const app = buildApp(makeTestConfig(), {
      db,
      keyStore: activeStore,
      passwords: createPasswordService(activeStore),
    });
    openApps.push(app);

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'first@example.com', password: 'password123' },
      headers: { origin: ORIGIN },
    });
    expect(response.statusCode).toBe(200);
  });

  it('is a no-op once every envelope uses the active key', async () => {
    await createUser(db, k1Passwords, { email: 'first@example.com' });
    await createUser(db, k1Passwords, { email: 'second@example.com' });

    const first = await rotateKeys({ db, keyStore: activeStore });
    const second = await rotateKeys({ db, keyStore: activeStore });

    expect(first.rotated).toBe(2);
    // `scanned` counts every user read, even when nothing needs rotating.
    expect(second).toEqual({ scanned: 2, rotated: 0, skipped: 0, failed: 0 });
  });

  it('counts an unknown-key envelope as failed and rotates the rest', async () => {
    await createUser(db, k1Passwords, { email: 'first@example.com' });
    await createUser(db, k1Passwords, { email: 'second@example.com' });
    const orphan = await createUser(db, createPasswordService(new EnvKeyStore({ k0 }, 'k0')), {
      email: 'orphan@example.com',
    });

    const result = await rotateKeys({ db, keyStore: activeStore });

    expect(result).toEqual({ scanned: 3, rotated: 2, skipped: 0, failed: 1 });
    // The unreadable row is left untouched rather than corrupted.
    expect(activeStore.keyIdOf(await passwordHashOf(orphan.user.id))).toBe('k0');
  });

  it('leaves updated_at untouched (a system action)', async () => {
    const { user } = await createUser(db, k1Passwords, { email: 'first@example.com' });
    const before = await db
      .select({ updatedAt: appUser.updatedAt })
      .from(appUser)
      .where(eq(appUser.id, user.id));

    await rotateKeys({ db, keyStore: activeStore });

    const after = await db
      .select({ updatedAt: appUser.updatedAt })
      .from(appUser)
      .where(eq(appUser.id, user.id));
    expect(after[0]?.updatedAt).toEqual(before[0]?.updatedAt);
  });

  it('skips a row whose envelope changed since it was read', async () => {
    const { user } = await createUser(db, k1Passwords, { email: 'first@example.com' });
    const staleEnvelope = await passwordHashOf(user.id);

    // A concurrent login upgrade re-seals the row first, so the old envelope no longer matches.
    await rotateKeys({ db, keyStore: activeStore });
    const currentEnvelope = await passwordHashOf(user.id);

    const changed = await replacePasswordHash(
      db,
      user.id,
      staleEnvelope,
      'enc:v1:k2:stale:stale:stale',
    );
    expect(changed).toBe(false);
    expect(await passwordHashOf(user.id)).toBe(currentEnvelope);
  });
});
