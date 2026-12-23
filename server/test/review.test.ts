import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  LIMITS,
  type ErrorBody,
  type Paginated,
  type RestaurantDetailDto,
  type RestaurantSummaryDto,
  type ReviewDto,
} from '@restaurants/core';
import { buildApp } from '../src/app';
import { review } from '../src/db/schema';
import { ORIGIN, registerUser } from './helpers/auth';
import { makeTestConfig } from './helpers/config';
import { createTestDb, truncateData } from './helpers/db';
import { createStubLocationDirectory } from './helpers/location';
import { insertRestaurant } from './helpers/restaurant';
import { DEFAULT_REVIEW, getAggregate, grantRole, postReview } from './helpers/review';

const { db, pool } = createTestDb();

afterAll(async () => {
  await pool.end();
});

const openApps: FastifyInstance[] = [];
let dir: string;

// Reviews never write images, so one temp dir per test is enough isolation.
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
  dir = await mkdtemp(join(tmpdir(), 'reviews-'));
});

afterEach(async () => {
  await Promise.all(openApps.splice(0).map((app) => app.close()));
  await rm(dir, { recursive: true, force: true });
});

function errorBody(response: LightMyRequestResponse): ErrorBody {
  return response.json<ErrorBody>();
}

// `created_at` defaults to the transaction timestamp; a small pause keeps distinct reviews
// reliably ordered for the newest-first assertion.
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Registers `count` distinct reviewers and posts one review each in order.
async function seedReviews(
  app: FastifyInstance,
  restaurantId: number,
  ratings: number[],
): Promise<void> {
  for (const rating of ratings) {
    const reviewer = await registerUser(app, { role: 'REVIEWER' });
    const response = await postReview(app, reviewer.cookie, restaurantId, {
      rating,
      comment: `Rated ${rating}`,
    });
    expect(response.statusCode).toBe(201);
  }
}

describe('POST /api/restaurants/:id/reviews', () => {
  it('creates a review and stores the author in the audit columns', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const reviewer = await registerUser(app, { role: 'REVIEWER' });
    const id = await insertRestaurant(db, { ownerId: owner.user.id });

    const response = await postReview(app, reviewer.cookie, id, {
      rating: 5,
      comment: '  Great food  ',
    });

    expect(response.statusCode).toBe(201);
    const body = response.json<ReviewDto>();
    expect(body.id).toBeGreaterThan(0);
    expect(body.rating).toBe(5);
    expect(body.comment).toBe('Great food'); // trimmed by the schema
    expect(body.createdAt).toBe(new Date(body.createdAt).toISOString());
    expect(body.author).toEqual({
      id: reviewer.user.id,
      name: reviewer.user.name,
      avatarThumbnailUrl: null,
    });

    const rows = await db.select().from(review).where(eq(review.id, body.id));
    expect(rows[0]?.userId).toBe(reviewer.user.id);
    expect(rows[0]?.createdBy).toBe(reviewer.user.id);
    expect(rows[0]?.updatedBy).toBe(reviewer.user.id);
  });

  it('folds ratings into the aggregate without touching restaurant.updated_at', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const id = await insertRestaurant(db, { ownerId: owner.user.id });
    const before = await getAggregate(db, id);

    await seedReviews(app, id, [5, 4, 4]);

    const after = await getAggregate(db, id);
    expect(after.ratingSum).toBe(13);
    expect(after.reviewCount).toBe(3);
    expect(after.avgRating).toBe(4.33);
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
  });

  it('shows the aggregate and reviewer state in the detail and list', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const reviewer = await registerUser(app, { role: 'REVIEWER' });
    const id = await insertRestaurant(db, { ownerId: owner.user.id });

    await postReview(app, reviewer.cookie, id, { rating: 4, comment: 'mine' });
    const second = await registerUser(app, { role: 'REVIEWER' });
    await postReview(app, second.cookie, id, { rating: 5, comment: 'theirs' });
    const third = await registerUser(app, { role: 'REVIEWER' });
    await postReview(app, third.cookie, id, { rating: 4, comment: 'theirs too' });

    const detail = await app.inject({
      method: 'GET',
      url: `/api/restaurants/${id}`,
      headers: { cookie: reviewer.cookie },
    });
    expect(detail.statusCode).toBe(200);
    const dto = detail.json<RestaurantDetailDto>();
    expect(dto.avgRating).toBe(4.33);
    expect(dto.reviewCount).toBe(3);
    expect(dto.viewer).toMatchObject({ isOwner: false, hasReviewed: true, canReview: false });
    expect(dto.viewer.myReview?.rating).toBe(4);

    const list = await app.inject({
      method: 'GET',
      url: '/api/restaurants',
      headers: { cookie: reviewer.cookie },
    });
    const item = list.json<Paginated<RestaurantSummaryDto>>().items.find((row) => row.id === id);
    expect(item?.avgRating).toBe(4.33);
    expect(item?.reviewCount).toBe(3);
  });

  it('rejects a duplicate with 409 and leaves the aggregate unchanged', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const reviewer = await registerUser(app, { role: 'REVIEWER' });
    const id = await insertRestaurant(db, { ownerId: owner.user.id });

    expect(
      (await postReview(app, reviewer.cookie, id, { rating: 5, comment: 'first' })).statusCode,
    ).toBe(201);
    const before = await getAggregate(db, id);

    const duplicate = await postReview(app, reviewer.cookie, id, { rating: 1, comment: 'again' });
    expect(duplicate.statusCode).toBe(409);
    expect(errorBody(duplicate).error.code).toBe('ALREADY_REVIEWED');

    expect(await getAggregate(db, id)).toEqual(before);
    expect((await db.select().from(review).where(eq(review.restaurantId, id))).length).toBe(1);
  });

  it('returns 404 for missing, malformed and deleted restaurants', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const reviewer = await registerUser(app, { role: 'REVIEWER' });

    const missing = await postReview(app, reviewer.cookie, 999999);
    expect(missing.statusCode).toBe(404);
    expect(errorBody(missing).error.code).toBe('NOT_FOUND');

    for (const malformed of ['abc', '0', '-1', '1.5']) {
      const response = await postReview(app, reviewer.cookie, malformed);
      expect(response.statusCode, malformed).toBe(404);
      expect(errorBody(response).error.code, malformed).toBe('NOT_FOUND');
    }

    // Deleted while the reviewer was viewing it.
    const id = await insertRestaurant(db, { ownerId: owner.user.id });
    const viewed = await app.inject({
      method: 'GET',
      url: `/api/restaurants/${id}`,
      headers: { cookie: reviewer.cookie },
    });
    expect(viewed.statusCode).toBe(200);

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/restaurants/${id}`,
      headers: { origin: ORIGIN, cookie: owner.cookie },
    });
    expect(deleted.statusCode).toBe(204);

    const afterDelete = await postReview(app, reviewer.cookie, id);
    expect(afterDelete.statusCode).toBe(404);
    expect(errorBody(afterDelete).error.code).toBe('NOT_FOUND');
  });

  it('denies an owner-only user with 403 FORBIDDEN', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const id = await insertRestaurant(db, { ownerId: owner.user.id });

    const response = await postReview(app, owner.cookie, id);

    expect(response.statusCode).toBe(403);
    expect(errorBody(response).error.code).toBe('FORBIDDEN');
  });

  it("blocks a both-roles user from reviewing their own restaurant but not another owner's", async () => {
    const app = makeApp();
    const both = await registerUser(app, { role: 'REVIEWER' });
    await grantRole(db, both.user.id, 'OWNER');
    const own = await insertRestaurant(db, { ownerId: both.user.id });
    const otherOwner = await registerUser(app, { role: 'OWNER' });
    const foreign = await insertRestaurant(db, { ownerId: otherOwner.user.id });

    const ownResponse = await postReview(app, both.cookie, own, { rating: 5, comment: 'mine' });
    expect(ownResponse.statusCode).toBe(403);
    expect(errorBody(ownResponse).error.code).toBe('CANNOT_REVIEW_OWN');
    expect(await getAggregate(db, own)).toMatchObject({
      ratingSum: 0,
      reviewCount: 0,
      avgRating: null,
    });

    const foreignResponse = await postReview(app, both.cookie, foreign, {
      rating: 5,
      comment: 'theirs',
    });
    expect(foreignResponse.statusCode).toBe(201);
  });

  it('rejects invalid ratings with 400 on fields.rating', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const reviewer = await registerUser(app, { role: 'REVIEWER' });
    const id = await insertRestaurant(db, { ownerId: owner.user.id });

    const cases: Array<[string, unknown]> = [
      ['zero', 0],
      ['too high', 6],
      ['not an integer', 4.5],
      ['string', '5'],
    ];
    for (const [label, rating] of cases) {
      const response = await postReview(app, reviewer.cookie, id, { rating, comment: 'ok' });
      expect(response.statusCode, label).toBe(400);
      expect(errorBody(response).error.fields?.rating, label).toBeTruthy();
    }

    const missing = await postReview(app, reviewer.cookie, id, { comment: 'ok' });
    expect(missing.statusCode).toBe(400);
    expect(errorBody(missing).error.fields?.rating).toBeTruthy();
  });

  it('rejects blank, missing and over-long comments', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const reviewer = await registerUser(app, { role: 'REVIEWER' });
    const id = await insertRestaurant(db, { ownerId: owner.user.id });

    const blank = await postReview(app, reviewer.cookie, id, { rating: 5, comment: '   ' });
    expect(blank.statusCode).toBe(400);
    expect(errorBody(blank).error.fields?.comment).toBeTruthy();

    const missing = await postReview(app, reviewer.cookie, id, { rating: 5 });
    expect(missing.statusCode).toBe(400);
    expect(errorBody(missing).error.fields?.comment).toBeTruthy();

    const tooLong = await postReview(app, reviewer.cookie, id, {
      rating: 5,
      comment: 'x'.repeat(LIMITS.commentMax + 1),
    });
    expect(tooLong.statusCode).toBe(400);
    expect(errorBody(tooLong).error.fields?.comment).toBeTruthy();
  });

  it('rejects a multipart body with 400', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const reviewer = await registerUser(app, { role: 'REVIEWER' });
    const id = await insertRestaurant(db, { ownerId: owner.user.id });

    const form = new FormData();
    form.append('rating', '5');
    form.append('comment', 'multipart');

    const response = await app.inject({
      method: 'POST',
      url: `/api/restaurants/${id}/reviews`,
      payload: form,
      headers: { origin: ORIGIN, cookie: reviewer.cookie },
    });

    expect(response.statusCode).toBe(400);
    expect(errorBody(response).error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects anonymous callers with 401 and a missing Origin with 403 CSRF_REJECTED', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const reviewer = await registerUser(app, { role: 'REVIEWER' });
    const id = await insertRestaurant(db, { ownerId: owner.user.id });

    const anonymousList = await app.inject({
      method: 'GET',
      url: `/api/restaurants/${id}/reviews`,
    });
    expect(anonymousList.statusCode).toBe(401);
    expect(errorBody(anonymousList).error.code).toBe('UNAUTHENTICATED');

    const anonymousCreate = await app.inject({
      method: 'POST',
      url: `/api/restaurants/${id}/reviews`,
      payload: DEFAULT_REVIEW,
      headers: { origin: ORIGIN },
    });
    expect(anonymousCreate.statusCode).toBe(401);
    expect(errorBody(anonymousCreate).error.code).toBe('UNAUTHENTICATED');

    const noOrigin = await app.inject({
      method: 'POST',
      url: `/api/restaurants/${id}/reviews`,
      payload: DEFAULT_REVIEW,
      headers: { cookie: reviewer.cookie },
    });
    expect(noOrigin.statusCode).toBe(403);
    expect(errorBody(noOrigin).error.code).toBe('CSRF_REJECTED');
  });
});

describe('GET /api/restaurants/:id/reviews', () => {
  it('lists newest first with author names and paginates with real totals', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const id = await insertRestaurant(db, { ownerId: owner.user.id });

    for (const name of ['First', 'Second', 'Third']) {
      const reviewer = await registerUser(app, {
        role: 'REVIEWER',
        name,
        email: `${name.toLowerCase()}@example.com`,
      });
      const response = await postReview(app, reviewer.cookie, id, { rating: 5, comment: name });
      expect(response.statusCode).toBe(201);
      await sleep(5);
    }

    const all = await app.inject({
      method: 'GET',
      url: `/api/restaurants/${id}/reviews`,
      headers: { cookie: owner.cookie },
    });
    expect(all.statusCode).toBe(200);
    const body = all.json<Paginated<ReviewDto>>();
    expect(body.items.map((item) => item.author.name)).toEqual(['Third', 'Second', 'First']);
    expect(body.total).toBe(3);

    const page1 = await app.inject({
      method: 'GET',
      url: `/api/restaurants/${id}/reviews?pageSize=2&page=1`,
      headers: { cookie: owner.cookie },
    });
    const first = page1.json<Paginated<ReviewDto>>();
    expect(first.items.map((item) => item.author.name)).toEqual(['Third', 'Second']);
    expect(first.page).toBe(1);
    expect(first.pageSize).toBe(2);
    expect(first.total).toBe(3);
    expect(first.totalPages).toBe(2);

    const page2 = await app.inject({
      method: 'GET',
      url: `/api/restaurants/${id}/reviews?pageSize=2&page=2`,
      headers: { cookie: owner.cookie },
    });
    expect(page2.json<Paginated<ReviewDto>>().items.map((item) => item.author.name)).toEqual([
      'First',
    ]);

    const past = await app.inject({
      method: 'GET',
      url: `/api/restaurants/${id}/reviews?pageSize=2&page=3`,
      headers: { cookie: owner.cookie },
    });
    const empty = past.json<Paginated<ReviewDto>>();
    expect(empty.items).toEqual([]);
    expect(empty.total).toBe(3);
    expect(empty.totalPages).toBe(2);
  });

  it('returns an empty page with total 0 when there are no reviews', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const id = await insertRestaurant(db, { ownerId: owner.user.id });

    const response = await app.inject({
      method: 'GET',
      url: `/api/restaurants/${id}/reviews`,
      headers: { cookie: owner.cookie },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<Paginated<ReviewDto>>();
    expect(body.items).toEqual([]);
    expect(body.total).toBe(0);
    expect(body.totalPages).toBe(0);
  });

  it('returns 404 for missing and malformed restaurant ids', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });

    for (const id of ['999999', 'abc', '0', '-1']) {
      const response = await app.inject({
        method: 'GET',
        url: `/api/restaurants/${id}/reviews`,
        headers: { cookie: owner.cookie },
      });
      expect(response.statusCode, id).toBe(404);
      expect(errorBody(response).error.code, id).toBe('NOT_FOUND');
    }
  });
});

describe('DELETE /api/restaurants/:id', () => {
  it('removes the reviews when the restaurant is deleted', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const reviewer = await registerUser(app, { role: 'REVIEWER' });
    const id = await insertRestaurant(db, { ownerId: owner.user.id });
    expect((await postReview(app, reviewer.cookie, id)).statusCode).toBe(201);

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/restaurants/${id}`,
      headers: { origin: ORIGIN, cookie: owner.cookie },
    });

    expect(deleted.statusCode).toBe(204);
    expect((await db.select().from(review).where(eq(review.restaurantId, id))).length).toBe(0);
  });
});
