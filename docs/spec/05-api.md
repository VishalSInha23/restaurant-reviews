# 05. API and shared definitions

Schemas live in `core` and are used by the server (validation and response serialization via fastify-type-provider-zod) and by the app (forms and types).

## Constants (`core/src/constants.ts`)

```ts
API_PREFIX = '/api';
CUISINES = [
  'american',
  'chinese',
  'french',
  'greek',
  'north_indian',
  'south_indian',
  'italian',
  'japanese',
  'mexican',
  'thai',
  'multi',
  'other',
] as const;
CUISINE_LABELS: Record<Cuisine, string>;
ROLES = ['REVIEWER', 'OWNER'] as const;
SELF_ASSIGNABLE_ROLES = ['REVIEWER', 'OWNER'] as const;
ROLE_LABELS: Record<Role, string>; // 'Reviewer', 'Restaurant owner'
PERMISSIONS = {
  RESTAURANT_READ: 'restaurant.read',
  RESTAURANT_CREATE: 'restaurant.create',
  RESTAURANT_UPDATE_OWN: 'restaurant.update.own',
  RESTAURANT_DELETE_OWN: 'restaurant.delete.own',
  REVIEW_CREATE: 'review.create',
  REVIEW_UPDATE_OWN: 'review.update.own',
  REVIEW_DELETE_OWN: 'review.delete.own',
} as const;
SORT_OPTIONS = ['rating_desc', 'rating_asc', 'nearest'] as const;
DEFAULT_SORT = 'rating_desc';
SORT_LABELS: Record<SortOption, string>; // 'Highest rated first', 'Lowest rated first', 'Nearest first'
LIMITS = {
  nameMax: 100,
  emailMax: 254,
  passwordMin: 8,
  passwordMax: 128,
  titleMax: 120,
  descriptionMax: 2000,
  addressMax: 200,
  cityMax: 80,
  countryCodeMax: 2,
  stateCodeMax: 10,
  commentMax: 2000,
  ratingMin: 1,
  ratingMax: 5,
};
PAGINATION = {
  maxPage: 10000,
  restaurants: { defaultPageSize: 12, maxPageSize: 50 },
  reviews: { defaultPageSize: 10, maxPageSize: 50 },
};
REVIEW_EDIT_UI_MARGIN_MINUTES = 2; // app hides Edit/Delete this long before the server deadline
IMAGE = {
  maxBytes: 5 * 1024 * 1024,
  mimeTypes: ['image/jpeg', 'image/png', 'image/webp'], // accepted uploads
  maxInputPixels: 40_000_000,
  variants: { large: { maxSize: 1280 }, thumb: { maxSize: 640 } }, // longest side in px
};
```

Also `PERMISSION_KEYS`: the seven permission values as an explicit `as const` tuple (for `z.enum`). Types: `Cuisine`, `Role`, `PermissionKey`, `SortOption`.

`core/src/review-edit.ts`: `isWithinEditWindow(editableUntil, nowMs, marginMs = 0)` is the single "still editable" rule, used by the server with no margin (it enforces the exact deadline) and by the app with `uiEditMarginMs(createdAt, editableUntil)` as the safety margin. A null deadline is never editable.

## Field rules

- Text fields: trimmed, 1 to their `LIMITS` max. Email also lowercased and valid.
- Address: optional; trimmed, up to `addressMax`, and a blank value is normalized to null ("no address").
- Password: 8 to 128, not trimmed. Login password: non-empty, max 128.
- Rating: integer 1 to 5. Ids: positive integers (path params are coerced from strings; anything else is a malformed id -> 404).
- Location: a country code (2 letters, upper-cased), a state code (1 to `stateCodeMax` characters) and a city id (positive integer). The codes are only checked against the dataset when the server resolves the location; all-blank identifiers mean "no location".
- Query strings: empty values treated as absent, numbers coerced, unknown params ignored.

## Schemas

| Name | Shape |
| --- | --- |
| `registerBodySchema` | `{ name, email, password, role }` |
| `loginBodySchema` | `{ email, password }` |
| `userDtoSchema` | `{ id, email, name, roles, permissions, avatarUrl: string \| null, avatarThumbnailUrl: string \| null, location: LocationDto \| null }` |
| `updateProfileBodySchema` | `{ name?, location?: LocationInput \| null }` (name rules as registration; `null` clears the location; at least one field) |
| `locationInputSchema` | `{ countryCode, stateCode, cityId }` (the picked identifiers) |
| `locationDtoSchema` | `{ countryCode, country, stateCode, state, cityId, city, latitude, longitude }` |
| `countryOptionSchema` / `stateOptionSchema` | `{ code, name }` |
| `cityOptionSchema` | `{ id, name }` |
| `authResponseSchema` | `{ user }` |
| `idParamSchema` | `{ id }` (positive integer, coerced from the path string) |
| `listRestaurantsQuerySchema` | `{ cuisine?, minRating? (1..5), sort = DEFAULT_SORT, page = 1, pageSize = 12 }` |
| `myRestaurantsQuerySchema` | `{ page = 1, pageSize = 12 }` |
| `listReviewsQuerySchema` | `{ page = 1, pageSize = 10 }` |
| `myReviewsQuerySchema` | `{ page = 1, pageSize = 10 }` |
| `restaurantCreateFieldsSchema` | `{ title, description, cuisine, address: string \| null, location: LocationInput }` |
| `restaurantUpdateFieldsSchema` | same, all optional |
| `restaurantSummaryDtoSchema` | `{ id, title, description, cuisine, location: LocationDto \| null, imageUrl: string \| null, thumbnailUrl: string \| null, avgRating: number \| null, reviewCount }` |
| `restaurantDetailDtoSchema` | summary + `{ address: string \| null, owner: { id, name }, createdAt, updatedAt, viewer: { isOwner, hasReviewed, canReview, myReview: ReviewDto \| null } }` |
| `createReviewBodySchema` | `{ rating, comment }` |
| `updateReviewBodySchema` | `{ rating?, comment? }` (each follows the create rules; an empty body is rejected with `Nothing to update`) |
| `reviewParamSchema` | `{ id, reviewId }` (both positive-integer path params, coerced) |
| `reviewDtoSchema` | `{ id, rating, comment, createdAt, updatedAt, editableUntil: string \| null, author: { id, name, avatarThumbnailUrl: string \| null } }` |
| `myReviewDtoSchema` | `{ id, rating, comment, createdAt, updatedAt, restaurant: { id, title, thumbnailUrl: string \| null } }` (`GET /me/reviews`) |
| `paginatedSchema(item)` | `{ items, page, pageSize, total, totalPages }` |
| `errorBodySchema` | see Errors |
| `listPrefsSchema` | `{ cuisine?, minRating?, sort }` |

Each exports its inferred type (`RegisterBody`, `UserDto`, ...). Dates are ISO strings. Stored names are `<folder>/<key>-<variant>.webp`, so `imageUrl` = `storage.publicUrl('restaurant/<image_key>-large.webp')` and `thumbnailUrl` = the `-thumb` variant, both null when `image_key` is null. Avatars use the same pattern under `user/`: `avatarUrl` = `storage.publicUrl('user/<avatar_key>-large.webp')`, `avatarThumbnailUrl` = the `-thumb` variant, both null when `avatar_key` is null. In review DTOs `editableUntil` is the ISO deadline `createdAt + REVIEW_EDIT_WINDOW_MINUTES` when the viewer is the review's author and the window is enabled, else null (always null with a 0-minute window); `author.avatarThumbnailUrl` is the author's avatar thumbnail or null, and `myReviewDtoSchema.restaurant.thumbnailUrl` is the restaurant's thumbnail or null. In the detail DTO `viewer.myReview` is the viewer's own review or null, and `address` is the stored text or null when none is set. In restaurant and user DTOs `location` is the resolved dataset location (the picked identifiers plus the names and coordinates resolved onto a shared `location` row) or null when none is set.

## Errors (`core/src/errors.ts`)

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "...", "fields": { "title": "Required" } } }
```

`fields` only on validation errors (nested paths joined with `.`, first message per field). 500 responses also include `requestId` (same value as the `x-request-id` header).

| Code | Status |
| --- | --- |
| VALIDATION_ERROR | 400 (includes image problems on field `image`) |
| UNAUTHENTICATED, INVALID_CREDENTIALS | 401 |
| FORBIDDEN, ACCOUNT_SUSPENDED, CSRF_REJECTED, CANNOT_REVIEW_OWN, REVIEW_EDIT_WINDOW_CLOSED | 403 |
| NOT_FOUND | 404 (missing, not owned, or malformed id) |
| EMAIL_TAKEN (also `fields.email`), ALREADY_REVIEWED | 409 |
| PAYLOAD_TOO_LARGE | 413 |
| INTERNAL_ERROR | 500 |

Exported as `ERROR_CODES` and type `ErrorCode`.

## Endpoints

Prefix `/api`. All responses `Cache-Control: no-store`.

| Method | Path | Auth | Request | Success |
| --- | --- | --- | --- | --- |
| GET | /health | public |  | 200 `{ status: 'ok', db: 'up' }`; 503 `{ status: 'error', db: 'down' }` (DB checked with `select 1`, 2 s timeout) |
| POST | /auth/register | public | JSON register | 201 auth response + cookie |
| POST | /auth/login | public | JSON login | 200 auth response + cookie |
| POST | /auth/logout | public |  | 204 |
| GET | /auth/me | session |  | 200 auth response |
| PATCH | /me | session | JSON update profile (`name`, `location`) | 200 auth response |
| PUT | /me/avatar | session | multipart `image` (required) | 200 auth response |
| DELETE | /me/avatar | session |  | 204 |
| GET | /me/reviews | session | my reviews query | 200 paginated my reviews |
| GET | /locations/countries | session |  | 200 country options |
| GET | /locations/countries/:countryCode/states | session |  | 200 state options; 404 unknown country |
| GET | /locations/countries/:countryCode/states/:stateCode/cities | session |  | 200 city options; 404 unknown country or state |
| GET | /restaurants | restaurant.read | list query | 200 paginated summaries |
| GET | /restaurants/:id | restaurant.read |  | 200 detail |
| POST | /restaurants | restaurant.create | multipart create fields + optional `image` | 201 detail |
| PATCH | /restaurants/:id | restaurant.update.own | multipart update fields + optional `image` | 200 detail |
| DELETE | /restaurants/:id | restaurant.delete.own |  | 204 |
| GET | /me/restaurants | restaurant.update.own | my query | 200 paginated summaries |
| GET | /restaurants/:id/reviews | restaurant.read | reviews query | 200 paginated reviews |
| POST | /restaurants/:id/reviews | review.create | JSON review | 201 review |
| PATCH | /restaurants/:id/reviews/:reviewId | review.update.own | JSON update fields | 200 review |
| DELETE | /restaurants/:id/reviews/:reviewId | review.delete.own |  | 204 |

`GET /uploads/<file>` (local storage driver only): public static images, `Cache-Control: public, max-age=31536000, immutable`.

## Locations (`location/`)

Structured, city-level locations are picked from the offline countries/states/cities dataset (`@countrystatecity/countries`), bundled with the server. `LocationDirectory` is the seam that keeps services free of the dataset package: in the server it is the real directory (`country-state-city-directory.ts`), in tests a stub. `resolve(input)` looks the picked identifiers up and returns the `LocationDto` (names and coordinates) that the row stores; an unknown country, state or city is a 400 naming `countryCode`, `stateCode` or `cityId`.

`GET /locations/countries`, `/countries/:countryCode/states` and `/countries/:countryCode/states/:stateCode/cities` feed the picker one level at a time; the country code is upper-cased, and an unknown country or state is a 404. Any signed-in user may browse the dataset.

## Images (`storage/`)

- Upload is read into memory (max `IMAGE.maxBytes`), then processed with sharp: `sharp(buffer, { limitInputPixels: IMAGE.maxInputPixels })`. `metadata().format` must be jpeg, png or webp (client content type and file name ignored). Decode failure or other format -> 400 `fields.image`.
- Two variants, auto-rotated by EXIF orientation, resized to fit inside the variant's `maxSize` (never enlarged), encoded as WebP (quality 80). Output carries no metadata (sharp default), so GPS and camera data are stripped.
- Key = `crypto.randomUUID()`; stored names are `<folder>/<key>-large.webp` and `<folder>/<key>-thumb.webp`, where `folder` is `restaurant` or `user`. The folder is supplied by whoever owns the key; the DB stores only the key. A name must match `/^[a-z]+\/[a-z0-9-]+\.webp$/`, enforced by both drivers.
- `Storage` interface: `put(name, buffer, contentType)`, `delete(name)` (missing object is not an error), `publicUrl(name)`. `createStorage(config)` picks the driver from `STORAGE_DRIVER`:
  - `local` (default): `LocalStorage` writes to `UPLOAD_DIR` (default `server/uploads`), served by Fastify at `/uploads/*`; `publicUrl` = `/uploads/<name>`; `put` creates the folder (`mkdir` recursive).
  - `s3`: `S3Storage` (`@aws-sdk/client-s3`, client injected via constructor for tests). `PutObject` with `ContentType` and `CacheControl: public, max-age=31536000, immutable`, `DeleteObject`. Object key = `S3_KEY_PREFIX + name`. `publicUrl` = `S3_PUBLIC_BASE_URL + '/' + key` (CloudFront or public bucket URL). Credentials from the AWS default provider chain (env vars or instance role), never in config files. The `/uploads` route is not registered.
- `ImageFolder = 'restaurant' | 'user'`. `saveImage(folder, buffer) -> key`, `deleteImage(folder, key)` (both variants) and `imageUrls(folder, key)` (`{ imageUrl, thumbnailUrl }`, both null for a null key).

### Behaviour

- **register**: duplicate email via unique constraint -> 409. User + user_role in one transaction (see 04-auth.md for the id/password sequence), then session.
- **login**: unknown email -> `verifyDummy` then 401; wrong password -> same 401; suspended -> 403 (after password check); lazy upgrade.
- **update profile** (`PATCH /me`): trims and saves `name`; a provided `location` is resolved and stored, or cleared with `null`; at least one field must be present (`Nothing to update`). 200 with the refreshed user. The row is not locked: a name feeds nothing else.
- **avatar**: `PUT /me/avatar` processes the upload like restaurant images and stores it under `user/`; the row is locked, the new file is saved before the DB write and removed if it fails, and the replaced file is deleted only after commit. `DELETE /me/avatar` is idempotent (no avatar -> 204 without touching the row). Both answer with the session user (delete: 204) carrying derived URLs.
- **my reviews** (`GET /me/reviews`): the caller's reviews newest first (`created_at DESC, id`), each with its restaurant's id, title and thumbnail; a user with none gets an empty page, never 404.
- **list**: `cuisine =`, `avg_rating >= minRating`; order `avg_rating DESC|ASC NULLS LAST, id`; for `sort=nearest` the viewer's rows are banded by how much of the location they share with the viewer (same city, then same state and country, then same country, then only coordinates, then no location), and within a band by haversine distance `ASC NULLS LAST`, then `avg_rating DESC NULLS LAST, id`. A viewer without a location falls back to `rating_desc`. `total` with same filters; page past the end -> empty items.
- **detail**: `isOwner`, `hasReviewed`, `canReview = review.create && !isOwner && !hasReviewed`; `myReview` = the viewer's own review (LEFT JOIN, id-only when none) or null.
- **create/update** (multipart fields `title, description, cuisine, address, countryCode, stateCode, cityId, image`): `address` is optional, and a blank value clears it (null); `image` is optional on create and on update, and a create without one stores a null key (the app shows a placeholder). The location identifiers are resolved to names and coordinates before any image work (errors -> 400 `fields.countryCode`/`stateCode`/`cityId`); max 1 file (`readMultipartForm` takes `maxFiles` per request, default 1; more -> 400 with a field error on the file field); processed as in Images; errors -> 400 `fields.image`. On update, a blank location (all three identifiers absent) is dropped, so an image-only update leaves the location untouched. Update with nothing to change -> 400. New image saved before the DB write and deleted if it fails; old image deleted after a successful update.
- **delete**: scoped by owner; reviews cascade; image deleted after the row.
- **my restaurants**: `created_at DESC, id`.
- **reviews list**: 404 if restaurant missing; `created_at DESC, id`. Only the viewer's own item carries a non-null `editableUntil`.
- **create review**: 404 missing restaurant; 403 `CANNOT_REVIEW_OWN`; transaction from 03-data-model; unique violation -> 409.
- **edit review**: 404 missing restaurant or review (foreign reviews are indistinguishable from missing); 403 `REVIEW_EDIT_WINDOW_CLOSED` after the window; lock order and aggregate as in 03-data-model; comment-only edits keep the aggregate; 200 with the updated review. Empty body or invalid fields -> 400.
- **delete review**: same 404/window rules; 204; aggregate recomputed (zeros and NULL avg when it was the last review); author may post again afterwards.
