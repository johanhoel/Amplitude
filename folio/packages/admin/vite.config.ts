// The admin is served by the Folio server at /admin (PLAN 15.1). `npm run dev` starts this dev server on 5173
// and sends everything the admin asks the server for to the server on 8070.
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const server = 'http://127.0.0.1:8070';

export default defineConfig({
  base: '/admin/',
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsDir: 'assets',
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': server,
      '/_folio': server,
      '/uploads': server,
      '/themes': server,
      '/plugins': server,
    },
  },
});
