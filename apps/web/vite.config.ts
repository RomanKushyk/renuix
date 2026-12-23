import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Expo has 3481. A taken port is an error: the next free one would be another app's page.
  server: {
    port: 3482,
    strictPort: true,
    // The API answers on the page's own origin, as on dev, or its cookie would not come back. The
    // paths are those the distribution sends to it (infra/template.yaml).
    proxy: Object.fromEntries(
      ['/auth/', '/homes', '/mutations'].map((path) => [
        path,
        { target: 'https://dev.renuix.com', changeOrigin: true },
      ]),
    ),
  },
  // A small file written into the CSS as `data:` is refused by the page's policy (infra/template.yaml).
  build: { assetsInlineLimit: 0 },
});
