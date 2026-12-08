import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'web',
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    proxy: { '/api': `http://localhost:${process.env.PORT ?? 4000}` },
  },
  build: { outDir: '../dist', emptyOutDir: true },
});
