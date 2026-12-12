// Deshacer y rehacer del cuadro. Chromium no sirve acá: deja de agrupar lo que
// se escribe si entre tecla y tecla cambia el DOM, y en Villotty cambia con cada
// letra (el eco en la vista, el texto sugerido). Además sigue ofreciendo
// deshacer después de que la app cambió el cuadro por código, y ahí no hace
// nada. Este historial es del cuadro: deshacer cambia el cuadro y el espejo le
// manda la diferencia al programa, como cualquier edición.

export interface BoxState {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

/** Escribir y borrar de a poco se agrupan; lo demás (pegar, cortar, Ctrl+W, el historial) es un paso solo. */
export type EditKind = 'typing' | 'deleting' | 'other';

export interface UndoHistory {
  readonly past: readonly BoxState[];
  readonly future: readonly BoxState[];
  readonly current: BoxState;
  /** Tramo abierto: la próxima edición de este tipo, si sigue a la anterior, se suma al mismo paso. */
  readonly open: EditKind | null;
}

const LIMIT = 200;

export const EMPTY_BOX: BoxState = { text: '', start: 0, end: 0 };

/** Historial vacío: nada para deshacer. Va al abrir la consola y cada vez que la app vacía el cuadro. */
export function freshUndo(state: BoxState = EMPTY_BOX): UndoHistory {
  return { past: [], future: [], current: state, open: null };
}

export function canUndo(history: UndoHistory): boolean {
  return history.past.length > 0;
}

export function canRedo(history: UndoHistory): boolean {
  return history.future.length > 0;
}

/** `InputEvent.inputType` → tipo de edición. */
export function editKindOf(inputType: string): EditKind {
  if (inputType === 'insertText') return 'typing';
  if (inputType === 'deleteContentBackward' || inputType === 'deleteContentForward') return 'deleting';
  return 'other';
}

/** Anota el cuadro después de una edición. Sin cambio de texto, sólo se mueve la selección. */
export function recordEdit(history: UndoHistory, next: BoxState, kind: EditKind): UndoHistory {
  if (next.text === history.current.text) return { ...history, current: next };
  const joins = kind !== 'other' && history.open === kind && continues(history.current, next, kind);
  const past = joins ? history.past : [...history.past, history.current].slice(-LIMIT);
  return { past, future: [], current: next, open: kind === 'other' ? null : kind };
}

/** El caret se movió sin editar: lo próximo que se escriba es otro paso. */
export function moveSelection(history: UndoHistory, start: number, end: number): UndoHistory {
  const current = history.current;
  if (current.start === start && current.end === end) return history;
  return { ...history, current: { ...current, start, end }, open: null };
}

export function undoEdit(history: UndoHistory): { readonly history: UndoHistory; readonly state: BoxState } | null {
  const previous = history.past.at(-1);
  if (!previous) return null;
  return {
    history: {
      past: history.past.slice(0, -1),
      future: [...history.future, history.current],
      current: previous,
      open: null,
    },
    state: previous,
  };
}

export function redoEdit(history: UndoHistory): { readonly history: UndoHistory; readonly state: BoxState } | null {
  const next = history.future.at(-1);
  if (!next) return null;
  return {
    history: {
      past: [...history.past, history.current],
      future: history.future.slice(0, -1),
      current: next,
      open: null,
    },
    state: next,
  };
}

/**
 * ¿La edición sigue a la anterior, en el mismo lugar? Al escribir, cada palabra
 * con su espacio es un paso (como en VS Code): una letra después de un espacio
 * abre otro.
 */
function continues(prev: BoxState, next: BoxState, kind: EditKind): boolean {
  if (prev.start !== prev.end || next.start !== next.end) return false;
  const at = prev.start;
  if (kind === 'typing') {
    const added = next.text.length - prev.text.length;
    if (added <= 0 || next.start !== at + added) return false;
    const inserted = next.text.slice(at, next.start);
    if (next.text !== prev.text.slice(0, at) + inserted + prev.text.slice(at)) return false;
    const before = prev.text.slice(0, at);
    return !(/\s$/u.test(before) && /^\S/u.test(inserted));
  }
  const removed = prev.text.length - next.text.length;
  if (removed <= 0) return false;
  const from = next.start;
  if (from !== at - removed && from !== at) return false;
  return next.text === prev.text.slice(0, from) + prev.text.slice(from + removed);
}

/** Atajos de deshacer y rehacer: Ctrl+Z, Ctrl+Y y Ctrl+Shift+Z; en Mac, Cmd+Z y Cmd+Shift+Z. */
export function undoChord(
  platform: string,
  ev: { readonly code: string; readonly ctrlKey: boolean; readonly metaKey: boolean; readonly altKey: boolean; readonly shiftKey: boolean },
): 'undo' | 'redo' | null {
  if (ev.altKey) return null;
  const mod = platform === 'darwin' ? ev.metaKey && !ev.ctrlKey : ev.ctrlKey && !ev.metaKey;
  if (!mod) return null;
  if (ev.code === 'KeyZ') return ev.shiftKey ? 'redo' : 'undo';
  if (ev.code === 'KeyY' && !ev.shiftKey && platform !== 'darwin') return 'redo';
  return null;
}
