import { pathToFileURL } from 'node:url';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { loadConfig } from '../config';
import { resolveFromServerRoot } from '../paths';

// Applies every pending migration in `server/drizzle`, then closes the pool. Shared by the
// CLI below and by the test global setup.
export async function runMigrations(databaseUrl: string): Promise<void> {
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  try {
    await migrate(drizzle(pool), {
      migrationsFolder: resolveFromServerRoot('drizzle'),
    });
  } finally {
    await pool.end();
  }
}

async function main(): Promise<void> {
  const config = loadConfig();
  await runMigrations(config.databaseUrl);
  process.stdout.write('Migrations applied\n');
}

// Only run when executed as a script, so tests can import `runMigrations` without side
// effects. Comparing the module URL to argv[1] handles spaces and special characters.
const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  });
}
