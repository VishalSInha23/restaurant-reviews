import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  IMAGE,
  type ErrorBody,
  type RestaurantDetailDto,
  type RestaurantSummaryDto,
} from '@restaurants/core';
import { buildApp, type BuildAppDeps } from '../src/app';
import { restaurant, review } from '../src/db/schema';
import { eq } from 'drizzle-orm';
import { LocalStorage } from '../src/storage/local-storage';
import { createRestaurantService } from '../src/modules/restaurant/service';
import { createImageService } from '../src/storage/images';
import { ORIGIN, registerUser } from './helpers/auth';
import { makeTestConfig } from './helpers/config';
import { createTestDb, truncateData } from './helpers/db';
import { makeJpeg } from './helpers/images';
import {
  createStubLocationDirectory,
  TEST_LOCATION,
  TEST_LOCATION_FIELDS,
} from './helpers/location';
import { createRestaurantViaApi, insertRestaurant, restaurantForm } from './helpers/restaurant';

const { db, pool } = createTestDb();

afterAll(async () => {
  await pool.end();
});

const openApps: FastifyInstance[] = [];
let dir: string;

// Every test gets its own app (and upload dir) so storage assertions are isolated.
function makeApp(deps: Omit<BuildAppDeps, 'db'> = {}): FastifyInstance {
  const app = buildApp(makeTestConfig({ UPLOAD_DIR: dir }), {
    db,
    locations: createStubLocationDirectory(),
    ...deps,
  });
  openApps.push(app);
  return app;
}

beforeEach(async () => {
  await truncateData(db);
  dir = await mkdtemp(join(tmpdir(), 'restaurants-'));
});

afterEach(async () => {
  await Promise.all(openApps.splice(0).map((app) => app.close()));
  await rm(dir, { recursive: true, force: true });
});

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function uploadFiles(): Promise<string[]> {
  return readdir(join(dir, 'restaurant')).catch(() => []);
}

// Update forms are built here rather than via `restaurantForm` so a test can send exactly
// the parts it means to (an empty form must send no fields at all).
async function updateForm(
  fields: Record<string, string> = {},
  image: { data: Buffer; type?: string; name?: string } | null = null,
): Promise<FormData> {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    form.append(key, value);
  }
  if (image !== null) {
    form.append(
      'image',
      new Blob([image.data], { type: image.type ?? 'image/jpeg' }),
      image.name ?? 'photo.jpg',
    );
  }
  return form;
}

function create(app: FastifyInstance, cookie: string, form: FormData) {
  return app.inject({
    method: 'POST',
    url: '/api/restaurants',
    payload: form,
    headers: { origin: ORIGIN, cookie },
  });
}

function patch(app: FastifyInstance, cookie: string, id: number, form: FormData) {
  return app.inject({
    method: 'PATCH',
    url: `/api/restaurants/${id}`,
    payload: form,
    headers: { origin: ORIGIN, cookie },
  });
}

function remove(app: FastifyInstance, cookie: string, id: number) {
  return app.inject({
    method: 'DELETE',
    url: `/api/restaurants/${id}`,
    headers: { origin: ORIGIN, cookie },
  });
}

function errorBody(response: LightMyRequestResponse): ErrorBody {
  return response.json<ErrorBody>();
}

// The `<key>` portion of an `/uploads/restaurant/<key>-large.webp` URL.
function imageKey(url: string | null): string {
  const name = url?.split('/').pop() ?? '';
  return name.replace(/-large\.webp$/, '');
}

describe('POST /api/restaurants', () => {
  it('creates a restaurant with both WebP variants and audit columns', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const detail = await createRestaurantViaApi(app, owner.cookie);

    expect(detail.viewer).toEqual({
      isOwner: true,
      hasReviewed: false,
      canReview: false,
      myReview: null,
    });
    expect(detail.owner).toEqual({ id: owner.user.id, name: owner.user.name });
    expect(detail.avgRating).toBeNull();
    expect(detail.reviewCount).toBe(0);
    expect(detail.location).toEqual(TEST_LOCATION);
    expect(detail.address).toBe('1 Test Street');

    const key = imageKey(detail.imageUrl);
    expect(detail.imageUrl).toBe(`/uploads/restaurant/${key}-large.webp`);
    expect(detail.thumbnailUrl).toBe(`/uploads/restaurant/${key}-thumb.webp`);

    const large = await sharp(join(dir, 'restaurant', `${key}-large.webp`)).metadata();
    const thumb = await sharp(join(dir, 'restaurant', `${key}-thumb.webp`)).metadata();
    expect(large.format).toBe('webp');
    expect(thumb.format).toBe('webp');
    expect(Math.max(large.width ?? 0, large.height ?? 0)).toBe(1280);
    expect(Math.max(thumb.width ?? 0, thumb.height ?? 0)).toBe(640);
    expect(large.exif).toBeUndefined();
    expect(thumb.exif).toBeUndefined();

    const rows = await db.select().from(restaurant).where(eq(restaurant.id, detail.id));
    expect(rows[0]?.ownerId).toBe(owner.user.id);
    expect(rows[0]?.createdBy).toBe(owner.user.id);
    expect(rows[0]?.updatedBy).toBe(owner.user.id);
    expect(rows[0]?.imageKey).toBe(key);
  });

  it('creates a restaurant without an image and without an address', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const response = await create(app, owner.cookie, await restaurantForm({ address: '' }, null));

    expect(response.statusCode).toBe(201);
    const detail = response.json<RestaurantDetailDto>();
    expect(detail.imageUrl).toBeNull();
    expect(detail.thumbnailUrl).toBeNull();
    expect(detail.address).toBeNull();
    expect(await uploadFiles()).toEqual([]);

    const rows = await db.select().from(restaurant).where(eq(restaurant.id, detail.id));
    expect(rows[0]?.imageKey).toBeNull();
    expect(rows[0]?.address).toBeNull();
  });

  it('rejects bytes that are not an image with 400 on fields.image', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const response = await create(
      app,
      owner.cookie,
      await restaurantForm({}, { data: Buffer.from('not an image'), name: 'x.jpg' }),
    );

    expect(response.statusCode).toBe(400);
    expect(errorBody(response).error.fields?.image).toBeTruthy();
    expect(await uploadFiles()).toEqual([]);
  });

  it('rejects a file over IMAGE.maxBytes with 413 PAYLOAD_TOO_LARGE', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const response = await create(
      app,
      owner.cookie,
      await restaurantForm({}, { data: Buffer.alloc(IMAGE.maxBytes + 1024) }),
    );

    expect(response.statusCode).toBe(413);
    expect(errorBody(response).error.code).toBe('PAYLOAD_TOO_LARGE');
    expect(await uploadFiles()).toEqual([]);
  });

  it('reports a missing title and a bad cuisine together', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const response = await create(
      app,
      owner.cookie,
      await restaurantForm({ title: '', cuisine: 'pizza' }),
    );

    expect(response.statusCode).toBe(400);
    const fields = errorBody(response).error.fields;
    expect(fields?.title).toBeTruthy();
    expect(fields?.cuisine).toBeTruthy();
    expect(await uploadFiles()).toEqual([]);
  });

  it('rejects a JSON body with 400', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const response = await app.inject({
      method: 'POST',
      url: '/api/restaurants',
      payload: { title: 'JSON restaurant' },
      headers: { origin: ORIGIN, cookie: owner.cookie },
    });

    expect(response.statusCode).toBe(400);
    expect(errorBody(response).error.code).toBe('VALIDATION_ERROR');
    expect(await uploadFiles()).toEqual([]);
  });

  it('denies a reviewer with 403 FORBIDDEN', async () => {
    const app = makeApp();
    const reviewer = await registerUser(app, { role: 'REVIEWER' });
    const response = await create(app, reviewer.cookie, await restaurantForm());

    expect(response.statusCode).toBe(403);
    expect(errorBody(response).error.code).toBe('FORBIDDEN');
  });

  it('rejects an anonymous caller with 401 UNAUTHENTICATED', async () => {
    const app = makeApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/restaurants',
      payload: await restaurantForm(),
      headers: { origin: ORIGIN },
    });

    expect(response.statusCode).toBe(401);
    expect(errorBody(response).error.code).toBe('UNAUTHENTICATED');
  });

  it('rejects a missing Origin with 403 CSRF_REJECTED', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const response = await app.inject({
      method: 'POST',
      url: '/api/restaurants',
      payload: await restaurantForm(),
      headers: { cookie: owner.cookie },
    });

    expect(response.statusCode).toBe(403);
    expect(errorBody(response).error.code).toBe('CSRF_REJECTED');
  });

  it('cleans up the saved image when the insert fails', async () => {
    const images = createImageService(new LocalStorage(dir));
    const service = createRestaurantService({
      db,
      images,
      locations: createStubLocationDirectory(),
      reviewEditWindowMinutes: 15,
    });
    const ghost = {
      id: 999999,
      email: 'ghost@example.com',
      name: 'Ghost',
      avatarKey: null,
      location: null,
      roles: [],
      permissions: [],
    };
    const log = { warn: () => undefined, error: () => undefined };

    // The owner id has no app_user row, so the insert fails its foreign key after the image
    // has already been written. The service must delete it and rethrow.
    await expect(
      service.create(
        { user: ghost, log },
        {
          title: 'Orphan',
          description: 'Inserted with a missing owner',
          cuisine: 'italian',
          address: '1 Test Street',
          location: { countryCode: 'TS', stateCode: 'TS-1', cityId: 1 },
        },
        await makeJpeg(),
      ),
    ).rejects.toThrow();

    expect(await uploadFiles()).toEqual([]);
  });
});

describe('GET /api/restaurants/:id', () => {
  it('shows reviewer viewer state and flips it after a review exists', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const reviewer = await registerUser(app, { role: 'REVIEWER' });
    const created = await createRestaurantViaApi(app, owner.cookie);

    const before = await app.inject({
      method: 'GET',
      url: `/api/restaurants/${created.id}`,
      headers: { cookie: reviewer.cookie },
    });
    expect(before.statusCode).toBe(200);
    expect(before.json<RestaurantDetailDto>().viewer).toEqual({
      isOwner: false,
      hasReviewed: false,
      canReview: true,
      myReview: null,
    });

    await db.insert(review).values({
      restaurantId: created.id,
      userId: reviewer.user.id,
      rating: 5,
      comment: 'Great',
      createdBy: reviewer.user.id,
      updatedBy: reviewer.user.id,
    });

    const after = await app.inject({
      method: 'GET',
      url: `/api/restaurants/${created.id}`,
      headers: { cookie: reviewer.cookie },
    });
    const afterViewer = after.json<RestaurantDetailDto>().viewer;
    expect(afterViewer).toMatchObject({ isOwner: false, hasReviewed: true, canReview: false });
    expect(afterViewer.myReview).toMatchObject({ rating: 5, comment: 'Great' });
  });

  it('does not offer review to an owner viewing another owner restaurant', async () => {
    const app = makeApp();
    const ownerA = await registerUser(app, { role: 'OWNER', email: 'owner-a@example.com' });
    const ownerB = await registerUser(app, { role: 'OWNER', email: 'owner-b@example.com' });
    const created = await createRestaurantViaApi(app, ownerA.cookie);

    const response = await app.inject({
      method: 'GET',
      url: `/api/restaurants/${created.id}`,
      headers: { cookie: ownerB.cookie },
    });

    expect(response.statusCode).toBe(200);
    // OWNER lacks review.create, and a non-owner must never be offered review on another's
    // restaurant (the API would reject it with CANNOT_REVIEW_OWN).
    expect(response.json<RestaurantDetailDto>().viewer).toEqual({
      isOwner: false,
      hasReviewed: false,
      canReview: false,
      myReview: null,
    });
  });

  it('returns 404 for malformed and unknown ids', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });

    for (const id of ['abc', '0', '-1', '1e3', '1.5', '999999']) {
      const response = await app.inject({
        method: 'GET',
        url: `/api/restaurants/${id}`,
        headers: { cookie: owner.cookie },
      });
      expect(response.statusCode, id).toBe(404);
      expect(errorBody(response).error.code, id).toBe('NOT_FOUND');
    }
  });
});

describe('PATCH /api/restaurants/:id', () => {
  it('updates text fields without touching the image', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const created = await createRestaurantViaApi(app, owner.cookie);
    const key = imageKey(created.imageUrl);

    await sleep(5);
    const response = await patch(
      app,
      owner.cookie,
      created.id,
      await updateForm({ title: 'Renamed' }),
    );

    expect(response.statusCode).toBe(200);
    const updated = response.json<RestaurantDetailDto>();
    expect(updated.title).toBe('Renamed');
    expect(updated.description).toBe(created.description);
    expect(updated.address).toBe(created.address);
    expect(updated.location).toEqual(created.location);
    expect(updated.imageUrl).toBe(created.imageUrl);
    expect(new Date(updated.updatedAt).getTime()).toBeGreaterThan(
      new Date(created.updatedAt).getTime(),
    );

    const rows = await db.select().from(restaurant).where(eq(restaurant.id, created.id));
    expect(rows[0]?.updatedBy).toBe(owner.user.id);
    expect(rows[0]?.imageKey).toBe(key);
  });

  it('clears the address when a blank address is sent', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const created = await createRestaurantViaApi(app, owner.cookie);
    expect(created.address).toBe('1 Test Street');

    const response = await patch(app, owner.cookie, created.id, await updateForm({ address: '' }));

    expect(response.statusCode).toBe(200);
    expect(response.json<RestaurantDetailDto>().address).toBeNull();
    const rows = await db.select().from(restaurant).where(eq(restaurant.id, created.id));
    expect(rows[0]?.address).toBeNull();
  });

  it('replaces the image and deletes the old variants', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const created = await createRestaurantViaApi(app, owner.cookie);
    const oldKey = imageKey(created.imageUrl);

    const response = await patch(
      app,
      owner.cookie,
      created.id,
      await updateForm({}, { data: await makeJpeg({ width: 800, height: 600 }) }),
    );

    expect(response.statusCode).toBe(200);
    const updated = response.json<RestaurantDetailDto>();
    const newKey = imageKey(updated.imageUrl);
    expect(newKey).not.toBe(oldKey);
    expect((await uploadFiles()).sort()).toEqual(
      [`${newKey}-large.webp`, `${newKey}-thumb.webp`].sort(),
    );
  });

  it('adds an image to a restaurant that has none', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const id = await insertRestaurant(db, { ownerId: owner.user.id });

    const response = await patch(
      app,
      owner.cookie,
      id,
      await updateForm({}, { data: await makeJpeg({ width: 800, height: 600 }) }),
    );

    expect(response.statusCode).toBe(200);
    const updated = response.json<RestaurantDetailDto>();
    const key = imageKey(updated.imageUrl);
    expect(updated.imageUrl).toBe(`/uploads/restaurant/${key}-large.webp`);
    expect(updated.thumbnailUrl).toBe(`/uploads/restaurant/${key}-thumb.webp`);
    expect((await uploadFiles()).sort()).toEqual([`${key}-large.webp`, `${key}-thumb.webp`].sort());

    const rows = await db.select().from(restaurant).where(eq(restaurant.id, id));
    expect(rows[0]?.imageKey).toBe(key);
  });

  it('rejects an update with nothing to change', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const created = await createRestaurantViaApi(app, owner.cookie);

    const response = await patch(app, owner.cookie, created.id, new FormData());

    expect(response.statusCode).toBe(400);
    expect(errorBody(response).error.message).toBe('Nothing to update');
  });

  it('rejects an invalid image and leaves the original files and key untouched', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const created = await createRestaurantViaApi(app, owner.cookie);
    const oldKey = imageKey(created.imageUrl);

    const response = await patch(
      app,
      owner.cookie,
      created.id,
      await updateForm({ title: 'Would change' }, { data: Buffer.from('nope'), name: 'x.jpg' }),
    );

    expect(response.statusCode).toBe(400);
    expect(errorBody(response).error.fields?.image).toBeTruthy();
    expect((await uploadFiles()).sort()).toEqual(
      [`${oldKey}-large.webp`, `${oldKey}-thumb.webp`].sort(),
    );
    const rows = await db.select().from(restaurant).where(eq(restaurant.id, created.id));
    expect(rows[0]?.imageKey).toBe(oldKey);
    expect(rows[0]?.title).toBe(created.title);
  });

  it("returns 404 for another owner's restaurant and leaves it unchanged", async () => {
    const app = makeApp();
    const ownerA = await registerUser(app, { role: 'OWNER', email: 'owner-a@example.com' });
    const ownerB = await registerUser(app, { role: 'OWNER', email: 'owner-b@example.com' });
    const created = await createRestaurantViaApi(app, ownerA.cookie);
    const oldKey = imageKey(created.imageUrl);

    const response = await patch(
      app,
      ownerB.cookie,
      created.id,
      await updateForm(
        { title: 'Hijacked' },
        { data: await makeJpeg({ width: 100, height: 100 }) },
      ),
    );

    expect(response.statusCode).toBe(404);
    expect((await uploadFiles()).sort()).toEqual(
      [`${oldKey}-large.webp`, `${oldKey}-thumb.webp`].sort(),
    );
    const rows = await db.select().from(restaurant).where(eq(restaurant.id, created.id));
    expect(rows[0]?.title).toBe(created.title);
    expect(rows[0]?.imageKey).toBe(oldKey);
  });

  it('denies a reviewer with 403 FORBIDDEN', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const reviewer = await registerUser(app, { role: 'REVIEWER' });
    const created = await createRestaurantViaApi(app, owner.cookie);

    const response = await patch(
      app,
      reviewer.cookie,
      created.id,
      await updateForm({ title: 'x' }),
    );

    expect(response.statusCode).toBe(403);
    expect(errorBody(response).error.code).toBe('FORBIDDEN');
  });
});

describe('DELETE /api/restaurants/:id', () => {
  it('deletes the row, cascades reviews and removes both variants', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const created = await createRestaurantViaApi(app, owner.cookie);
    await db.insert(review).values({
      restaurantId: created.id,
      userId: owner.user.id,
      rating: 4,
      comment: 'own review',
      createdBy: owner.user.id,
      updatedBy: owner.user.id,
    });

    const response = await remove(app, owner.cookie, created.id);

    expect(response.statusCode).toBe(204);
    expect((await db.select().from(restaurant).where(eq(restaurant.id, created.id))).length).toBe(
      0,
    );
    expect((await db.select().from(review).where(eq(review.restaurantId, created.id))).length).toBe(
      0,
    );
    expect(await uploadFiles()).toEqual([]);

    const after = await app.inject({
      method: 'GET',
      url: `/api/restaurants/${created.id}`,
      headers: { cookie: owner.cookie },
    });
    expect(after.statusCode).toBe(404);
  });

  it("returns 404 for another owner's restaurant and keeps the row and image", async () => {
    const app = makeApp();
    const ownerA = await registerUser(app, { role: 'OWNER', email: 'owner-a@example.com' });
    const ownerB = await registerUser(app, { role: 'OWNER', email: 'owner-b@example.com' });
    const created = await createRestaurantViaApi(app, ownerA.cookie);
    const key = imageKey(created.imageUrl);

    const response = await remove(app, ownerB.cookie, created.id);

    expect(response.statusCode).toBe(404);
    const rows = await db.select().from(restaurant).where(eq(restaurant.id, created.id));
    expect(rows.length).toBe(1);
    expect((await uploadFiles()).sort()).toEqual([`${key}-large.webp`, `${key}-thumb.webp`].sort());
  });

  it('deletes the row before the image, still returning 204 when image deletion fails', async () => {
    let rowPresentWhenDeleted: boolean | null = null;
    let restaurantId = 0;
    // Records whether the row was still there when the image delete ran, then fails. If the
    // image were deleted first (the pre-fix order), the row would still be present.
    class OrderCheckingStorage extends LocalStorage {
      override async delete(): Promise<void> {
        const rows = await db.select().from(restaurant).where(eq(restaurant.id, restaurantId));
        rowPresentWhenDeleted = rows.length > 0;
        throw new Error('storage delete failed');
      }
    }

    const app = makeApp({ storage: new OrderCheckingStorage(dir) });
    const owner = await registerUser(app, { role: 'OWNER' });
    const created = await createRestaurantViaApi(app, owner.cookie);
    restaurantId = created.id;

    const response = await remove(app, owner.cookie, created.id);

    expect(response.statusCode).toBe(204);
    expect(rowPresentWhenDeleted).toBe(false);
    const rows = await db.select().from(restaurant).where(eq(restaurant.id, created.id));
    expect(rows.length).toBe(0);
  });
});

describe('GET /api/me/restaurants', () => {
  it('lists only the caller restaurants, newest first and paginated', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const other = await registerUser(app, { role: 'OWNER' });

    await insertRestaurant(db, { ownerId: owner.user.id, title: 'Older' });
    await sleep(5);
    await insertRestaurant(db, { ownerId: owner.user.id, title: 'Newer' });
    await insertRestaurant(db, { ownerId: other.user.id, title: 'Foreign' });

    const response = await app.inject({
      method: 'GET',
      url: '/api/me/restaurants',
      headers: { cookie: owner.cookie },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<{ items: RestaurantSummaryDto[]; total: number }>();
    expect(body.items.map((item) => item.title)).toEqual(['Newer', 'Older']);
    expect(body.total).toBe(2);

    const paged = await app.inject({
      method: 'GET',
      url: '/api/me/restaurants?pageSize=1&page=2',
      headers: { cookie: owner.cookie },
    });
    expect(paged.json<{ items: RestaurantSummaryDto[] }>().items.map((item) => item.title)).toEqual(
      ['Older'],
    );
  });

  it('denies a reviewer with 403 FORBIDDEN', async () => {
    const app = makeApp();
    const reviewer = await registerUser(app, { role: 'REVIEWER' });

    const response = await app.inject({
      method: 'GET',
      url: '/api/me/restaurants',
      headers: { cookie: reviewer.cookie },
    });

    expect(response.statusCode).toBe(403);
    expect(errorBody(response).error.code).toBe('FORBIDDEN');
  });
});

describe('response secrecy', () => {
  it('never includes password hashes or rating sums', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const created = await createRestaurantViaApi(app, owner.cookie);

    const detail = await app.inject({
      method: 'GET',
      url: `/api/restaurants/${created.id}`,
      headers: { cookie: owner.cookie },
    });
    const list = await app.inject({
      method: 'GET',
      url: '/api/restaurants',
      headers: { cookie: owner.cookie },
    });

    for (const body of [JSON.stringify(created), detail.body, list.body]) {
      expect(body).not.toContain('passwordHash');
      expect(body).not.toContain('password_hash');
      expect(body).not.toContain('ratingSum');
    }
  });
});
