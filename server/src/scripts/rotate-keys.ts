import { pathToFileURL } from 'node:url';
import { loadConfig } from '../config';
import { createDb, type Db } from '../db/client';
import { createKeyStore, type KeyStore } from '../security/keystore';
import { replacePasswordHash, selectPasswordBatch } from '../modules/auth/repository';

export interface RotateKeysResult {
  scanned: number;
  rotated: number;
  skipped: number;
  failed: number;
}

// Minimal logging surface so this maintenance job stays free of Fastify types. The CLI
// passes a stderr-backed logger; tests can omit it.
export interface RotateKeysLogger {
  warn(obj: Record<string, unknown>, message: string): void;
}

export interface RotateKeysDeps {
  db: Db;
  keyStore: KeyStore;
  batchSize?: number;
  log?: RotateKeysLogger;
}

// Re-encrypts every password envelope not already using the active key. The Argon2 hash
// itself is unchanged, only its encryption key changes, so no password is needed. A row
// that cannot be parsed or decrypted counts as failed and does not stop the run.
export async function rotateKeys({
  db,
  keyStore,
  batchSize = 100,
  log,
}: RotateKeysDeps): Promise<RotateKeysResult> {
  let lastId = 0;
  let scanned = 0;
  let rotated = 0;
  let skipped = 0;
  let failed = 0;

  for (;;) {
    const batch = await selectPasswordBatch(db, lastId, batchSize);
    if (batch.length === 0) {
      break;
    }

    for (const row of batch) {
      lastId = row.id;
      scanned += 1;

      let keyId: string;
      try {
        keyId = keyStore.keyIdOf(row.passwordHash);
      } catch {
        // Malformed envelope: record the user id only, never envelope contents.
        failed += 1;
        log?.warn({ event: 'keys.rotate.failed', userId: row.id }, 'unreadable password envelope');
        continue;
      }
      if (keyId === keyStore.activeKeyId) {
        continue;
      }

      try {
        const plaintext = keyStore.decrypt(row.passwordHash, String(row.id));
        const next = keyStore.encrypt(plaintext, String(row.id));
        const changed = await replacePasswordHash(db, row.id, row.passwordHash, next);
        if (changed) {
          rotated += 1;
        } else {
          skipped += 1;
        }
      } catch {
        failed += 1;
        log?.warn(
          { event: 'keys.rotate.failed', userId: row.id },
          'failed to rotate password envelope',
        );
      }
    }
  }

  return { scanned, rotated, skipped, failed };
}

async function main(): Promise<void> {
  const config = loadConfig();
  const { db, pool } = createDb(config.databaseUrl);
  try {
    const keyStore = createKeyStore(config);
    const summary = await rotateKeys({
      db,
      keyStore,
      log: {
        warn(obj, message): void {
          process.stderr.write(`${JSON.stringify(obj)} ${message}\n`);
        },
      },
    });
    process.stdout.write(`${JSON.stringify({ event: 'keys.rotated', ...summary })}\n`);
    process.stdout.write(
      `Scanned ${summary.scanned} users: rotated ${summary.rotated}, skipped ${summary.skipped}, failed ${summary.failed}\n`,
    );
    if (summary.failed > 0) {
      process.exitCode = 1;
    }
  } finally {
    await pool.end();
  }
}

// Only run when executed as a script, so tests can import `rotateKeys` without side
// effects. Comparing the module URL to argv[1] handles spaces and special characters.
const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  });
}
