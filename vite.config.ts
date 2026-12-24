import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// The whole game builds to one self-contained HTML file, so it can be opened,
// hosted or wrapped in a native app shell without any other assets.
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  assetsInclude: ['**/*.bin'],
  build: { target: 'es2022', assetsInlineLimit: 1_000_000 },
});
