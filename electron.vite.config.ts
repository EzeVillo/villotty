import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'electron-vite';

const root = path.dirname(fileURLToPath(import.meta.url));

// node-pty es nativo: externalizeDeps (el default) lo deja fuera del bundle
// de main, junto con el resto de dependencies. No se empaqueta.
export default defineConfig({
  main: {
    build: {
      externalizeDeps: true,
    },
  },
  preload: {
    build: {
      externalizeDeps: true,
      // El preload con sandbox no acepta `import`: Electron lo evalúa como
      // script clásico. CommonJS (`require`) sí carga.
      rolldownOptions: {
        input: 'src/preload/index.ts',
        output: {
          format: 'cjs',
          entryFileNames: 'index.js',
        },
      },
    },
  },
  renderer: {
    // El renderer importa src/core, que está fuera de src/renderer.
    server: {
      fs: {
        allow: [root],
      },
    },
  },
});
