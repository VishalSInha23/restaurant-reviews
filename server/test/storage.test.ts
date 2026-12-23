import type { FastifyBaseLogger } from 'fastify';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DeleteObjectCommand, PutObjectCommand, type S3Client } from '@aws-sdk/client-s3';
import { LocalStorage } from '../src/storage/local-storage';
import { S3Storage } from '../src/storage/s3-storage';
import { createStorage, withStorageLogging, type Storage } from '../src/storage/storage';
import { makeTestConfig } from './helpers/config';

describe('LocalStorage', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'local-storage-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('writes the bytes, exposes a public URL and deletes', async () => {
    const storage = new LocalStorage(dir);
    const data = Buffer.from('image-bytes');
    const name = 'restaurant/abc-large.webp';

    await storage.put(name, data, 'image/webp');
    expect(await readFile(join(dir, 'restaurant', 'abc-large.webp'))).toEqual(data);
    expect(storage.publicUrl(name)).toBe('/uploads/restaurant/abc-large.webp');

    await storage.delete(name);
    await expect(readFile(join(dir, 'restaurant', 'abc-large.webp'))).rejects.toThrow();
  });

  it('treats deleting a missing object as success', async () => {
    const storage = new LocalStorage(dir);
    await expect(storage.delete('restaurant/missing.webp')).resolves.toBeUndefined();
    await expect(storage.delete('restaurant/missing.webp')).resolves.toBeUndefined();
  });

  it('rejects names that do not match the safe pattern', async () => {
    const storage = new LocalStorage(dir);
    for (const name of [
      '../x.webp',
      'x.webp',
      'restaurant/x.jpg',
      'UPPER.webp',
      'restaurant/a/b.webp',
      'restaurant/../x.webp',
    ]) {
      await expect(storage.put(name, Buffer.from('x'), 'image/webp')).rejects.toThrow();
      await expect(storage.delete(name)).rejects.toThrow();
      expect(() => storage.publicUrl(name)).toThrow();
    }
  });
});

describe('S3Storage', () => {
  const base = {
    bucket: 'my-bucket',
    keyPrefix: 'images/',
    publicBaseUrl: 'https://cdn.example.com',
  };

  function makeStorage(send: ReturnType<typeof vi.fn>): S3Storage {
    return new S3Storage({ client: { send } as unknown as S3Client, ...base });
  }

  it('puts with the prefixed key, content type and immutable cache control', async () => {
    const send = vi.fn().mockResolvedValue({});
    const body = Buffer.from('bytes');

    await makeStorage(send).put('restaurant/abc-large.webp', body, 'image/webp');

    expect(send).toHaveBeenCalledTimes(1);
    const command = send.mock.calls[0]?.[0];
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect((command as PutObjectCommand).input).toMatchObject({
      Bucket: 'my-bucket',
      Key: 'images/restaurant/abc-large.webp',
      Body: body,
      ContentType: 'image/webp',
      CacheControl: 'public, max-age=31536000, immutable',
    });
  });

  it('deletes the prefixed key', async () => {
    const send = vi.fn().mockResolvedValue({});

    await makeStorage(send).delete('user/abc-thumb.webp');

    const command = send.mock.calls[0]?.[0];
    expect(command).toBeInstanceOf(DeleteObjectCommand);
    expect((command as DeleteObjectCommand).input).toEqual({
      Bucket: 'my-bucket',
      Key: 'images/user/abc-thumb.webp',
    });
  });

  it('joins the public base URL, prefix and name', () => {
    expect(makeStorage(vi.fn()).publicUrl('restaurant/abc-large.webp')).toBe(
      'https://cdn.example.com/images/restaurant/abc-large.webp',
    );
  });
});

describe('createStorage', () => {
  it('returns LocalStorage for the local driver', () => {
    expect(createStorage(makeTestConfig())).toBeInstanceOf(LocalStorage);
  });

  it('returns S3Storage for the s3 driver', () => {
    const config = makeTestConfig({
      STORAGE_DRIVER: 's3',
      S3_BUCKET: 'bucket',
      S3_REGION: 'us-east-1',
      S3_PUBLIC_BASE_URL: 'https://cdn.example.com',
    });
    const storage = createStorage(config, { s3Client: { send: vi.fn() } as unknown as S3Client });
    expect(storage).toBeInstanceOf(S3Storage);
    expect(storage.publicUrl('restaurant/abc-large.webp')).toBe(
      'https://cdn.example.com/images/restaurant/abc-large.webp',
    );
  });
});

describe('withStorageLogging', () => {
  function stubLog(): { debug: ReturnType<typeof vi.fn>; log: FastifyBaseLogger } {
    const debug = vi.fn();
    const log = { debug, isLevelEnabled: () => true } as unknown as FastifyBaseLogger;
    return { debug, log };
  }

  const inner: Storage = {
    put: vi.fn(async () => undefined),
    delete: vi.fn(async () => undefined),
    publicUrl: (name) => `/uploads/${name}`,
    publicOrigin: null,
  };

  it('logs put and delete with timing and delegates to the storage', async () => {
    const { debug, log } = stubLog();
    const storage = withStorageLogging(inner, log);
    await storage.put('user/a-thumb.webp', Buffer.alloc(7), 'image/webp');
    await storage.delete('user/a-thumb.webp');
    expect(inner.put).toHaveBeenCalledOnce();
    expect(inner.delete).toHaveBeenCalledOnce();
    expect(debug).toHaveBeenNthCalledWith(
      1,
      { name: 'user/a-thumb.webp', bytes: 7, durationMs: expect.any(Number) },
      'storage put',
    );
    expect(debug).toHaveBeenNthCalledWith(
      2,
      { name: 'user/a-thumb.webp', durationMs: expect.any(Number) },
      'storage delete',
    );
    expect(storage.publicUrl('x')).toBe('/uploads/x');
  });
});
