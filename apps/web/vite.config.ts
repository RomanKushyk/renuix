import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Expo has 3481. A taken port is an error: the next free one would be another app's page.
  server: { port: 3482, strictPort: true },
  // A small file written into the CSS as `data:` is refused by the page's policy (infra/template.yaml).
  build: { assetsInlineLimit: 0 },
});
