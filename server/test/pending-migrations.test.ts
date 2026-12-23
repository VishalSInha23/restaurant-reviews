import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyBaseLogger } from 'fastify';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  checkPendingMigrations,
  countPendingMigrations,
  PendingMigrationsError,
} from '../src/db/pending-migrations';
import { createTestDb } from './helpers/db';

const { db, pool } = createTestDb();
const dir = mkdtempSync(join(tmpdir(), 'server-journal-'));

afterAll(async () => {
  await pool.end();
  rmSync(dir, { recursive: true, force: true });
});

// A journal with `extra` migrations newer than anything the test database has applied.
function journalWithPending(extra: number): string {
  const entries = Array.from({ length: extra }, (_, i) => ({ when: 9_000_000_000_000 + i }));
  const path = join(dir, `journal-${extra}.json`);
  writeFileSync(path, JSON.stringify({ entries }));
  return path;
}

function stubLog(): { warn: ReturnType<typeof vi.fn>; log: FastifyBaseLogger } {
  const warn = vi.fn();
  return { warn, log: { warn } as unknown as FastifyBaseLogger };
}

describe('pending migrations', () => {
  it('finds none in a fully migrated database', async () => {
    expect(await countPendingMigrations(db)).toBe(0);
  });

  it('counts journal migrations newer than the latest applied one', async () => {
    expect(await countPendingMigrations(db, journalWithPending(2))).toBe(2);
  });

  it('is silent when nothing is pending', async () => {
    const { warn, log } = stubLog();
    await checkPendingMigrations(db, true, log);
    expect(warn).not.toHaveBeenCalled();
  });

  it('exits production startup (throws) with the prod migrate command', async () => {
    const { warn, log } = stubLog();
    const check = checkPendingMigrations(db, true, log, journalWithPending(3));
    await expect(check).rejects.toThrow(PendingMigrationsError);
    await expect(check).rejects.toThrow(
      'database has 3 pending migrations: run npm run db:migrate:prod',
    );
    expect(warn).not.toHaveBeenCalled();
  });

  it('only warns in development with the dev migrate command', async () => {
    const { warn, log } = stubLog();
    await checkPendingMigrations(db, false, log, journalWithPending(1));
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ pending: 1 }),
      'database has 1 pending migrations: run npm run db:migrate',
    );
  });
});
