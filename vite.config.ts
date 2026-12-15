import { createReadStream, existsSync, readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const ROOT = fileURLToPath(new URL('.', import.meta.url));

/**
 * Draco and Basis (KTX2) decoders ship inside the `three` package. Serve them
 * at /decoders/* in dev and copy them into the build, so the viewer never
 * depends on a CDN and nothing has to be written into the Astra-owned
 * public/assets/ tree.
 */
const DECODER_DIRS: Record<string, string> = {
  draco: 'node_modules/three/examples/jsm/libs/draco/gltf',
  basis: 'node_modules/three/examples/jsm/libs/basis',
};
const DECODER_MIME: Record<string, string> = {
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
};

function decoders(): Plugin {
  return {
    name: 'speed400-decoders',
    configureServer(server) {
      server.middlewares.use('/decoders', (req, res, next) => {
        const match = /^\/(draco|basis)\/([\w.-]+)$/.exec((req.url ?? '').split('?')[0]);
        if (!match) return next();
        const file = join(ROOT, DECODER_DIRS[match[1]], match[2]);
        const mime = DECODER_MIME[extname(file)];
        if (!mime || !existsSync(file)) return next();
        res.setHeader('Content-Type', mime);
        createReadStream(file).pipe(res);
      });
    },
    generateBundle() {
      for (const [name, dir] of Object.entries(DECODER_DIRS)) {
        for (const file of readdirSync(join(ROOT, dir))) {
          if (!DECODER_MIME[extname(file)]) continue;
          this.emitFile({
            type: 'asset',
            fileName: `decoders/${name}/${file}`,
            source: readFileSync(join(ROOT, dir, file)),
          });
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), decoders()],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1400,
  },
});
