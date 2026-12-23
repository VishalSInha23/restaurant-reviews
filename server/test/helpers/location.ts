import type { LocationDto } from '@restaurants/core';
import { badRequest } from '../../src/lib/errors';
import type { LocationDirectory } from '../../src/location/location-directory';

// The location the test stub resolves to. Codes are deliberately short and unambiguous so
// tests can send them as multipart fields.
export const TEST_LOCATION: LocationDto = {
  countryCode: 'TS',
  country: 'Testland',
  stateCode: 'TS-1',
  state: 'Test State',
  cityId: 1,
  city: 'Testville',
  latitude: 10,
  longitude: 20,
};

// The stub only ever offers these; holding non-null copies keeps the option shapes concrete
// despite `LocationDto` allowing a null state or city.
const STUB_STATE = { code: 'TS-1', name: 'Test State' };
const STUB_CITY = { id: 1, name: 'Testville' };

// The multipart fields that resolve to `TEST_LOCATION`, for `restaurantForm` defaults.
export const TEST_LOCATION_FIELDS: Record<string, string> = {
  countryCode: TEST_LOCATION.countryCode,
  stateCode: STUB_STATE.code,
  cityId: String(STUB_CITY.id),
};

// Deterministic `LocationDirectory` for tests: one country, one state and one city, with a
// fixed resolved DTO. Injected through `BuildAppDeps` so tests never load the real dataset.
export function createStubLocationDirectory(): LocationDirectory {
  return {
    async countries() {
      return [{ code: TEST_LOCATION.countryCode, name: TEST_LOCATION.country }];
    },
    async states(countryCode) {
      if (countryCode.toUpperCase() !== TEST_LOCATION.countryCode) {
        return null;
      }
      return [{ ...STUB_STATE }];
    },
    async cities(countryCode, stateCode) {
      if (
        countryCode.toUpperCase() !== TEST_LOCATION.countryCode ||
        stateCode !== STUB_STATE.code
      ) {
        return null;
      }
      return [{ ...STUB_CITY }];
    },
    async resolve(input) {
      if (input.countryCode !== TEST_LOCATION.countryCode) {
        throw badRequest('Invalid input', { countryCode: 'Choose a country' });
      }
      if (input.stateCode !== STUB_STATE.code) {
        throw badRequest('Invalid input', { stateCode: 'Choose a state' });
      }
      if (input.cityId !== STUB_CITY.id) {
        throw badRequest('Invalid input', { cityId: 'Choose a city' });
      }
      return { ...TEST_LOCATION };
    },
  };
}
