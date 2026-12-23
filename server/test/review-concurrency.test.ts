import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ErrorBody } from '@restaurants/core';
import { buildApp } from '../src/app';
import { makeTestConfig } from './helpers/config';
import { createTestDb, truncateData } from './helpers/db';
import { registerUser, type RegisteredUser } from './helpers/auth';
import { createStubLocationDirectory } from './helpers/location';
import { insertRestaurant } from './helpers/restaurant';
import { getAggregate, postReview } from './helpers/review';

const { db, pool } = createTestDb();

afterAll(async () => {
  await pool.end();
});

const openApps: FastifyInstance[] = [];
let dir: string;

function makeApp(): FastifyInstance {
  const app = buildApp(makeTestConfig({ UPLOAD_DIR: dir }), {
    db,
    locations: createStubLocationDirectory(),
  });
  openApps.push(app);
  return app;
}

beforeEach(async () => {
  await truncateData(db);
  dir = await mkdtemp(join(tmpdir(), 'reviews-concurrency-'));
});

afterEach(async () => {
  await Promise.all(openApps.splice(0).map((app) => app.close()));
  await rm(dir, { recursive: true, force: true });
});

describe('review concurrency', () => {
  // The pg pool holds 10 connections, so exactly 10 in-flight transactions fit.
  it('records 10 concurrent reviews from different reviewers exactly', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const id = await insertRestaurant(db, { ownerId: owner.user.id });

    // Register everyone before the concurrent phase so only the posts compete.
    const plans = Array.from({ length: 10 }, (_, index) => ({
      rating: (index % 5) + 1,
      index,
    }));
    const reviewers: RegisteredUser[] = [];
    for (let i = 0; i < plans.length; i++) {
      reviewers.push(await registerUser(app, { role: 'REVIEWER' }));
    }

    const responses = await Promise.all(
      plans.map((plan, index) => {
        const reviewer = reviewers[index];
        if (reviewer === undefined) {
          throw new Error('missing reviewer');
        }
        return postReview(app, reviewer.cookie, id, {
          rating: plan.rating,
          comment: `review ${plan.index}`,
        });
      }),
    );

    for (const response of responses) {
      expect(response.statusCode).toBe(201);
    }

    const expectedSum = plans.reduce((sum, plan) => sum + plan.rating, 0);
    const aggregate = await getAggregate(db, id);
    expect(aggregate.reviewCount).toBe(10);
    expect(aggregate.ratingSum).toBe(expectedSum);
    expect(aggregate.avgRating).toBe(Math.round((expectedSum / 10) * 100) / 100);
  });

  it('allows exactly one of five concurrent submissions from the same reviewer', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const reviewer = await registerUser(app, { role: 'REVIEWER' });
    const id = await insertRestaurant(db, { ownerId: owner.user.id });

    const responses = await Promise.all(
      Array.from({ length: 5 }, (_, index) =>
        postReview(app, reviewer.cookie, id, { rating: 5, comment: `attempt ${index}` }),
      ),
    );

    const created = responses.filter((response: any) => response.statusCode === 201);
    const conflicts = responses.filter((response: any) => response.statusCode === 409);
    expect(created.length).toBe(1);
    expect(conflicts.length).toBe(4);
    for (const conflict of conflicts) {
      expect(conflict.json<ErrorBody>().error.code).toBe('ALREADY_REVIEWED');
    }

    const aggregate = await getAggregate(db, id);
    expect(aggregate.reviewCount).toBe(1);
    expect(aggregate.ratingSum).toBe(5);
    expect(aggregate.avgRating).toBe(5);
  });
});
