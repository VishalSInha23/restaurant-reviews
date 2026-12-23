import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/client';
import { appUser, session } from '../src/db/schema';
import { createKeyStore } from '../src/security/keystore';
import { createPasswordService, type PasswordService } from '../src/security/passwords';
import { createSessionService, type AuthUser, type SessionService } from '../src/security/sessions';
import { makeTestConfig } from './helpers/config';
import { createTestDb, truncateData } from './helpers/db';
import { createUser } from './helpers/factories';

const { db, pool } = createTestDb();
const config = makeTestConfig();
const passwords: PasswordService = createPasswordService(createKeyStore(config));

afterAll(async () => {
  await pool.end();
});

beforeEach(async () => {
  await truncateData(db);
});

interface TestClock {
  service: SessionService;
  advance: (ms: number) => void;
  now: () => Date;
}

function makeService(start = Date.parse('2026-01-01T00:00:00Z')): TestClock {
  let current = start;
  const service = createSessionService({
    db,
    config,
    now: () => new Date(current),
  });
  return {
    service,
    advance: (ms: number) => {
      current += ms;
    },
    now: () => new Date(current),
  };
}

function splitToken(token: string): [string, string] {
  const parts = token.split('.');
  if (parts.length !== 2 || parts[0] === undefined || parts[1] === undefined) {
    throw new Error(`malformed token: ${token}`);
  }
  return [parts[0], parts[1]];
}

function tamper(value: string): string {
  return (value[0] === 'A' ? 'B' : 'A') + value.slice(1);
}

async function sessionRow(id: string) {
  return db.select().from(session).where(eq(session.id, id));
}

describe('sessions', () => {
  it('creates a token and validates it into the user with roles and permissions', async () => {
    const owner = await createUser(db, passwords, { role: 'OWNER' });
    const reviewer = await createUser(db, passwords, { role: 'REVIEWER' });
    const { service } = makeService();

    const ownerSession = await service.create(owner.user.id, {
      userAgent: 'Mozilla test',
      ip: '127.0.0.1',
    });
    const reviewerSession = await service.create(reviewer.user.id);

    const ownerUser = await service.validate(ownerSession.token);
    expect(ownerUser).toEqual({
      id: owner.user.id,
      email: owner.user.email,
      name: owner.user.name,
      avatarKey: null,
      location: null,
      roles: ['OWNER'],
      permissions: [
        'restaurant.create',
        'restaurant.delete.own',
        'restaurant.read',
        'restaurant.update.own',
      ],
    } satisfies AuthUser);

    const reviewerUser = await service.validate(reviewerSession.token);
    expect(reviewerUser).toEqual({
      id: reviewer.user.id,
      email: reviewer.user.email,
      name: reviewer.user.name,
      avatarKey: null,
      location: null,
      roles: ['REVIEWER'],
      permissions: ['restaurant.read', 'review.create', 'review.delete.own', 'review.update.own'],
    } satisfies AuthUser);
  });

  it('uses the <16-byte id>.<32-byte secret> base64url token format', async () => {
    const owner = await createUser(db, passwords);
    const { service } = makeService();
    const created = await service.create(owner.user.id);

    const [id, secret] = splitToken(created.token);
    expect(Buffer.from(id, 'base64url')).toHaveLength(16);
    expect(Buffer.from(secret, 'base64url')).toHaveLength(32);
  });

  it('stores a 32-byte SHA-256 hash of the secret, never the secret itself', async () => {
    const owner = await createUser(db, passwords);
    const { service } = makeService();
    const created = await service.create(owner.user.id);

    const [id, secret] = splitToken(created.token);
    const rows = await sessionRow(id);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row).toBeDefined();
    expect(row?.secretHash).toHaveLength(32);
    expect(row?.secretHash.equals(createHash('sha256').update(secret).digest())).toBe(true);
    expect(row?.secretHash.equals(Buffer.from(secret, 'utf8'))).toBe(false);
  });

  it('truncates a long user agent to 512 chars and ip to 64', async () => {
    const owner = await createUser(db, passwords);
    const { service } = makeService();
    const created = await service.create(owner.user.id, {
      userAgent: 'x'.repeat(1000),
      ip: 'y'.repeat(200),
    });
    const [id] = splitToken(created.token);
    const row = (await sessionRow(id))[0];
    expect(row?.userAgent).toHaveLength(512);
    expect(row?.ip).toHaveLength(64);
  });

  it('rejects a tampered secret', async () => {
    const owner = await createUser(db, passwords);
    const { service } = makeService();
    const created = await service.create(owner.user.id);

    const [id, secret] = splitToken(created.token);
    expect(await service.validate(`${id}.${tamper(secret)}`)).toBeNull();
  });

  it('rejects an unknown session id', async () => {
    const { service } = makeService();
    const unknownId = Buffer.alloc(16).toString('base64url');
    const secret = Buffer.alloc(32).toString('base64url');
    expect(await service.validate(`${unknownId}.${secret}`)).toBeNull();
  });

  it('rejects garbage tokens', async () => {
    const owner = await createUser(db, passwords);
    const { service } = makeService();
    const created = await service.create(owner.user.id);
    const [id] = splitToken(created.token);
    const secret = splitToken(created.token)[1];

    for (const garbage of ['', 'abc', 'a.b.c', `${id}.`, `.${secret}`]) {
      expect(await service.validate(garbage), `token "${garbage}"`).toBeNull();
    }
  });

  it('deletes the row and returns null after the absolute TTL', async () => {
    const owner = await createUser(db, passwords);
    const { service, advance } = makeService();
    const created = await service.create(owner.user.id);
    const [id] = splitToken(created.token);

    advance(config.session.absoluteTtlHours * 3600 * 1000 + 1000);
    expect(await service.validate(created.token)).toBeNull();
    expect(await sessionRow(id)).toHaveLength(0);
  });

  it('deletes the row and returns null after the idle TTL', async () => {
    const owner = await createUser(db, passwords);
    const { service, advance } = makeService();
    const created = await service.create(owner.user.id);
    const [id] = splitToken(created.token);

    advance(config.session.idleTtlHours * 3600 * 1000 + 1000);
    expect(await service.validate(created.token)).toBeNull();
    expect(await sessionRow(id)).toHaveLength(0);
  });

  it('returns null and deletes all of a suspended user sessions', async () => {
    const user = await createUser(db, passwords);
    const { service } = makeService();
    const first = await service.create(user.user.id);
    const second = await service.create(user.user.id);

    await db.update(appUser).set({ status: 'suspended' }).where(eq(appUser.id, user.user.id));

    expect(await service.validate(first.token)).toBeNull();
    expect(await db.select().from(session)).toHaveLength(0);
    expect(await service.validate(second.token)).toBeNull();
  });

  it('touches last_seen_at only after 5 minutes', async () => {
    const owner = await createUser(db, passwords);
    const { service, advance, now } = makeService();
    const created = await service.create(owner.user.id);
    const [id] = splitToken(created.token);
    const createdAt = now().getTime();

    advance(4 * 60 * 1000);
    expect(await service.validate(created.token)).not.toBeNull();
    expect((await sessionRow(id))[0]?.lastSeenAt.getTime()).toBe(createdAt);

    advance(2 * 60 * 1000);
    expect(await service.validate(created.token)).not.toBeNull();
    const touched = now().getTime();
    expect((await sessionRow(id))[0]?.lastSeenAt.getTime()).toBe(touched);
    expect(touched).toBeGreaterThan(createdAt);
  });

  it('revoke deletes the session and ignores malformed tokens', async () => {
    const owner = await createUser(db, passwords);
    const { service } = makeService();
    const created = await service.create(owner.user.id);

    await service.revoke('not-a-token');
    expect(await service.validate(created.token)).not.toBeNull();

    await service.revoke(created.token);
    expect(await service.validate(created.token)).toBeNull();
  });

  it('revokeAllForUser deletes every session of the user', async () => {
    const first = await createUser(db, passwords);
    const second = await createUser(db, passwords);
    const { service } = makeService();
    const a = await service.create(first.user.id);
    const b = await service.create(first.user.id);
    const other = await service.create(second.user.id);

    await service.revokeAllForUser(first.user.id);

    expect(await service.validate(a.token)).toBeNull();
    expect(await service.validate(b.token)).toBeNull();
    expect(await service.validate(other.token)).not.toBeNull();
  });

  it('purgeExpired removes absolute- and idle-expired rows and keeps live ones', async () => {
    const user = await createUser(db, passwords);
    const { service, advance } = makeService();

    // Both expired at t0: one by absolute TTL, one by idle TTL.
    const absoluteExpired = await service.create(user.user.id);
    const idleExpired = await service.create(user.user.id);
    advance(config.session.absoluteTtlHours * 3600 * 1000 + 1000);

    // Created after the window: neither TTL applies yet.
    const live = await service.create(user.user.id);

    expect(await db.select().from(session)).toHaveLength(3);
    expect(await service.purgeExpired()).toBe(2);

    const remaining = await db.select().from(session);
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.id).toBe(splitToken(live.token)[0]);
    expect(await service.validate(absoluteExpired.token)).toBeNull();
    expect(await service.validate(idleExpired.token)).toBeNull();
    expect(await service.validate(live.token)).not.toBeNull();
  });
});
