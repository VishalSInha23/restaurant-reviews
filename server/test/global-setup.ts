import { existsSync } from 'node:fs';
import { resetDatabase } from '../src/db/reset';
import { resolveFromServerRoot } from '../src/paths';

function loadEnv(): void {
  const envPath = resolveFromServerRoot('.env');
  if (existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
}

// Vitest global setup: gives every run a clean, fully migrated test database. The whole
// public schema is dropped and recreated (along with the drizzle journal schema) so
// migrations are always re-applied from scratch.
export default async function setup(): Promise<void> {
  loadEnv();

  const testUrl = process.env.DATABASE_URL_TEST;
  if (!testUrl) {
    throw new Error(
      'DATABASE_URL_TEST is not set. Add it to server/.env, pointing at a separate restaurant_reviews_test database.',
    );
  }
  if (testUrl === process.env.DATABASE_URL) {
    throw new Error(
      'DATABASE_URL_TEST equals DATABASE_URL; refusing to wipe the application database.',
    );
  }

  await resetDatabase(testUrl);
}
