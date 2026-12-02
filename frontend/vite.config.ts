import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // En dev, /api/* est relayé vers le backend. En production, c'est
    // vercel.json qui assure le même routage. Pas de `rewrite` ici : le
    // backend monte déjà ses routeurs sous /api.
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
});
