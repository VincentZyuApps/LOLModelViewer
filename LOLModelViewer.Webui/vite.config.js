import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import ViteYaml from '@modyfi/vite-plugin-yaml';

const directory = new URL('./node_modules/texture2ddecoder-wasm/wasm/', import.meta.url);
const decoderAssets = new Map([
  ['texture2ddecoder.js', 'text/javascript'],
  ['texture2ddecoder.wasm', 'application/wasm'],
]);
function localDecoderAssets() {
  return {
    name: 'local-texture-decoder',
    configureServer(server) {
      server.middlewares.use('/wasm', (req, res, next) => {
        const name = req.url?.split('?')[0]?.slice(1);
        if (!decoderAssets.has(name)) return next();
        res.setHeader('Content-Type', decoderAssets.get(name));
        res.end(readFileSync(new URL(name, directory)));
      });
    },
    generateBundle() {
      for (const name of decoderAssets.keys()) {
        this.emitFile({ type: 'asset', fileName: `wasm/${name}`, source: readFileSync(new URL(name, directory)) });
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [localDecoderAssets(), ViteYaml()],
  server: { host: '127.0.0.1', port: 20091, strictPort: true },
  preview: { host: '127.0.0.1', port: 20091, strictPort: true },
});
