import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IMAGE, type ErrorBody } from '@restaurants/core';
import { buildApp } from '../src/app';
import { readMultipartForm } from '../src/lib/multipart';
import { makeTestConfig } from './helpers/config';

const ORIGIN = 'http://localhost:9000';

// A throwaway route under /api so the real prefix, CSRF hook and error handler all apply.
const uploadRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post('/__test/upload', async (request) => {
    const { fields, file } = await readMultipartForm(request);
    return { fields, size: file?.length ?? 0 };
  });
  app.post('/__test/gallery', async (request) => {
    const { files } = await readMultipartForm(request, { fileField: 'photos', maxFiles: 3 });
    return { sizes: files.map((f) => f.length) };
  });
};

function imageBlob(data: Buffer, type = 'image/jpeg'): Blob {
  return new Blob([new Uint8Array(data)], { type });
}

describe('uploads', () => {
  let dir: string;
  let app: FastifyInstance;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'uploads-'));
    app = buildApp(makeTestConfig({ STORAGE_DRIVER: 'local', UPLOAD_DIR: dir }));
    await app.register(uploadRoutes, { prefix: '/api' });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  });

  async function upload(form: FormData): Promise<LightMyRequestResponse> {
    return app.inject({
      method: 'POST',
      url: '/api/__test/upload',
      payload: form,
      headers: { origin: ORIGIN },
    });
  }

  it('reads text fields and the image file', async () => {
    const data = Buffer.from('fake-image-bytes');
    const form = new FormData();
    form.append('title', 'Pizza Place');
    form.append('city', 'Rome');
    form.append('image', imageBlob(data), 'photo.jpg');

    const response = await upload(form);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      fields: { title: 'Pizza Place', city: 'Rome' },
      size: data.length,
    });
  });

  it('rejects a file over IMAGE.maxBytes with 413 PAYLOAD_TOO_LARGE', async () => {
    const form = new FormData();
    form.append('image', imageBlob(Buffer.alloc(IMAGE.maxBytes + 1)), 'big.jpg');

    const response = await upload(form);

    expect(response.statusCode).toBe(413);
    expect(response.json<ErrorBody>().error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('rejects more than one file by default with a field error', async () => {
    const form = new FormData();
    form.append('image', imageBlob(Buffer.from('one')), 'one.jpg');
    form.append('image', imageBlob(Buffer.from('two')), 'two.jpg');

    const response = await upload(form);

    expect(response.statusCode).toBe(400);
    expect(response.json<ErrorBody>().error.fields?.image).toBe('At most 1 file');
  });

  async function gallery(count: number): Promise<LightMyRequestResponse> {
    const form = new FormData();
    for (let i = 0; i < count; i += 1) {
      form.append('photos', imageBlob(Buffer.alloc(i + 1)), `p${i}.jpg`);
    }
    return app.inject({
      method: 'POST',
      url: '/api/__test/gallery',
      payload: form,
      headers: { origin: ORIGIN },
    });
  }

  it('accepts several files up to maxFiles', async () => {
    const response = await gallery(2);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ sizes: [1, 2] });
  });

  it('rejects more files than maxFiles with a field error', async () => {
    const response = await gallery(4);

    expect(response.statusCode).toBe(400);
    expect(response.json<ErrorBody>().error.fields?.photos).toBe('At most 3 files');
  });

  it('rejects a file sent under an unexpected field name', async () => {
    const form = new FormData();
    form.append('avatar', imageBlob(Buffer.from('x')), 'avatar.jpg');

    const response = await upload(form);

    expect(response.statusCode).toBe(400);
    const body = response.json<ErrorBody>();
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.fields?.avatar).toBe('Unexpected file');
  });

  it('serves stored files with an immutable cache header', async () => {
    await app.storage.put('restaurant/abc-large.webp', Buffer.from('bytes'), 'image/webp');

    const response = await app.inject({ method: 'GET', url: '/uploads/restaurant/abc-large.webp' });

    expect(response.statusCode).toBe(200);
    expect(response.rawPayload).toEqual(Buffer.from('bytes'));
    expect(String(response.headers['cache-control'])).toContain('immutable');
  });

  it('returns 404 for missing and traversing paths', async () => {
    const missing = await app.inject({ method: 'GET', url: '/uploads/missing.webp' });
    expect(missing.statusCode).toBe(404);

    const traversal = await app.inject({ method: 'GET', url: '/uploads/../.env' });
    expect(traversal.statusCode).toBe(404);
  });
});
