import type { BrandConfig } from '../config/brand-schema';

// WCAG contrast helpers, used to warn (in development only) when a requested brand colour does
// not meet the AA text threshold. A warning, not a build failure, so a deliberate colour can
// still ship if the trade-off is explained.
export const MIN_CONTRAST_RATIO = 4.5;

interface Rgb {
  r: number;
  g: number;
  b: number;
}

export function parseHexColor(hex: string): Rgb {
  const value = hex.replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(value)) {
    throw new Error(`Not a #rrggbb colour: ${hex}`);
  }
  return {
    r: Number.parseInt(value.slice(0, 2), 16),
    g: Number.parseInt(value.slice(2, 4), 16),
    b: Number.parseInt(value.slice(4, 6), 16),
  };
}

// sRGB channel -> linear, per the WCAG relative-luminance formula.
function channelLuminance(channel: number): number {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = parseHexColor(hex);
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

// WCAG contrast ratio between two colours, from 1 (identical) to 21 (black on white).
export function contrastRatio(hexA: string, hexB: string): number {
  const a = relativeLuminance(hexA);
  const b = relativeLuminance(hexB);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

// One message per (scheme, surface) whose primary-on-surface ratio is below AA. Empty when all
// four combinations pass.
export function lowContrastWarnings(brand: BrandConfig): string[] {
  const messages: string[] = [];
  const schemes = [
    { name: 'light', primary: brand.colors.light.primary, colors: brand.colors.light },
    { name: 'dark', primary: brand.colors.dark.primary, colors: brand.colors.dark },
  ];
  for (const { name, primary, colors } of schemes) {
    const surfaces = [
      { name: 'background', color: colors.background },
      { name: 'paper', color: colors.paper },
    ];
    for (const surface of surfaces) {
      const ratio = contrastRatio(primary, surface.color);
      if (ratio < MIN_CONTRAST_RATIO) {
        messages.push(
          `brand.json: ${name} primary on ${surface.name} has a contrast ratio of ` +
            `${ratio.toFixed(2)}:1 (WCAG AA needs ${MIN_CONTRAST_RATIO}:1)`,
        );
      }
    }
  }
  return messages;
}

export function warnLowContrast(brand: BrandConfig): void {
  for (const message of lowContrastWarnings(brand)) {
    console.warn(message);
  }
}
