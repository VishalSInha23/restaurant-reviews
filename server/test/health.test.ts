import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { createDb, type Db } from '../src/db/client';
import { createHealthService } from '../src/modules/health/service';
import { makeTestConfig } from './helpers/config';
import { createTestDb } from './helpers/db';

const { db, pool } = createTestDb();

afterAll(async () => {
  await pool.end();
});

const openApps: FastifyInstance[] = [];

afterEach(async () => {
  await Promise.all(openApps.splice(0).map(async (app) => app.close()));
});

describe('GET /api/health', () => {
  it('reports the database as up with no-store when it is reachable', async () => {
    const app = buildApp(makeTestConfig(), { db });
    openApps.push(app);

    const response = await app.inject({ method: 'GET', url: '/api/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok', db: 'up' });
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('reports 503 down without leaking error details when the database is unreachable', async () => {
    const unreachable = createDb('postgres://user:pass@127.0.0.1:1/none');
    const app = buildApp(makeTestConfig(), { db: unreachable.db });
    openApps.push(app);

    try {
      const response = await app.inject({ method: 'GET', url: '/api/health' });

      expect(response.statusCode).toBe(503);
      expect(response.json()).toEqual({ status: 'error', db: 'down' });
      expect(response.body).not.toMatch(/ECONNREFUSED|password|127\.0\.0\.1|stack/i);
    } finally {
      await unreachable.pool.end();
    }
  });
});

describe('checkDatabase', () => {
  it('resolves false quickly when the query never settles', async () => {
    const hanging = { execute: () => new Promise<never>(() => {}) } as unknown as Db;

    const start = Date.now();
    await expect(createHealthService({ db: hanging }).checkDatabase(50)).resolves.toBe(false);
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it('resolves false when the query rejects', async () => {
    const rejecting = {
      execute: () => Promise.reject(new Error('connection refused')),
    } as unknown as Db;

    await expect(createHealthService({ db: rejecting }).checkDatabase(1000)).resolves.toBe(false);
  });

  it('resolves true when the query succeeds', async () => {
    const healthy = { execute: () => Promise.resolve([]) } as unknown as Db;

    await expect(createHealthService({ db: healthy }).checkDatabase(1000)).resolves.toBe(true);
  });
});
