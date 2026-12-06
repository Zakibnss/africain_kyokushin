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
  // Fix Zod v4 + Rollup/esbuild compatibility issue on Vercel
  // See: https://github.com/supabase/zod/issues/1365
  esbuild: {
    // Remove problematic comments that esbuild/Rollup can't interpret
    legalComments: 'inline',
    drop: ['console', 'debugger'],
  },
  // Ensure Rollup also handles Zod's internal comments correctly
  rollupOptions: {
    output: {
      legalComments: 'inline',
    },
  },
});
