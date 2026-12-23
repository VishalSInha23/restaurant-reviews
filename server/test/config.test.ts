import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigError, parseConfig } from '../src/config';
import { SERVER_ROOT } from '../src/paths';
import { makeKey, makeTestConfig } from './helpers/config';

const validEnv: Record<string, string> = {
  NODE_ENV: 'test',
  APP_ORIGIN: 'http://localhost:9000',
  DATABASE_URL: 'postgres://restaurant_reviews:test@localhost:5432/restaurant_reviews_test',
  KEYSTORE_KEYS: JSON.stringify({ k1: makeKey(32) }),
  KEYSTORE_ACTIVE_KEY_ID: 'k1',
};

function configError(env: Record<string, string | undefined>): string {
  try {
    parseConfig(env);
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return (error as ConfigError).message;
  }
  throw new Error('expected parseConfig to throw');
}

describe('parseConfig', () => {
  it('applies defaults', () => {
    const config = makeTestConfig();
    expect(config.nodeEnv).toBe('test');
    expect(config.port).toBe(9001);
    expect(config.host).toBe('0.0.0.0');
    expect(config.trustProxy).toBe(false);
    expect(config.appDistDir).toBeNull();
    expect(config.session.cookieName).toBe('sid');
    expect(config.session.cookieSecure).toBe(false);
    expect(config.session.absoluteTtlHours).toBe(168);
    expect(config.session.idleTtlHours).toBe(24);
    expect(config.log.enabled).toBe(true);
    expect(config.log.level).toBe('info');
    expect(config.log.target).toBe('stdout');
    expect(config.storage.driver).toBe('local');
    expect(config.storage.s3).toBeNull();
    expect(Object.isFrozen(config)).toBe(true);
    expect(Object.isFrozen(config.storage)).toBe(true);
  });

  it('parses string booleans', () => {
    const config = makeTestConfig({
      TRUST_PROXY: 'true',
      SESSION_COOKIE_SECURE: 'true',
      LOG_ENABLED: 'false',
    });
    expect(config.trustProxy).toBe(true);
    expect(config.session.cookieSecure).toBe(true);
    expect(config.log.enabled).toBe(false);
  });

  it('rejects a missing APP_ORIGIN', () => {
    const env = { ...validEnv };
    delete env.APP_ORIGIN;
    expect(configError(env)).toContain('APP_ORIGIN');
  });

  it('normalizes APP_ORIGIN by dropping the path and trailing slash', () => {
    const config = makeTestConfig({ APP_ORIGIN: 'http://localhost:9000/' });
    expect(config.appOrigin).toBe('http://localhost:9000');
  });

  it('rejects an APP_ORIGIN that is not http(s)', () => {
    const message = configError({ ...validEnv, APP_ORIGIN: 'ftp://x' });
    expect(message).toContain('APP_ORIGIN: must be an http(s) origin');
  });

  it('accepts only size shorthand for LOG_MAX_FILE_SIZE', () => {
    expect(makeTestConfig({ LOG_MAX_FILE_SIZE: '512K' }).log.maxFileSize).toBe('512K');
    expect(configError({ ...validEnv, LOG_MAX_FILE_SIZE: '50mb' })).toContain(
      'LOG_MAX_FILE_SIZE: must look like 50m, 512k or 1g',
    );
    expect(configError({ ...validEnv, LOG_MAX_FILE_SIZE: 'abc' })).toContain(
      'LOG_MAX_FILE_SIZE: must look like 50m, 512k or 1g',
    );
  });

  it('rejects a keystore key that is not 32 bytes', () => {
    const message = configError({
      ...validEnv,
      KEYSTORE_KEYS: JSON.stringify({ k1: makeKey(16) }),
    });
    expect(message).toContain('KEYSTORE_KEYS');
  });

  it('rejects an active key that is not in the keystore', () => {
    const message = configError({ ...validEnv, KEYSTORE_ACTIVE_KEY_ID: 'nope' });
    expect(message).toContain('KEYSTORE_ACTIVE_KEY_ID');
  });

  it('requires the S3 variables when STORAGE_DRIVER=s3', () => {
    const message = configError({ ...validEnv, STORAGE_DRIVER: 's3' });
    expect(message).toContain('S3_BUCKET');
    expect(message).toContain('S3_REGION');
    expect(message).toContain('S3_PUBLIC_BASE_URL');
  });

  it('builds the S3 config and strips a trailing slash from the public URL', () => {
    const config = makeTestConfig({
      STORAGE_DRIVER: 's3',
      S3_BUCKET: 'bucket',
      S3_REGION: 'us-east-1',
      S3_PUBLIC_BASE_URL: 'https://cdn.example.com/',
    });
    expect(config.storage.s3).toEqual({
      bucket: 'bucket',
      region: 'us-east-1',
      endpoint: null,
      keyPrefix: 'images/',
      publicBaseUrl: 'https://cdn.example.com',
    });
  });

  it('resolves relative paths under the server folder', () => {
    const config = makeTestConfig({ UPLOAD_DIR: './uploads', LOG_DIR: './logs' });
    expect(config.storage.uploadDir).toBe(resolve(SERVER_ROOT, 'uploads'));
    expect(config.log.dir).toBe(resolve(SERVER_ROOT, 'logs'));
  });

  it('requires SESSION_COOKIE_SECURE=true when NODE_ENV=production', () => {
    const message = configError({ ...validEnv, NODE_ENV: 'production' });
    expect(message).toContain('SESSION_COOKIE_SECURE');
    const config = makeTestConfig({ NODE_ENV: 'production', SESSION_COOKIE_SECURE: 'true' });
    expect(config.nodeEnv).toBe('production');
  });

  it('requires SESSION_COOKIE_SECURE=true for a __Host- cookie name', () => {
    const message = configError({ ...validEnv, SESSION_COOKIE_NAME: '__Host-sid' });
    expect(message).toContain('SESSION_COOKIE_SECURE');
    const config = makeTestConfig({
      SESSION_COOKIE_NAME: '__Host-sid',
      SESSION_COOKIE_SECURE: 'true',
    });
    expect(config.session.cookieName).toBe('__Host-sid');
  });

  it('requires index.html under APP_DIST_DIR in production', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'config-dist-'));
    const production = { ...validEnv, NODE_ENV: 'production', SESSION_COOKIE_SECURE: 'true' };
    try {
      const message = configError({ ...production, APP_DIST_DIR: dir });
      expect(message).toContain('index.html not found');

      await writeFile(join(dir, 'index.html'), '<!doctype html>');
      const config = makeTestConfig({ APP_DIST_DIR: dir });
      expect(config.appDistDir).toBe(dir);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('serves the API only when the build is missing outside production', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'config-dist-'));
    try {
      const config = makeTestConfig({ NODE_ENV: 'development', APP_DIST_DIR: dir });
      expect(config.appDistDir).toBeNull();
      expect(config.appDistMissing).toBe(dir);

      await writeFile(join(dir, 'index.html'), '<!doctype html>');
      const built = makeTestConfig({ NODE_ENV: 'development', APP_DIST_DIR: dir });
      expect(built.appDistDir).toBe(dir);
      expect(built.appDistMissing).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
