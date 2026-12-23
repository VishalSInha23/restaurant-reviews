# 02. Architecture

## Stack

| Layer | Packages |
| --- | --- |
| All | Node.js 22.12+, TypeScript 6 (strict), npm workspaces, Prettier |
| core | zod 4 |
| server | fastify 5, fastify-plugin, fastify-type-provider-zod, @fastify/cookie, @fastify/multipart, @fastify/static, @fastify/helmet, drizzle-orm, pg, argon2, sharp, @aws-sdk/client-s3, @countrystatecity/countries, pino-roll, zod; dev: drizzle-kit, @types/pg, tsx, esbuild, pino-pretty, vitest |
| app | react 19, react-dom, react-router 7, @tanstack/react-query 5, react-hook-form 7, @hookform/resolvers, @mui/material, @mui/icons-material, @emotion/react, @emotion/styled, @fontsource-variable/plus-jakarta-sans, @fontsource-variable/fraunces, zod; dev: vite 8, @vitejs/plugin-react, vitest |
| Database | PostgreSQL 18 |

## Layout

```
core/      @restaurants/core   exports TS source ("exports": "./src/index.ts"), no build step
server/    @restaurants/server
app/       @restaurants/app
docs/spec/
```

`server` and `app` depend on `"@restaurants/core": "*"`. Import only from the package root.

## Runtime

- Dev: browser -> Vite :9000, which proxies `/api` and `/uploads` to Fastify :9001.
- Prod: `npm run build` (Vite build of app, esbuild bundle of server with core inlined), `npm start` runs `server/dist/index.js`, which also serves `APP_DIST_DIR` with SPA fallback. Migrations, key rotation and role changes run from bundled scripts (`dist/migrate.js`, `dist/rotate-keys.js`, `dist/user-role.js`), so production needs no dev dependencies.
- Single origin in both cases (no CORS).

## core

```
src/
  index.ts           re-exports
  constants.ts
  errors.ts
  review-edit.ts     the shared "still editable" rule
  schemas/           common.ts, auth.ts, location.ts, restaurant.ts, review.ts, preferences.ts
test/
```

## server

```
build.mjs                 esbuild production bundle
drizzle.config.ts
drizzle/                  generated migrations (committed)
src/
  index.ts                start, graceful shutdown
  app.ts                  buildApp(config): plugins + routes (used by tests)
  config.ts               env validation (Zod)
  api.ts, logger.ts, paths.ts
  db/                     client.ts, schema.ts, migrate.ts, reset.ts, errors.ts
  lib/                    errors.ts (AppError + helpers), fields.ts, multipart.ts, session-cookie.ts
  security/               keystore.ts, passwords.ts, sessions.ts, permissions.ts
  plugins/                error-handler.ts, api-headers.ts, csrf.ts, authenticate.ts, guards.ts, spa.ts
  storage/                images.ts (sharp), storage.ts (interface + factory), local-storage.ts, s3-storage.ts
  location/               location-directory.ts (interface), country-state-city-directory.ts, location-row.ts
  modules/                auth/, user/, restaurant/, review/, location/, health/  (routes.ts, service.ts, repository.ts as needed)
  scripts/rotate-keys.ts
  scripts/user-role.ts
test/                     helpers/ (db, auth, factories, images, ...), *.test.ts
```

Layering: routes (HTTP only) -> service (rules, authorization, transactions; no Fastify types) -> repository (Drizzle queries only). Only `db/` and `*repository.ts` files import Drizzle, `pg` or `db/schema`, or run queries; routes, services and `security/` (apart from `security/repository.ts`) never do. Services may import from `db/` only the `Db`/`DbHandle` types, `runInTransaction` (`db/transaction.ts`) and `db/errors`. `server/test/architecture.test.ts` enforces this by failing if a `routes.ts`, `service.ts` or `security/*.ts` file imports `drizzle-orm`, `pg` or `db/schema`, or calls `.transaction(` or `.execute(`. Engine boundary: database-engine specifics (dialect SQL, error codes) stay in db/ and repositories; storage-vendor specifics stay in storage/. Services, routes and plugins are engine-neutral, so switching engine or vendor means a new data layer or storage driver, not changes to business logic.

## app

```
index.html, vite.config.ts, vite-plugin-brand.ts
brand.example.json       committed template: name, logo, fonts, colours (see app/README.md)
brand.json               local copy of the example (gitignored)
dev-server.example.json  committed template: dev port and API target
dev-server.json          local copy of the example (gitignored); read only by `vite dev`
public/         brand/logo.svg, images/restaurant-placeholder.jpg, color-scheme-init.js
src/
  main.tsx, app.tsx, theme.ts
  config/       brand-schema.ts
  api/          client.ts, query-client.ts, auth.ts, user.ts, restaurant.ts, review.ts, location.ts
  auth/         use-current-user.ts, require-auth.tsx, require-permission.tsx
  lib/          list-prefs.ts, use-list-params.ts, form-errors.ts, restaurant-form-data.ts, navigation.ts,
                last-user.ts, session-events.ts, page-title.ts, use-page-title.ts, contrast.ts
  components/   Layout, NavBar, RestaurantCard, RestaurantImage, RatingDisplay, FiltersBar, ReviewForm,
                ReviewList, ReviewAuthor, MyReviewCard, ImageInput, ConfirmDialog, NotificationProvider,
                PageState, LocationPicker, RouteError, Icons
  pages/        Login, Register, RestaurantList, RestaurantDetail, Profile, OwnerDashboard, RestaurantForm,
                NotFound
test/
```

Component and page files are kebab-case versions of these names (`RestaurantCard` -> `components/restaurant-card.tsx`, `OwnerDashboard` -> `pages/owner-dashboard.tsx`).

## Scripts

| Root | Workspace |
| --- | --- |
| `dev:server`, `dev:app`, `build`, `start`, `typecheck`, `test`, `format`, `format:check` | server: `dev`, `build`, `start`, `test`, `db:generate`, `db:migrate`, `db:reset`, `keys:rotate`, `user:role`, `db:migrate:prod`, `keys:rotate:prod`, `user:role:prod`; app: `dev`, `build`, `test` |
