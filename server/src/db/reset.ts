import { pathToFileURL } from 'node:url';
import { Pool } from 'pg';
import { loadConfig } from '../config';
import { runMigrations } from './migrate';

// Drops both application schemas and re-applies every migration from scratch. Destructive:
// shared by `npm run db:reset` and the test global setup (which calls it on the test DB).
export async function resetDatabase(databaseUrl: string): Promise<void> {
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  try {
    await pool.query('DROP SCHEMA IF EXISTS drizzle CASCADE');
    await pool.query('DROP SCHEMA IF EXISTS public CASCADE');
    await pool.query('CREATE SCHEMA public');
  } finally {
    await pool.end();
  }

  await runMigrations(databaseUrl);
}

async function main(): Promise<void> {
  const config = loadConfig();
  if (config.nodeEnv === 'production') {
    throw new Error('Refusing to reset the database when NODE_ENV=production');
  }

  await resetDatabase(config.databaseUrl);
  // The full URL would print the password; show only the database name and host.
  const { host, pathname } = new URL(config.databaseUrl);
  const databaseName = pathname.replace(/^\//, '');
  process.stdout.write(
    `Reset database ${databaseName} on ${host}: dropped schemas "drizzle" and "public", recreated "public", applied migrations\n`,
  );
}

// Only run when executed as a script, so tests can import `resetDatabase` without side
// effects. Comparing the module URL to argv[1] handles spaces and special characters.
const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  });
}
