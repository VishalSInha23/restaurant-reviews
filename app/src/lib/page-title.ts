// Pure helper behind the page-title hook. A page with no (or a blank) name shows just the app
// name, so the tab is never "undefined | Name". Kept free of the virtual brand import so it can
// be unit-tested in a plain Node environment.
export function pageTitle(page: string | undefined, appName: string): string {
  if (page === undefined || page.trim() === '') {
    return appName;
  }
  return `${page} | ${appName}`;
}
