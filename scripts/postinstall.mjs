// Corre después de `npm install` / `npm ci`.
//
// node-pty 1.1.0 publica `spawn-helper` (el programa con el que abre las
// consolas en Mac) sin permiso de ejecución: sin esto, ninguna consola abre
// («posix_spawnp failed»). electron-builder copia los permisos, así que la app
// empaquetada también lo necesita. Se puede sacar cuando node-pty lo corrija:
// https://github.com/microsoft/node-pty/issues/850

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform === 'darwin') {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  for (const arch of ['arm64', 'x64']) {
    const helper = path.join(root, 'node_modules', 'node-pty', 'prebuilds', `darwin-${arch}`, 'spawn-helper');
    if (fs.existsSync(helper)) fs.chmodSync(helper, 0o755);
  }
}
