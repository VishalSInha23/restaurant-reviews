# 07. Quality

## Server errors (`plugins/error-handler.ts`)

| Source                                   | Response                                           |
| ---------------------------------------- | -------------------------------------------------- |
| Validation error on params               | 404 NOT_FOUND                                      |
| Validation error on body/query/multipart | 400 VALIDATION_ERROR + fields                      |
| AppError                                 | its status, code, message, fields                  |
| Body too large / multipart limits        | 413 PAYLOAD_TOO_LARGE                              |
| Unsupported content type                 | 400 VALIDATION_ERROR                               |
| Anything else                            | 500 INTERNAL_ERROR (generic message, error logged) |

Unknown `/api` routes -> 404. Unique-constraint violations (detected in db/errors.ts): app_user email -> EMAIL_TAKEN, review_restaurant_user_unique -> ALREADY_REVIEWED.

## HTTP

- @fastify/helmet defaults, except CSP `img-src` also allows the origin of `S3_PUBLIC_BASE_URL` when the S3 driver is used. `Cache-Control: no-store` on `/api`.
- JSON body limit 100 KB. Multipart: 1 file, `IMAGE.maxBytes`, field size 10 KB, 10 fields.
- `trustProxy` configurable, off by default.
- When `APP_DIST_DIR` is set: serve it statically, non-`/api` and non-`/uploads` GETs fall back to `index.html`.

## Logging

- Fastify's pino, JSON lines. Config:
  - `LOG_ENABLED` (default true): false disables all logging (pino `enabled: false`), e.g. when the host is low on disk.
  - `LOG_LEVEL` (default info). Tests use level silent.
  - `LOG_TARGET`: `stdout` (default; `pino-pretty` transport when `NODE_ENV=development`) or `file`.
  - `file` target uses the `pino-roll` transport: file `LOG_DIR/app` (default `server/logs`), `frequency: 'daily'`, `size: LOG_MAX_FILE_SIZE` (default `50m`), `limit: { count: LOG_RETENTION_FILES, removeOtherLogFiles: true }` (default 14), `mkdir: true`, `dateFormat: 'yyyy-MM-dd'`. Disk use is bounded to about (count + 1) x max file size.
- Request id: incoming `x-request-id` if it matches `^[A-Za-z0-9._-]{1,64}$`, else a new id in the `REQUEST_ID_FORMAT` format: `hex` (default, 8 upper-case hex characters) or `uuid`. Returned in the `x-request-id` header and in 500 bodies.
- After authentication: `request.log = request.log.child({ userId })`.
- Audit events (`request.log.info|warn({ event, ...ids }, msg)`): `auth.register`, `auth.login.success`, `auth.logout`, `restaurant.created|updated|deleted`, `review.created`, `review.updated`, `review.deleted`, `user.profile_updated`, `user.avatar_updated`, `user.avatar_removed`, `keys.rotated` (info); `auth.login.failure` with `reason` (unknown_email | bad_password | suspended), `authz.denied`, `csrf.rejected` (warn). No emails in failure events. Operational events: `session.purge` (debug), `keys.rotate.failed` and `health.db_down` (warn), `shutdown.timeout` (error).
- 5xx logged at error with stack. 4xx rely on the response log line.
- Request lines (`AppLogController`): `incoming request` (info: `req: { method, url, route, ip, contentLength }`) and `request completed` (info, or error with `err`: `res: { statusCode, contentLength }`; its duration is the line's `elapsedMs`). Every duration of an IO event is `durationMs`, rounded to 3 decimals.
- Every line logged during a request carries its `requestId` (and `userId` once authenticated), via an `AsyncLocalStorage` request context, which also stores the request's start time: a pino `mixin` adds `elapsedMs` (milliseconds since the request started, rounded to 3 decimals) to every entry logged inside a request (not to `incoming request`, which is logged before the context starts, nor to entries outside a request). Timed debug events (`durationMs`): `db query` (`sql`, never parameters), `storage put` (`name`, `bytes`), `storage delete` (`name`), `image processed` (`folder`, `inputBytes`), `password hashed`, `password verified`.
- Bodies are logged at debug only: JSON request bodies (separate `request body` line, because Fastify parses the body after `incoming request`) and string response bodies (JSON is logged parsed as an object, shortened at every depth: arrays keep their first 3 items followed by the string `"... N more"`, strings over 200 characters are cut with `"..."`; anything else is cut at 2 KB). Multipart bodies are never logged.
- Requests outside `/api` (app assets, `/uploads`, SPA fallback) log their two request lines at debug; `/api` requests stay at info.
- Redact `req.headers.cookie`, `req.headers.authorization`, `res.headers["set-cookie"]` and `req.body.password|currentPassword|newPassword` (censor `****`) in every logger config. Never log hashes, tokens or keys.
- Development output (`NODE_ENV=development`) is one line per entry via `server/log-pretty.mjs` (pino-pretty with a `messageFormat`): `[time] LEVEL (pid) requestId elapsedMs ms: message, key: value, ...`, or `[time] LEVEL (pid): message, ...` outside a request; pid, requestId and elapsedMs are not repeated in the key list; string values print as-is, other values as compact JSON. Production JSON is unchanged and keeps them as normal fields.
- The `err` serializer (`LOG_SERIALIZERS`) logs `message` and `stack` including the `cause` chain, but never query parameters: Drizzle's `params:` line and the `params` property are removed (the query text and the database's own error stay).
- Startup compares `server/drizzle/meta/_journal.json` with the migrations recorded in the database (`db/pending-migrations.ts`). If any are pending, production exits with `database has N pending migrations: run npm run db:migrate:prod`; development logs a warn (`db.migrations_pending`) with `npm run db:migrate`.
- Startup logs `app served at <url>` or `APP_DIST_DIR not set: API only`.
- `unhandledRejection` / `uncaughtException`: log fatal, exit 1. SIGTERM/SIGINT: `app.close()` (drains requests), then close the pg pool.

## Config (`config.ts`)

Load `server/.env` if present (`process.loadEnvFile`), validate with Zod, exit with a clear message on error, export a frozen typed `Config`. No `process.env` access elsewhere. Relative paths (`.env`, `UPLOAD_DIR`, `LOG_DIR`, `APP_DIST_DIR`) resolve against the server package folder, not the current working directory. `TRUST_PROXY` (default false) maps to Fastify `trustProxy`.

## Tests (Vitest)

**core**: valid and invalid cases for each schema, trimming/lowercasing, query coercion, empty query values, `listPrefsSchema` rejects bad values.

**server** (real Postgres at `DATABASE_URL_TEST`, `app.inject()`; migrate once, truncate data tables per file):

- Auth: register sets cookie; duplicate email (any case) 409; non-self-assignable role 400; wrong password and unknown email give identical 401; logout invalidates; expired and tampered tokens 401; bad Origin 403.
- Keystore: envelope format; wrong AAD fails; rotation works and login still succeeds; lazy upgrade.
- Authorization: reviewer create 403; owner B update/delete owner A's 404 with data unchanged; owner review 403; anonymous 401.
- Restaurants: create with image writes both WebP variants within size limits and without EXIF; missing, fake (text named .jpg) or oversize image rejected; partial update; image replace deletes old variants; delete removes reviews and variants; malformed id 404.
- Storage: `LocalStorage` put/delete/publicUrl against a temp dir; `S3Storage` with a stub client asserts PutObject/DeleteObject inputs (bucket, key prefix, ContentType, CacheControl) and `publicUrl`.
- Config: `LOG_ENABLED=false` yields a disabled logger; `LOG_TARGET=file` without a writable dir fails at startup with a clear message; `STORAGE_DRIVER=s3` without `S3_BUCKET`/`S3_REGION`/`S3_PUBLIC_BASE_URL` fails validation.
- Logging: response has `x-request-id`; a valid incoming id is echoed; 500 body includes `requestId`.
- Listing: filters, rating sorts with unrated last, nearest-first banding and fallback without a viewer location, totals, page past end, invalid query 400.
- Reviews: aggregate correct; duplicate 409 with aggregate unchanged; concurrent reviews exact; missing restaurant 404; edit and delete inside the window, 403 after it, foreign review 404.
- Profile and locations: name and location update, avatar upload/replace/remove, my reviews; location browsing and unknown codes; `user:role` grant and revoke (last role kept).
- No password hash in any response.

**app** (node-only): `lib/list-prefs.ts` round-trip per user, invalid stored JSON, storage throwing; the API client error mapping; query client 401 handling; navigation and sign-in landing rules; form error mapping; restaurant form data; location picker helpers; page titles; brand plugin validation; contrast check.

## Conventions

Strict TS, no `any`, no unexplained non-null assertions. ESM, named exports (default only where a tool needs it). File names are kebab-case everywhere (`error-handler.ts`, `restaurant-card.tsx`, `use-current-user.ts`); identifiers keep normal TS casing (camelCase functions and variables, PascalCase components, classes and types). No floating promises. Explicit return types on exported functions. Comments explain why. Prettier. No secrets in the repo.
