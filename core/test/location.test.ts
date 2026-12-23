import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  formatLocation,
  locationDtoSchema,
  locationFieldsSchema,
  locationInputSchema,
  placeKey,
  readLocationFields,
  type LocationDto,
} from '../src/index';
import { fieldMessages } from './helpers';

const kolkata: LocationDto = {
  countryCode: 'IN',
  country: 'India',
  stateCode: 'WB',
  state: 'West Bengal',
  cityId: 142001,
  city: 'Kolkata',
  latitude: 22.54111111,
  longitude: 88.33777778,
};

// A country the dataset ships no states for: the state and city parts are null.
const vatican: LocationDto = {
  countryCode: 'VA',
  country: 'Vatican City',
  stateCode: null,
  state: null,
  cityId: null,
  city: null,
  latitude: 41.9,
  longitude: 12.45,
};

// A state the dataset ships no cities for.
const brittany: LocationDto = {
  countryCode: 'FR',
  country: 'France',
  stateCode: 'BRE',
  state: 'Bretagne',
  cityId: null,
  city: null,
  latitude: 48.2640845,
  longitude: -2.9202408,
};

describe('locationInputSchema', () => {
  it('parses and uppercases a valid input', () => {
    expect(
      locationInputSchema.parse({ countryCode: 'in', stateCode: 'WB', cityId: 142001 }),
    ).toEqual({ countryCode: 'IN', stateCode: 'WB', cityId: 142001 });
  });

  it('accepts a null state and city for a place with no such levels', () => {
    expect(locationInputSchema.parse({ countryCode: 'va', stateCode: null, cityId: null })).toEqual(
      {
        countryCode: 'VA',
        stateCode: null,
        cityId: null,
      },
    );
  });

  it('rejects an empty state string (absent levels are null, not blank)', () => {
    const messages = fieldMessages(locationInputSchema, {
      countryCode: 'IN',
      stateCode: '',
      cityId: null,
    });
    expect(messages.stateCode).toBe('Choose a state');
  });

  it('reports a field message per missing piece', () => {
    const messages = fieldMessages(locationInputSchema, {
      countryCode: '',
      stateCode: null,
      cityId: null,
    });
    expect(messages.countryCode).toBe('Choose a country');
  });

  it('reports a state and city message for malformed parts', () => {
    const messages = fieldMessages(locationInputSchema, {
      countryCode: 'IT',
      stateCode: 'X'.repeat(11),
      cityId: 0,
    });
    expect(messages.stateCode).toBe(`Must be at most 10 characters`);
    expect(messages.cityId).toBe('Choose a city');
  });

  it('reads a null value as an object-level "Choose a location"', () => {
    const result = locationInputSchema.safeParse(null);
    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual([
      expect.objectContaining({ path: [], message: 'Choose a location' }),
    ]);
  });

  it('rejects a non-positive city id', () => {
    expect(
      locationInputSchema.safeParse({ countryCode: 'IN', stateCode: 'WB', cityId: -1 }).success,
    ).toBe(false);
  });
});

describe('placeKey', () => {
  it('joins the parts that exist', () => {
    expect(placeKey(kolkata)).toBe('IN/WB/142001');
    expect(placeKey(brittany)).toBe('FR/BRE');
    expect(placeKey(vatican)).toBe('VA');
  });
});

describe('locationDtoSchema', () => {
  it('parses a fully resolved location', () => {
    expect(locationDtoSchema.parse(kolkata)).toEqual(kolkata);
  });

  it('parses a country-level and a state-level location', () => {
    expect(locationDtoSchema.parse(vatican)).toEqual(vatican);
    expect(locationDtoSchema.parse(brittany)).toEqual(brittany);
  });
});

describe('formatLocation', () => {
  it('returns an empty string for no location', () => {
    expect(formatLocation(null)).toBe('');
  });

  it('joins the city and state without the country by default', () => {
    expect(formatLocation(kolkata)).toBe('Kolkata, West Bengal');
  });

  it('appends the country when asked', () => {
    expect(formatLocation(kolkata, { includeCountry: true })).toBe('Kolkata, West Bengal, India');
  });

  it('omits empty parts', () => {
    expect(formatLocation({ ...kolkata, state: '' }, { includeCountry: true })).toBe(
      'Kolkata, India',
    );
  });

  it('collapses an adjacent repeated part', () => {
    expect(formatLocation({ ...kolkata, city: 'West Bengal' })).toBe('West Bengal');
  });
});

// Small wrapper so `readLocationFields` can be exercised through a schema, the same way the
// restaurant multipart forms call it.
const flatLocationSchema = z
  .object(locationFieldsSchema.shape)
  .transform((value, ctx) => ({ location: readLocationFields(value, ctx) }));

describe('readLocationFields', () => {
  it('treats all-blank fields as no location', () => {
    expect(flatLocationSchema.parse({})).toEqual({ location: undefined });
    expect(flatLocationSchema.parse({ countryCode: '', stateCode: '', cityId: '' })).toEqual({
      location: undefined,
    });
  });

  it('parses a full set of flat fields', () => {
    expect(
      flatLocationSchema.parse({ countryCode: 'in', stateCode: 'WB', cityId: '142001' }),
    ).toEqual({ location: { countryCode: 'IN', stateCode: 'WB', cityId: 142001 } });
  });

  it('reports one issue per malformed piece', () => {
    const messages = fieldMessages(flatLocationSchema, {
      countryCode: 'I',
      stateCode: 'X'.repeat(11),
      cityId: 'x',
    });
    expect(messages.countryCode).toBe('Choose a country');
    expect(messages.stateCode).toBe('Choose a state');
    expect(messages.cityId).toBe('Choose a city');
  });

  it('treats a blank state and city as absent levels', () => {
    expect(flatLocationSchema.parse({ countryCode: 'VA' })).toEqual({
      location: { countryCode: 'VA', stateCode: null, cityId: null },
    });
    expect(flatLocationSchema.parse({ countryCode: 'FR', stateCode: 'BRE' })).toEqual({
      location: { countryCode: 'FR', stateCode: 'BRE', cityId: null },
    });
  });
});
