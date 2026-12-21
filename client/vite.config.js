import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The API and its uploads are proxied, so the browser sees a single origin. That keeps the
// session cookie first-party and lets the try-on canvas read product layers without CORS taint.
const proxy = {
  '/api': { target: 'http://127.0.0.1:5000', changeOrigin: false },
  '/uploads': { target: 'http://127.0.0.1:5000', changeOrigin: false },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, strictPort: true, proxy },
  preview: { port: 4173, proxy },
  build: {
    chunkSizeWarningLimit: 900,
  },
});
