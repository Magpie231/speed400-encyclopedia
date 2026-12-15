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

const VENDOR_CHUNKS: [name: string, test: RegExp][] = [
  ['three-core', /node_modules\/three\/build\/three\.core/],
  ['three-renderer', /node_modules\/three\/build\//],
  ['three-addons', /node_modules\/three\//],
  ['react', /node_modules\/(react|react-dom|scheduler)\//],
  ['r3f', /node_modules\/(@react-three\/|three-stdlib\/|@monogrid\/|fflate\/|zustand\/|its-fine\/|suspend-react\/|react-reconciler\/|use-sync-external-store\/)/],
];

export default defineConfig({
  // Relative asset URLs, so the same build runs from a web root, a sub-path or the desktop app.
  base: './',
  plugins: [react(), decoders()],
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        // Vendor code changes far less often than the app, so it is cached apart from it.
        // Vite 8 bundles with Rolldown, where `codeSplitting.groups` is the supported form
        // of Rollup's `manualChunks`. Each module goes to the highest-priority group that
        // matches it; three's core and its WebGL renderer are separate files upstream and
        // stay separate here, which keeps every chunk under the 500 kB advisory limit.
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: VENDOR_CHUNKS.map(([name, test], index) => ({ name, test, priority: VENDOR_CHUNKS.length - index })),
        },
      },
    },
  },
});
