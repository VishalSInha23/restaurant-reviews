import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The server package root. `import.meta.url` points at `src/*.ts` in development and at
// the bundled `dist/index.js` in production; going up one level lands on `server/` in both
// cases, which is what every relative config path resolves against.
export const SERVER_ROOT = fileURLToPath(new URL('..', import.meta.url));

// Absolute paths are returned unchanged; relative paths resolve against the server folder.
export function resolveFromServerRoot(p: string): string {
  return isAbsolute(p) ? p : resolve(SERVER_ROOT, p);
}
