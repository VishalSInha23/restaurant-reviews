import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ErrorBody, Paginated, RestaurantDetailDto, ReviewDto } from '@restaurants/core';
import { buildApp } from '../src/app';
import { review } from '../src/db/schema';
import { ORIGIN, registerUser } from './helpers/auth';
import { makeTestConfig } from './helpers/config';
import { createTestDb, truncateData } from './helpers/db';
import { createStubLocationDirectory } from './helpers/location';
import { insertRestaurant } from './helpers/restaurant';
import {
  backdateReview,
  deleteReview,
  getAggregate,
  patchReview,
  postReview,
} from './helpers/review';

const { db, pool } = createTestDb();

afterAll(async () => {
  await pool.end();
});

const openApps: FastifyInstance[] = [];
let dir: string;

function makeApp(overrides: Record<string, string> = {}): FastifyInstance {
  const app = buildApp(makeTestConfig({ UPLOAD_DIR: dir, ...overrides }), {
    db,
    locations: createStubLocationDirectory(),
  });
  openApps.push(app);
  return app;
}

beforeEach(async () => {
  await truncateData(db);
  dir = await mkdtemp(join(tmpdir(), 'review-edit-'));
});

afterEach(async () => {
  await Promise.all(openApps.splice(0).map((app) => app.close()));
  await rm(dir, { recursive: true, force: true });
});

function errorBody(response: LightMyRequestResponse): ErrorBody {
  return response.json<ErrorBody>();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Registers a reviewer, posts one review and returns both the session and the review id.
async function seedReview(
  app: FastifyInstance,
  restaurantId: number,
  body: { rating: number; comment: string } = { rating: 4, comment: 'First' },
): Promise<{ cookie: string; reviewId: number; createdAt: string }> {
  const reviewer = await registerUser(app, { role: 'REVIEWER' });
  const response = await postReview(app, reviewer.cookie, restaurantId, body);
  expect(response.statusCode).toBe(201);
  const review = response.json<ReviewDto>();
  return { cookie: reviewer.cookie, reviewId: review.id, createdAt: review.createdAt };
}

describe('PATCH /api/restaurants/:id/reviews/:reviewId', () => {
  it('changes rating, comment, updated_at and the aggregate within the window', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const restaurantId = await insertRestaurant(db, { ownerId: owner.user.id });
    const seeded = await seedReview(app, restaurantId, { rating: 4, comment: 'First' });

    await sleep(5);
    const response = await patchReview(app, seeded.cookie, restaurantId, seeded.reviewId, {
      rating: 5,
      comment: 'Second',
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<ReviewDto>();
    expect(body.rating).toBe(5);
    expect(body.comment).toBe('Second');
    expect(new Date(body.updatedAt).getTime()).toBeGreaterThan(new Date(body.createdAt).getTime());
    // The author may still edit: the deadline is createdAt + 15 minutes.
    expect(body.editableUntil).not.toBeNull();
    expect(new Date(body.editableUntil ?? '').getTime() - new Date(body.createdAt).getTime()).toBe(
      15 * 60_000,
    );

    const aggregate = await getAggregate(db, restaurantId);
    expect(aggregate).toMatchObject({ ratingSum: 5, reviewCount: 1, avgRating: 5 });

    const rows = await db.select().from(review).where(eq(review.id, seeded.reviewId));
    expect(rows[0]?.updatedBy).toBeDefined();
    expect(rows[0]?.rating).toBe(5);
    expect(rows[0]?.comment).toBe('Second');
  });

  it('leaves the aggregate untouched on a comment-only edit', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const restaurantId = await insertRestaurant(db, { ownerId: owner.user.id });
    const seeded = await seedReview(app, restaurantId, { rating: 5, comment: 'First' });
    const before = await getAggregate(db, restaurantId);

    const response = await patchReview(app, seeded.cookie, restaurantId, seeded.reviewId, {
      comment: 'Only the text changed',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json<ReviewDto>().comment).toBe('Only the text changed');
    expect(await getAggregate(db, restaurantId)).toMatchObject({
      ratingSum: before.ratingSum,
      reviewCount: before.reviewCount,
      avgRating: before.avgRating,
    });
  });

  it('rejects an edit after the window with 403 and changes nothing', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const restaurantId = await insertRestaurant(db, { ownerId: owner.user.id });
    const seeded = await seedReview(app, restaurantId, { rating: 4, comment: 'First' });
    const before = await getAggregate(db, restaurantId);
    await backdateReview(db, seeded.reviewId, 16);

    const response = await patchReview(app, seeded.cookie, restaurantId, seeded.reviewId, {
      rating: 1,
      comment: 'Too late',
    });

    expect(response.statusCode).toBe(403);
    expect(errorBody(response).error.code).toBe('REVIEW_EDIT_WINDOW_CLOSED');

    const rows = await db.select().from(review).where(eq(review.id, seeded.reviewId));
    expect(rows[0]?.rating).toBe(4);
    expect(rows[0]?.comment).toBe('First');
    expect(await getAggregate(db, restaurantId)).toMatchObject({
      ratingSum: before.ratingSum,
      reviewCount: before.reviewCount,
      avgRating: before.avgRating,
    });
  });

  it("returns 404 for another reviewer's review and for missing or malformed ids", async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const restaurantId = await insertRestaurant(db, { ownerId: owner.user.id });
    const seeded = await seedReview(app, restaurantId);

    const stranger = await registerUser(app, { role: 'REVIEWER' });
    const foreign = await patchReview(app, stranger.cookie, restaurantId, seeded.reviewId, {
      rating: 1,
    });
    expect(foreign.statusCode).toBe(404);
    expect(errorBody(foreign).error.code).toBe('NOT_FOUND');

    const missing = await patchReview(app, seeded.cookie, restaurantId, 999999, { rating: 1 });
    expect(missing.statusCode).toBe(404);

    for (const malformed of ['abc', '0', '-1', '1.5']) {
      const response = await patchReview(app, seeded.cookie, restaurantId, malformed, {
        rating: 1,
      });
      expect(response.statusCode, malformed).toBe(404);
    }
  });

  it('denies an owner without the permission with 403 FORBIDDEN', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const restaurantId = await insertRestaurant(db, { ownerId: owner.user.id });
    const seeded = await seedReview(app, restaurantId);

    const response = await patchReview(app, owner.cookie, restaurantId, seeded.reviewId, {
      rating: 1,
    });

    expect(response.statusCode).toBe(403);
    expect(errorBody(response).error.code).toBe('FORBIDDEN');
  });

  it('rejects an empty body and invalid fields with 400', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const restaurantId = await insertRestaurant(db, { ownerId: owner.user.id });
    const seeded = await seedReview(app, restaurantId);

    const empty = await patchReview(app, seeded.cookie, restaurantId, seeded.reviewId, {});
    expect(empty.statusCode).toBe(400);
    expect(errorBody(empty).error.message).toBe('Invalid input');

    const badRating = await patchReview(app, seeded.cookie, restaurantId, seeded.reviewId, {
      rating: 9,
    });
    expect(badRating.statusCode).toBe(400);
    expect(errorBody(badRating).error.fields?.rating).toBeTruthy();
  });

  it('rejects editing when the window is disabled with 0 minutes', async () => {
    const app = makeApp({ REVIEW_EDIT_WINDOW_MINUTES: '0' });
    const owner = await registerUser(app, { role: 'OWNER' });
    const restaurantId = await insertRestaurant(db, { ownerId: owner.user.id });
    const seeded = await seedReview(app, restaurantId);

    const response = await patchReview(app, seeded.cookie, restaurantId, seeded.reviewId, {
      rating: 1,
    });

    expect(response.statusCode).toBe(403);
    expect(errorBody(response).error.code).toBe('REVIEW_EDIT_WINDOW_CLOSED');

    const detail = await app.inject({
      method: 'GET',
      url: `/api/restaurants/${restaurantId}`,
      headers: { cookie: seeded.cookie },
    });
    expect(detail.json<RestaurantDetailDto>().viewer.myReview?.editableUntil).toBeNull();
  });
});

describe('DELETE /api/restaurants/:id/reviews/:reviewId', () => {
  it('removes the review and drops the aggregate within the window', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const restaurantId = await insertRestaurant(db, { ownerId: owner.user.id });
    const first = await seedReview(app, restaurantId, { rating: 5, comment: 'First' });
    const second = await seedReview(app, restaurantId, { rating: 3, comment: 'Second' });

    const response = await deleteReview(app, first.cookie, restaurantId, first.reviewId);

    expect(response.statusCode).toBe(204);
    const aggregate = await getAggregate(db, restaurantId);
    expect(aggregate).toMatchObject({ ratingSum: 3, reviewCount: 1, avgRating: 3 });
    expect((await db.select().from(review).where(eq(review.id, first.reviewId))).length).toBe(0);
    expect(second.reviewId).toBeGreaterThan(0);
  });

  it('resets the aggregate to zero when the only review is deleted', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const restaurantId = await insertRestaurant(db, { ownerId: owner.user.id });
    const seeded = await seedReview(app, restaurantId);

    const response = await deleteReview(app, seeded.cookie, restaurantId, seeded.reviewId);

    expect(response.statusCode).toBe(204);
    expect(await getAggregate(db, restaurantId)).toMatchObject({
      ratingSum: 0,
      reviewCount: 0,
      avgRating: null,
    });
  });

  it('lets the reviewer post again after deleting their review', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const restaurantId = await insertRestaurant(db, { ownerId: owner.user.id });
    const seeded = await seedReview(app, restaurantId);

    expect((await deleteReview(app, seeded.cookie, restaurantId, seeded.reviewId)).statusCode).toBe(
      204,
    );

    const again = await postReview(app, seeded.cookie, restaurantId, {
      rating: 2,
      comment: 'Changed my mind',
    });
    expect(again.statusCode).toBe(201);
    expect(await getAggregate(db, restaurantId)).toMatchObject({
      ratingSum: 2,
      reviewCount: 1,
      avgRating: 2,
    });
  });

  it("returns 404 for another reviewer's review and 403 after the window", async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const restaurantId = await insertRestaurant(db, { ownerId: owner.user.id });
    const seeded = await seedReview(app, restaurantId);

    const stranger = await registerUser(app, { role: 'REVIEWER' });
    const foreign = await deleteReview(app, stranger.cookie, restaurantId, seeded.reviewId);
    expect(foreign.statusCode).toBe(404);

    await backdateReview(db, seeded.reviewId, 16);
    const late = await deleteReview(app, seeded.cookie, restaurantId, seeded.reviewId);
    expect(late.statusCode).toBe(403);
    expect(errorBody(late).error.code).toBe('REVIEW_EDIT_WINDOW_CLOSED');
    expect((await db.select().from(review).where(eq(review.id, seeded.reviewId))).length).toBe(1);
  });
});

describe('viewer review in reads', () => {
  it('returns the author own review in the detail and editability only for the author', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const restaurantId = await insertRestaurant(db, { ownerId: owner.user.id });
    const seeded = await seedReview(app, restaurantId, { rating: 4, comment: 'Mine' });

    const mine = await app.inject({
      method: 'GET',
      url: `/api/restaurants/${restaurantId}`,
      headers: { cookie: seeded.cookie },
    });
    const mineViewer = mine.json<RestaurantDetailDto>().viewer;
    expect(mineViewer.hasReviewed).toBe(true);
    expect(mineViewer.canReview).toBe(false);
    expect(mineViewer.myReview).toMatchObject({ id: seeded.reviewId, rating: 4, comment: 'Mine' });
    expect(mineViewer.myReview?.editableUntil).not.toBeNull();

    const stranger = await registerUser(app, { role: 'REVIEWER' });
    const theirs = await app.inject({
      method: 'GET',
      url: `/api/restaurants/${restaurantId}`,
      headers: { cookie: stranger.cookie },
    });
    expect(theirs.json<RestaurantDetailDto>().viewer.myReview).toBeNull();
  });

  it('sets editableUntil on the list only for the viewer own review', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const restaurantId = await insertRestaurant(db, { ownerId: owner.user.id });
    const seeded = await seedReview(app, restaurantId, { rating: 4, comment: 'Mine' });
    const other = await registerUser(app, { role: 'REVIEWER' });
    await postReview(app, other.cookie, restaurantId, { rating: 5, comment: 'Theirs' });

    const response = await app.inject({
      method: 'GET',
      url: `/api/restaurants/${restaurantId}/reviews`,
      headers: { cookie: seeded.cookie },
    });

    expect(response.statusCode).toBe(200);
    const items = response.json<Paginated<ReviewDto>>().items;
    const own = items.find((item) => item.id === seeded.reviewId);
    const foreign = items.find((item) => item.comment === 'Theirs');
    expect(own?.editableUntil).not.toBeNull();
    expect(foreign?.editableUntil).toBeNull();
  });
});

describe('review edit concurrency', () => {
  it('keeps the aggregate exact when one reviewer edits while others post', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const restaurantId = await insertRestaurant(db, { ownerId: owner.user.id });
    const editor = await seedReview(app, restaurantId, { rating: 1, comment: 'Mine' });

    // Register the others before the concurrent phase so only the writes compete.
    const others = [];
    for (let i = 0; i < 5; i++) {
      others.push(await registerUser(app, { role: 'REVIEWER' }));
    }
    const ratings = [2, 3, 4, 5, 1];

    const [editResponse, ...postResponses] = await Promise.all([
      patchReview(app, editor.cookie, restaurantId, editor.reviewId, {
        rating: 5,
        comment: 'Improved',
      }),
      ...others.map((user, index) =>
        postReview(app, user.cookie, restaurantId, {
          rating: ratings[index] ?? 1,
          comment: `post ${index}`,
        }),
      ),
    ]);

    expect(editResponse.statusCode).toBe(200);
    for (const response of postResponses) {
      expect(response.statusCode).toBe(201);
    }

    // 5 (edited) + 2 + 3 + 4 + 5 + 1 = 20 over 6 reviews.
    const aggregate = await getAggregate(db, restaurantId);
    expect(aggregate.reviewCount).toBe(6);
    expect(aggregate.ratingSum).toBe(20);
    expect(aggregate.avgRating).toBe(3.33);
  });
});

describe('review edit CSRF', () => {
  it('rejects PATCH and DELETE without an Origin with 403 CSRF_REJECTED', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const restaurantId = await insertRestaurant(db, { ownerId: owner.user.id });
    const seeded = await seedReview(app, restaurantId);

    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/restaurants/${restaurantId}/reviews/${seeded.reviewId}`,
      payload: { rating: 1 },
      headers: { cookie: seeded.cookie },
    });
    expect(patch.statusCode).toBe(403);
    expect(errorBody(patch).error.code).toBe('CSRF_REJECTED');

    const remove = await app.inject({
      method: 'DELETE',
      url: `/api/restaurants/${restaurantId}/reviews/${seeded.reviewId}`,
      headers: { cookie: seeded.cookie },
    });
    expect(remove.statusCode).toBe(403);
    expect(errorBody(remove).error.code).toBe('CSRF_REJECTED');

    // An authenticated request with the right origin but no cookie is 401.
    const anonymous = await app.inject({
      method: 'PATCH',
      url: `/api/restaurants/${restaurantId}/reviews/${seeded.reviewId}`,
      payload: { rating: 1 },
      headers: { origin: ORIGIN },
    });
    expect(anonymous.statusCode).toBe(401);
  });
});
