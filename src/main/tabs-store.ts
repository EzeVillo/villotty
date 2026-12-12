// tabs.json en userData: las pestañas de la última ventana que se cerró, para
// «Al abrir: las pestañas de la última vez» (ver saved-tabs.ts). La lectura
// tolera un archivo ausente o roto. La escritura es atómica (json-file.ts).

import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { writeJsonAtomic } from './json-file.ts';
import { savedTabsFromJson, type SavedTabs } from '../core/saved-tabs.ts';

export function tabsFile(): string {
  return path.join(app.getPath('userData'), 'tabs.json');
}

export function loadTabs(): SavedTabs {
  const file = tabsFile();
  try {
    return savedTabsFromJson(fs.readFileSync(file, 'utf8'));
  } catch {
    return savedTabsFromJson(null);
  }
}

/** Si no se puede escribir, la próxima vez abre lo que ya estaba: no vale cortar el cierre. */
export function storeTabs(tabs: SavedTabs): void {
  const file = tabsFile();
  try {
    writeJsonAtomic(file, 'tabs', tabs);
    if (process.env.VILLOTTY_DEBUG === '1') console.log(`tabs: ${file} (${tabs.tabs.length})`);
  } catch (error) {
    console.error(`tabs: ${file}:`, error);
  }
}
