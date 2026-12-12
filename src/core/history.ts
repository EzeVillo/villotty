// Historial propio del cuadro, uno por shell. Puro: no toca el disco.
// No guarda vacíos, ni lo que empieza con espacio (como HISTCONTROL=ignorespace),
// ni una repetición de la última entrada. Como mucho 500 por shell.

export const HISTORY_LIMIT = 500;

export interface ShellHistory {
  readonly byShell: Readonly<Record<string, readonly string[]>>;
}

export interface HistoryPlace {
  /** Índice en la lista (0 = la más vieja). null si se está viendo el borrador. */
  readonly index: number | null;
  readonly draft: string;
}

export interface HistoryStep {
  readonly place: HistoryPlace;
  readonly text: string;
}

export function emptyShellHistory(): ShellHistory {
  return { byShell: {} };
}

export function historyIdle(): HistoryPlace {
  return { index: null, draft: '' };
}

export function normalizeHistory(raw: unknown): ShellHistory {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyShellHistory();
  const byShell: Record<string, readonly string[]> = {};
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!isShellId(id) || !Array.isArray(value)) continue;
    const entries = sanitizeEntries(value);
    if (entries.length > 0) byShell[id] = entries;
  }
  return { byShell };
}

/** `null` es un archivo que no está. JSON roto es un historial vacío. */
export function historyFromJson(text: string | null): ShellHistory {
  if (text === null || text === '') return emptyShellHistory();
  try {
    return normalizeHistory(JSON.parse(text) as unknown);
  } catch {
    return emptyShellHistory();
  }
}

/** La misma referencia si la línea no se guarda. */
export function rememberCommand(history: ShellHistory, shellId: string, line: string): ShellHistory {
  if (!isShellId(shellId)) return history;
  const prev = history.byShell[shellId] ?? [];
  const next = addEntry(prev, line);
  if (next === prev) return history;
  return { byShell: { ...history.byShell, [shellId]: next } };
}

/**
 * ↑ y ↓ recorren el historial con el cuadro vacío, o si ya se lo está
 * recorriendo y no se editó. Con texto escrito, las flechas son del texto.
 */
export function recallAllowed(place: HistoryPlace, current: string): boolean {
  return current === '' || place.index !== null;
}

/**
 * ↑. `null` si no hay historial: la tecla se queda en el cuadro.
 * En la entrada más vieja se queda ahí, para no mover el caret.
 */
export function historyOlder(
  entries: readonly string[],
  place: HistoryPlace,
  current: string,
): HistoryStep | null {
  if (entries.length === 0) return null;
  if (place.index === null) {
    const index = entries.length - 1;
    return { place: { index, draft: current }, text: entries[index] ?? '' };
  }
  const clamped = Math.min(Math.max(place.index, 0), entries.length - 1);
  const index = clamped > 0 ? clamped - 1 : 0;
  return { place: { index, draft: place.draft }, text: entries[index] ?? '' };
}

/** ↓. `null` si no se estaba recorriendo. Pasada la última, vuelve el borrador. */
export function historyNewer(entries: readonly string[], place: HistoryPlace): HistoryStep | null {
  if (place.index === null || entries.length === 0) return null;
  if (place.index >= entries.length - 1) {
    return { place: historyIdle(), text: place.draft };
  }
  const index = place.index + 1;
  return { place: { index, draft: place.draft }, text: entries[index] ?? '' };
}

/** Escribir en el cuadro corta el recorrido. */
export function historyEdited(place: HistoryPlace): HistoryPlace {
  if (place.index === null && place.draft === '') return place;
  return historyIdle();
}

function addEntry(entries: readonly string[], line: string): readonly string[] {
  if (line === '' || line.startsWith(' ')) return entries;
  if (entries[entries.length - 1] === line) return entries;
  const next = entries.length >= HISTORY_LIMIT
    ? [...entries.slice(entries.length - HISTORY_LIMIT + 1), line]
    : [...entries, line];
  return next;
}

function sanitizeEntries(value: readonly unknown[]): string[] {
  const entries: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || item === '' || item.startsWith(' ')) continue;
    if (entries[entries.length - 1] === item) continue;
    entries.push(item);
  }
  if (entries.length > HISTORY_LIMIT) return entries.slice(entries.length - HISTORY_LIMIT);
  return entries;
}

function isShellId(id: string): boolean {
  return id !== ''
    && id.length <= 2048
    && id !== '__proto__'
    && id !== 'constructor'
    && id !== 'prototype';
}
