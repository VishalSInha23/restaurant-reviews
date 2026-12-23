import type { FastifyInstance } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PERMISSIONS, type ErrorBody } from '@restaurants/core';
import { buildApp } from '../src/app';
import { requireAuth, requirePermission } from '../src/plugins/guards';
import { makeTestConfig } from './helpers/config';
import { createTestDb, truncateData } from './helpers/db';
import { registerUser } from './helpers/auth';

const { db, pool } = createTestDb();

afterAll(async () => {
  await pool.end();
});

beforeEach(async () => {
  await truncateData(db);
});

const openApps: FastifyInstance[] = [];

afterEach(async () => {
  await Promise.all(openApps.splice(0).map(async (app) => app.close()));
});

// Throwaway routes exercising both guards; registered under /api so cookies and the
// authenticate hook apply exactly as they do for real routes.
const guardRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/__test/authenticated', { preHandler: requireAuth }, async () => ({ scope: 'auth' }));

  app.get(
    '/__test/owner',
    { preHandler: requirePermission(PERMISSIONS.RESTAURANT_CREATE) },
    async () => ({ scope: 'owner' }),
  );
};

async function makeApp(): Promise<FastifyInstance> {
  const app = buildApp(makeTestConfig(), { db });
  await app.register(guardRoutes, { prefix: '/api' });
  openApps.push(app);
  return app;
}

describe('guards', () => {
  it('rejects anonymous callers with 401 UNAUTHENTICATED on both guards', async () => {
    const app = await makeApp();

    for (const url of ['/api/__test/authenticated', '/api/__test/owner']) {
      const response = await app.inject({ method: 'GET', url });
      expect(response.statusCode, url).toBe(401);
      expect(response.json<ErrorBody>().error.code, url).toBe('UNAUTHENTICATED');
    }
  });

  it('returns 403 FORBIDDEN for a reviewer on the owner route but allows requireAuth', async () => {
    const app = await makeApp();
    const reviewer = await registerUser(app, { role: 'REVIEWER' });

    const denied = await app.inject({
      method: 'GET',
      url: '/api/__test/owner',
      headers: { cookie: reviewer.cookie },
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.json<ErrorBody>().error.code).toBe('FORBIDDEN');

    const allowed = await app.inject({
      method: 'GET',
      url: '/api/__test/authenticated',
      headers: { cookie: reviewer.cookie },
    });
    expect(allowed.statusCode).toBe(200);
    expect(allowed.json()).toEqual({ scope: 'auth' });
  });

  it('allows an owner through requirePermission on the owner route', async () => {
    const app = await makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });

    const response = await app.inject({
      method: 'GET',
      url: '/api/__test/owner',
      headers: { cookie: owner.cookie },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ scope: 'owner' });
  });
});
