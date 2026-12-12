// Lista de pestañas y el título que se muestra. Puro: no mira el DOM ni la pty.
// El id lo genera el renderer. Acá sólo se decide el orden y cuál está activa.

export interface TabStrip {
  readonly ids: readonly string[];
  readonly activeId: string | null;
}

export interface TabTitleInput {
  readonly custom?: string | null;
  readonly program?: string | null;
  readonly shell?: string | null;
  /** Ruta del ejecutable de la shell. Si el programa manda eso como título, no aporta. */
  readonly shellFile?: string | null;
}

export interface TabChordEvent {
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly metaKey: boolean;
  readonly code: string;
}

/** Ctrl+Shift+T abre, Ctrl+Shift+W cierra, Ctrl+Tab avanza y Ctrl+Shift+Tab retrocede. */
export type TabChord = 'new' | 'close' | 'next' | 'previous';

const TITLE_LIMIT = 60;

export function emptyStrip(): TabStrip {
  return { ids: [], activeId: null };
}

/** La nueva queda activa, a la derecha de la activa. Un id repetido no se agrega. */
export function addTab(strip: TabStrip, id: string): TabStrip {
  if (id === '' || strip.ids.includes(id)) return strip;
  const activeAt = strip.activeId === null ? -1 : strip.ids.indexOf(strip.activeId);
  const insertAt = activeAt < 0 ? strip.ids.length : activeAt + 1;
  const ids = [...strip.ids.slice(0, insertAt), id, ...strip.ids.slice(insertAt)];
  return { ids, activeId: id };
}

/**
 * Si se cierra la activa, pasa a la de la derecha o, si no hay, a la de la
 * izquierda. Cerrar otra deja la activa donde está.
 */
export function closeTab(strip: TabStrip, id: string): TabStrip {
  const index = strip.ids.indexOf(id);
  if (index < 0) return strip;
  const ids = strip.ids.filter((item) => item !== id);
  if (ids.length === 0) return emptyStrip();
  if (strip.activeId !== id) return { ids, activeId: strip.activeId };
  const activeId = ids[index] ?? ids[index - 1] ?? null;
  return { ids, activeId };
}

/** Al final de la barra y activa: la que pide «Abrir con Villotty» con la app abierta. */
export function appendTab(strip: TabStrip, id: string): TabStrip {
  if (id === '' || strip.ids.includes(id)) return strip;
  return { ids: [...strip.ids, id], activeId: id };
}

export function activateTab(strip: TabStrip, id: string): TabStrip {
  if (!strip.ids.includes(id) || strip.activeId === id) return strip;
  return { ids: strip.ids, activeId: id };
}

export function nextTab(strip: TabStrip): TabStrip {
  return cycle(strip, 1);
}

export function previousTab(strip: TabStrip): TabStrip {
  return cycle(strip, -1);
}

/** `toIndex` es el lugar en la lista resultante. Se recorta si se pasa. */
export function moveTab(strip: TabStrip, id: string, toIndex: number): TabStrip {
  const from = strip.ids.indexOf(id);
  if (from < 0 || strip.ids.length < 2) return strip;
  const index = Math.max(0, Math.min(strip.ids.length - 1, Math.floor(toIndex)));
  if (index === from) return strip;
  const rest = strip.ids.filter((item) => item !== id);
  const ids = [...rest.slice(0, index), id, ...rest.slice(index)];
  return { ids, activeId: strip.activeId };
}

/**
 * Índice final al soltar `from` sobre `target`. `before` es la mitad izquierda
 * del objetivo. Sirve para arrastrar la pestaña.
 */
export function dropIndex(from: number, target: number, before: boolean): number {
  let index = target + (before ? 0 : 1);
  if (from < index) index -= 1;
  return index;
}

/**
 * Nombre propio si lo hay; si no, el título que mandó el programa; si no, la
 * etiqueta de la shell. Se recortan los espacios y, para mostrar, no pasa de
 * 60 caracteres.
 */
export function tabTitle(input: TabTitleInput): string {
  const text = tabTitleSource(input);
  const chars = Array.from(text);
  if (chars.length <= TITLE_LIMIT) return text;
  return `${chars.slice(0, TITLE_LIMIT - 1).join('')}…`;
}

/** El mismo título, sin el límite de los 60 caracteres. */
export function tabTitleSource(input: TabTitleInput): string {
  const custom = trimmed(input.custom);
  if (custom) return custom;
  const program = trimmed(input.program);
  if (program && !samePath(program, trimmed(input.shellFile))) return program;
  return trimmed(input.shell);
}

/** PowerShell, por ejemplo, anuncia la ruta de su `.exe` como título. */
function samePath(a: string, b: string): boolean {
  if (a === '' || b === '') return false;
  const norm = (value: string) => value.replace(/\\/g, '/').toLowerCase();
  return norm(a) === norm(b);
}

/**
 * Atajo de pestañas. En Mac el modificador es Cmd; en el resto, Ctrl.
 * Como en Chrome y Windows Terminal: AvPág pasa a la siguiente y RePág a la anterior.
 * Ctrl+Shift+W cierra siempre, también en modo directo. En Mac, Cmd+W y
 * Cmd+Shift+W: Cmd no choca con los programas de consola. Ctrl+W sin Shift en
 * Windows y Linux no es de acá: lo decide `ctrlWAction` (keys.ts).
 * Alt no entra: en muchos teclados Ctrl+Alt es AltGr.
 */
export function tabChord(ev: TabChordEvent, platform: string): TabChord | null {
  if (ev.altKey) return null;
  const mac = platform === 'darwin';
  const primary = mac ? ev.metaKey && !ev.ctrlKey : ev.ctrlKey && !ev.metaKey;
  if (!primary) return null;
  if (ev.shiftKey && ev.code === 'KeyT') return 'new';
  if (ev.code === 'KeyW') return mac || ev.shiftKey ? 'close' : null;
  if (ev.code === 'Tab') return ev.shiftKey ? 'previous' : 'next';
  if (ev.shiftKey) return null;
  if (ev.code === 'PageDown') return 'next';
  if (ev.code === 'PageUp') return 'previous';
  return null;
}

function cycle(strip: TabStrip, delta: number): TabStrip {
  const count = strip.ids.length;
  if (count <= 1 || strip.activeId === null) return strip;
  const index = strip.ids.indexOf(strip.activeId);
  if (index < 0) return strip;
  const activeId = strip.ids[(index + delta + count) % count];
  if (!activeId || activeId === strip.activeId) return strip;
  return { ids: strip.ids, activeId };
}

function trimmed(value: string | null | undefined): string {
  return (value ?? '').trim();
}
