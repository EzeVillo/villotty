// settings.json en userData. La lectura tolera un archivo ausente o roto.
// La escritura es atómica (json-file.ts).

import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { writeJsonAtomic } from './json-file.ts';
import { settingsFromJson, type Settings } from '../core/settings.ts';

export function settingsFile(): string {
  return path.join(app.getPath('userData'), 'settings.json');
}

export function loadSettings(): Settings {
  const file = settingsFile();
  try {
    const settings = settingsFromJson(fs.readFileSync(file, 'utf8'), process.platform);
    if (process.env.VILLOTTY_DEBUG === '1') console.log(`settings: ${file}`);
    return settings;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (process.env.VILLOTTY_DEBUG === '1') {
      console.log(`settings: ${file} (${code === 'ENOENT' ? 'sin archivo' : 'no se pudo leer'})`);
    }
    return settingsFromJson(null);
  }
}

export function storeSettings(settings: Settings): void {
  const file = settingsFile();
  writeJsonAtomic(file, 'settings', settings);
  if (process.env.VILLOTTY_DEBUG === '1') console.log(`settings: ${file}`);
}
