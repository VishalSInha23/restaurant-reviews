import { placeKey, type LocationDto } from '@restaurants/core';
import { eq } from 'drizzle-orm';
import type { DbHandle } from '../../db/client';
import { location } from '../../db/schema';

// The shared selection every query spreads next to its own columns. Nested selects collapse
// to a surprising shape at a left-join miss, so the columns stay flat here. It lives in the
// data layer (with `location-row`'s `LocationRow`, its result type) so nothing outside a
// repository builds a Drizzle selection.
export const locationSelection = {
  countryCode: location.countryCode,
  country: location.country,
  stateCode: location.stateCode,
  state: location.state,
  cityId: location.cityId,
  city: location.city,
  latitude: location.latitude,
  longitude: location.longitude,
} as const;

// Gets the `location` row for a resolved place, inserting it the first time it is used. The
// row is shared by every entity in the same place (a user and each restaurant there point at
// it). `place_key` is unique, so a concurrent insert is a no-op and both callers then read
// the same id; rows are never deleted, so a lookup after `onConflictDoNothing` always finds
// one. Pass a transaction handle when the caller must keep the write atomic with its own.
export async function findOrCreateLocation(db: DbHandle, resolved: LocationDto): Promise<number> {
  const key = placeKey(resolved);
  await db
    .insert(location)
    .values({
      placeKey: key,
      countryCode: resolved.countryCode,
      country: resolved.country,
      stateCode: resolved.stateCode,
      state: resolved.state,
      cityId: resolved.cityId,
      city: resolved.city,
      latitude: resolved.latitude,
      longitude: resolved.longitude,
    })
    .onConflictDoNothing({ target: location.placeKey });

  const rows = await db
    .select({ id: location.id })
    .from(location)
    .where(eq(location.placeKey, key))
    .limit(1);
  const id = rows[0]?.id;
  if (id === undefined) {
    throw new Error('findOrCreateLocation returned no row');
  }
  return id;
}
