import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..', 'src');

function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  });
}

// Layers that must not reach the database directly: routes, services and security code other
// than its repository.
function guardedFiles(): string[] {
  return listFiles(SRC).filter((file) => {
    const rel = relative(SRC, file).split('\\').join('/');
    return (
      rel.endsWith('/routes.ts') ||
      rel.endsWith('/service.ts') ||
      (/^security\/[^/]+\.ts$/.test(rel) && rel !== 'security/repository.ts')
    );
  });
}

const FORBIDDEN: { name: string; pattern: RegExp }[] = [
  { name: 'imports drizzle-orm', pattern: /from\s+['"]drizzle-orm(\/[^'"]*)?['"]/ },
  { name: 'imports pg', pattern: /from\s+['"]pg['"]/ },
  { name: 'imports db/schema', pattern: /from\s+['"][^'"]*db\/schema['"]/ },
  { name: 'calls .transaction(', pattern: /\.transaction\(/ },
  { name: 'calls .execute(', pattern: /\.execute\(/ },
];

describe('layering: db access only in repositories', () => {
  const files = guardedFiles();

  it('finds the files it is meant to guard', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it('keeps Drizzle, pg, the schema and raw queries out of routes, services and security', () => {
    const violations = files.flatMap((file) => {
      const text = readFileSync(file, 'utf8');
      return FORBIDDEN.filter(({ pattern }) => pattern.test(text)).map(
        ({ name }) => `${relative(SRC, file)} ${name}`,
      );
    });
    expect(violations).toEqual([]);
  });
});
