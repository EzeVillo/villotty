// Arma un `Screen` desde un emulador con la API de xterm.js.
//
// Sirve igual para `@xterm/xterm` (la vista de la app) y `@xterm/headless`
// (pruebas): las dos exponen el mismo buffer. Se usan interfaces estructurales
// mínimas para que el núcleo no importe xterm.js en tiempo de ejecución.

import type { Cell, Color, InputStart, Row, Screen } from './screen.ts';
import { DEFAULT_COLOR } from './screen.ts';

export interface CellLike {
  getChars(): string;
  getWidth(): number;
  isFgDefault(): boolean;
  isFgPalette(): boolean;
  isFgRGB(): boolean;
  getFgColor(): number;
  isBgDefault(): boolean;
  isBgPalette(): boolean;
  isBgRGB(): boolean;
  getBgColor(): number;
  isBold(): number;
  isDim(): number;
  isItalic(): number;
  isUnderline(): number;
  isInverse(): number;
  isInvisible(): number;
}

export interface LineLike {
  readonly isWrapped: boolean;
  getCell(x: number, cell?: CellLike): CellLike | undefined;
}

export interface BufferLike {
  readonly type: 'normal' | 'alternate';
  readonly cursorX: number;
  readonly cursorY: number;
  readonly viewportY: number;
  readonly baseY: number;
  getLine(y: number): LineLike | undefined;
  getNullCell(): CellLike;
}

export interface TerminalLike {
  readonly cols: number;
  readonly rows: number;
  readonly buffer: { readonly active: BufferLike };
  readonly modes: {
    readonly bracketedPasteMode: boolean;
    readonly applicationCursorKeysMode: boolean;
    readonly mouseTrackingMode: 'none' | 'x10' | 'vt200' | 'drag' | 'any';
  };
}

/** Parte del parser de xterm.js que hace falta para rastrear modos que la API no expone. */
export interface ParserLike {
  registerCsiHandler(
    id: { prefix?: string; final: string },
    callback: (params: (number | number[])[]) => boolean | Promise<boolean>,
  ): { dispose(): void };
}

/**
 * xterm.js no expone si el programa escondió el cursor. Este rastreador escucha
 * `CSI ? 25 h` / `CSI ? 25 l` sin interferir con el manejo normal (devuelve false).
 */
export function trackCursorVisibility(term: { readonly parser: ParserLike }): {
  readonly visible: boolean;
  dispose(): void;
} {
  const state = { visible: true };
  const has25 = (params: (number | number[])[]) => params.some((p) => p === 25);
  const show = term.parser.registerCsiHandler({ prefix: '?', final: 'h' }, (params) => {
    if (has25(params)) state.visible = true;
    return false;
  });
  const hide = term.parser.registerCsiHandler({ prefix: '?', final: 'l' }, (params) => {
    if (has25(params)) state.visible = false;
    return false;
  });
  return {
    get visible() {
      return state.visible;
    },
    dispose() {
      show.dispose();
      hide.dispose();
    },
  };
}

function fgColor(cell: CellLike): Color {
  if (cell.isFgDefault()) return DEFAULT_COLOR;
  if (cell.isFgPalette()) return { kind: 'palette', index: cell.getFgColor() };
  return { kind: 'rgb', value: cell.getFgColor() };
}

function bgColor(cell: CellLike): Color {
  if (cell.isBgDefault()) return DEFAULT_COLOR;
  if (cell.isBgPalette()) return { kind: 'palette', index: cell.getBgColor() };
  return { kind: 'rgb', value: cell.getBgColor() };
}

function toCell(cell: CellLike | undefined): Cell {
  if (!cell) {
    return {
      char: '', width: 1, fg: DEFAULT_COLOR, bg: DEFAULT_COLOR,
      bold: false, dim: false, italic: false, underline: false, inverse: false, invisible: false,
    };
  }
  const width = cell.getWidth();
  return {
    char: cell.getChars(),
    width: width === 0 ? 0 : width === 2 ? 2 : 1,
    fg: fgColor(cell),
    bg: bgColor(cell),
    bold: cell.isBold() !== 0,
    dim: cell.isDim() !== 0,
    italic: cell.isItalic() !== 0,
    underline: cell.isUnderline() !== 0,
    inverse: cell.isInverse() !== 0,
    invisible: cell.isInvisible() !== 0,
  };
}

function rowFromLine(line: LineLike | undefined, cols: number, scratch: CellLike): Row {
  const cells: Cell[] = [];
  for (let x = 0; x < cols; x++) {
    cells.push(toCell(line?.getCell(x, scratch)));
  }
  return { cells, wrapped: line?.isWrapped ?? false };
}

/**
 * Filas `[start, end)` del buffer, en índices absolutos (el 0 es el principio
 * del scrollback, no del viewport). Sirve para copiar una selección que quedó
 * fuera de lo visible.
 */
export function rowsFromBuffer(buffer: BufferLike, cols: number, start: number, end: number): Row[] {
  const from = Math.max(0, Math.floor(start));
  const to = Math.max(from, Math.floor(end));
  const scratch = buffer.getNullCell();
  const rows: Row[] = [];
  for (let y = from; y < to; y++) {
    rows.push(rowFromLine(buffer.getLine(y), cols, scratch));
  }
  return rows;
}

/**
 * Foto de lo visible en el emulador. `cursorVisible` viene de `trackCursorVisibility`
 * (true por defecto) e `inputStart`, de `trackPromptMarks` (prompt-marks.ts).
 */
export function snapshotFromTerminal(term: TerminalLike, cursorVisible = true, inputStart: InputStart | null = null): Screen {
  const buffer = term.buffer.active;
  const lines = rowsFromBuffer(buffer, term.cols, buffer.viewportY, buffer.viewportY + term.rows);
  // cursorY es relativo a baseY; si el usuario scrolleó, el viewport no está en baseY.
  const cursorRow = buffer.baseY + buffer.cursorY - buffer.viewportY;
  return {
    cols: term.cols,
    rows: term.rows,
    lines,
    cursor: { row: cursorRow, col: buffer.cursorX, visible: cursorVisible },
    altScreen: buffer.type === 'alternate',
    bracketedPaste: term.modes.bracketedPasteMode,
    applicationCursorKeys: term.modes.applicationCursorKeysMode,
    mouseTracking: term.modes.mouseTrackingMode,
    inputStart,
  };
}
