import { CUISINES } from '@restaurants/core';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  customType,
  doublePrecision,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  varchar,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

// `drizzle-orm/pg-core` has no `bytea` column, so the session secret hash gets a custom
// type. It round-trips as a Node Buffer on both read and write.
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

export const cuisineEnum = pgEnum('cuisine', CUISINES);
export const userStatusEnum = pgEnum('user_status', ['active', 'suspended']);

// Auto-increment identity id shared by the bigint-id tables (app_user, restaurant, review).
const identityId = () => bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity();

const createdAt = timestamp('created_at', { withTimezone: true, mode: 'date' })
  .notNull()
  .defaultNow();

// No `$onUpdate`: `updated_at` marks content edits only, and those are set explicitly by
// the service layer. A hook here would also bump it on derived/system writes (the review
// rating aggregate, the lazy password upgrade).
const updatedAt = timestamp('updated_at', { withTimezone: true, mode: 'date' })
  .notNull()
  .defaultNow();

// Audit FK to app_user. Nullable and SET NULL so deleting a user never blocks or cascades
// content; the self-reference on app_user.updated_by uses the callback form with AnyPgColumn.
const createdBy = () =>
  bigint('created_by', { mode: 'number' }).references((): AnyPgColumn => appUser.id, {
    onDelete: 'set null',
  });

const updatedBy = () =>
  bigint('updated_by', { mode: 'number' }).references((): AnyPgColumn => appUser.id, {
    onDelete: 'set null',
  });

// One row per distinct place that has actually been used, shared by every entity in it (two
// restaurants and a user in Kolkata point at the same row). Rows are added on demand by the
// location repository and are never deleted (the FKs below are ON DELETE RESTRICT). `place_key`
// is the natural key built by core `placeKey`; its unique constraint is itself the index every
// get-or-create lookup uses, so there is deliberately no second index on that column.
export const location = pgTable(
  'location',
  {
    id: identityId(),
    placeKey: varchar('place_key', { length: 32 }).notNull(),
    countryCode: varchar('country_code', { length: 2 }).notNull(),
    country: varchar('country', { length: 100 }).notNull(),
    stateCode: varchar('state_code', { length: 10 }),
    state: varchar('state', { length: 100 }),
    cityId: integer('city_id'),
    city: varchar('city', { length: 80 }),
    latitude: doublePrecision('latitude').notNull(),
    longitude: doublePrecision('longitude').notNull(),
    createdAt,
  },
  (t) => [
    unique('location_place_key_unique').on(t.placeKey),
    index('location_country_state_idx').on(t.countryCode, t.stateCode),
    index('location_city_id_idx').on(t.cityId),
  ],
);

// `user` is a reserved word in SQL, so the table is `app_user`.
export const appUser = pgTable(
  'app_user',
  {
    id: identityId(),
    email: varchar('email', { length: 254 }).notNull().unique(),
    name: varchar('name', { length: 100 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    // Base name of the stored avatar variants (see 05-api.md Images), or null when the user
    // has no avatar. Only the key is stored; the URLs are derived by the storage driver.
    avatarKey: varchar('avatar_key', { length: 100 }),
    // The user's chosen home location, or null when none is set (see 03-data-model). Shared
    // with restaurants through the `location` table; used by the list's "Nearest first" sort.
    locationId: bigint('location_id', { mode: 'number' }).references(() => location.id, {
      onDelete: 'restrict',
    }),
    status: userStatusEnum('status').notNull().default('active'),
    createdAt,
    updatedAt,
    updatedBy: updatedBy(),
  },
  (t) => [index('app_user_location_id_idx').on(t.locationId)],
);

export const role = pgTable('role', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  name: varchar('name', { length: 32 }).notNull().unique(),
  selfAssignable: boolean('self_assignable').notNull().default(false),
});

export const permission = pgTable('permission', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  key: varchar('key', { length: 64 }).notNull().unique(),
  description: text('description').notNull(),
});

export const rolePermission = pgTable(
  'role_permission',
  {
    roleId: integer('role_id')
      .notNull()
      .references(() => role.id, { onDelete: 'cascade' }),
    permissionId: integer('permission_id')
      .notNull()
      .references(() => permission.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permissionId] })],
);

export const userRole = pgTable(
  'user_role',
  {
    userId: bigint('user_id', { mode: 'number' })
      .notNull()
      .references(() => appUser.id, { onDelete: 'cascade' }),
    roleId: integer('role_id')
      .notNull()
      .references(() => role.id, { onDelete: 'restrict' }),
    createdAt,
    createdBy: createdBy(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.roleId] })],
);

export const session = pgTable(
  'session',
  {
    id: text('id').primaryKey(),
    secretHash: bytea('secret_hash').notNull(),
    userId: bigint('user_id', { mode: 'number' })
      .notNull()
      .references(() => appUser.id, { onDelete: 'cascade' }),
    createdAt,
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    userAgent: varchar('user_agent', { length: 512 }),
    ip: varchar('ip', { length: 64 }),
  },
  (t) => [index('session_user_id_idx').on(t.userId)],
);

export const restaurant = pgTable(
  'restaurant',
  {
    id: identityId(),
    ownerId: bigint('owner_id', { mode: 'number' })
      .notNull()
      .references(() => appUser.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 120 }).notNull(),
    description: text('description').notNull(),
    cuisine: cuisineEnum('cuisine').notNull(),
    // Optional: a blank/whitespace address is stored as null, and the detail page hides the
    // line when there is none.
    address: varchar('address', { length: 200 }),
    // The structured location the restaurant was picked in, shared through the `location`
    // table (see 03-data-model). Null for restaurants created before locations existed (or
    // cleared later). "Nearest first" ranks rows by how much of this location they share
    // with the viewer's.
    locationId: bigint('location_id', { mode: 'number' }).references(() => location.id, {
      onDelete: 'restrict',
    }),
    imageKey: varchar('image_key', { length: 100 }),
    ratingSum: integer('rating_sum').notNull().default(0),
    reviewCount: integer('review_count').notNull().default(0),
    avgRating: numeric('avg_rating', { precision: 3, scale: 2, mode: 'number' }),
    createdAt,
    updatedAt,
    createdBy: createdBy(),
    updatedBy: updatedBy(),
  },
  (t) => [
    check('restaurant_rating_sum_check', sql`${t.ratingSum} >= 0`),
    check('restaurant_review_count_check', sql`${t.reviewCount} >= 0`),
    check(
      'restaurant_avg_rating_check',
      sql`${t.avgRating} IS NULL OR ${t.avgRating} BETWEEN 1 AND 5`,
    ),
    check(
      'restaurant_rating_consistency',
      sql`(${t.reviewCount} = 0 AND ${t.ratingSum} = 0 AND ${t.avgRating} IS NULL) OR (${t.reviewCount} > 0 AND ${t.avgRating} IS NOT NULL)`,
    ),
    index('restaurant_rating_desc_idx').on(t.avgRating.desc(), t.id),
    index('restaurant_rating_asc_idx').on(t.avgRating, t.id),
    index('restaurant_cuisine_rating_desc_idx').on(t.cuisine, t.avgRating.desc(), t.id),
    index('restaurant_cuisine_rating_asc_idx').on(t.cuisine, t.avgRating, t.id),
    index('restaurant_owner_created_idx').on(t.ownerId, t.createdAt.desc(), t.id),
    index('restaurant_location_id_idx').on(t.locationId),
  ],
);

export const review = pgTable(
  'review',
  {
    id: identityId(),
    restaurantId: bigint('restaurant_id', { mode: 'number' })
      .notNull()
      .references(() => restaurant.id, { onDelete: 'cascade' }),
    userId: bigint('user_id', { mode: 'number' })
      .notNull()
      .references(() => appUser.id, { onDelete: 'cascade' }),
    rating: smallint('rating').notNull(),
    comment: text('comment').notNull(),
    createdAt,
    updatedAt,
    createdBy: createdBy(),
    updatedBy: updatedBy(),
  },
  (t) => [
    check('review_rating_check', sql`${t.rating} BETWEEN 1 AND 5`),
    unique('review_restaurant_user_unique').on(t.restaurantId, t.userId),
    index('review_restaurant_created_idx').on(t.restaurantId, t.createdAt.desc(), t.id),
  ],
);

export type AppUser = typeof appUser.$inferSelect;
export type NewAppUser = typeof appUser.$inferInsert;
export type Role = typeof role.$inferSelect;
export type NewRole = typeof role.$inferInsert;
export type Permission = typeof permission.$inferSelect;
export type NewPermission = typeof permission.$inferInsert;
export type RolePermission = typeof rolePermission.$inferSelect;
export type NewRolePermission = typeof rolePermission.$inferInsert;
export type UserRole = typeof userRole.$inferSelect;
export type NewUserRole = typeof userRole.$inferInsert;
export type Session = typeof session.$inferSelect;
export type NewSession = typeof session.$inferInsert;
export type Location = typeof location.$inferSelect;
export type NewLocation = typeof location.$inferInsert;
export type Restaurant = typeof restaurant.$inferSelect;
export type NewRestaurant = typeof restaurant.$inferInsert;
export type Review = typeof review.$inferSelect;
export type NewReview = typeof review.$inferInsert;
