import { createTheme } from '@mui/material/styles';
import { brand, fontFamilies } from 'virtual:brand';
import { warnLowContrast } from './lib/contrast';

// Custom palette slot for star ratings, so components read `rating.main` instead of a
// hard-coded amber and it follows the active colour scheme like every other palette colour.
// Enabling CSS variables in the types gives `theme.vars` (used by the floating nav pills for
// their translucent background channel).
declare module '@mui/material/styles' {
  interface Palette {
    rating: Palette['primary'];
  }
  interface PaletteOptions {
    rating?: PaletteOptions['primary'];
  }
  interface CssThemeVariables {
    enabled: true;
  }
}

const FALLBACK_FONTS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const bodyFont = `${fontFamilies.body}, ${FALLBACK_FONTS}`;
const headingFont = `${fontFamilies.heading}, ${FALLBACK_FONTS}`;

// Build the whole theme from the virtual brand module (app/brand.json): two colour schemes that
// follow the `data-mui-color-scheme` attribute, the configured fonts, and small component tweaks.
// Keep the scheme attribute and storage keys in sync with app/public/color-scheme-init.js.
export const theme = createTheme({
  cssVariables: {
    colorSchemeSelector: 'data-mui-color-scheme',
  },
  colorSchemes: {
    light: {
      palette: {
        // Pick dark text on a light primary and light text on a dark one at the same 4.5:1
        // used by the contrast guard, so filled-button labels stay readable.
        contrastThreshold: 4.5,
        primary: { main: brand.colors.light.primary },
        secondary: { main: brand.colors.light.secondary },
        background: {
          default: brand.colors.light.background,
          paper: brand.colors.light.paper,
        },
        rating: { main: brand.colors.rating },
      },
    },
    dark: {
      palette: {
        contrastThreshold: 4.5,
        primary: { main: brand.colors.dark.primary },
        secondary: { main: brand.colors.dark.secondary },
        background: {
          default: brand.colors.dark.background,
          paper: brand.colors.dark.paper,
        },
        rating: { main: brand.colors.rating },
      },
    },
  },
  shape: { borderRadius: 12 },
  typography: {
    fontFamily: bodyFont,
    h1: { fontFamily: headingFont },
    h2: { fontFamily: headingFont },
    h3: { fontFamily: headingFont },
    h4: { fontFamily: headingFont },
  },
  components: {
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: { root: { textTransform: 'none' } },
    },
    MuiCard: {
      defaultProps: { variant: 'outlined' },
    },
  },
});

if (import.meta.env.DEV) {
  warnLowContrast(brand);
}
