import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Plugin } from 'vite';
import { brandConfigSchema, type BrandConfig } from './src/config/brand-schema.ts';

// The id the app imports (`import { brand } from 'virtual:brand'`). The leading NUL on the
// resolved id keeps other plugins (and Vite's own resolver) from touching the virtual file.
export const BRAND_MODULE_ID = 'virtual:brand';
const RESOLVED_BRAND_MODULE_ID = '\0virtual:brand';

// Resolution happens relative to the app workspace (the Vite root), which is also where the
// font packages live in node_modules.
const require = createRequire(import.meta.url);

// A font name like "Plus Jakarta Sans" becomes the Fontsource package slug "plus-jakarta-sans".
export function fontSlug(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, '-');
}

// The two package names a font may be installed under, most preferred first: the variable
// package, then the static one. `Plus Jakarta Sans` -> the variable and static package names.
export function fontPackages(name: string): [string, string] {
  const slug = fontSlug(name);
  return [`@fontsource-variable/${slug}`, `@fontsource/${slug}`];
}

export interface ResolvedFont {
  // The Fontsource package that provides the font (its CSS is imported by the virtual module).
  packageName: string;
  // The CSS font-family the package registers, quoted and ready to drop into a font stack.
  family: string;
}

// Resolves a font name to the first of its Fontsource packages that is installed. Variable
// packages register "<Name> Variable"; static packages register "<Name>". When neither is
// installed the error names the exact install command.
export function resolveFont(name: string, isInstalled: (pkg: string) => boolean): ResolvedFont {
  const [variable, staticPackage] = fontPackages(name);
  if (isInstalled(variable)) {
    return { packageName: variable, family: `"${name} Variable"` };
  }
  if (isInstalled(staticPackage)) {
    return { packageName: staticPackage, family: `"${name}"` };
  }
  throw new Error(
    `Font "${name}" is not installed. Run: npm i ${variable} -w @restaurants/app ` +
      `(or ${staticPackage} for the static version)`,
  );
}

// True when the package resolves from this workspace's node_modules.
export function packageInstalled(pkg: string): boolean {
  try {
    require.resolve(pkg);
    return true;
  } catch {
    return false;
  }
}

// Parses raw brand.json data. On failure the thrown message lists every offending field path.
export function parseBrandConfig(value: unknown): BrandConfig {
  const result = brandConfigSchema.safeParse(value);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid brand.json: ${details}`);
  }
  return result.data;
}

// Escapes text for the <title> element. `&` first so the entities are not double-escaped.
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// The `type` for the favicon link, from the logo extension the schema already restricts.
export function logoMimeType(logo: string): string {
  return logo.endsWith('.png') ? 'image/png' : 'image/svg+xml';
}

export interface BrandModule {
  brand: BrandConfig;
  fontFamilies: { body: string; heading: string };
  // The Fontsource packages whose CSS the virtual module imports.
  imports: string[];
}

// The virtual module source: the font CSS imports, then the validated config and the resolved
// font families as named exports (plus the config as the default export).
export function buildBrandModule(module: BrandModule): string {
  const imports = module.imports.map((pkg) => `import ${JSON.stringify(pkg)};`).join('\n');
  const brand = JSON.stringify(module.brand, null, 2);
  const fontFamilies = JSON.stringify(module.fontFamilies);
  return (
    `${imports}\n\n` +
    `export const brand = ${brand};\n\n` +
    `export const fontFamilies = ${fontFamilies};\n\n` +
    `export default brand;\n`
  );
}

// Reads brand.json from `root`, validates it, checks the logo exists under `root/public` and
// resolves the fonts. Throws on the first problem with a message that names the field/command.
export async function loadBrand(root: string): Promise<BrandModule> {
  const brandFile = path.join(root, 'brand.json');
  let text: string;
  try {
    text = await readFile(brandFile, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error('brand.json not found: copy brand.example.json to brand.json');
    }
    throw error;
  }
  const raw: unknown = JSON.parse(text);
  const brand = parseBrandConfig(raw);

  const logoOnDisk = path.join(root, 'public', brand.logo);
  if (!existsSync(logoOnDisk)) {
    throw new Error(
      `Invalid brand.json: logo: file not found: ${brand.logo} (expected ${logoOnDisk})`,
    );
  }

  const body = resolveFont(brand.fonts.body, packageInstalled);
  const heading = resolveFont(brand.fonts.heading, packageInstalled);
  // The same font for both roles imports its CSS only once.
  const imports = Array.from(new Set([body.packageName, heading.packageName]));

  return {
    brand,
    fontFamilies: { body: body.family, heading: heading.family },
    imports,
  };
}

interface TitleAndIcon {
  html: string;
  tags: { tag: string; attrs: Record<string, string>; injectTo: 'head' }[];
}

// Applies the brand to index.html: the configured <title> and the favicon link.
export function applyBrandToHtml(html: string, brand: BrandConfig): TitleAndIcon {
  const title = `<title>${escapeHtml(brand.name)}</title>`;
  const withTitle = /<title>[\s\S]*?<\/title>/i.test(html)
    ? html.replace(/<title>[\s\S]*?<\/title>/i, title)
    : html.replace(/<head>/i, `<head>\n    ${title}`);
  return {
    html: withTitle,
    tags: [
      {
        tag: 'link',
        attrs: { rel: 'icon', type: logoMimeType(brand.logo), href: brand.logo },
        injectTo: 'head',
      },
    ],
  };
}

// Vite plugin: validates and watches brand.json, serves the `virtual:brand` module and applies
// the name and logo to index.html. It has no effect on a plain `vite build` of the JSON itself.
export function brandPlugin(): Plugin {
  let root = process.cwd();

  const readBrand = (): Promise<BrandModule> => loadBrand(root);

  return {
    name: 'restaurants:brand',
    enforce: 'pre',

    configResolved(config) {
      root = config.root;
    },

    resolveId(id) {
      return id === BRAND_MODULE_ID ? RESOLVED_BRAND_MODULE_ID : null;
    },

    async load(id) {
      if (id !== RESOLVED_BRAND_MODULE_ID) {
        return null;
      }
      return buildBrandModule(await readBrand());
    },

    async transformIndexHtml(html) {
      // Re-read on every request so a dev save is picked up without a server restart.
      const { brand } = await readBrand();
      return applyBrandToHtml(html, brand);
    },

    configureServer(server) {
      const brandFile = path.join(server.config.root, 'brand.json');
      server.watcher.add(brandFile);
      const onBrandChange = (file: string): void => {
        if (path.resolve(file) !== brandFile) {
          return;
        }
        // Drop the cached virtual module, then reload the page so the new brand is applied.
        const mod = server.moduleGraph.getModuleById(RESOLVED_BRAND_MODULE_ID);
        if (mod !== undefined) {
          void server.moduleGraph.invalidateModule(mod);
        }
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.on('change', onBrandChange);
      server.watcher.on('add', onBrandChange);
    },
  };
}

export default brandPlugin;
