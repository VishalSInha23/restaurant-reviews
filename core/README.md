# @restaurants/core

Shared TypeScript for the server and the app: constants, Zod schemas, DTO types, error codes.

Linked into `server` and `app` by npm workspaces and imported as `@restaurants/core`. It exports its TypeScript source directly, so there is no build step. No Node or browser APIs allowed.

## Setup

Installed with the root `npm install`.

## Run

```bash
npm run typecheck -w @restaurants/core
npm test -w @restaurants/core
```
