import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  escapeHtml,
  fontPackages,
  fontSlug,
  loadBrand,
  logoMimeType,
  parseBrandConfig,
  resolveFont,
} from '../vite-plugin-brand';
import type { BrandConfig } from '../src/config/brand-schema';

const valid: BrandConfig = {
  name: 'Restaurant Reviews',
  logo: '/brand/logo.svg',
  headerDisplay: 'icon_text',
  fonts: { body: 'Plus Jakarta Sans', heading: 'Fraunces' },
  colors: {
    light: { primary: '#c2410c', secondary: '#166534', background: '#faf7f2', paper: '#ffffff' },
    dark: { primary: '#fb923c', secondary: '#4ade80', background: '#16130f', paper: '#1f1b16' },
    rating: '#f5a623',
  },
};

describe('parseBrandConfig', () => {
  it('accepts a valid config', () => {
    expect(parseBrandConfig(valid)).toEqual(valid);
  });

  it('names the field when the name is empty', () => {
    expect(() => parseBrandConfig({ ...valid, name: '' })).toThrow(/name/);
  });

  it('names the nested field when a colour is invalid', () => {
    const colors = { ...valid.colors, rating: 'red' };
    expect(() => parseBrandConfig({ ...valid, colors })).toThrow(/colors\.rating/);
  });

  it('rejects a header display outside the enum', () => {
    expect(() => parseBrandConfig({ ...valid, headerDisplay: 'both' })).toThrow(/headerDisplay/);
  });

  it('rejects a logo that is not an absolute svg/png path', () => {
    expect(() => parseBrandConfig({ ...valid, logo: 'logo.gif' })).toThrow(/logo/);
    expect(() => parseBrandConfig({ ...valid, logo: '/brand/logo' })).toThrow(/logo/);
  });

  it('rejects a logo that contains .. segments', () => {
    expect(() => parseBrandConfig({ ...valid, logo: '/../../somewhere.svg' })).toThrow(/logo/);
    expect(() => parseBrandConfig({ ...valid, logo: '/brand/../other.svg' })).toThrow(/logo/);
  });
});

describe('fontPackages', () => {
  it('maps a font name to its variable and static packages', () => {
    expect(fontPackages('Plus Jakarta Sans')).toEqual([
      '@fontsource-variable/plus-jakarta-sans',
      '@fontsource/plus-jakarta-sans',
    ]);
  });

  it('slugs the name for the package path', () => {
    expect(fontSlug('  Plus Jakarta Sans ')).toBe('plus-jakarta-sans');
  });
});

describe('resolveFont', () => {
  it('prefers the variable package and registers the Variable family', () => {
    const resolved = resolveFont('Fraunces', (pkg) => pkg === '@fontsource-variable/fraunces');
    expect(resolved).toEqual({
      packageName: '@fontsource-variable/fraunces',
      family: '"Fraunces Variable"',
    });
  });

  it('falls back to the static package and its plain family', () => {
    const resolved = resolveFont('Fraunces', (pkg) => pkg === '@fontsource/fraunces');
    expect(resolved).toEqual({ packageName: '@fontsource/fraunces', family: '"Fraunces"' });
  });

  it('names the install command when neither package is installed', () => {
    expect(() => resolveFont('Fraunces', () => false)).toThrow(
      'npm i @fontsource-variable/fraunces -w @restaurants/app',
    );
  });
});

describe('escapeHtml', () => {
  it('escapes the characters that could break out of the title element', () => {
    expect(escapeHtml(`A & B <script> "x" 'y'`)).toBe(
      'A &amp; B &lt;script&gt; &quot;x&quot; &#39;y&#39;',
    );
  });
});

describe('logoMimeType', () => {
  it('picks the favicon type from the extension', () => {
    expect(logoMimeType('/brand/logo.svg')).toBe('image/svg+xml');
    expect(logoMimeType('/brand/logo.png')).toBe('image/png');
  });
});

describe('brand.json file', () => {
  it('says to copy the example when brand.json is missing', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'brand-'));
    try {
      await expect(loadBrand(dir)).rejects.toThrow(
        'brand.json not found: copy brand.example.json to brand.json',
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('ships an example that passes the schema', async () => {
    const raw: unknown = JSON.parse(
      await readFile(new URL('../brand.example.json', import.meta.url), 'utf8'),
    );
    expect(() => parseBrandConfig(raw)).not.toThrow();
  });
});
