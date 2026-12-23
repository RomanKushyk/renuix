/* global document, localStorage */
// The chosen theme before the first paint: a module waits until the page has been read, and the
// page's policy allows no script inside it (infra/template.yaml). The key is src/preferences.ts's.
try {
  const theme = localStorage.getItem('renuix.theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
} catch {
  // A browser told to keep nothing has no theme to read.
}
