// The Vite brand plugin (app/vite-plugin-brand.ts) serves this virtual module: the validated
// brand.json config plus the resolved CSS font families, with the font CSS imported as a side
// effect. The app imports the parsed config from here, never the raw JSON.
declare module 'virtual:brand' {
  import type { BrandConfig } from './config/brand-schema';

  export const brand: BrandConfig;
  export const fontFamilies: { body: string; heading: string };
  export default brand;
}
