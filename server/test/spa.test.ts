import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ErrorBody } from '@restaurants/core';
import { buildApp } from '../src/app';
import { makeTestConfig } from './helpers/config';
import { createTestDb } from './helpers/db';
import { ORIGIN } from './helpers/auth';

const { db, pool } = createTestDb();

afterAll(async () => {
  await pool.end();
});

const openApps: FastifyInstance[] = [];

afterEach(async () => {
  await Promise.all(openApps.splice(0).map(async (app) => app.close()));
});

function makeApp(env: Record<string, string> = {}): FastifyInstance {
  const app = buildApp(makeTestConfig(env), { db });
  openApps.push(app);
  return app;
}

describe('SPA serving', () => {
  let distDir: string;

  beforeEach(async () => {
    distDir = await mkdtemp(join(tmpdir(), 'spa-dist-'));
    await writeFile(join(distDir, 'index.html'), '<!doctype html><html><body>app</body></html>');
    await mkdir(join(distDir, 'assets'));
    await writeFile(join(distDir, 'assets', 'app-abc123.js'), 'console.log("app");\n');
  });

  afterEach(async () => {
    await rm(distDir, { recursive: true, force: true });
  });

  it('serves index.html for / and client routes without caching', async () => {
    const app = makeApp({ APP_DIST_DIR: distDir });

    for (const url of ['/', '/restaurants/5']) {
      const response = await app.inject({ method: 'GET', url });
      expect(response.statusCode).toBe(200);
      expect(String(response.headers['content-type'])).toContain('text/html');
      expect(response.headers['cache-control']).toBe('no-cache');
      expect(response.body).toContain('app');
    }
  });

  it('serves hashed assets immutably', async () => {
    const app = makeApp({ APP_DIST_DIR: distDir });

    const response = await app.inject({ method: 'GET', url: '/assets/app-abc123.js' });

    expect(response.statusCode).toBe(200);
    expect(String(response.headers['content-type'])).toContain('javascript');
    expect(String(response.headers['cache-control'])).toContain('immutable');
  });

  it('sends a missing asset to the 404 handler', async () => {
    const app = makeApp({ APP_DIST_DIR: distDir });
    const response = await app.inject({ method: 'GET', url: '/assets/missing.js' });
    expect(response.statusCode).toBe(404);
    expect(response.body).not.toContain('<!doctype html>');
  });

  it('keeps API and upload paths out of the SPA fallback', async () => {
    const app = makeApp({ APP_DIST_DIR: distDir });

    const api = await app.inject({ method: 'GET', url: '/api/nope' });
    expect(api.statusCode).toBe(404);
    expect(api.json<ErrorBody>().error.code).toBe('NOT_FOUND');
    expect(api.headers['cache-control']).toBe('no-store');

    const upload = await app.inject({ method: 'GET', url: '/uploads/missing.webp' });
    expect(upload.statusCode).toBe(404);
  });

  it('still serves the API and rejects unknown non-GET paths', async () => {
    const app = makeApp({ APP_DIST_DIR: distDir });

    const health = await app.inject({ method: 'GET', url: '/api/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toEqual({ status: 'ok', db: 'up' });

    const post = await app.inject({
      method: 'POST',
      url: '/anything',
      headers: { origin: ORIGIN },
    });
    expect(post.statusCode).toBe(404);
    expect(post.json<ErrorBody>().error.code).toBe('NOT_FOUND');
  });

  it('does not serve the SPA when APP_DIST_DIR is unset', async () => {
    const app = makeApp();
    const response = await app.inject({ method: 'GET', url: '/' });
    expect(response.statusCode).toBe(404);
    expect(response.json<ErrorBody>().error.code).toBe('NOT_FOUND');
  });

  it('keeps the helmet CSP on the HTML response', async () => {
    const app = makeApp({ APP_DIST_DIR: distDir });
    const response = await app.inject({ method: 'GET', url: '/' });
    expect(response.headers['content-security-policy']).toBeTruthy();
  });
});
