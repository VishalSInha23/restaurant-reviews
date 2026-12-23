import { randomBytes } from 'node:crypto';
import { parseConfig, type Config } from '../../src/config';
import { getTestDatabaseUrl } from './db';

// Valid baseline for tests. Later batches reuse this with overrides.
export function makeTestConfig(overrides: Record<string, string> = {}): Config {
  return parseConfig({
    NODE_ENV: 'test',
    APP_ORIGIN: 'http://localhost:9000',
    DATABASE_URL: getTestDatabaseUrl(),
    KEYSTORE_KEYS: JSON.stringify({ k1: randomBytes(32).toString('base64') }),
    KEYSTORE_ACTIVE_KEY_ID: 'k1',
    ...overrides,
  });
}

// A base64-encoded key of the given byte length, for negative keystore tests.
export function makeKey(bytes: number): string {
  return randomBytes(bytes).toString('base64');
}
