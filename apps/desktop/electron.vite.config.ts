import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type UserConfig } from 'electron-vite';
import { namedElectron } from './dev-electron';

const uiRoot = path.resolve(import.meta.dirname, '../ui');

// The core package is TypeScript source, so it is bundled instead of loaded at runtime.
const externalizeDeps = { exclude: ['@gaf/console-core'] };

// The licenses of the bundled libraries, which must be included with the app.
const license = { fileName: 'licenses.md' };

const config: UserConfig = {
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
};

export default defineConfig(({ command }) => {
  if (command === 'serve' && process.platform === 'darwin') {
    try {
      process.env['ELECTRON_EXEC_PATH'] ??= namedElectron(import.meta.dirname);
    } catch (error) {
      console.warn('The menu bar will say "Electron":', error);
    }
  }
  return config;
});
