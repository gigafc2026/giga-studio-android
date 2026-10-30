import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * `@imgly/background-removal` loads its ONNX runtime (.mjs + .wasm) from its own
 * CDN at runtime through `env.wasm.wasmPaths`, but bundling `onnxruntime-web`
 * makes Vite emit a copy of the 24 MB JSEP wasm as a static asset. That file is
 * never requested and exceeds static-host per-file limits (Cloudflare caps at
 * 10 MiB), so drop it from the build output.
 */
function dropUnusedOrtWasm(): Plugin {
  const LIMIT = 10 * 1024 * 1024;
  return {
    name: 'drop-unused-ort-wasm',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const [fileName, output] of Object.entries(bundle)) {
        if (output.type !== 'asset' || !fileName.endsWith('.wasm')) continue;
        const size =
          typeof output.source === 'string' ? output.source.length : output.source.byteLength;
        if (size > LIMIT) {
          delete bundle[fileName];
          this.warn(
            `Dropped ${fileName} (${(size / 1024 / 1024).toFixed(1)} MB): ORT loads its wasm from the IMG.LY CDN at runtime.`,
          );
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), dropUnusedOrtWasm()],
  // The background-removal package ships wasm-backed ONNX runtime; keeping it
  // out of the pre-bundler avoids breaking its dynamic worker/wasm loading.
  optimizeDeps: {
    exclude: ['@imgly/background-removal', 'onnxruntime-web'],
  },
  server: {
    port: 5173,
    // Cross-origin isolation unlocks SharedArrayBuffer, which lets the ONNX
    // runtime use multi-threaded WASM (roughly 4x faster segmentation).
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless',
    },
  },
  preview: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless',
    },
  },
  build: {
    target: 'es2022',
  },
});
