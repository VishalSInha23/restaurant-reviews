import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from 'fastify';
import { eq, sql } from 'drizzle-orm';
import type { Role } from '@restaurants/core';
import type { Db } from '../../src/db/client';
import { restaurant, role, userRole } from '../../src/db/schema';
import { ORIGIN } from './auth';

export const DEFAULT_REVIEW = { rating: 4, comment: 'Great food' } as const;

// Posts a review through the API. `restaurantId` also accepts a raw string so tests can
// exercise malformed ids, and the payload type is the inject payload so validation tests
// can send malformed bodies (a string rating, ...) without casts.
export async function postReview(
  app: FastifyInstance,
  cookie: string,
  restaurantId: number | string,
  body: InjectOptions['payload'] = DEFAULT_REVIEW,
): Promise<LightMyRequestResponse> {
  return app.inject({
    method: 'POST',
    url: `/api/restaurants/${restaurantId}/reviews`,
    payload: body,
    headers: { origin: ORIGIN, cookie },
  });
}

// PATCH /restaurants/:id/reviews/:reviewId. Ids accept strings so malformed params can be
// exercised; the body is the inject payload for the same reason as postReview.
export async function patchReview(
  app: FastifyInstance,
  cookie: string,
  restaurantId: number | string,
  reviewId: number | string,
  body: InjectOptions['payload'],
): Promise<LightMyRequestResponse> {
  return app.inject({
    method: 'PATCH',
    url: `/api/restaurants/${restaurantId}/reviews/${reviewId}`,
    payload: body,
    headers: { origin: ORIGIN, cookie },
  });
}

// DELETE /restaurants/:id/reviews/:reviewId.
export async function deleteReview(
  app: FastifyInstance,
  cookie: string,
  restaurantId: number | string,
  reviewId: number | string,
): Promise<LightMyRequestResponse> {
  return app.inject({
    method: 'DELETE',
    url: `/api/restaurants/${restaurantId}/reviews/${reviewId}`,
    headers: { origin: ORIGIN, cookie },
  });
}

// Moves a review's `created_at` into the past, so tests can exercise a closed edit window
// without waiting. Postgres computes the timestamp.
export async function backdateReview(db: Db, reviewId: number, minutes: number): Promise<void> {
  await db.execute(
    sql`UPDATE review SET created_at = now() - (${minutes} * interval '1 minute') WHERE id = ${reviewId}`,
  );
}

// Attaches a second role to an existing user, e.g. to build a user who is both OWNER and
// REVIEWER. Sessions load permissions per request, so this applies immediately.
export async function grantRole(db: Db, userId: number, roleName: Role): Promise<void> {
  const rows = await db.select({ id: role.id }).from(role).where(eq(role.name, roleName));
  const roleId = rows[0]?.id;
  if (roleId === undefined) {
    throw new Error(`role "${roleName}" not found`);
  }
  await db.insert(userRole).values({ userId, roleId });
}

export interface Aggregate {
  ratingSum: number;
  reviewCount: number;
  avgRating: number | null;
  updatedAt: Date;
}

export async function getAggregate(db: Db, restaurantId: number): Promise<Aggregate> {
  const rows = await db
    .select({
      ratingSum: restaurant.ratingSum,
      reviewCount: restaurant.reviewCount,
      avgRating: restaurant.avgRating,
      updatedAt: restaurant.updatedAt,
    })
    .from(restaurant)
    .where(eq(restaurant.id, restaurantId));

  const row = rows[0];
  if (row === undefined) {
    throw new Error(`restaurant ${restaurantId} not found`);
  }
  return row;
}
