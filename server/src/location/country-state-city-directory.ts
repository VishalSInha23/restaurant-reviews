import {
  getCitiesOfState,
  getCityById,
  getCountries,
  getStatesOfCountry,
} from '@countrystatecity/countries';
import type { LocationInput } from '@restaurants/core';
import { badRequest } from '../lib/errors';
import type { LocationDirectory } from './location-directory';

// The dataset's coordinates arrive as strings, and some states (e.g. `US/AE`) have neither.
type Coordinates = { latitude: string | null; longitude: string | null };

// Walks the levels from most to least specific and uses the first finite pair. A country
// always carries coordinates, so a resolved location always has them.
function coordinates(...sources: Coordinates[]): { latitude: number; longitude: number } {
  for (const source of sources) {
    if (source.latitude === null || source.longitude === null) {
      continue;
    }
    const latitude = Number(source.latitude);
    const longitude = Number(source.longitude);
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
      return { latitude, longitude };
    }
  }
  throw new Error('location dataset row without coordinates');
}

// The dataset is static and bundled, so the country list is loaded once per app. The list is
// used instead of `getCountryByCode` for membership checks: the latter returns null for
// countries that exist but ship no state file (e.g. Vatican City), which would make them
// indistinguishable from unknown codes.
export function createCountryStateCityDirectory(): LocationDirectory {
  let countryCache: Awaited<ReturnType<typeof getCountries>> | null = null;

  async function loadCountries() {
    if (countryCache === null) {
      countryCache = await getCountries();
    }
    return countryCache;
  }

  return {
    async countries() {
      const all = await loadCountries();
      return all.map((country) => ({ code: country.iso2, name: country.name }));
    },

    async states(countryCode) {
      const code = countryCode.toUpperCase();
      const all = await loadCountries();
      if (!all.some((country) => country.iso2 === code)) {
        return null;
      }
      const states = await getStatesOfCountry(code);
      return states.map((state) => ({ code: state.iso2, name: state.name }));
    },

    async cities(countryCode, stateCode) {
      const code = countryCode.toUpperCase();
      const all = await loadCountries();
      if (!all.some((country) => country.iso2 === code)) {
        return null;
      }
      const states = await getStatesOfCountry(code);
      if (!states.some((state) => state.iso2 === stateCode)) {
        return null;
      }
      const cities = await getCitiesOfState(code, stateCode);
      return cities.map((city) => ({ id: city.id, name: city.name }));
    },

    async resolve(input: LocationInput) {
      const code = input.countryCode.toUpperCase();
      const all = await loadCountries();
      const country = all.find((item) => item.iso2 === code);
      if (country === undefined) {
        throw badRequest('Invalid input', { countryCode: 'Choose a country' });
      }

      const states = await getStatesOfCountry(code);

      // No state picked: valid only for a country the dataset ships no states for.
      if (input.stateCode === null) {
        if (states.length > 0 || input.cityId !== null) {
          throw badRequest('Invalid input', { stateCode: 'Choose a state' });
        }
        return {
          countryCode: country.iso2,
          country: country.name,
          stateCode: null,
          state: null,
          cityId: null,
          city: null,
          ...coordinates(country),
        };
      }

      const state = states.find((item) => item.iso2 === input.stateCode);
      if (state === undefined) {
        throw badRequest('Invalid input', { stateCode: 'Choose a state' });
      }

      // No city picked: valid only for a state the dataset ships no cities for.
      if (input.cityId === null) {
        const cities = await getCitiesOfState(code, state.iso2);
        if (cities.length > 0) {
          throw badRequest('Invalid input', { cityId: 'Choose a city' });
        }
        return {
          countryCode: country.iso2,
          country: country.name,
          stateCode: state.iso2,
          state: state.name,
          cityId: null,
          city: null,
          ...coordinates(state, country),
        };
      }

      const city = await getCityById(code, state.iso2, input.cityId);
      if (city === null || city.country_code !== code || city.state_code !== state.iso2) {
        throw badRequest('Invalid input', { cityId: 'Choose a city' });
      }
      return {
        countryCode: country.iso2,
        country: country.name,
        stateCode: state.iso2,
        state: state.name,
        cityId: city.id,
        city: city.name,
        ...coordinates(city, state, country),
      };
    },
  };
}
