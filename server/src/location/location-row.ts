import type { LocationDto } from '@restaurants/core';

// The `location` columns as they arrive from a (left) join, all nullable: a row with no
// joined location comes back all-null, and even a real row leaves `state_code`/`city_id`
// null when the place has no such level (a country without states, a state without cities).
export interface LocationRow {
  countryCode: string | null;
  country: string | null;
  stateCode: string | null;
  state: string | null;
  cityId: number | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
}

// Rebuilds the location DTO from a joined row. Only the parts every `location` row carries
// are required; a no-location row is all-null and maps to null. The state and city parts are
// passed through, null when the place has no such level.
export function toLocationDto(row: LocationRow): LocationDto | null {
  if (
    row.countryCode === null ||
    row.country === null ||
    row.latitude === null ||
    row.longitude === null
  ) {
    return null;
  }
  return {
    countryCode: row.countryCode,
    country: row.country,
    stateCode: row.stateCode,
    state: row.state,
    cityId: row.cityId,
    city: row.city,
    latitude: row.latitude,
    longitude: row.longitude,
  };
}
