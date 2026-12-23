import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ErrorBody, LocationDto, Paginated, RestaurantSummaryDto } from '@restaurants/core';
import { buildApp } from '../src/app';
import { appUser, location, restaurant } from '../src/db/schema';
import { findOrCreateLocation } from '../src/modules/location/repository';
import { makeTestConfig } from './helpers/config';
import { createTestDb, truncateData } from './helpers/db';
import { registerUser } from './helpers/auth';
import { createStubLocationDirectory } from './helpers/location';
import { insertRestaurant } from './helpers/restaurant';

const { db, pool } = createTestDb();

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'restaurants-list-'));
});

afterAll(async () => {
  await pool.end();
  await rm(dir, { recursive: true, force: true });
});

const openApps: FastifyInstance[] = [];

// Listing tests never write images, so one app per test (reusing the file's temp dir) is
// enough isolation.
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
});

afterEach(async () => {
  await Promise.all(openApps.splice(0).map((app) => app.close()));
});

async function list(
  app: FastifyInstance,
  cookie: string,
  query = '',
): Promise<Paginated<RestaurantSummaryDto>> {
  const response = await app.inject({
    method: 'GET',
    url: `/api/restaurants${query}`,
    headers: { cookie },
  });
  if (response.statusCode !== 200) {
    throw new Error(`list failed (${response.statusCode}): ${response.body}`);
  }
  return response.json<Paginated<RestaurantSummaryDto>>();
}

function errorBody(response: LightMyRequestResponse): ErrorBody {
  return response.json<ErrorBody>();
}

// The nearest-sort viewer lives in Kolkata (West Bengal, India); each fixture restaurant sits
// in a different band of the location tiers. Inline locations keep the tests independent of
// the dataset and the stub directory.
const KOLKATA: LocationDto = {
  countryCode: 'IN',
  country: 'India',
  stateCode: 'WB',
  state: 'West Bengal',
  cityId: 142001,
  city: 'Kolkata',
  latitude: 22.54111111,
  longitude: 88.33777778,
};

function nearKolkata(
  cityId: number,
  city: string,
  latitude: number,
  longitude: number,
): LocationDto {
  return { ...KOLKATA, cityId, city, latitude, longitude };
}

// Gives the viewer a home location; the session reloads it from the row on the next request.
async function setUserLocation(userId: number, location: LocationDto): Promise<void> {
  const locationId = await findOrCreateLocation(db, location);
  await db.update(appUser).set({ locationId }).where(eq(appUser.id, userId));
}

// Two restaurants in the viewer's own city share a single `location` row (the city's
// coordinates), so they tie on distance and fall back to the id. The same-state pair is in
// different cities, so the distance rank is what orders them within that tier.
const SAME_CITY = nearKolkata(142001, 'Kolkata', 22.54111111, 88.33777778);
const SAME_STATE_NEAR = nearKolkata(141966, 'Howrah', 22.57688, 88.31857);
const SAME_STATE_FAR = nearKolkata(142088, 'Siliguri', 26.71004, 88.42851);
const SAME_COUNTRY = {
  countryCode: 'IN',
  country: 'India',
  stateCode: 'OR',
  state: 'Odisha',
  cityId: 58000,
  city: 'Bhubaneswar',
  latitude: 20.27241,
  longitude: 85.83385,
} satisfies LocationDto;
const OTHER_COUNTRY = {
  countryCode: 'FR',
  country: 'France',
  stateCode: '75C',
  state: 'Paris',
  cityId: 44856,
  city: 'Paris',
  latitude: 48.8534,
  longitude: 2.3486,
} satisfies LocationDto;

describe('GET /api/restaurants listing', () => {
  it('defaults to rating_desc with unrated last, and orders ties by id', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });

    const a = await insertRestaurant(db, { ownerId: owner.user.id, ratings: [4], title: 'A' });
    const b = await insertRestaurant(db, { ownerId: owner.user.id, ratings: [5], title: 'B' });
    const c = await insertRestaurant(db, { ownerId: owner.user.id, ratings: [4], title: 'C' });
    const unrated = await insertRestaurant(db, { ownerId: owner.user.id, title: 'Unrated' });

    const desc = await list(app, owner.cookie);
    expect(desc.items.map((item) => item.id)).toEqual([b, a, c, unrated]);
    expect(desc.page).toBe(1);
    expect(desc.pageSize).toBe(12);
    expect(desc.total).toBe(4);
    expect(desc.totalPages).toBe(1);

    const asc = await list(app, owner.cookie, '?sort=rating_asc');
    expect(asc.items.map((item) => item.id)).toEqual([a, c, b, unrated]);
  });

  it('filters by cuisine and minRating, and reports filtered totals', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });

    const italianFive = await insertRestaurant(db, {
      ownerId: owner.user.id,
      cuisine: 'italian',
      ratings: [5],
    });
    const italianThree = await insertRestaurant(db, {
      ownerId: owner.user.id,
      cuisine: 'italian',
      ratings: [3],
    });
    const mexicanFour = await insertRestaurant(db, {
      ownerId: owner.user.id,
      cuisine: 'mexican',
      ratings: [4],
    });
    const unratedItalian = await insertRestaurant(db, {
      ownerId: owner.user.id,
      cuisine: 'italian',
      title: 'Unrated',
    });

    const byCuisine = await list(app, owner.cookie, '?cuisine=italian');
    // Cuisine matches the unrated one too; it just sorts last.
    expect(byCuisine.items.map((item) => item.id)).toEqual([
      italianFive,
      italianThree,
      unratedItalian,
    ]);
    expect(byCuisine.total).toBe(3);

    const byMinRating = await list(app, owner.cookie, '?minRating=4');
    expect(byMinRating.items.map((item) => item.id)).toEqual([italianFive, mexicanFour]);
    expect(byMinRating.total).toBe(2);

    const combined = await list(app, owner.cookie, '?cuisine=italian&minRating=4');
    expect(combined.items.map((item) => item.id)).toEqual([italianFive]);
    expect(combined.total).toBe(1);
    expect(combined.totalPages).toBe(1);
  });

  it('pages without duplicates or gaps and returns an empty last page', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });

    const first = await insertRestaurant(db, { ownerId: owner.user.id, ratings: [5] });
    const second = await insertRestaurant(db, { ownerId: owner.user.id, ratings: [4] });
    const third = await insertRestaurant(db, { ownerId: owner.user.id, ratings: [3] });

    const page1 = await list(app, owner.cookie, '?pageSize=2&page=1');
    const page2 = await list(app, owner.cookie, '?pageSize=2&page=2');
    const page3 = await list(app, owner.cookie, '?pageSize=2&page=3');

    expect(page1.items.map((item) => item.id)).toEqual([first, second]);
    expect(page2.items.map((item) => item.id)).toEqual([third]);
    expect(page1.totalPages).toBe(2);
    expect(page1.total).toBe(3);

    expect(page3.items).toEqual([]);
    expect(page3.total).toBe(3);
    expect(page3.totalPages).toBe(2);

    const seen = [...page1.items, ...page2.items].map((item) => item.id);
    expect(new Set(seen).size).toBe(3);
  });

  it('treats empty values as absent and ignores unknown params', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });
    const id = await insertRestaurant(db, { ownerId: owner.user.id, ratings: [5] });

    const empty = await list(app, owner.cookie, '?cuisine=&minRating=&sort=');
    expect(empty.items.map((item) => item.id)).toEqual([id]);

    const unknown = await list(app, owner.cookie, '?unknown=1&pageSize=2');
    expect(unknown.items.map((item) => item.id)).toEqual([id]);
  });

  it('rejects invalid query values with 400 and field paths', async () => {
    const app = makeApp();
    const owner = await registerUser(app, { role: 'OWNER' });

    const cases: Array<[string, string]> = [
      ['?minRating=6', 'minRating'],
      ['?cuisine=pizza', 'cuisine'],
      ['?sort=name', 'sort'],
      ['?pageSize=51', 'pageSize'],
      ['?page=0', 'page'],
    ];

    for (const [query, field] of cases) {
      const response = await app.inject({
        method: 'GET',
        url: `/api/restaurants${query}`,
        headers: { cookie: owner.cookie },
      });
      expect(response.statusCode, query).toBe(400);
      expect(errorBody(response).error.code, query).toBe('VALIDATION_ERROR');
      expect(errorBody(response).error.fields?.[field], query).toBeTruthy();
    }
  });

  it('rejects an anonymous caller with 401', async () => {
    const app = makeApp();
    const response = await app.inject({ method: 'GET', url: '/api/restaurants' });

    expect(response.statusCode).toBe(401);
    expect(errorBody(response).error.code).toBe('UNAUTHENTICATED');
  });
});

describe('GET /api/restaurants?sort=nearest', () => {
  it('bands by shared location, then by distance', async () => {
    const app = makeApp();
    const viewer = await registerUser(app);
    await setUserLocation(viewer.user.id, KOLKATA);

    const sameCityA = await insertRestaurant(db, {
      ownerId: viewer.user.id,
      title: 'Same city A',
      location: SAME_CITY,
    });
    const sameCityB = await insertRestaurant(db, {
      ownerId: viewer.user.id,
      title: 'Same city B',
      location: SAME_CITY,
    });
    const sameStateNear = await insertRestaurant(db, {
      ownerId: viewer.user.id,
      title: 'Same state near',
      location: SAME_STATE_NEAR,
    });
    const sameStateFar = await insertRestaurant(db, {
      ownerId: viewer.user.id,
      title: 'Same state far',
      location: SAME_STATE_FAR,
    });
    const sameCountry = await insertRestaurant(db, {
      ownerId: viewer.user.id,
      title: 'Same country',
      location: SAME_COUNTRY,
    });
    const otherCountry = await insertRestaurant(db, {
      ownerId: viewer.user.id,
      title: 'Other country',
      location: OTHER_COUNTRY,
    });
    const noLocation = await insertRestaurant(db, {
      ownerId: viewer.user.id,
      title: 'No location',
    });

    const result = await list(app, viewer.cookie, '?sort=nearest');

    expect(result.items.map((item) => item.id)).toEqual([
      sameCityA,
      sameCityB,
      sameStateNear,
      sameStateFar,
      sameCountry,
      otherCountry,
      noLocation,
    ]);
  });

  it('falls back to rating_desc when the viewer has no location', async () => {
    const app = makeApp();
    const viewer = await registerUser(app);

    const low = await insertRestaurant(db, {
      ownerId: viewer.user.id,
      title: 'Low',
      ratings: [3],
      location: SAME_COUNTRY,
    });
    const high = await insertRestaurant(db, {
      ownerId: viewer.user.id,
      title: 'High',
      ratings: [5],
      location: OTHER_COUNTRY,
    });

    const result = await list(app, viewer.cookie, '?sort=nearest');

    expect(result.items.map((item) => item.id)).toEqual([high, low]);
  });
});

describe('shared location rows', () => {
  it('reuses one row for every entity in the same place', async () => {
    const app = makeApp();
    const owner = await registerUser(app);
    await setUserLocation(owner.user.id, KOLKATA);

    await insertRestaurant(db, { ownerId: owner.user.id, title: 'First', location: KOLKATA });
    await insertRestaurant(db, { ownerId: owner.user.id, title: 'Second', location: KOLKATA });

    const rows = await db.select({ id: location.id, placeKey: location.placeKey }).from(location);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.placeKey).toBe('IN/WB/142001');

    const places = await db
      .select({ locationId: restaurant.locationId })
      .from(restaurant)
      .orderBy(restaurant.id);
    expect(places.map((row) => row.locationId)).toEqual([rows[0]?.id, rows[0]?.id]);

    const viewer = await db
      .select({ locationId: appUser.locationId })
      .from(appUser)
      .where(eq(appUser.id, owner.user.id));
    expect(viewer[0]?.locationId).toBe(rows[0]?.id);
  });
});
