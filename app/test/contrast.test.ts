import { describe, expect, it } from 'vitest';
import type { BrandConfig } from '../src/config/brand-schema';
import { contrastRatio, lowContrastWarnings, relativeLuminance } from '../src/lib/contrast';

const brand: BrandConfig = {
  name: 'Restaurant Reviews',
  logo: '/brand/logo.svg',
  headerDisplay: 'icon_text',
  fonts: { body: 'Plus Jakarta Sans', heading: 'Fraunces' },
  colors: {
    light: { primary: '#dc2626', secondary: '#166534', background: '#fafafa', paper: '#ffffff' },
    dark: { primary: '#ef4444', secondary: '#4ade80', background: '#0a0a0a', paper: '#171717' },
    rating: '#f5a623',
  },
};

describe('relativeLuminance', () => {
  it('is 0 for black and 1 for white', () => {
    expect(relativeLuminance('#000000')).toBe(0);
    expect(relativeLuminance('#ffffff')).toBe(1);
  });

  it('rejects a value that is not #rrggbb', () => {
    expect(() => relativeLuminance('#fff')).toThrow();
  });
});

describe('contrastRatio', () => {
  it('is 21:1 for black on white and 1:1 for a colour on itself', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#dc2626', '#dc2626')).toBeCloseTo(1, 5);
  });

  it('matches the shipped brand colours', () => {
    expect(contrastRatio('#dc2626', '#fafafa')).toBeCloseTo(4.627, 3);
    expect(contrastRatio('#dc2626', '#ffffff')).toBeCloseTo(4.829, 3);
    expect(contrastRatio('#ef4444', '#0a0a0a')).toBeCloseTo(5.261, 3);
    expect(contrastRatio('#ef4444', '#171717')).toBeCloseTo(4.764, 3);
  });
});

describe('lowContrastWarnings', () => {
  it('is empty for the default brand colours', () => {
    expect(lowContrastWarnings(brand)).toEqual([]);
  });

  it('warns for each scheme/surface below the AA threshold', () => {
    const lowContrast: BrandConfig = {
      ...brand,
      colors: {
        ...brand.colors,
        light: { ...brand.colors.light, primary: '#ededed' },
      },
    };
    const warnings = lowContrastWarnings(lowContrast);
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('light primary on background');
    expect(warnings[1]).toContain('light primary on paper');
  });
});
