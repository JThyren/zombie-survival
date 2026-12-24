import { mergeConfig } from 'vite';
import base from './vite.config';

// The parkour sandbox, as its own single file: dist/sandbox.html
export default mergeConfig(base, {
  build: { rollupOptions: { input: 'sandbox.html' }, emptyOutDir: false },
});
