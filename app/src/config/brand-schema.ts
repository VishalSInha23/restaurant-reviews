import { z } from 'zod';

// The brand is data, not code: `app/brand.json` is the single source for the app name,
// logo, header layout, fonts and colours. This schema is the only definition of the shape;
// the Vite brand plugin validates the file against it at build/dev time, so an invalid
// value fails the build (or shows the dev overlay) naming the offending field.
const hexColor = /^#[0-9a-fA-F]{6}$/;
const logoPath = /^\/(?!.*\.\.)(?:[\w./-])+\.(?:svg|png)$/;

export const brandConfigSchema = z.object({
  name: z.string().min(1).max(60),
  logo: z.string().regex(logoPath, 'must be an absolute path ending in .svg or .png'),
  headerDisplay: z.enum(['icon', 'text', 'icon_text']),
  fonts: z.object({
    body: z.string().min(1),
    heading: z.string().min(1),
  }),
  colors: z.object({
    light: z.object({
      primary: z.string().regex(hexColor, 'must be a #rrggbb colour'),
      secondary: z.string().regex(hexColor, 'must be a #rrggbb colour'),
      background: z.string().regex(hexColor, 'must be a #rrggbb colour'),
      paper: z.string().regex(hexColor, 'must be a #rrggbb colour'),
    }),
    dark: z.object({
      primary: z.string().regex(hexColor, 'must be a #rrggbb colour'),
      secondary: z.string().regex(hexColor, 'must be a #rrggbb colour'),
      background: z.string().regex(hexColor, 'must be a #rrggbb colour'),
      paper: z.string().regex(hexColor, 'must be a #rrggbb colour'),
    }),
    rating: z.string().regex(hexColor, 'must be a #rrggbb colour'),
  }),
});

export type BrandConfig = z.infer<typeof brandConfigSchema>;
