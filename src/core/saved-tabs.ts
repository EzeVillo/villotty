// Pestañas guardadas para reabrirlas («Al abrir: las pestañas de la última
// vez»). Puro: no toca el disco. Se guarda lo necesario para volver a abrir
// cada una: la shell, el nombre propio y la carpeta donde arrancó. No se
// guarda lo que había en pantalla ni lo que corría: al reabrir, cada pestaña
// arranca una shell nueva.
//
// Lo que no sirve se descarta de a una pestaña: un archivo roto o editado a
// mano no impide reabrir las demás.

import { normalizeLastShell, sameLastShell, type LastShell } from './settings.ts';

export interface SavedTab {
  readonly shell: LastShell;
  /** Nombre propio (renombrar). `null` sigue el título automático. */
  readonly name: string | null;
  /** Carpeta donde arrancó (la de «Abrir con Villotty»). `null` es la carpeta personal. */
  readonly folder: string | null;
}

export interface SavedTabs {
  readonly tabs: readonly SavedTab[];
  /** Índice de la activa en `tabs`. 0 si no hay pestañas. */
  readonly active: number;
}

/** Más que esto no se reabre: cada pestaña es un proceso. */
export const MAX_SAVED_TABS = 50;
const NAME_LIMIT = 500;
const FOLDER_LIMIT = 4096;

export function emptySavedTabs(): SavedTabs {
  return { tabs: [], active: 0 };
}

export function normalizeSavedTabs(raw: unknown): SavedTabs {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptySavedTabs();
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.tabs)) return emptySavedTabs();
  const wanted = typeof obj.active === 'number' && Number.isInteger(obj.active) ? obj.active : 0;
  const tabs: SavedTab[] = [];
  let active = 0;
  for (const [index, item] of obj.tabs.entries()) {
    if (tabs.length >= MAX_SAVED_TABS) break;
    const tab = normalizeTab(item);
    if (!tab) continue;
    // La activa es la guardada o, si se descartó, la que quedó antes de ella.
    if (index <= wanted) active = tabs.length;
    tabs.push(tab);
  }
  return { tabs, active };
}

/** `null` es un archivo que no está. JSON roto vale como «sin pestañas». */
export function savedTabsFromJson(text: string | null): SavedTabs {
  if (text === null || text === '') return emptySavedTabs();
  try {
    return normalizeSavedTabs(JSON.parse(text) as unknown);
  } catch {
    return emptySavedTabs();
  }
}

export function sameSavedTabs(a: SavedTabs, b: SavedTabs): boolean {
  if (a.active !== b.active || a.tabs.length !== b.tabs.length) return false;
  return a.tabs.every((tab, index) => {
    const other = b.tabs[index];
    return other !== undefined
      && sameLastShell(tab.shell, other.shell)
      && tab.name === other.name
      && tab.folder === other.folder;
  });
}

function normalizeTab(raw: unknown): SavedTab | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const shell = normalizeLastShell(obj.shell);
  if (!shell) return null;
  return { shell, name: normalizeName(obj.name), folder: normalizeFolder(obj.folder) };
}

function normalizeName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.trim();
  if (name === '') return null;
  const chars = Array.from(name);
  return chars.length > NAME_LIMIT ? chars.slice(0, NAME_LIMIT).join('') : name;
}

/**
 * Sólo rutas absolutas (`C:\…`, `\\servidor\…` o `/…`). Si la carpeta todavía
 * existe lo comprueba el proceso principal al abrir la consola.
 */
function normalizeFolder(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw === '' || raw.length > FOLDER_LIMIT || raw.includes('\0')) return null;
  if (!/^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(raw)) return null;
  return raw;
}

/**
 * La misma carpeta. En Windows y Mac las mayúsculas no cuentan y la barra
 * final tampoco; en Windows, `\` y `/` son lo mismo.
 */
export function sameFolder(a: string, b: string, platform: string): boolean {
  const norm = (value: string) => {
    let folder = platform === 'win32' ? value.replace(/\//g, '\\') : value;
    const root = platform === 'win32' ? /^[A-Za-z]:\\$/ : /^\/$/;
    if (!root.test(folder)) folder = folder.replace(/[\\/]+$/, '');
    return platform === 'linux' ? folder : folder.toLowerCase();
  };
  return norm(a) === norm(b);
}

/**
 * Al abrir la app con una carpeta, la primera pestaña reabierta que arrancaba
 * ahí: se usa esa en vez de sumar otra igual. Las reabiertas son consolas
 * nuevas, así que da lo mismo. -1 si ninguna.
 */
export function restoredTabInFolder(saved: SavedTabs, folder: string, platform: string): number {
  return saved.tabs.findIndex((tab) => tab.folder !== null && sameFolder(tab.folder, folder, platform));
}
