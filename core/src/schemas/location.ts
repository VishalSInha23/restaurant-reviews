import { z } from 'zod';
import { LIMITS } from '../constants';

// A location picked from the bundled countries/states/cities dataset. Only the dataset's own
// identifiers travel between the app and the server; the human-readable names and the
// coordinates are resolved and denormalized onto the shared `location` row by the server.
//
// `stateCode` and `cityId` are nullable: the dataset has countries without states (Vatican
// City) and states without cities (`FR/BRE`, `US/AE`). A null part means "no such level".
// The object-level error makes an incomplete picker value (reported as `null`) read as
// "Choose a location" rather than a generic type error.
export const locationInputSchema = z.object(
  {
    countryCode: z
      .string({ error: 'Choose a country' })
      .trim()
      .length(LIMITS.countryCodeMax, 'Choose a country')
      .transform((value) => value.toUpperCase()),
    stateCode: z
      .string({ error: 'Choose a state' })
      .trim()
      .min(1, 'Choose a state')
      .max(LIMITS.stateCodeMax, `Must be at most ${LIMITS.stateCodeMax} characters`)
      .nullable(),
    cityId: z.number({ error: 'Choose a city' }).int().positive('Choose a city').nullable(),
  },
  { error: 'Choose a location' },
);
export type LocationInput = z.infer<typeof locationInputSchema>;

// A resolved location: the identifiers plus the display names and coordinates the server
// stores alongside them. `countryCode`, `country`, `latitude` and `longitude` always exist;
// the state and city parts are null for a place that has no such level.
export const locationDtoSchema = z.object({
  countryCode: z.string(),
  country: z.string(),
  stateCode: z.string().nullable(),
  state: z.string().nullable(),
  cityId: z.number().int().positive().nullable(),
  city: z.string().nullable(),
  latitude: z.number(),
  longitude: z.number(),
});
export type LocationDto = z.infer<typeof locationDtoSchema>;

// Options the `/api/locations/*` endpoints return and the picker renders.
export const countryOptionSchema = z.object({ code: z.string(), name: z.string() });
export type CountryOption = z.infer<typeof countryOptionSchema>;

export const stateOptionSchema = z.object({ code: z.string(), name: z.string() });
export type StateOption = z.infer<typeof stateOptionSchema>;

export const cityOptionSchema = z.object({ id: z.number().int().positive(), name: z.string() });
export type CityOption = z.infer<typeof cityOptionSchema>;

// The natural key of a resolved location: the parts that exist, joined with `/`
// (`IN/WB/142001`, `FR/BRE`, `VA`). A city implies its state and country, so the key is
// unambiguous. It exists because a unique constraint over (country_code, state_code,
// city_id) does not dedupe rows whose parts are NULL on most engines (NULLs compare
// distinct), and the Postgres-only `NULLS NOT DISTINCT` would break the engine boundary.
export function placeKey(location: {
  countryCode: string;
  stateCode: string | null;
  cityId: number | null;
}): string {
  const parts = [location.countryCode];
  if (location.stateCode !== null) {
    parts.push(location.stateCode);
  }
  if (location.cityId !== null) {
    parts.push(String(location.cityId));
  }
  return parts.join('/');
}

export interface FormatLocationOptions {
  // Card summaries omit the country; the detail page includes it.
  includeCountry?: boolean;
}

// "Kolkata, West Bengal" (or "Kolkata, West Bengal, India" with `includeCountry`). A null
// location, or a part that is null or empty, is simply left out. Adjacent duplicate parts
// (some cities share their state's name) are collapsed.
export function formatLocation(
  location: LocationDto | null,
  options: FormatLocationOptions = {},
): string {
  if (location === null) {
    return '';
  }
  const parts = [location.city, location.state];
  if (options.includeCountry === true) {
    parts.push(location.country);
  }
  const present = parts.filter((part): part is string => part !== null && part !== '');
  return present.filter((part, index) => part !== present[index - 1]).join(', ');
}

// The flat multipart form of a location: every value arrives as a string and an empty value
// means "not set". Used by the restaurant create/update multipart bodies.
export const locationFieldsSchema = z.object({
  countryCode: z.string().optional(),
  stateCode: z.string().optional(),
  cityId: z.string().optional(),
});
export type LocationFields = z.infer<typeof locationFieldsSchema>;

// Turns the flat multipart strings into a structured `LocationInput`. All three blank means
// the caller sent no location (undefined). The country is required; a blank state or city
// means that level does not exist (null), not an error. Codes are not checked against the
// dataset here: that is the server's `LocationDirectory.resolve`.
export function readLocationFields(
  fields: LocationFields,
  ctx: z.RefinementCtx,
): LocationInput | undefined {
  const countryCode = (fields.countryCode ?? '').trim();
  const stateCode = (fields.stateCode ?? '').trim();
  const cityId = (fields.cityId ?? '').trim();

  if (countryCode === '' && stateCode === '' && cityId === '') {
    return undefined;
  }

  let valid = true;
  if (!/^[A-Za-z]{2}$/.test(countryCode)) {
    ctx.addIssue({ code: 'custom', path: ['countryCode'], message: 'Choose a country' });
    valid = false;
  }
  if (stateCode !== '' && stateCode.length > LIMITS.stateCodeMax) {
    ctx.addIssue({ code: 'custom', path: ['stateCode'], message: 'Choose a state' });
    valid = false;
  }
  if (cityId !== '' && !/^[1-9][0-9]*$/.test(cityId)) {
    ctx.addIssue({ code: 'custom', path: ['cityId'], message: 'Choose a city' });
    valid = false;
  }
  if (!valid) {
    return undefined;
  }

  return {
    countryCode: countryCode.toUpperCase(),
    stateCode: stateCode === '' ? null : stateCode,
    cityId: cityId === '' ? null : Number(cityId),
  };
}
