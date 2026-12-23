/*
 * Applies the stored colour scheme to <html> before the app renders, so a reload never flashes
 * the wrong scheme. This mirrors MUI's InitColorSchemeScript, which is inline and therefore
 * blocked by the production CSP (`script-src 'self'`).
 *
 * Keep in sync with app/src/theme.ts: the attribute (`colorSchemeSelector: 'data-mui-color-scheme'`)
 * and MUI's storage keys ('mui-mode', 'mui-color-scheme-light/dark').
 */
(function () {
  try {
    var mode = localStorage.getItem('mui-mode') || 'system';
    var dark = localStorage.getItem('mui-color-scheme-dark') || 'dark';
    var light = localStorage.getItem('mui-color-scheme-light') || 'light';
    var colorScheme = '';
    if (mode === 'system') {
      colorScheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? dark : light;
    }
    if (mode === 'light') {
      colorScheme = light;
    }
    if (mode === 'dark') {
      colorScheme = dark;
    }
    if (colorScheme) {
      document.documentElement.setAttribute('data-mui-color-scheme', colorScheme);
    }
  } catch (e) {
    /* ignore storage/attribute errors so the page still renders */
  }
})();
