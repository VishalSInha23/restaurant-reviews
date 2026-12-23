import { existsSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { createDb, type Db, type DbClient } from '../../src/db/client';
import { resolveFromServerRoot } from '../../src/paths';

// The test database URL comes from `DATABASE_URL_TEST`. Vitest global setup loads `.env`
// in its own process, so workers re-read it here when the variable is not already set.
export function getTestDatabaseUrl(): string {
  if (process.env.DATABASE_URL_TEST) {
    return process.env.DATABASE_URL_TEST;
  }

  const envPath = resolveFromServerRoot('.env');
  if (existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }

  const loaded = process.env.DATABASE_URL_TEST;
  if (!loaded) {
    throw new Error(
      'DATABASE_URL_TEST is not set. Add it to server/.env, pointing at a separate restaurant_reviews_test database.',
    );
  }
  return loaded;
}

export function createTestDb(): DbClient {
  return createDb(getTestDatabaseUrl());
}

// Clears per-test data and restarts identity sequences. Reference data (role,
// permission, role_permission) is intentionally kept; `location` rows are per-test data
// (they are created on demand and shared), so they are cleared with the rest.
export async function truncateData(db: Db): Promise<void> {
  await db.execute(
    sql`TRUNCATE app_user, restaurant, review, session, user_role, location RESTART IDENTITY CASCADE`,
  );
}
