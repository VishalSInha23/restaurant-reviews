import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { afterEach, describe, expect, it } from 'vitest';
import { type ErrorBody } from '@restaurants/core';
import { buildApp } from '../src/app';
import { notFound } from '../src/lib/errors';
import { makeTestConfig } from './helpers/config';

const APP_ORIGIN = 'http://localhost:9000';
const REQUEST_ID_PATTERN = /^[0-9A-F]{8}$/;

// Throwaway routes are registered under /api so the real prefix, CSRF hook and error
// handler all apply.
const testRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post(
    '/__test/echo',
    { schema: { body: z.object({ name: z.string() }) } },
    async (request) => ({ name: request.body.name }),
  );

  app.post(
    '/__test/nested',
    { schema: { body: z.object({ a: z.object({ b: z.string() }) }) } },
    async (request) => ({ a: request.body.a.b }),
  );

  app.get(
    '/__test/items/:id',
    { schema: { params: z.object({ id: z.uuid() }) } },
    async (request) => ({ id: request.params.id }),
  );

  app.get('/__test/not-found', async () => {
    throw notFound('missing');
  });

  app.get('/__test/boom', async () => {
    throw new Error('boom');
  });

  app.get(
    '/__test/extra',
    { schema: { response: { 200: z.object({ status: z.literal('ok') }) } } },
    async () => ({ status: 'ok', extra: 'leak' }) as unknown as { status: 'ok' },
  );
};

const openApps: FastifyInstance[] = [];

async function makeApp(config = makeTestConfig()): Promise<FastifyInstance> {
  const app = buildApp(config);
  await app.register(testRoutes, { prefix: '/api' });
  await app.ready();
  openApps.push(app);
  return app;
}

afterEach(async () => {
  await Promise.all(openApps.splice(0).map(async (app) => app.close()));
});

describe('app', () => {
  it('serves GET /api/health with request id and no-store', async () => {
    const app = await makeApp();
    const response = await app.inject({ method: 'GET', url: '/api/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok', db: 'up' });
    expect(response.headers['x-request-id']).toMatch(REQUEST_ID_PATTERN);
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('generates UUID request ids when REQUEST_ID_FORMAT=uuid', async () => {
    const app = await makeApp(makeTestConfig({ REQUEST_ID_FORMAT: 'uuid' }));
    const response = await app.inject({ method: 'GET', url: '/api/health' });
    expect(response.headers['x-request-id']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
  });

  it('echoes a valid incoming x-request-id', async () => {
    const app = await makeApp();
    const response = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { 'x-request-id': 'trace-1.abc' },
    });
    expect(response.headers['x-request-id']).toBe('trace-1.abc');
  });

  it('returns 404 NOT_FOUND for an unknown /api route', async () => {
    const app = await makeApp();
    const response = await app.inject({ method: 'GET', url: '/api/nope' });
    expect(response.statusCode).toBe(404);
    expect(response.json<ErrorBody>().error.code).toBe('NOT_FOUND');
  });

  it('rejects state-changing requests without an allowed Origin', async () => {
    const app = await makeApp();

    const missing = await app.inject({
      method: 'POST',
      url: '/api/__test/echo',
      payload: { name: 'x' },
    });
    expect(missing.statusCode).toBe(403);
    expect(missing.json<ErrorBody>().error.code).toBe('CSRF_REJECTED');

    const wrong = await app.inject({
      method: 'POST',
      url: '/api/__test/echo',
      payload: { name: 'x' },
      headers: { origin: 'http://evil.example' },
    });
    expect(wrong.statusCode).toBe(403);
    expect(wrong.json<ErrorBody>().error.code).toBe('CSRF_REJECTED');

    const allowed = await app.inject({
      method: 'POST',
      url: '/api/__test/echo',
      payload: { name: 'x' },
      headers: { origin: APP_ORIGIN },
    });
    expect(allowed.statusCode).toBe(200);
    expect(allowed.json()).toEqual({ name: 'x' });
  });

  it('accepts the normalized origin when APP_ORIGIN was configured with a trailing slash', async () => {
    const app = await makeApp(makeTestConfig({ APP_ORIGIN: `${APP_ORIGIN}/` }));
    const response = await app.inject({
      method: 'POST',
      url: '/api/__test/echo',
      payload: { name: 'x' },
      headers: { origin: APP_ORIGIN },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ name: 'x' });
  });

  it('reports nested body validation errors with field paths', async () => {
    const app = await makeApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/__test/nested',
      payload: { a: { b: 5 } },
      headers: { origin: APP_ORIGIN },
    });
    expect(response.statusCode).toBe(400);
    const body = response.json<ErrorBody>();
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.fields?.['a.b']).toBeTruthy();
  });

  it('maps malformed JSON to a validation error', async () => {
    const app = await makeApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/__test/echo',
      payload: '{"name":',
      headers: { 'content-type': 'application/json', origin: APP_ORIGIN },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json<ErrorBody>().error.code).toBe('VALIDATION_ERROR');
  });

  it('maps an unsupported content type to a validation error', async () => {
    const app = await makeApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/__test/echo',
      payload: 'hello',
      headers: { 'content-type': 'text/plain', origin: APP_ORIGIN },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json<ErrorBody>().error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects a JSON body over the 100 KB limit with 413 PAYLOAD_TOO_LARGE', async () => {
    const app = await makeApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/__test/echo',
      payload: { name: 'x'.repeat(101 * 1024) },
      headers: { origin: APP_ORIGIN },
    });
    expect(response.statusCode).toBe(413);
    expect(response.json<ErrorBody>().error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('returns 404 for a malformed id param', async () => {
    const app = await makeApp();
    const response = await app.inject({ method: 'GET', url: '/api/__test/items/not-a-uuid' });
    expect(response.statusCode).toBe(404);
    expect(response.json<ErrorBody>().error.code).toBe('NOT_FOUND');
  });

  it('renders an AppError thrown by a route', async () => {
    const app = await makeApp();
    const response = await app.inject({ method: 'GET', url: '/api/__test/not-found' });
    expect(response.statusCode).toBe(404);
    expect(response.json<ErrorBody>().error.code).toBe('NOT_FOUND');
  });

  it('hides unexpected errors behind a 500 with the request id', async () => {
    const app = await makeApp();
    const response = await app.inject({ method: 'GET', url: '/api/__test/boom' });
    expect(response.statusCode).toBe(500);
    const body = response.json<ErrorBody>();
    expect(body.error.code).toBe('INTERNAL_ERROR');
    expect(body.error.message).not.toContain('boom');
    expect(body.error.requestId).toBe(response.headers['x-request-id']);
  });

  it('strips response fields not in the schema', async () => {
    const app = await makeApp();
    const response = await app.inject({ method: 'GET', url: '/api/__test/extra' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
  });

  it('sets helmet headers', async () => {
    const app = await makeApp();
    const response = await app.inject({ method: 'GET', url: '/api/health' });
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  it('allows the S3 origin in the CSP img-src directive', async () => {
    const app = await makeApp(
      makeTestConfig({
        STORAGE_DRIVER: 's3',
        S3_BUCKET: 'bucket',
        S3_REGION: 'us-east-1',
        S3_PUBLIC_BASE_URL: 'https://cdn.example.com/',
      }),
    );
    const response = await app.inject({ method: 'GET', url: '/api/health' });
    const csp = String(response.headers['content-security-policy']);
    expect(csp).toContain('img-src');
    expect(csp).toContain('https://cdn.example.com');
  });
});
