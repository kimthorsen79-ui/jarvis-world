import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({ base: './', plugins: [react()], build: { outDir: '../jarvis_world/static/core', emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 1500,
  rollupOptions: { input: 'src/main.tsx', output: { entryFileNames: 'core.js', assetFileNames: (a) => a.names?.[0]?.endsWith('.css') ? 'core.css' : '[name][extname]' } } } });
