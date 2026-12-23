import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { CUISINES, PERMISSION_KEYS } from '@restaurants/core';
import type { Db } from '../src/db/client';
import { appUser, permission, restaurant, review, role, rolePermission } from '../src/db/schema';
import { createTestDb, truncateData } from './helpers/db';

const { db, pool } = createTestDb();

afterAll(async () => {
  await pool.end();
});

// Postgres errors surface as DrizzleQueryError, with the original pg DatabaseError (and its
// SQLSTATE `code`) on `cause`.
function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const candidate = error as { code?: unknown; cause?: unknown };
  if (typeof candidate.code === 'string') {
    return candidate.code;
  }
  if (typeof candidate.cause === 'object' && candidate.cause !== null) {
    const code = (candidate.cause as { code?: unknown }).code;
    if (typeof code === 'string') {
      return code;
    }
  }
  return undefined;
}

async function expectPgError(operation: Promise<unknown>, code: string): Promise<void> {
  let caught: unknown;
  try {
    await operation;
  } catch (error) {
    caught = error;
  }
  expect(caught, 'expected the query to reject').toBeDefined();
  expect(errorCode(caught)).toBe(code);
}

async function insertUser(email: string): Promise<number> {
  const rows = await db
    .insert(appUser)
    .values({ email, name: 'Tester', passwordHash: 'hash' })
    .returning({ id: appUser.id });
  const row = rows[0];
  if (row === undefined) {
    throw new Error('insert returned no row');
  }
  return row.id;
}

async function insertRestaurant(
  ownerId: number,
  values: Partial<typeof restaurant.$inferInsert> = {},
): Promise<number> {
  const rows = await db
    .insert(restaurant)
    .values({
      ownerId,
      title: 'Test Kitchen',
      description: 'A place to test.',
      cuisine: 'italian',
      address: '1 Main St',
      ...values,
    })
    .returning({ id: restaurant.id });
  const row = rows[0];
  if (row === undefined) {
    throw new Error('insert returned no row');
  }
  return row.id;
}

async function insertReview(restaurantId: number, userId: number, rating: number): Promise<void> {
  await db.insert(review).values({ restaurantId, userId, rating, comment: 'Tasty.' });
}

beforeEach(async () => {
  await truncateData(db);
});

describe('reference data', () => {
  it('contains exactly REVIEWER and OWNER, both self-assignable', async () => {
    const rows = await db.select().from(role).orderBy(role.name);

    expect(rows.map((row) => row.name).sort()).toEqual(['OWNER', 'REVIEWER']);
    expect(rows.every((row) => row.selfAssignable)).toBe(true);
  });

  it('contains exactly the core permission keys', async () => {
    const rows = await db.select({ key: permission.key }).from(permission);

    expect(rows.map((row) => row.key).sort()).toEqual([...PERMISSION_KEYS].sort());
  });

  it('maps roles to the permissions from the spec', async () => {
    const rows = await db
      .select({ role: role.name, permission: permission.key })
      .from(rolePermission)
      .innerJoin(role, eq(rolePermission.roleId, role.id))
      .innerJoin(permission, eq(rolePermission.permissionId, permission.id));

    const byRole = new Map<string, string[]>();
    for (const row of rows) {
      const list = byRole.get(row.role) ?? [];
      list.push(row.permission);
      byRole.set(row.role, list);
    }
    for (const list of byRole.values()) {
      list.sort();
    }

    expect(Object.fromEntries(byRole)).toEqual({
      REVIEWER: ['restaurant.read', 'review.create', 'review.delete.own', 'review.update.own'],
      OWNER: [
        'restaurant.create',
        'restaurant.delete.own',
        'restaurant.read',
        'restaurant.update.own',
      ],
    });
  });
});

describe('enums', () => {
  it('defines the cuisine enum exactly like core CUISINES', async () => {
    const { rows } = await pool.query<{ value: string }>(
      'SELECT unnest(enum_range(NULL::cuisine)) AS value',
    );

    expect(rows.map((row) => row.value)).toEqual([...CUISINES]);
  });
});

describe('indexes', () => {
  // `pg_indexes.indexdef` renders plain columns as `ASC NULLS LAST` and `.desc()` as
  // `DESC NULLS LAST`; asserting the parenthesised column list pins column order too.
  const expected: Record<string, string> = {
    restaurant_rating_desc_idx: '(avg_rating DESC NULLS LAST, id)',
    restaurant_rating_asc_idx: '(avg_rating, id)',
    restaurant_cuisine_rating_desc_idx: '(cuisine, avg_rating DESC NULLS LAST, id)',
    restaurant_cuisine_rating_asc_idx: '(cuisine, avg_rating, id)',
    restaurant_owner_created_idx: '(owner_id, created_at DESC NULLS LAST, id)',
    review_restaurant_created_idx: '(restaurant_id, created_at DESC NULLS LAST, id)',
    session_user_id_idx: '(user_id)',
  };

  it('matches the list orders', async () => {
    const { rows } = await pool.query<{ indexname: string; indexdef: string }>(
      "SELECT indexname, indexdef FROM pg_indexes WHERE tablename IN ('restaurant', 'review', 'session')",
    );
    const defs = new Map(rows.map((row) => [row.indexname, row.indexdef]));

    for (const [name, columns] of Object.entries(expected)) {
      const def = defs.get(name);
      expect(def, `missing index ${name}`).toBeDefined();
      expect(def).toContain(columns);
    }
  });
});

describe('identity ids', () => {
  it('generates increasing integer ids', async () => {
    const ownerId = await insertUser('identity@example.com');
    const first = await insertRestaurant(ownerId);
    const second = await insertRestaurant(ownerId, { title: 'Second Kitchen' });

    expect(Number.isInteger(first)).toBe(true);
    expect(second).toBeGreaterThan(first);
  });

  it('rejects an explicit id because the identity is ALWAYS', async () => {
    const ownerId = await insertUser('explicit@example.com');

    // The identity column is omitted from the insert type, so this goes through raw SQL.
    await expectPgError(
      db.execute(
        sql`INSERT INTO restaurant (id, owner_id, title, description, cuisine, address) VALUES (5000, ${ownerId}, 'Forced', 'x', 'thai', '3 Main St')`,
      ),
      '428C9',
    );
  });
});

describe('constraints', () => {
  it('rejects a duplicate user email with 23505', async () => {
    await insertUser('duplicate@example.com');

    await expectPgError(
      db
        .insert(appUser)
        .values({ email: 'duplicate@example.com', name: 'Other', passwordHash: 'h' }),
      '23505',
    );
  });

  it('rejects a review rating outside 1..5 with 23514', async () => {
    const ownerId = await insertUser('rater@example.com');
    const restaurantId = await insertRestaurant(ownerId);

    await expectPgError(
      db.insert(review).values({
        restaurantId,
        userId: ownerId,
        rating: 6,
        comment: 'Too good.',
      }),
      '23514',
    );
  });

  it('rejects a second review by the same user for the same restaurant with 23505', async () => {
    const ownerId = await insertUser('reviewer@example.com');
    const restaurantId = await insertRestaurant(ownerId);

    await insertReview(restaurantId, ownerId, 4);

    await expectPgError(
      db.insert(review).values({
        restaurantId,
        userId: ownerId,
        rating: 5,
        comment: 'Again.',
      }),
      '23505',
    );
  });

  it('rejects inconsistent aggregates with 23514', async () => {
    const ownerId = await insertUser('owner@example.com');

    await expectPgError(
      db.insert(restaurant).values({
        ownerId,
        title: 'Inconsistent',
        description: 'x',
        cuisine: 'thai',
        address: '2 Main St',
        reviewCount: 1,
        ratingSum: 5,
        avgRating: null,
      }),
      '23514',
    );
  });

  it('cascades reviews when a restaurant is deleted', async () => {
    const ownerId = await insertUser('cascade@example.com');
    const restaurantId = await insertRestaurant(ownerId);
    await insertReview(restaurantId, ownerId, 5);

    await db.delete(restaurant).where(eq(restaurant.id, restaurantId));

    const remaining = await db.select().from(review).where(eq(review.restaurantId, restaurantId));
    expect(remaining).toHaveLength(0);
  });
});

describe('audit columns', () => {
  it('nulls created_by/updated_by when the auditing user is deleted', async () => {
    const ownerId = await insertUser('owner-audit@example.com');
    const creatorId = await insertUser('creator-audit@example.com');
    const restaurantId = await insertRestaurant(ownerId, {
      createdBy: creatorId,
      updatedBy: creatorId,
    });

    await db.delete(appUser).where(eq(appUser.id, creatorId));

    const rows = await db
      .select({
        id: restaurant.id,
        createdBy: restaurant.createdBy,
        updatedBy: restaurant.updatedBy,
      })
      .from(restaurant)
      .where(eq(restaurant.id, restaurantId));

    expect(rows).toHaveLength(1);
    expect(rows[0]?.createdBy).toBeNull();
    expect(rows[0]?.updatedBy).toBeNull();
  });
});

describe('truncateData', () => {
  it('clears data tables but keeps reference data', async () => {
    const ownerId = await insertUser('wipe@example.com');
    await insertRestaurant(ownerId);

    await truncateData(db);

    const [userRows, roleRows, permissionRows, rolePermissionRows] = await Promise.all([
      db.select().from(appUser),
      db.select().from(role),
      db.select().from(permission),
      db.select().from(rolePermission),
    ]);

    expect(userRows).toHaveLength(0);
    expect(roleRows.map((row) => row.name).sort()).toEqual(['OWNER', 'REVIEWER']);
    expect(permissionRows).toHaveLength(PERMISSION_KEYS.length);
    // REVIEWER: 4 permissions, OWNER: 4 permissions.
    expect(rolePermissionRows).toHaveLength(8);
  });
});
