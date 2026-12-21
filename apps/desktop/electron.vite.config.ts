import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

const uiRoot = path.resolve(import.meta.dirname, '../ui');

// The core package is TypeScript source, so it is bundled instead of loaded at runtime.
const externalizeDeps = { exclude: ['@gaf/console-core'] };

// The licenses of the bundled libraries, which must be included with the app.
const license = { fileName: 'licenses.md' };

export default defineConfig({
  main: {
    build: { externalizeDeps, license },
  },
  preload: {
    build: {
      externalizeDeps,
      rollupOptions: {
        // Sandboxed preload scripts must be CommonJS.
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: uiRoot,
    plugins: [react(), tailwindcss()],
    resolve: { alias: { '@': path.join(uiRoot, 'src') } },
    build: {
      outDir: path.resolve(import.meta.dirname, 'out/renderer'),
      emptyOutDir: true,
      license,
      rollupOptions: { input: path.join(uiRoot, 'index.html') },
    },
  },
});
