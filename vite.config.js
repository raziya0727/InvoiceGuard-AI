import { defineConfig } from 'vite';
import tailwind from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('./frontend', import.meta.url));
export default defineConfig({
  root,
  base: './',
  plugins: [tailwind()],
  server: {
    proxy: { '/api': 'http://127.0.0.1:8787' }
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        assetFileNames: asset => asset.names.includes('eng.traineddata.gz')
          ? 'assets/eng.traineddata.gz'
          : 'assets/[name]-[hash][extname]'
      }
    }
  }
});
