// Geometría de la selección de la vista.
//
// `col` y `row` son coordenadas del buffer (la fila ya incluye el scrollback).
// El extremo es exclusivo, igual que `Terminal.select(col, row, length)` de
// xterm.js: el largo puede pasar de una fila a la otra.

export interface CellPos {
  readonly col: number;
  readonly row: number;
}

export interface SelectionSpan {
  readonly col: number;
  readonly row: number;
  readonly length: number;
}

/** `null` si el origen y el extremo coinciden (un clic, sin arrastre). */
export function selectionSpan(cols: number, anchor: CellPos, focus: CellPos): SelectionSpan | null {
  if (cols <= 0) return null;
  const anchorIndex = anchor.row * cols + anchor.col;
  const focusIndex = focus.row * cols + focus.col;
  if (anchorIndex === focusIndex) return null;
  const start = anchorIndex < focusIndex ? anchor : focus;
  const end = anchorIndex < focusIndex ? focus : anchor;
  const length = (end.row - start.row) * cols + (end.col - start.col);
  if (length <= 0) return null;
  return { col: start.col, row: start.row, length };
}
