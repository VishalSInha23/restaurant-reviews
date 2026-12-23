// Production bundle: the HTTP server and the operational scripts.
// @restaurants/core is TypeScript source, so it is bundled in. Every other dependency
// (including native modules like argon2) stays external and loads from node_modules.
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const external = Object.keys(pkg.dependencies ?? {}).filter((name) => name !== '@restaurants/core');

await build({
  entryPoints: {
    index: 'src/index.ts',
    migrate: 'src/db/migrate.ts',
    'rotate-keys': 'src/scripts/rotate-keys.ts',
    'user-role': 'src/scripts/user-role.ts',
  },
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  external,
});
