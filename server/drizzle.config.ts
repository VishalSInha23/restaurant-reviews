import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'drizzle-kit';

// This tooling file is the one allowed exception to "no process.env outside config.ts":
// drizzle-kit runs as a separate CLI and needs the raw connection string. `db:generate`
// never connects, so the placeholder is only a fallback for environments without `.env`.
// The CLI is invoked from the `server/` workspace, so `.env` resolves against it.
const envPath = resolve(process.cwd(), '.env');
if (existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
  dbCredentials: {
    url:
      process.env.DATABASE_URL ?? 'postgres://placeholder:placeholder@localhost:5432/placeholder',
  },
});
