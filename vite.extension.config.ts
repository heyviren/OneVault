import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Builds the autofill extension for Safari, Chrome and Edge into dist-extension/.
export default defineConfig({
  root: 'extension',
  envDir: '..',
  base: './',
  plugins: [react()],
  build: {
    outDir: '../dist-extension',
    emptyOutDir: true,
    rollupOptions: {
      input: { popup: 'extension/popup.html', background: 'extension/background.ts' },
      output: { entryFileNames: '[name].js' },
    },
  },
});
