// history.json en userData. Una lista de comandos por id de shell.
// La escritura es atómica (json-file.ts).

import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { writeJsonAtomic } from './json-file.ts';
import { historyFromJson, type ShellHistory } from '../core/history.ts';

export function historyFile(): string {
  return path.join(app.getPath('userData'), 'history.json');
}

export function loadHistory(): ShellHistory {
  const file = historyFile();
  try {
    const history = historyFromJson(fs.readFileSync(file, 'utf8'));
    if (process.env.VILLOTTY_DEBUG === '1') console.log(`historial: ${file}`);
    return history;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (process.env.VILLOTTY_DEBUG === '1') {
      console.log(`historial: ${file} (${code === 'ENOENT' ? 'sin archivo' : 'no se pudo leer'})`);
    }
    return historyFromJson(null);
  }
}

export function storeHistory(history: ShellHistory): void {
  const file = historyFile();
  writeJsonAtomic(file, 'history', history.byShell);
  if (process.env.VILLOTTY_DEBUG === '1') console.log(`historial: ${file}`);
}
