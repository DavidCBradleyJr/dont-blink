import { defineConfig } from 'vite';
import { cpSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));

/**
 * Serves MediaPipe's WASM from our own origin instead of a CDN, so the game
 * works offline and nothing third-party loads next to the webcam.
 */
function mediapipeWasm() {
  const from = resolve(root, 'node_modules/@mediapipe/tasks-vision/wasm');
  const to = resolve(root, 'public/mediapipe/wasm');
  const files = ['vision_wasm_internal.js', 'vision_wasm_internal.wasm'];
  return {
    name: 'mediapipe-wasm',
    config() {
      mkdirSync(to, { recursive: true });
      for (const file of files) {
        const src = join(from, file);
        const dest = join(to, file);
        if (!existsSync(dest) || statSync(dest).size !== statSync(src).size) cpSync(src, dest);
      }
    },
  };
}

/**
 * Exposes the files that really exist in public/models and public/audio as
 * `virtual:asset-manifest`. The game only requests what is listed, so a missing
 * optional model never causes a 404. Dropping a file in reloads the dev page.
 */
function assetManifest() {
  const id = 'virtual:asset-manifest';
  const dirs = {
    models: { dir: resolve(root, 'public/models'), exts: ['.glb'] },
    audio: { dir: resolve(root, 'public/audio'), exts: ['.mp3', '.wav', '.ogg'] },
  };
  const scan = ({ dir, exts }) =>
    existsSync(dir) ? readdirSync(dir).filter((f) => exts.includes(extname(f).toLowerCase())).sort() : [];
  return {
    name: 'asset-manifest',
    resolveId: (source) => (source === id ? '\0' + id : null),
    load(resolved) {
      if (resolved !== '\0' + id) return null;
      return `export const models = ${JSON.stringify(scan(dirs.models))};
export const audio = ${JSON.stringify(scan(dirs.audio))};`;
    },
    configureServer(server) {
      const watched = Object.values(dirs);
      const onChange = (file) => {
        if (!watched.some(({ dir, exts }) => file.startsWith(dir) && exts.includes(extname(file).toLowerCase()))) return;
        const mod = server.moduleGraph.getModuleById('\0' + id);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.add(watched.map((w) => w.dir));
      server.watcher.on('add', onChange).on('unlink', onChange).on('change', onChange);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [mediapipeWasm(), assetManifest()],
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  test: { include: ['src/**/*.test.js'] },
});
