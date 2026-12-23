# Restaurant Reviews

Restaurant review platform. Users sign up as reviewers or restaurant owners. Owners manage their own restaurants; reviewers browse, filter and sort restaurants and leave reviews.

| Folder       | Contents                                         |
| ------------ | ------------------------------------------------ |
| `core/`      | Shared TypeScript: constants, Zod schemas, types |
| `server/`    | REST API: Fastify, Drizzle, PostgreSQL           |
| `app/`       | SPA: React, Vite, MUI                            |
| `docs/spec/` | Specification                                    |

## Setup

Prerequisites: Node.js 22.12+, PostgreSQL 18. Production image storage: an S3 bucket (or S3-compatible) with a public base URL (CloudFront or public bucket).

```bash
npm install
```

Database (as a PostgreSQL superuser, e.g. `psql -U postgres -d postgres`; on Homebrew the superuser is your OS user: `psql -d postgres`):

```sql
CREATE ROLE restaurant_reviews WITH LOGIN PASSWORD 'change-me';
CREATE DATABASE restaurant_reviews OWNER restaurant_reviews;
CREATE DATABASE restaurant_reviews_test OWNER restaurant_reviews; -- tests only (dev/CI), not needed in production
```

Environment and schema:

```bash
cp server/.env.example server/.env   # set DATABASE_URL, DATABASE_URL_TEST and KEYSTORE_KEYS
cp app/brand.example.json app/brand.json
cp app/dev-server.example.json app/dev-server.json

# Generate a keystore key and put it in server/.env as KEYSTORE_KEYS={"k1":"<generated key>"}
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"

npm run db:migrate -w @restaurants/server
```

Demo data (optional): see [sample-data/README.md](sample-data/README.md). Demo users: `owner1@example.com`, `owner2@example.com`, `reviewer1@example.com` to `reviewer3@example.com`, password `password123`.

## Run

Development (two terminals):

```bash
npm run dev:server   # API on :9001
npm run dev:app      # app on http://localhost:9000
```

Production:

```bash
npm run build
npm run db:migrate:prod -w @restaurants/server
npm start            # API and built app on :9001
```

Set the production values in `server/.env` first (see [server/README.md](server/README.md#environment)). Serve over HTTPS (TLS terminated at a reverse proxy).

## Test

```bash
npm run typecheck
npm test             # core, server and app tests (server tests use DATABASE_URL_TEST)
```

## Credits

Location data from the [Countries States Cities Database](https://github.com/dr5hn/countries-states-cities-database) (dr5hn), [ODbL-1.0](https://opendatacommons.org/licenses/odbl/1-0/).
