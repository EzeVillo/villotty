// Escritura atómica de los archivos de userData (settings.json, history.json,
// tabs.json): primero un temporal en la misma carpeta y después rename.

import fs from 'node:fs';
import path from 'node:path';

/** `prefix` nombra el temporal (`.prefix.<pid>.tmp`). */
export function writeJsonAtomic(file: string, prefix: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = path.join(path.dirname(file), `.${prefix}.${process.pid}.tmp`);
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  try {
    fs.renameSync(tmp, file);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'EPERM' && code !== 'EEXIST') {
      fs.rmSync(tmp, { force: true });
      throw error;
    }
    // En Windows rename no siempre pisa un archivo que ya existe.
    fs.rmSync(file, { force: true });
    try {
      fs.renameSync(tmp, file);
    } catch (second) {
      fs.rmSync(tmp, { force: true });
      throw second;
    }
  }
}
