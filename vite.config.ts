import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

// https://vitejs.dev/config/
/// <reference types="vitest" />
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
  },
  // the floor-plan generator runs in a module Web Worker (src/workers/generation.worker.ts)
  worker: {
    format: 'es',
  },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
});
