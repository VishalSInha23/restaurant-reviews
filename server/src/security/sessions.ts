import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { UserDto } from '@restaurants/core';
import type { Config } from '../config';
import type { Db } from '../db/client';
import { toLocationDto } from '../location/location-row';
import { loadUserAccess } from './permissions';
import {
  deleteExpiredSessions,
  deleteSessionById,
  deleteSessionsByUser,
  findSessionWithUser,
  insertSession,
  touchSession,
} from './repository';

// The session user carries everything needed for authorization plus the avatar key, but not
// the derived avatar URLs: those need the storage driver and are added by `toUserDto` when
// the user is serialized. `/auth/me` and the other auth responses therefore stay exactly
// `userDtoSchema` (core), while `request.user` never carries URLs nothing can use.
export type AuthUser = Omit<UserDto, 'avatarUrl' | 'avatarThumbnailUrl'> & {
  avatarKey: string | null;
};

export interface SessionMeta {
  userAgent?: string;
  ip?: string;
}

export interface CreatedSession {
  token: string;
  expiresAt: Date;
}

export interface SessionService {
  create(userId: number, meta?: SessionMeta): Promise<CreatedSession>;
  validate(token: string): Promise<AuthUser | null>;
  revoke(token: string): Promise<void>;
  revokeAllForUser(userId: number): Promise<void>;
  purgeExpired(): Promise<number>;
}

export interface SessionServiceDeps {
  db: Db;
  config: Config;
  /** Injectable clock; tests advance it to exercise expiry and the last-seen touch. */
  now?: () => Date;
}

const ID_BYTES = 16;
const SECRET_BYTES = 32;
// Touch `last_seen_at` only when the session is older than this (spec 04-auth).
const TOUCH_AFTER_MS = 5 * 60 * 1000;
const MAX_USER_AGENT = 512;
const MAX_IP = 64;

function hashSecret(secret: string): Buffer {
  return createHash('sha256').update(secret, 'utf8').digest();
}

// Constant-time comparison; returns false immediately on a length mismatch (which cannot
// happen here: both sides are SHA-256 of the secret).
function secretsMatch(actual: Buffer, expected: Buffer): boolean {
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// Splits `<id>.<secret>`. Both parts are base64url, which never contains `.`, so a token
// has exactly two parts. Anything else is malformed.
function parseToken(token: string): { id: string; secret: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) {
    return null;
  }
  const id = parts[0];
  const secret = parts[1];
  if (id === undefined || id === '' || secret === undefined || secret === '') {
    return null;
  }
  return { id, secret };
}

function truncate(value: string | undefined, max: number): string | null {
  return value === undefined ? null : value.slice(0, max);
}

export function createSessionService(deps: SessionServiceDeps): SessionService {
  const { db, config } = deps;
  const now = deps.now ?? (() => new Date());
  const absoluteTtlMs = config.session.absoluteTtlHours * 60 * 60 * 1000;
  const idleTtlMs = config.session.idleTtlHours * 60 * 60 * 1000;

  return {
    async create(userId: number, meta: SessionMeta = {}): Promise<CreatedSession> {
      const id = randomBytes(ID_BYTES).toString('base64url');
      const secret = randomBytes(SECRET_BYTES).toString('base64url');
      const createdAt = now();
      const expiresAt = new Date(createdAt.getTime() + absoluteTtlMs);

      await insertSession(db, {
        id,
        secretHash: hashSecret(secret), // only the hash is stored; the secret never touches the DB
        userId,
        createdAt,
        lastSeenAt: createdAt,
        expiresAt,
        userAgent: truncate(meta.userAgent, MAX_USER_AGENT),
        ip: truncate(meta.ip, MAX_IP),
      });

      return { token: `${id}.${secret}`, expiresAt };
    },

    async validate(token: string): Promise<AuthUser | null> {
      const parsed = parseToken(token);
      if (parsed === null) {
        return null;
      }
      const current = now();

      const row = await findSessionWithUser(db, parsed.id);
      if (row === undefined) {
        return null;
      }

      // Absolute or idle expiry: delete the row and treat the token as invalid.
      const expired =
        row.expiresAt.getTime() <= current.getTime() ||
        row.lastSeenAt.getTime() <= current.getTime() - idleTtlMs;
      if (expired) {
        await deleteSessionById(db, row.id);
        return null;
      }

      const expected = hashSecret(parsed.secret);
      if (!secretsMatch(row.secretHash, expected)) {
        return null;
      }

      if (row.status !== 'active') {
        await deleteSessionsByUser(db, row.userId);
        return null;
      }

      if (current.getTime() - row.lastSeenAt.getTime() > TOUCH_AFTER_MS) {
        await touchSession(db, row.id, current);
      }

      const access = await loadUserAccess(db, row.userId);
      return {
        id: row.userId,
        email: row.email,
        name: row.name,
        avatarKey: row.avatarKey,
        location: toLocationDto(row),
        roles: access.roles,
        permissions: access.permissions,
      };
    },

    async revoke(token: string): Promise<void> {
      const parsed = parseToken(token);
      if (parsed === null) {
        return;
      }
      await deleteSessionById(db, parsed.id);
    },

    async revokeAllForUser(userId: number): Promise<void> {
      await deleteSessionsByUser(db, userId);
    },

    async purgeExpired(): Promise<number> {
      const current = now();
      const idleCutoff = new Date(current.getTime() - idleTtlMs);
      return deleteExpiredSessions(db, current, idleCutoff);
    },
  };
}
