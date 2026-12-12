// La parte de shell integration que toca el disco: los archivos de zsh van a
// una carpeta de la app (userData/shell-integration/zsh) y ZDOTDIR apunta ahí.
// Se escriben la primera vez que se abre una zsh, y sólo si cambiaron.

import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { ZSH_FILES } from '../core/shell-integration.ts';

let zshDir: string | null | undefined;

/** La carpeta con los archivos de zsh, o null si no se pudieron escribir. */
export function zshIntegrationDir(): string | null {
  if (zshDir !== undefined) return zshDir;
  try {
    const dir = path.join(app.getPath('userData'), 'shell-integration', 'zsh');
    fs.mkdirSync(dir, { recursive: true });
    for (const [name, content] of Object.entries(ZSH_FILES)) {
      const file = path.join(dir, name);
      if (readText(file) !== content) fs.writeFileSync(file, content, 'utf8');
    }
    zshDir = dir;
  } catch (error) {
    console.warn(`shell integration: no se pudieron escribir los archivos de zsh (${String(error)})`);
    zshDir = null;
  }
  return zshDir;
}

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}
