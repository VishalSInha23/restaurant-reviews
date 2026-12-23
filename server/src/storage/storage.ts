import type { FastifyBaseLogger } from 'fastify';
import { S3Client } from '@aws-sdk/client-s3';
import type { Config } from '../config';
import { timedDebug } from '../request-context';
import { LocalStorage } from './local-storage';
import { S3Storage } from './s3-storage';

// Where processed image variants live. Names are always `<folder>/<key>-<variant>.webp`
// (`folder` is `restaurant` or `user`); the key is a server-generated UUID, so
// implementations reject anything else (path traversal).
export interface Storage {
  put(name: string, data: Buffer, contentType: string): Promise<void>;
  delete(name: string): Promise<void>;
  publicUrl(name: string): string;
  readonly publicOrigin: string | null;
}

export interface CreateStorageDeps {
  // Injected in tests; the S3 driver otherwise builds a real client (AWS default credentials).
  s3Client?: S3Client;
  // When given, put/delete are timed and logged at debug.
  log?: FastifyBaseLogger;
}

// Wraps a storage so put/delete log `{ name, bytes?, durationMs }` at debug.
export function withStorageLogging(storage: Storage, log: FastifyBaseLogger): Storage {
  return {
    put: (name, data, contentType) =>
      timedDebug(log, 'storage put', { name, bytes: data.length }, () =>
        storage.put(name, data, contentType),
      ),
    delete: (name) => timedDebug(log, 'storage delete', { name }, () => storage.delete(name)),
    publicUrl: (name) => storage.publicUrl(name),
    publicOrigin: storage.publicOrigin,
  };
}

// Picks the driver configured by `STORAGE_DRIVER`.
export function createStorage(config: Config, deps: CreateStorageDeps = {}): Storage {
  const storage = createDriver(config, deps);
  return deps.log === undefined ? storage : withStorageLogging(storage, deps.log);
}

function createDriver(config: Config, deps: CreateStorageDeps): Storage {
  if (config.storage.driver === 's3') {
    const s3 = config.storage.s3;
    if (s3 === null) {
      // Config validation guarantees this; the guard keeps the types honest.
      throw new Error('STORAGE_DRIVER=s3 requires an S3 bucket, region and public base URL');
    }
    const client =
      deps.s3Client ??
      new S3Client({
        region: s3.region,
        ...(s3.endpoint !== null ? { endpoint: s3.endpoint, forcePathStyle: true } : {}),
      });
    return new S3Storage({
      client,
      bucket: s3.bucket,
      keyPrefix: s3.keyPrefix,
      publicBaseUrl: s3.publicBaseUrl,
    });
  }

  return new LocalStorage(config.storage.uploadDir);
}
