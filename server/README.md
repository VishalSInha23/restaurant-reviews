# @restaurants/server

REST API (Fastify, Drizzle ORM, PostgreSQL 18). Routes are under `/api`; see [docs/spec/05-api.md](../docs/spec/05-api.md).

## Setup

1. Create the database role and databases (see the root README).
2. `cp .env.example .env`, then set `DATABASE_URL`, `DATABASE_URL_TEST` and `KEYSTORE_KEYS`. Generate the key and set `KEYSTORE_KEYS={"k1":"<generated key>"}`:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

3. Apply the schema:

```bash
npm run db:migrate
```

Optional demo data: see ../sample-data/README.md.

## Environment

`server/.env` (copied from `.env.example`). Production values in the last column; blank means keep the example value.

| Variable | Meaning | Example | Production |
| --- | --- | --- | --- |
| `NODE_ENV` | `development`, `production` or `test` | `development` | `production` |
| `PORT`, `HOST` | Address the server listens on | `9001`, `0.0.0.0` |  |
| `APP_ORIGIN` | Origin the browser uses; state-changing requests from other origins are rejected | `http://localhost:9000` | `https://<your domain>` |
| `APP_DIST_DIR` | Built app to serve from this server. A missing build is a startup error in production and API-only in development | `../app/dist` | `../app/dist` |
| `TRUST_PROXY` | `true` behind a reverse proxy, so the client IP is logged | `false` | `true` |
| `DATABASE_URL`, `DATABASE_URL_TEST` | Database, and the one the tests use (not needed in production) |  |  |
| `KEYSTORE_KEYS`, `KEYSTORE_ACTIVE_KEY_ID` | `{"keyId":"<base64 32-byte key>"}` used to encrypt password hashes, and the id new hashes use (see Key rotation) |  |  |
| `SESSION_COOKIE_NAME`, `SESSION_COOKIE_SECURE` | Session cookie name and Secure flag | `sid`, `false` | `__Host-sid`, `true` |
| `SESSION_ABSOLUTE_TTL_HOURS`, `SESSION_IDLE_TTL_HOURS` | Session lifetime, and how long an unused session lasts | `168`, `24` |  |
| `LOG_ENABLED` | `false` turns logging off | `true` |  |
| `LOG_LEVEL` | `fatal`, `error`, `warn`, `info`, `debug` (adds timed db, storage and password lines and bodies), `trace`, `silent` | `info` |  |
| `LOG_TARGET` | `stdout`, or `file`: `LOG_DIR/app`, rotated daily and at `LOG_MAX_FILE_SIZE`, `LOG_RETENTION_FILES` kept | `stdout` | `file` or `stdout` |
| `REQUEST_ID_FORMAT` | Generated request id: `hex` (8 upper-case hex characters) or `uuid` (for many instances or long log retention) | `hex` |  |
| `STORAGE_DRIVER` | `local`: files in `UPLOAD_DIR` (`uploads/restaurant/`, `uploads/user/`), served at `/uploads`; `s3`: a bucket | `local` | `s3` |
| `S3_BUCKET`, `S3_REGION`, `S3_PUBLIC_BASE_URL` | Bucket, region and public base URL (CloudFront or public bucket); credentials from the AWS default chain (env or instance role) |  | required with `s3` |
| `S3_ENDPOINT`, `S3_KEY_PREFIX` | Endpoint of an S3-compatible service, and the object key prefix | none, `images/` |  |
| `REVIEW_EDIT_WINDOW_MINUTES` | How long after posting a review can be edited or deleted; `0` disables it | `15` |  |

### Key rotation

Add the new key to `KEYSTORE_KEYS`, set `KEYSTORE_ACTIVE_KEY_ID` to it, restart, run `npm run keys:rotate`, then remove the old key once it reports 0 failures.

## Run

```bash
npm run dev          # development on :9001, watch mode
npm run build        # production bundle in dist/
npm start            # run the production bundle
```

## Other scripts

| Command | Description |
| --- | --- |
| `npm test` | integration tests against `DATABASE_URL_TEST` |
| `npm run db:generate` | generate a migration from schema changes |
| `npm run db:reset` | drop and re-migrate the database in `DATABASE_URL` (refuses in production) |
| `npm run keys:rotate` | re-encrypt password hashes with `KEYSTORE_ACTIVE_KEY_ID` |
| `npm run user:role -- grant <email> <ROLE>` | grant a role (`revoke` removes one; a user keeps at least one role); applies on the user's next request |
| `npm run db:migrate:prod` | apply migrations with the production bundle (after `npm run build`) |
| `npm run keys:rotate:prod` | key rotation with the production bundle |
| `npm run user:role:prod -- ...` | role changes with the production bundle |
