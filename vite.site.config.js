import { mergeConfig } from 'vite';
import game from './vite.config.js';
import convoyDev from './tools/convoy-dev.mjs';

export default (env) => mergeConfig(game(env), {
  define: { 'import.meta.env.VITE_CONVOY': '"1"' },
  plugins: [convoyDev()],
  build: { outDir: 'dist/client' }
});
