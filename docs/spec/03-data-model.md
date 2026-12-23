# 03. Data model

Defined in `server/src/db/schema.ts` (Drizzle), migrations in `server/drizzle/`. Migrations are append-only once shared or deployed: never edit an applied migration; change the schema and generate a new one. Columns snake_case, Drizzle properties camelCase. Table names are singular. Timestamps are `timestamptz DEFAULT now()`; `updated_at` is set by the app on content edits.

Ids: every table with its own id uses an auto-increment identity column, `id bigint GENERATED ALWAYS AS IDENTITY` (Drizzle `bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity()`; `role` and `permission` use `integer` identity). Ids are numbers in the API. Exceptions: `session.id` is random text (part of the cookie token); join tables use composite keys. Image keys stay random UUIDs (file names must be unguessable).

Audit columns: `created_by` and `updated_by` are nullable FKs to `app_user(id)` with `ON DELETE SET NULL` (audit data never blocks deleting a user or cascades content). They are set by the service layer from the authenticated user; `created_by` on insert, `updated_by` on every content update.

## Enums

- `user_status`: `active`, `suspended`
- `cuisine`: built from core `CUISINES`

## Tables

**location**: id bigint identity PK; place_key varchar(32) UNIQUE; country_code varchar(2); country varchar(100); state_code varchar(10) NULL; state varchar(100) NULL; city_id integer NULL; city varchar(80) NULL; latitude double precision; longitude double precision; created_at. One row per distinct place that has actually been used, shared by every entity in it (the restaurants and the user in Kolkata point at the same row). `place_key` is the natural key built by core `placeKey` (`IN/WB/142001`, `FR/BRE`, `VA`); its unique constraint is the index the get-or-create lookup uses, so there is no second index on that column. Indexes `location_country_state_idx (country_code, state_code)`, `location_city_id_idx (city_id)`. Rows are added on demand and never deleted (the FKs below are `ON DELETE RESTRICT`). See Location table below.

**app_user** (`user` is a reserved word in Postgres): id bigint identity PK; email varchar(254) UNIQUE (lowercased); name varchar(100); avatar_key varchar(100) NULL (base name of the stored avatar variants, see 05-api.md Images); location_id bigint NULL FK location RESTRICT (the user's home location, see Location table); password_hash text (encrypted envelope); status user_status DEFAULT 'active'; created_at; updated_at; updated_by NULL (e.g. who suspended the user). No created_by: users register themselves. Index `app_user_location_id_idx (location_id)`.

**role**: id integer identity PK; name varchar(32) UNIQUE; self_assignable boolean DEFAULT false.

**permission**: id integer identity PK; key varchar(64) UNIQUE; description text.

**role_permission**: role_id FK role CASCADE; permission_id FK permission CASCADE; PK (role_id, permission_id).

**user_role**: user_id FK app_user CASCADE; role_id FK role RESTRICT; created_at; created_by NULL (null for self-registration); PK (user_id, role_id).

**session**: id text PK; secret_hash bytea; user_id bigint FK app_user CASCADE; created_at; last_seen_at; expires_at; user_agent varchar(512) NULL; ip varchar(64) NULL. Index `session_user_id_idx (user_id)`. Expired sessions are purged periodically (see 04-auth.md).

**restaurant**: id bigint identity PK; owner_id FK app_user CASCADE; title varchar(120); description text; cuisine; address varchar(200) NULL (optional; a blank or whitespace address is normalized to null); location_id bigint NULL FK location RESTRICT (the structured location, see Location table; null for rows created before the feature or cleared later); image_key varchar(100) NULL (base name of the stored variants, see 05-api.md Images; null when the restaurant has no image); rating_sum int DEFAULT 0 CHECK >= 0; review_count int DEFAULT 0 CHECK >= 0; avg_rating numeric(3,2) NULL CHECK (NULL or 1..5); created_at; updated_at; created_by NULL; updated_by NULL.

- `owner_id` (who owns it now) and `created_by` (who created the row) are separate on purpose: ownership could be transferred later, audit history should not change.
- CHECKs: `restaurant_rating_sum_check`, `restaurant_review_count_check`, `restaurant_avg_rating_check`, and `restaurant_rating_consistency`: `(review_count = 0 AND rating_sum = 0 AND avg_rating IS NULL) OR (review_count > 0 AND avg_rating IS NOT NULL)`
- Indexes, matching the list orders (a btree read backwards turns `ASC NULLS LAST` into `DESC NULLS FIRST`, so each direction gets its own index; `id` is the tie-breaker): `restaurant_rating_desc_idx (avg_rating DESC NULLS LAST, id)`, `restaurant_rating_asc_idx (avg_rating ASC NULLS LAST, id)`, `restaurant_cuisine_rating_desc_idx (cuisine, avg_rating DESC NULLS LAST, id)`, `restaurant_cuisine_rating_asc_idx (cuisine, avg_rating ASC NULLS LAST, id)`, `restaurant_owner_created_idx (owner_id, created_at DESC, id)`, `restaurant_location_id_idx (location_id)`
- Drizzle `numeric(..., { mode: 'number' })` for avg_rating.

**review**: id bigint identity PK; restaurant_id FK restaurant CASCADE; user_id FK app_user CASCADE (the author); rating smallint CHECK `review_rating_check` 1..5; comment text; created_at; updated_at; created_by NULL; updated_by NULL.

- `review_restaurant_user_unique` UNIQUE (restaurant_id, user_id)
- Index `review_restaurant_created_idx (restaurant_id, created_at DESC, id)`

## Location table

A location is a row in `location`, shared by every entity in the same place. Each row stores the picked identifiers (`country_code`, `state_code`, `city_id`) plus the names and coordinates resolved from the offline dataset at write time (`country`, `state`, `city`, `latitude`, `longitude`). A null `state_code`/`state` and/or `city_id`/`city` means the dataset has no such level (a country without states, a state without cities); coordinates fall back up the levels, so `latitude`/`longitude` are always present. `restaurant.location_id` and `app_user.location_id` are nullable FKs; null means no location. The row is resolved and created on demand (get-or-create by `place_key`), so a dataset change does not rewrite existing rows. The dataset dependency is pinned to an exact version: its codes and names only change through a deliberate upgrade accompanied by a data migration, never through an incidental dependency bump. "Nearest first" bands restaurants by the most specific shared part of the viewer's location: same `city_id`, then same `country_code` + `state_code`, then same `country_code`, then any row with a location (ordered by haversine distance on `latitude`/`longitude`), then rows without a location.

All text columns NOT NULL unless marked NULL.

## Review insert (one transaction)

1. SELECT owner_id, rating_sum, review_count FROM restaurant WHERE id = $1 FOR UPDATE (missing -> 404; owner = author -> 403 CANNOT_REVIEW_OWN). 2. INSERT the review (created_by = updated_by = author). 3. The service computes the new rating_sum, review_count and avg_rating = round(sum * 100 / count) / 100 and writes them as absolute values. The row lock serializes concurrent reviews of one restaurant, and the result does not depend on engine-specific UPDATE evaluation order.

The aggregate update does not touch `restaurant.updated_at` / `updated_by`: those record edits to the restaurant itself, not derived data. Unique violation on insert -> rollback -> 409 `ALREADY_REVIEWED`.

## Review edit and delete (one transaction, same lock order)

1. SELECT the restaurant row FOR UPDATE (missing -> 404). 2. SELECT the review FOR UPDATE scoped `WHERE id = $review_id AND user_id = $userId` (missing -> 404; deliberately indistinguishable from a foreign review). 3. If the deadline `created_at + REVIEW_EDIT_WINDOW_MINUTES` has passed (or the window is `0`, so no deadline) -> 403 `REVIEW_EDIT_WINDOW_CLOSED`. 4. Edit: UPDATE rating/comment (only the provided fields) and `updated_at` / `updated_by`; when the rating changed, the service writes the new rating_sum, review_count and avg_rating as absolute values (comment-only edits leave the aggregate untouched). Delete: DELETE the review and recompute the aggregate the same way (all zeros and NULL avg when it was the last review). Locking the restaurant first keeps the same order as insert, so concurrent edits and posts of one restaurant never deadlock.

The reviewer may post again after deleting their review: nothing remembers the deleted row.

## Reference data (custom migration, all environments)

| Role | self_assignable | Permissions |
| --- | --- | --- |
| REVIEWER | true | restaurant.read, review.create, review.update.own, review.delete.own |
| OWNER | true | restaurant.read, restaurant.create, restaurant.update.own, restaurant.delete.own |

Descriptions: restaurant.read "View restaurants and reviews"; restaurant.create "Create restaurants"; restaurant.update.own "Update and list own restaurants"; restaurant.delete.own "Delete own restaurants"; review.create "Write reviews"; review.update.own "Update own reviews"; review.delete.own "Delete own reviews".

## Sample data

Optional demo data lives outside the application code in `sample-data/`: `sample-seed.sql` (PostgreSQL; requires the five demo users to be registered through the API first, since password hashes are encrypted with the installation's keystore key), pre-processed images, and a README with the steps. The SQL replaces only the demo owners' restaurants and recomputes their aggregates from the review table.

- 2 owners and 3 reviewers, registered through the API (password `password123`).
- 11 restaurants (one per cuisine with a photo), 6+ cuisines, 10 distinct places.
- Every restaurant has a `location` row picked from the dataset, including some outside India (Dhaka, Paris) so the country is always shown; restaurants in the same place share the row. The owners have none, reviewer1 is in Kolkata (sharing that row with three restaurants), reviewer2 is in Pune (a place no restaurant uses), and reviewer3 has no location (so a location-less viewer is demoable).
- 2+ restaurants unrated.
- No self-reviews (an owner never reviews their own restaurant) and no duplicate reviews (one per user per restaurant).
