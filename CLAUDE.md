# CLAUDE.md

## What this repo is

npm workspaces monorepo (`restaurant-reviews`): `core/` (shared TS), `server/` (Fastify API), `app/` (React SPA), plus `docs/spec/`.

The system is complete; READMEs and docs/spec/ describe it. Check package.json scripts and existing files before assuming something exists.

## Spec is the source of truth

`docs/spec/` governs implementation. Rules from `docs/spec/README.md`:

- Touch only the files the task allows.
- Add only dependencies listed in `docs/spec/02-architecture.md` (no new libs without checking there first).
- Shared constants, schemas and types live in `core` (`@restaurants/core`); never redefine them elsewhere.
- `core` uses no Node or browser APIs.
- Finish with `npm run typecheck` (and the task's tests) passing.
- If the spec is ambiguous, stop and report.
- Never edit `docs/spec/` or READMEs unless the task says so. Never create `server/.env` or commit.
- Install dependencies from the repo root with `-w <workspace>` (one root lockfile).

Spec files: 01-product, 02-architecture (stack + folder layout), 03-data-model, 04-auth, 05-api, 06-app, 07-quality (error/logging/testing conventions).

## Commands (run from repo root)

```bash
npm install                  # workspaces; Node >= 22.12 (.nvmrc)
npm run typecheck            # tsc in all 3 packages — run before finishing
npm test                     # all workspaces that define a test script
npm run format:check         # Prettier is the ONLY linter/formatter (no ESLint)
npm run format               # Prettier --write .
npm run dev:server           # API on :9001 (tsx watch)
npm run dev:app              # SPA on :9000 (vite, strictPort)
npm run build                # app (tsc+vite) then server (esbuild) — order matters
npm start                    # prod: node server/dist/index.js on :9001
```

Single package: `npm run typecheck -w @restaurants/server` (likewise `@restaurants/app`, `@restaurants/core`).

Server integration tests need a real Postgres test DB (`DATABASE_URL_TEST`, separate `restaurant_reviews_test` database — see README setup SQL).

## Non-obvious architecture facts

- **`core` ships TypeScript source, not compiled JS** — `"exports": "./src/index.ts"`, no build step. Vite and esbuild compile it; the server bundle inlines it while keeping every other dependency (e.g. native `argon2`) external.
- **Import shared code only from the package root** (`@restaurants/core`), never deep paths into `core/src/`.
- **Single origin, no CORS**: dev is Vite :9000 proxying `/api` and `/uploads` to Fastify :9001 (`app/vite.config.ts`); prod the server serves the built SPA (`APP_DIST_DIR`) with SPA fallback. Cookie auth depends on this — don't introduce cross-origin setups.
- **Server layering** (spec): routes (HTTP only) -> service (rules/authz/transactions, no Fastify types) -> repository (Drizzle queries only).
- **Engine boundary**: database-engine specifics (dialect SQL, error codes) only in server/src/db/ and module repositories; storage-vendor specifics only in server/src/storage/. Services, routes, plugins and lib/ stay engine-neutral, including comments. Module folders and file names are singular like the tables (modules/restaurant, schemas/review.ts); API URLs stay plural.
- **Env**: `server/.env` from `server/.env.example` (`cp`). Required: `APP_ORIGIN`, `DATABASE_URL`, `KEYSTORE_KEYS` (and `DATABASE_URL_TEST` to run server tests). Config validation rules are in spec 07; relative paths resolve against `server/`, not cwd.

## Conventions (spec 07 + tooling)

- Strict TS, no `any`, no unexplained non-null assertions, no floating promises. Explicit return types on exported functions.
- ESM, named exports (default only where a tool requires it).
- File names are kebab-case everywhere (`error-handler.ts`, `restaurant-card.tsx`); identifiers keep normal TS casing (camelCase functions, PascalCase components/types).
- Prettier: single quotes, printWidth 100, `proseWrap: never` for Markdown. Run `npm run format` before committing.
- `.env` files are gitignored; never commit secrets (`.env.example` is the committed template).
