import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type {
  AuthResponse,
  CityOption,
  CountryOption,
  ErrorBody,
  LocationInput,
  StateOption,
} from '@restaurants/core';
import { buildApp } from '../src/app';
import { AppError } from '../src/lib/errors';
import { createCountryStateCityDirectory } from '../src/location/country-state-city-directory';
import { makeTestConfig } from './helpers/config';
import { createTestDb, truncateData } from './helpers/db';
import { ORIGIN, registerUser } from './helpers/auth';
import { createStubLocationDirectory, TEST_LOCATION } from './helpers/location';

const { db, pool } = createTestDb();

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'locations-'));
});

afterAll(async () => {
  await pool.end();
  await rm(dir, { recursive: true, force: true });
});

const openApps: FastifyInstance[] = [];

// The stub directory feeds every test, so this suite never loads the bundled dataset.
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

function errorBody(response: LightMyRequestResponse): ErrorBody {
  return response.json<ErrorBody>();
}

// The JSON form of a picked location (`cityId` is a number here, unlike multipart).
const LOCATION_INPUT = {
  countryCode: TEST_LOCATION.countryCode,
  stateCode: TEST_LOCATION.stateCode,
  cityId: TEST_LOCATION.cityId,
};

describe('location endpoints', () => {
  it('lists the countries for a signed-in user', async () => {
    const app = makeApp();
    const user = await registerUser(app);

    const response = await app.inject({
      method: 'GET',
      url: '/api/locations/countries',
      headers: { cookie: user.cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json<CountryOption[]>()).toEqual([
      { code: TEST_LOCATION.countryCode, name: TEST_LOCATION.country },
    ]);
  });

  it('requires a session', async () => {
    const app = makeApp();
    const response = await app.inject({ method: 'GET', url: '/api/locations/countries' });
    expect(response.statusCode).toBe(401);
    expect(errorBody(response).error.code).toBe('UNAUTHENTICATED');
  });

  it('lists the states of a country, normalising the country code', async () => {
    const app = makeApp();
    const user = await registerUser(app);

    const response = await app.inject({
      method: 'GET',
      url: `/api/locations/countries/${TEST_LOCATION.countryCode.toLowerCase()}/states`,
      headers: { cookie: user.cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json<StateOption[]>()).toEqual([
      { code: TEST_LOCATION.stateCode, name: TEST_LOCATION.state },
    ]);
  });

  it('returns 404 for an unknown country', async () => {
    const app = makeApp();
    const user = await registerUser(app);

    const response = await app.inject({
      method: 'GET',
      url: '/api/locations/countries/ZZ/states',
      headers: { cookie: user.cookie },
    });

    expect(response.statusCode).toBe(404);
    expect(errorBody(response).error.code).toBe('NOT_FOUND');
  });

  it('lists the cities of a state', async () => {
    const app = makeApp();
    const user = await registerUser(app);

    const response = await app.inject({
      method: 'GET',
      url: `/api/locations/countries/${TEST_LOCATION.countryCode}/states/${TEST_LOCATION.stateCode}/cities`,
      headers: { cookie: user.cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json<CityOption[]>()).toEqual([
      { id: TEST_LOCATION.cityId, name: TEST_LOCATION.city },
    ]);
  });

  it('returns 404 for an unknown state or city parent', async () => {
    const app = makeApp();
    const user = await registerUser(app);

    const unknownState = await app.inject({
      method: 'GET',
      url: `/api/locations/countries/${TEST_LOCATION.countryCode}/states/NOPE/cities`,
      headers: { cookie: user.cookie },
    });
    expect(unknownState.statusCode).toBe(404);

    const unknownCountry = await app.inject({
      method: 'GET',
      url: `/api/locations/countries/ZZ/states/${TEST_LOCATION.stateCode}/cities`,
      headers: { cookie: user.cookie },
    });
    expect(unknownCountry.statusCode).toBe(404);
  });
});

describe('PATCH /api/me location', () => {
  it('resolves and stores a picked location, returning the DTO', async () => {
    const app = makeApp();
    const user = await registerUser(app);

    const response = await app.inject({
      method: 'PATCH',
      url: '/api/me',
      payload: { location: LOCATION_INPUT },
      headers: { origin: ORIGIN, cookie: user.cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json<AuthResponse>().user.location).toEqual(TEST_LOCATION);

    const me = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: user.cookie },
    });
    expect(me.json<AuthResponse>().user.location).toEqual(TEST_LOCATION);
  });

  it('clears the location with null', async () => {
    const app = makeApp();
    const user = await registerUser(app);
    await app.inject({
      method: 'PATCH',
      url: '/api/me',
      payload: { location: LOCATION_INPUT },
      headers: { origin: ORIGIN, cookie: user.cookie },
    });

    const response = await app.inject({
      method: 'PATCH',
      url: '/api/me',
      payload: { location: null },
      headers: { origin: ORIGIN, cookie: user.cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json<AuthResponse>().user.location).toBeNull();
  });

  it('rejects a location the dataset does not know', async () => {
    const app = makeApp();
    const user = await registerUser(app);

    const response = await app.inject({
      method: 'PATCH',
      url: '/api/me',
      payload: { location: { ...LOCATION_INPUT, cityId: 999 } },
      headers: { origin: ORIGIN, cookie: user.cookie },
    });

    expect(response.statusCode).toBe(400);
    expect(errorBody(response).error.fields?.cityId).toBeTruthy();
  });
});

// The real bundled dataset, exercised directly (no HTTP, no stub): the gaps the picker
// relies on are a country with no states, states with no cities, and the coordinate
// fallback up the levels.
describe('country-state-city directory dataset gaps', () => {
  const directory = createCountryStateCityDirectory();

  // Returns the field errors a rejected resolve reports, so the assertions stay terse.
  async function fieldsOf(input: LocationInput): Promise<Record<string, string> | undefined> {
    try {
      await directory.resolve(input);
    } catch (error) {
      if (error instanceof AppError) {
        return error.fields;
      }
      throw error;
    }
    throw new Error('expected resolve to reject');
  }

  it('resolves a country with no states at country level', async () => {
    expect(await directory.states('VA')).toEqual([]);
    expect(await directory.resolve({ countryCode: 'va', stateCode: null, cityId: null })).toEqual({
      countryCode: 'VA',
      country: 'Vatican City State (Holy See)',
      stateCode: null,
      state: null,
      cityId: null,
      city: null,
      latitude: 41.9,
      longitude: 12.45,
    });
  });

  it('resolves a state with no cities at state level', async () => {
    expect(await directory.cities('FR', 'BRE')).toEqual([]);
    expect(await directory.resolve({ countryCode: 'FR', stateCode: 'BRE', cityId: null })).toEqual({
      countryCode: 'FR',
      country: 'France',
      stateCode: 'BRE',
      state: 'Bretagne',
      cityId: null,
      city: null,
      latitude: 48.2640845,
      longitude: -2.9202408,
    });
  });

  it('falls back to the country coordinates when a state carries none', async () => {
    const resolved = await directory.resolve({ countryCode: 'US', stateCode: 'AE', cityId: null });
    expect(resolved.state).toBe('Armed Forces Europe');
    expect(resolved.latitude).toBe(38);
    expect(resolved.longitude).toBe(-97);
  });

  it('rejects a state picked for a country that has none', async () => {
    expect(await fieldsOf({ countryCode: 'VA', stateCode: 'VA-1', cityId: null })).toEqual({
      stateCode: 'Choose a state',
    });
  });

  it('rejects a city picked for a state that has none', async () => {
    expect(await fieldsOf({ countryCode: 'FR', stateCode: 'BRE', cityId: 1 })).toEqual({
      cityId: 'Choose a city',
    });
  });

  it('rejects an unknown country or state', async () => {
    expect(await fieldsOf({ countryCode: 'ZZ', stateCode: null, cityId: null })).toEqual({
      countryCode: 'Choose a country',
    });
    expect(await fieldsOf({ countryCode: 'FR', stateCode: 'ZZ', cityId: null })).toEqual({
      stateCode: 'Choose a state',
    });
  });
});
