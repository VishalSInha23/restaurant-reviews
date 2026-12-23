import { useEffect } from 'react';
import { brand } from 'virtual:brand';
import { pageTitle } from './page-title';

// Sets document.title to "Page | App name" (or just the app name). The app name comes from the
// brand config, so it changes everywhere with a single edit to app/brand.json.
export function usePageTitle(page?: string): void {
  useEffect(() => {
    document.title = pageTitle(page, brand.name);
  }, [page]);
}
