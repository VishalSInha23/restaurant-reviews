import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { resolveFromServerRoot } from './paths';

export type NodeEnv = 'development' | 'production' | 'test';
export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
export type LogTarget = 'stdout' | 'file';
export type RequestIdFormat = 'hex' | 'uuid';
export type StorageDriver = 'local' | 's3';

export interface S3Config {
  bucket: string;
  region: string;
  endpoint: string | null;
  keyPrefix: string;
  publicBaseUrl: string;
}

export interface Config {
  nodeEnv: NodeEnv;
  port: number;
  host: string;
  appOrigin: string;
  appDistDir: string | null;
  // Set when APP_DIST_DIR names a folder without a build (development only): the API runs alone.
  appDistMissing: string | null;
  trustProxy: boolean;
  databaseUrl: string;
  databaseUrlTest: string | null;
  keystore: {
    keys: Record<string, Buffer>;
    activeKeyId: string;
  };
  session: {
    cookieName: string;
    cookieSecure: boolean;
    absoluteTtlHours: number;
    idleTtlHours: number;
  };
  log: {
    enabled: boolean;
    level: LogLevel;
    target: LogTarget;
    dir: string;
    maxFileSize: string;
    retentionFiles: number;
    requestIdFormat: RequestIdFormat;
  };
  storage: {
    driver: StorageDriver;
    uploadDir: string;
    s3: S3Config | null;
  };
  reviews: {
    // Minutes after posting during which the author may edit or delete their review.
    // Zero disables editing entirely.
    editWindowMinutes: number;
  };
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

// Empty or missing values are treated as absent, so `FOO=` behaves like an unset variable.
const optionalUrl = z.preprocess(
  (value) => (value === '' || value === undefined ? undefined : value),
  z.url().optional(),
);

const optionalString = z.preprocess(
  (value) => (value === '' || value === undefined ? undefined : value),
  z.string().optional(),
);

const rawConfigSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(9001),
  HOST: z.string().min(1).default('0.0.0.0'),
  APP_ORIGIN: z.url().refine((value) => {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  }, 'must be an http(s) origin'),
  APP_DIST_DIR: z.string().default(''),
  TRUST_PROXY: z.stringbool().default(false),

  DATABASE_URL: z.url(),
  DATABASE_URL_TEST: optionalString,

  KEYSTORE_KEYS: z.string(),
  KEYSTORE_ACTIVE_KEY_ID: z.string().min(1),

  SESSION_COOKIE_NAME: z.string().min(1).default('sid'),
  SESSION_COOKIE_SECURE: z.stringbool().default(false),
  SESSION_ABSOLUTE_TTL_HOURS: z.coerce.number().int().positive().default(168),
  SESSION_IDLE_TTL_HOURS: z.coerce.number().int().positive().default(24),

  LOG_ENABLED: z.stringbool().default(true),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  LOG_TARGET: z.enum(['stdout', 'file']).default('stdout'),
  LOG_DIR: z.string().default('./logs'),
  LOG_MAX_FILE_SIZE: z
    .string()
    .regex(/^\d+[kmg]?$/i, 'must look like 50m, 512k or 1g')
    .default('50m'),
  LOG_RETENTION_FILES: z.coerce.number().int().nonnegative().default(14),
  REQUEST_ID_FORMAT: z.enum(['hex', 'uuid']).default('hex'),

  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  UPLOAD_DIR: z.string().default('./uploads'),
  S3_BUCKET: z.string().default(''),
  S3_REGION: z.string().default(''),
  S3_ENDPOINT: optionalUrl,
  S3_KEY_PREFIX: z.string().default('images/'),
  S3_PUBLIC_BASE_URL: optionalUrl,

  // Minutes after posting during which the author may edit or delete their review.
  REVIEW_EDIT_WINDOW_MINUTES: z.coerce.number().int().min(0).default(15),
});

type RawConfig = z.infer<typeof rawConfigSchema>;

function formatIssue(issue: { path: PropertyKey[]; message: string }): string {
  const name = issue.path.length > 0 ? issue.path.map(String).join('.') : '(config)';
  return `${name}: ${issue.message}`;
}

// Decodes the `keyId -> base64` keystore map, recording every problem it finds. Returns
// null only when the raw value cannot be interpreted as a JSON object at all.
function decodeKeystoreKeys(
  raw: string | undefined,
  problems: string[],
): Record<string, Buffer> | null {
  if (typeof raw !== 'string') {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    problems.push('KEYSTORE_KEYS: must be a JSON object mapping keyId to base64');
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    problems.push('KEYSTORE_KEYS: must be a JSON object mapping keyId to base64');
    return null;
  }
  const entries = Object.entries(parsed as Record<string, unknown>);
  if (entries.length === 0) {
    problems.push('KEYSTORE_KEYS: must contain at least one key');
    return {};
  }
  const keys: Record<string, Buffer> = {};
  for (const [keyId, value] of entries) {
    if (typeof value !== 'string') {
      problems.push(`KEYSTORE_KEYS: key "${keyId}" must be a base64 string`);
      continue;
    }
    const bytes = Buffer.from(value, 'base64');
    if (bytes.length !== 32) {
      problems.push(`KEYSTORE_KEYS: key "${keyId}" must decode to exactly 32 bytes`);
      continue;
    }
    keys[keyId] = bytes;
  }
  return keys;
}

function addS3Problems(env: Record<string, string | undefined>, problems: string[]): void {
  if (env.STORAGE_DRIVER !== 's3') {
    return;
  }
  if (!env.S3_BUCKET) {
    problems.push('S3_BUCKET: required when STORAGE_DRIVER=s3');
  }
  if (!env.S3_REGION) {
    problems.push('S3_REGION: required when STORAGE_DRIVER=s3');
  }
  if (!env.S3_PUBLIC_BASE_URL) {
    problems.push('S3_PUBLIC_BASE_URL: required when STORAGE_DRIVER=s3');
  }
}

function stripTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

function buildConfig(data: RawConfig, keys: Record<string, Buffer>): Config {
  const configuredDist = data.APP_DIST_DIR.trim();
  const resolvedDist = configuredDist === '' ? null : resolveFromServerRoot(configuredDist);
  // Production rejects a missing build in parseConfig, so a missing one here is development.
  const distMissing = resolvedDist !== null && !existsSync(join(resolvedDist, 'index.html'));
  const config: Config = {
    nodeEnv: data.NODE_ENV,
    port: data.PORT,
    host: data.HOST,
    appOrigin: new URL(data.APP_ORIGIN).origin,
    appDistDir: distMissing ? null : resolvedDist,
    appDistMissing: distMissing ? resolvedDist : null,
    trustProxy: data.TRUST_PROXY,
    databaseUrl: data.DATABASE_URL,
    databaseUrlTest: data.DATABASE_URL_TEST ?? null,
    keystore: {
      keys,
      activeKeyId: data.KEYSTORE_ACTIVE_KEY_ID,
    },
    session: {
      cookieName: data.SESSION_COOKIE_NAME,
      cookieSecure: data.SESSION_COOKIE_SECURE,
      absoluteTtlHours: data.SESSION_ABSOLUTE_TTL_HOURS,
      idleTtlHours: data.SESSION_IDLE_TTL_HOURS,
    },
    log: {
      enabled: data.LOG_ENABLED,
      level: data.LOG_LEVEL,
      target: data.LOG_TARGET,
      dir: resolveFromServerRoot(data.LOG_DIR),
      maxFileSize: data.LOG_MAX_FILE_SIZE,
      retentionFiles: data.LOG_RETENTION_FILES,
      requestIdFormat: data.REQUEST_ID_FORMAT,
    },
    storage: {
      driver: data.STORAGE_DRIVER,
      uploadDir: resolveFromServerRoot(data.UPLOAD_DIR),
      s3:
        data.STORAGE_DRIVER === 's3'
          ? {
              bucket: data.S3_BUCKET,
              region: data.S3_REGION,
              endpoint: data.S3_ENDPOINT ?? null,
              keyPrefix: data.S3_KEY_PREFIX,
              publicBaseUrl: stripTrailingSlash(data.S3_PUBLIC_BASE_URL ?? ''),
            }
          : null,
    },
    reviews: {
      editWindowMinutes: data.REVIEW_EDIT_WINDOW_MINUTES,
    },
  };
  return deepFreeze(config);
}

function deepFreeze<T extends object>(value: T): Readonly<T> {
  for (const nested of Object.values(value)) {
    if (nested !== null && typeof nested === 'object' && !Buffer.isBuffer(nested)) {
      deepFreeze(nested as object);
    }
  }
  return Object.freeze(value);
}

// Pure: validates the given environment and returns a frozen, typed config. Throws a
// ConfigError whose message lists every problem as `NAME: reason`.
export function parseConfig(env: Record<string, string | undefined>): Config {
  const result = rawConfigSchema.safeParse(env);
  const problems: string[] = [];
  if (!result.success) {
    for (const issue of result.error.issues) {
      problems.push(formatIssue(issue));
    }
  }

  const keys = decodeKeystoreKeys(env.KEYSTORE_KEYS, problems);
  if (
    keys !== null &&
    typeof env.KEYSTORE_ACTIVE_KEY_ID === 'string' &&
    env.KEYSTORE_ACTIVE_KEY_ID !== '' &&
    !(env.KEYSTORE_ACTIVE_KEY_ID in keys)
  ) {
    problems.push(
      `KEYSTORE_ACTIVE_KEY_ID: "${env.KEYSTORE_ACTIVE_KEY_ID}" is not present in KEYSTORE_KEYS`,
    );
  }
  addS3Problems(env, problems);

  // Production guards. These depend only on values that parsed successfully, so a missing
  // required variable is reported on its own rather than cascading into misleading advice.
  const parsed = result.success ? result.data : undefined;
  if (parsed !== undefined) {
    if (parsed.NODE_ENV === 'production' && !parsed.SESSION_COOKIE_SECURE) {
      problems.push('SESSION_COOKIE_SECURE: must be true when NODE_ENV=production');
    }
    if (parsed.SESSION_COOKIE_NAME.startsWith('__Host-') && !parsed.SESSION_COOKIE_SECURE) {
      problems.push(
        'SESSION_COOKIE_SECURE: must be true when SESSION_COOKIE_NAME starts with __Host-',
      );
    }
    const appDistDir = parsed.APP_DIST_DIR.trim();
    if (appDistDir !== '') {
      const resolved = resolveFromServerRoot(appDistDir);
      if (parsed.NODE_ENV === 'production' && !existsSync(join(resolved, 'index.html'))) {
        problems.push(`APP_DIST_DIR: index.html not found in ${resolved} (run npm run build)`);
      }
    }
  }

  if (!result.success || keys === null || problems.length > 0) {
    throw new ConfigError(problems.length > 0 ? problems.join('\n') : 'Invalid configuration');
  }

  return buildConfig(result.data, keys);
}

// Reads `server/.env` when present, then validates `process.env`. This is the only place
// that touches `process.env`.
export function loadConfig(): Config {
  const envPath = resolveFromServerRoot('.env');
  if (existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
  return parseConfig(process.env);
}
