# @restaurants/app

Single-page app (React, Vite, MUI).

## Setup

Installed with the root npm install; needs the API running (see the root README). Copy the two local settings files from their examples (both are gitignored):

```bash
cp brand.example.json brand.json
cp dev-server.example.json dev-server.json
```

## Run

```bash
npm run dev          # development on the port in dev-server.json
npm run build        # production build in dist/
npm test             # unit tests (vitest)
```

Development needs the API on port 9001; Vite proxies `/api` and `/uploads` to it, so the browser only talks to one origin (cookie auth depends on this). In production the API serves `dist/` (`npm start` from the repo root with `APP_DIST_DIR=../app/dist`), again on a single origin.

`npm test` runs node-only unit tests: list preferences, the API client, the query client, navigation, form errors, the restaurant form data builder, the location picker, page titles, the brand plugin and the colour contrast check.

## Dev server

`dev-server.json` (a local copy of [`dev-server.example.json`](dev-server.example.json), gitignored) is read only by `npm run dev`; `npm run build` does not need it.

| Field | Meaning | Allowed values |
| --- | --- | --- |
| `port` | Port Vite serves the app on | integer 1–65535 |
| `apiTarget` | API that `/api` and `/uploads` are proxied to | a URL, for example `http://localhost:9001` |

Keep them in step with the server: `apiTarget` uses the server's `PORT`, and the server's `APP_ORIGIN` must be `http://localhost:<port>` (it rejects form submits from any other origin).

## Branding

The whole look lives in one data file, `brand.json`, a local copy of the committed [`brand.example.json`](brand.example.json) (gitignored, so each deployment keeps its own; a change takes seconds). JSON has no comments, so this table is where each field is explained:

| Field | Meaning | Allowed values |
| --- | --- | --- |
| `name` | App name: the tab title (before `\|` for a page) and the header text | 1–60 characters |
| `logo` | Logo and favicon | a path in `public/` that starts with `/` and ends in `.svg` or `.png` |
| `headerDisplay` | What the header brand link shows | `icon` (logo only), `text` (name only), `icon_text` (logo + name) |
| `fonts.body` | Body text font | a Fontsource font name, for example `Plus Jakarta Sans` |
| `fonts.heading` | h1–h4 font | a Fontsource font name (may equal `fonts.body`) |
| `colors.light` | Light-scheme primary, secondary, background, paper | `#rrggbb` each |
| `colors.dark` | Dark-scheme primary, secondary, background, paper | `#rrggbb` each |
| `colors.rating` | Star-rating colour (both schemes) | `#rrggbb` |

- A new font still needs its Fontsource package first: `npm i @fontsource-variable/<name> -w @restaurants/app` from the repo root (`<name>` lowercased with dashes, e.g. `Plus Jakarta Sans` -> `@fontsource-variable/plus-jakarta-sans`). If only the static `@fontsource/<name>` package is installed it is used instead, with the plain family name.
- Replace `public/brand/logo.svg` or point `logo` at another `.svg`/`.png` in `public/`.
- Development applies changes on save (the page reloads); production needs `npm run build`.
- An invalid value stops the build (and shows the dev error overlay) naming the offending field.
- In development the app warns when a scheme's `primary` colour has less than 4.5:1 contrast on its `background` or `paper` (WCAG AA). It is a warning, not a failure.

## Static assets

Files in `public/` are committed and copied as-is into `dist/` by `npm run build`, so a fresh clone builds with them:

| File | Purpose |
| --- | --- |
| `public/brand/logo.svg` | Logo and favicon (set by `logo` in `brand.json`) |
| `public/images/restaurant-placeholder.jpg` | Shown for restaurants without a photo and when an image fails to load; replace the file to change it |
| `public/color-scheme-init.js` | Applies the saved light/dark mode before the app renders (an external file because the production CSP blocks inline scripts); keep it in sync with `src/theme.ts` |
