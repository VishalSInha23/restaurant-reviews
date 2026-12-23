import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  type AuthResponse,
  type ErrorBody,
  type MyReviewDto,
  type Paginated,
  type ReviewDto,
} from '@restaurants/core';
import { buildApp } from '../src/app';
import { appUser } from '../src/db/schema';
import { ORIGIN, registerUser, type RegisteredUser } from './helpers/auth';
import { makeTestConfig } from './helpers/config';
import { createTestDb, truncateData } from './helpers/db';
import { makeJpeg } from './helpers/images';
import { createStubLocationDirectory } from './helpers/location';
import { createRestaurantViaApi } from './helpers/restaurant';
import { DEFAULT_REVIEW, postReview } from './helpers/review';

const { db, pool } = createTestDb();

afterAll(async () => {
  await pool.end();
});

const openApps: FastifyInstance[] = [];
let dir: string;

// Every test gets its own app and upload dir so storage assertions are isolated.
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
  dir = await mkdtemp(join(tmpdir(), 'users-'));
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

async function userFiles(): Promise<string[]> {
  return readdir(join(dir, 'user')).catch(() => []);
}

// The multipart avatar upload. Passing `null` sends no file part at all (missing image).
async function avatarForm(image: Buffer | null | undefined = undefined): Promise<FormData> {
  const form = new FormData();
  if (image !== null) {
    const data = image ?? (await makeJpeg({ width: 400, height: 400 }));
    form.append('image', new Blob([data], { type: 'image/jpeg' }), 'avatar.jpg');
  }
  return form;
}

function patchProfile(app: FastifyInstance, cookie: string, payload: unknown) {
  return app.inject({
    method: 'PATCH',
    url: '/api/me',
    payload: payload as Record<string, unknown>,
    headers: { origin: ORIGIN, cookie },
  });
}

function uploadAvatar(app: FastifyInstance, cookie: string, form?: FormData) {
  return form === undefined
    ? app.inject({
        method: 'PUT',
        url: '/api/me/avatar',
        payload: undefined,
        headers: { origin: ORIGIN, cookie },
      })
    : app.inject({
        method: 'PUT',
        url: '/api/me/avatar',
        payload: form,
        headers: { origin: ORIGIN, cookie },
      });
}

function removeAvatar(app: FastifyInstance, cookie: string) {
  return app.inject({
    method: 'DELETE',
    url: '/api/me/avatar',
    headers: { origin: ORIGIN, cookie },
  });
}

function avatarKey(url: string | null): string {
  const name = url?.split('/').pop() ?? '';
  return name.replace(/-large\.webp$/, '');
}

describe('PATCH /api/me', () => {
  it('updates the name, records the audit user and returns the DTO', async () => {
    const app = makeApp();
    const user = await registerUser(app);

    const response = await patchProfile(app, user.cookie, { name: '  Renamed  ' });

    expect(response.statusCode).toBe(200);
    const body = response.json<AuthResponse>();
    expect(body.user).toEqual({
      id: user.user.id,
      email: user.email,
      name: 'Renamed',
      roles: ['REVIEWER'],
      permissions: ['restaurant.read', 'review.create', 'review.delete.own', 'review.update.own'],
      avatarUrl: null,
      avatarThumbnailUrl: null,
      location: null,
    });

    const rows = await db.select().from(appUser).where(eq(appUser.id, user.user.id));
    expect(rows[0]?.name).toBe('Renamed');
    expect(rows[0]?.updatedBy).toBe(user.user.id);
  });

  it('rejects a blank name with 400 and leaves the row unchanged', async () => {
    const app = makeApp();
    const user = await registerUser(app);

    const response = await patchProfile(app, user.cookie, { name: '   ' });

    expect(response.statusCode).toBe(400);
    expect(errorBody(response).error.fields?.name).toBe('Required');

    const rows = await db.select().from(appUser).where(eq(appUser.id, user.user.id));
    expect(rows[0]?.name).toBe(user.user.name);
  });

  it('requires a session', async () => {
    const app = makeApp();
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/me',
      payload: { name: 'Nope' },
      headers: { origin: ORIGIN },
    });

    expect(response.statusCode).toBe(401);
  });
});

describe('PUT /api/me/avatar', () => {
  it('stores both variants under user/ and returns the avatar URLs', async () => {
    const app = makeApp();
    const user = await registerUser(app);

    const response = await uploadAvatar(app, user.cookie, await avatarForm());

    expect(response.statusCode).toBe(200);
    const body = response.json<AuthResponse>();
    const key = avatarKey(body.user.avatarUrl);
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(body.user.avatarUrl).toBe(`/uploads/user/${key}-large.webp`);
    expect(body.user.avatarThumbnailUrl).toBe(`/uploads/user/${key}-thumb.webp`);
    expect((await userFiles()).sort()).toEqual([`${key}-large.webp`, `${key}-thumb.webp`].sort());

    const rows = await db.select().from(appUser).where(eq(appUser.id, user.user.id));
    expect(rows[0]?.avatarKey).toBe(key);
    expect(rows[0]?.updatedBy).toBe(user.user.id);
  });

  it('replaces the avatar and deletes the old variants', async () => {
    const app = makeApp();
    const user = await registerUser(app);

    const first = await uploadAvatar(app, user.cookie, await avatarForm());
    const oldKey = avatarKey(first.json<AuthResponse>().user.avatarUrl);

    const second = await uploadAvatar(app, user.cookie, await avatarForm());
    const newKey = avatarKey(second.json<AuthResponse>().user.avatarUrl);

    expect(newKey).not.toBe(oldKey);
    expect((await userFiles()).sort()).toEqual(
      [`${newKey}-large.webp`, `${newKey}-thumb.webp`].sort(),
    );
  });

  it('rejects a missing image with 400 on fields.image', async () => {
    const app = makeApp();
    const user = await registerUser(app);

    const response = await uploadAvatar(app, user.cookie, await avatarForm(null));

    expect(response.statusCode).toBe(400);
    expect(errorBody(response).error.fields?.image).toBe('Image is required');
    expect(await userFiles()).toEqual([]);
  });

  it('rejects a non-multipart body', async () => {
    const app = makeApp();
    const user = await registerUser(app);

    const response = await app.inject({
      method: 'PUT',
      url: '/api/me/avatar',
      payload: { url: 'https://example.com/a.png' },
      headers: { origin: ORIGIN, cookie: user.cookie },
    });

    expect(response.statusCode).toBe(400);
    expect(errorBody(response).error.message).toBe('Unsupported content type');
  });

  it('requires a session', async () => {
    const app = makeApp();
    const response = await uploadAvatar(app, '', await avatarForm());
    expect(response.statusCode).toBe(401);
  });
});

describe('DELETE /api/me/avatar', () => {
  it('clears the avatar and deletes both variants', async () => {
    const app = makeApp();
    const user = await registerUser(app);
    await uploadAvatar(app, user.cookie, await avatarForm());

    const response = await removeAvatar(app, user.cookie);

    expect(response.statusCode).toBe(204);
    expect(await userFiles()).toEqual([]);

    const me = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: user.cookie },
    });
    expect(me.json<AuthResponse>().user.avatarUrl).toBeNull();
  });

  it('is a no-op when there is no avatar', async () => {
    const app = makeApp();
    const user = await registerUser(app);

    const first = await removeAvatar(app, user.cookie);
    const second = await removeAvatar(app, user.cookie);

    expect(first.statusCode).toBe(204);
    expect(second.statusCode).toBe(204);
  });
});

describe('GET /api/me/reviews', () => {
  it('lists the caller own reviews with restaurant info, newest first', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const reviewer = await registerUser(app, { role: 'REVIEWER' });
    const first = await createRestaurantViaApi(app, owner.cookie, { title: 'First Place' });
    await sleep(5);
    const second = await createRestaurantViaApi(app, owner.cookie, { title: 'Second Place' });

    await postReview(app, reviewer.cookie, first.id, { rating: 5, comment: 'Loved it' });
    await sleep(5);
    await postReview(app, reviewer.cookie, second.id, { rating: 3, comment: 'It was fine' });

    const response = await app.inject({
      method: 'GET',
      url: '/api/me/reviews',
      headers: { cookie: reviewer.cookie },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<Paginated<MyReviewDto>>();
    expect(body.total).toBe(2);
    expect(body.items.map((item) => item.restaurant.title)).toEqual([
      'Second Place',
      'First Place',
    ]);
    expect(body.items[0]?.restaurant.thumbnailUrl).toMatch(/^\/uploads\/restaurant\//);
    expect(body.items[0]?.comment).toBe('It was fine');

    const own = await app.inject({
      method: 'GET',
      url: '/api/me/reviews?pageSize=1&page=2',
      headers: { cookie: reviewer.cookie },
    });
    expect(own.json<Paginated<MyReviewDto>>().items.map((item) => item.comment)).toEqual([
      'Loved it',
    ]);
  });

  it('only returns the caller reviews', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const reviewer = await registerUser(app, { role: 'REVIEWER' });
    const restaurant = await createRestaurantViaApi(app, owner.cookie);
    await postReview(app, reviewer.cookie, restaurant.id, DEFAULT_REVIEW);

    const response = await app.inject({
      method: 'GET',
      url: '/api/me/reviews',
      headers: { cookie: owner.cookie },
    });

    expect(response.json<Paginated<MyReviewDto>>().total).toBe(0);
  });

  it('requires a session', async () => {
    const app = makeApp();
    const response = await app.inject({ method: 'GET', url: '/api/me/reviews' });
    expect(response.statusCode).toBe(401);
  });
});

describe('author avatars', () => {
  async function seededReviewers(app: FastifyInstance): Promise<{
    owner: RegisteredUser;
    reviewer: RegisteredUser;
    restaurantId: number;
  }> {
    const owner = await registerUser(app, { role: 'OWNER' });
    const reviewer = await registerUser(app, { role: 'REVIEWER' });
    const restaurant = await createRestaurantViaApi(app, owner.cookie);
    return { owner, reviewer, restaurantId: restaurant.id };
  }

  it('shows the avatar thumbnail in a restaurant review list', async () => {
    const app = makeApp();
    const { owner, reviewer, restaurantId } = await seededReviewers(app);
    const uploaded = await uploadAvatar(app, reviewer.cookie, await avatarForm());
    const expected = uploaded.json<AuthResponse>().user.avatarThumbnailUrl;

    await postReview(app, reviewer.cookie, restaurantId, DEFAULT_REVIEW);

    const response = await app.inject({
      method: 'GET',
      url: `/api/restaurants/${restaurantId}/reviews`,
      headers: { cookie: owner.cookie },
    });
    const body = response.json<Paginated<ReviewDto>>();
    expect(body.items[0]?.author.avatarThumbnailUrl).toBe(expected);
  });

  it('shows the avatar thumbnail on the viewer own review in the detail', async () => {
    const app = makeApp();
    const { reviewer, restaurantId } = await seededReviewers(app);
    const uploaded = await uploadAvatar(app, reviewer.cookie, await avatarForm());
    const expected = uploaded.json<AuthResponse>().user.avatarThumbnailUrl;

    await postReview(app, reviewer.cookie, restaurantId, DEFAULT_REVIEW);

    const response = await app.inject({
      method: 'GET',
      url: `/api/restaurants/${restaurantId}`,
      headers: { cookie: reviewer.cookie },
    });
    const myReview = response.json<{ viewer: { myReview: ReviewDto | null } }>().viewer.myReview;
    expect(myReview?.author.avatarThumbnailUrl).toBe(expected);
  });

  it('returns null thumbnails for authors without an avatar', async () => {
    const app = makeApp();
    const { owner, reviewer, restaurantId } = await seededReviewers(app);
    await postReview(app, reviewer.cookie, restaurantId, DEFAULT_REVIEW);

    const response = await app.inject({
      method: 'GET',
      url: `/api/restaurants/${restaurantId}/reviews`,
      headers: { cookie: owner.cookie },
    });
    expect(response.json<Paginated<ReviewDto>>().items[0]?.author.avatarThumbnailUrl).toBeNull();
  });
});
