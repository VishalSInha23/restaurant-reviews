import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import { resolveFromServerRoot } from '../paths';
import type { Db } from './client';

const JOURNAL_PATH = 'drizzle/meta/_journal.json';

// Creation time (ms) of the newest migration recorded in drizzle's bookkeeping table, or null
// when no migration was ever applied (the table does not exist yet, or is empty).
export async function latestAppliedMigration(db: Db): Promise<number | null> {
  const table = await db.execute<{ exists: boolean }>(
    sql`select to_regclass('drizzle.__drizzle_migrations') is not null as exists`,
  );
  if (table.rows[0]?.exists !== true) {
    return null;
  }
  const result = await db.execute<{ latest: string | null }>(
    sql`select max(created_at) as latest from drizzle.__drizzle_migrations`,
  );
  const latest = result.rows[0]?.latest;
  return latest === null || latest === undefined ? null : Number(latest);
}

// Timestamps of the migrations in the journal that ship with the server.
function journalTimestamps(journalPath: string): number[] {
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { when: number }[] };
  return journal.entries.map((entry) => entry.when);
}

// How many migrations in the journal the database has not applied. Like drizzle's migrator,
// a migration is pending when it is newer than the latest applied one.
export async function countPendingMigrations(
  db: Db,
  journalPath: string = resolveFromServerRoot(JOURNAL_PATH),
): Promise<number> {
  const latest = await latestAppliedMigration(db);
  const timestamps = journalTimestamps(journalPath);
  return latest === null ? timestamps.length : timestamps.filter((when) => when > latest).length;
}

// Thrown in production when migrations are pending; its message is printed as is.
export class PendingMigrationsError extends Error {}

// Startup check. Production refuses to start (throws) because the code expects the new schema;
// elsewhere it only warns, so a developer can keep working and migrate when ready.
export async function checkPendingMigrations(
  db: Db,
  production: boolean,
  log: FastifyBaseLogger,
  journalPath?: string,
): Promise<void> {
  const pending = await countPendingMigrations(db, journalPath);
  if (pending === 0) {
    return;
  }
  const message = `database has ${pending} pending migrations`;
  if (production) {
    throw new PendingMigrationsError(`${message}: run npm run db:migrate:prod`);
  }
  log.warn({ event: 'db.migrations_pending', pending }, `${message}: run npm run db:migrate`);
}
