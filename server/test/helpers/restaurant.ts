import type { FastifyInstance } from 'fastify';
import type { Cuisine, LocationDto, RestaurantDetailDto } from '@restaurants/core';
import type { Db } from '../../src/db/client';
import { restaurant } from '../../src/db/schema';
import { findOrCreateLocation } from '../../src/modules/location/repository';
import { ORIGIN } from './auth';
import { makeJpeg } from './images';
import { TEST_LOCATION_FIELDS } from './location';

export interface RestaurantFormImage {
  data: Buffer;
  type?: string;
  name?: string;
}

// Valid defaults so create tests only state the fields they care about. Cuisine `italian`
// is a real CUISINES member; the three location fields resolve through the stub directory.
const DEFAULT_FIELDS: Record<string, string> = {
  title: 'Test Restaurant',
  description: 'A restaurant created by the test suite',
  cuisine: 'italian',
  address: '1 Test Street',
  ...TEST_LOCATION_FIELDS,
};

// Builds a create/update multipart body. A sizeable (and EXIF-tagged) JPEG is attached by
// default; pass `image: null` to send no file, or an object for a specific one.
export async function restaurantForm(
  fields: Partial<Record<string, string>> = {},
  image: RestaurantFormImage | null | undefined = undefined,
): Promise<FormData> {
  const form = new FormData();
  for (const [key, value] of Object.entries({ ...DEFAULT_FIELDS, ...fields })) {
    form.append(key, value);
  }

  if (image !== null) {
    const resolved = image ?? {
      data: await makeJpeg({ width: 3000, height: 2000, withExif: true }),
    };
    form.append(
      'image',
      new Blob([resolved.data], { type: resolved.type ?? 'image/jpeg' }),
      resolved.name ?? 'photo.jpg',
    );
  }

  return form;
}

// Creates a restaurant through the API and returns its detail DTO. Throws on any non-201 so
// a broken create fails at the call site.
export async function createRestaurantViaApi(
  app: FastifyInstance,
  cookie: string,
  fields: Partial<Record<string, string>> = {},
): Promise<RestaurantDetailDto> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/restaurants',
    payload: await restaurantForm(fields),
    headers: { origin: ORIGIN, cookie },
  });
  if (response.statusCode !== 201) {
    throw new Error(`createRestaurantViaApi failed (${response.statusCode}): ${response.body}`);
  }
  return response.json<RestaurantDetailDto>();
}

export interface InsertRestaurantOptions {
  ownerId: number;
  cuisine?: Cuisine;
  title?: string;
  // Aggregates are derived exactly as the review insert does, so the rating CHECK holds.
  ratings?: number[];
  // A full resolved location, for the nearest-sort tests. Omitted -> no location.
  location?: LocationDto;
}

// Inserts a restaurant directly (no image, no review rows) for listing and cascade tests.
export async function insertRestaurant(db: Db, options: InsertRestaurantOptions): Promise<number> {
  const ratings = options.ratings ?? [];
  const reviewCount = ratings.length;
  const ratingSum = ratings.reduce((sum, rating) => sum + rating, 0);
  const avgRating = reviewCount === 0 ? null : Math.round((ratingSum / reviewCount) * 100) / 100;
  const locationId =
    options.location === undefined ? null : await findOrCreateLocation(db, options.location);

  const rows = await db
    .insert(restaurant)
    .values({
      ownerId: options.ownerId,
      title: options.title ?? 'Listed Restaurant',
      description: 'Inserted directly by the test suite',
      cuisine: options.cuisine ?? 'italian',
      address: '2 List Street',
      locationId,
      imageKey: null,
      ratingSum,
      reviewCount,
      avgRating,
      createdBy: options.ownerId,
      updatedBy: options.ownerId,
    })
    .returning({ id: restaurant.id });

  const id = rows[0]?.id;
  if (id === undefined) {
    throw new Error('insert restaurant returned no row');
  }
  return id;
}
