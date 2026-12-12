// Lectura de celdas compartida por las heurísticas. Nada de esto mira el
// emulador: trabaja sobre la foto `Screen`.

import type { Cell, Color, Row, Screen } from '../screen.ts';

export interface Atom {
  readonly ch: string;
  readonly col: number;
  /** Fondo distinto del dominante, o video inverso: candidato a selección. */
  readonly selected: boolean;
  readonly muted: boolean;
  readonly fg: string;
}

export function colorKey(color: Color): string {
  if (color.kind === 'default') return '-';
  if (color.kind === 'palette') return `p${color.index}`;
  return `r${color.value.toString(16)}`;
}

/** Atenuado: atributo dim, gris de paleta o un RGB gris medio. El blanco no entra. */
export function isMuted(cell: Cell): boolean {
  if (cell.dim) return true;
  if (cell.fg.kind === 'palette') {
    const index = cell.fg.index;
    if (index === 8) return true;
    return index >= 232 && index <= 250;
  }
  if (cell.fg.kind === 'rgb') {
    const red = (cell.fg.value >> 16) & 0xff;
    const green = (cell.fg.value >> 8) & 0xff;
    const blue = cell.fg.value & 0xff;
    const max = Math.max(red, green, blue);
    const min = Math.min(red, green, blue);
    return max - min <= 16 && max >= 50 && max <= 180;
  }
  return false;
}

/** Espacio, incluido el de no separación que algunas TUI usan después del prompt. */
export function isGapChar(ch: string): boolean {
  return ch.trim() === '';
}

/** Box Drawing (U+2500–U+257F): │ ┃ ╭ ╮ ╰ ╯ ─ ┌ └ y el resto del bloque. */
export function isBoxChar(ch: string): boolean {
  const code = ch.codePointAt(0);
  return code !== undefined && code >= 0x2500 && code <= 0x257f;
}

export function atomsOf(row: Row, selected: (cell: Cell) => boolean, from = 0, to = row.cells.length): Atom[] {
  const out: Atom[] = [];
  const end = Math.min(to, row.cells.length);
  for (let col = Math.max(0, from); col < end; col++) {
    const cell = row.cells[col];
    if (!cell || cell.width === 0) continue;
    out.push({
      ch: cell.char === '' ? ' ' : cell.char,
      col,
      selected: selected(cell),
      muted: isMuted(cell),
      fg: colorKey(cell.fg),
    });
  }
  return out;
}

export function atomsText(atoms: readonly Atom[]): string {
  let text = '';
  for (const atom of atoms) text += atom.ch;
  return text;
}

export interface Frame {
  readonly left: number | null;
  readonly right: number | null;
  /** La fila no tiene texto: sólo trazos de caja y espacios. */
  readonly borderOnly: boolean;
}

export function frameOf(row: Row): Frame {
  let left: number | null = null;
  let right: number | null = null;
  let box = false;
  let text = false;
  for (let col = 0; col < row.cells.length; col++) {
    const cell = row.cells[col];
    if (!cell || cell.width === 0) continue;
    const ch = cell.char;
    if (ch === '' || ch === ' ') continue;
    if (isBoxChar(ch)) {
      box = true;
      if (left === null) left = col;
      right = col;
    } else {
      text = true;
    }
  }
  return { left, right, borderOnly: box && !text };
}

export function interior(row: Row): { from: number; to: number; width: number | null } {
  const frame = frameOf(row);
  const from = frame.left === null ? 0 : frame.left + 1;
  const to = frame.right !== null && frame.right > from ? frame.right : row.cells.length;
  const width = frame.left !== null && frame.right !== null && frame.right > frame.left
    ? frame.right - frame.left - 1
    : null;
  return { from, to, width };
}

export function isBlank(row: Row): boolean {
  for (const cell of row.cells) {
    if (cell.width === 0) continue;
    if (cell.char !== '' && cell.char !== ' ') return false;
  }
  return true;
}

/** Ancho de pantalla de un string ya extraído. Los ASCII ocupan 1. */
export function textWidth(text: string): number {
  let width = 0;
  for (const ch of text) width += isWide(ch) ? 2 : 1;
  return width;
}

function isWide(ch: string): boolean {
  const code = ch.codePointAt(0) ?? 0;
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    code === 0x2329 || code === 0x232a ||
    (code >= 0x2e80 && code <= 0xa4cf && code !== 0x303f) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe10 && code <= 0xfe19) ||
    (code >= 0xfe30 && code <= 0xfe6f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x1f300 && code <= 0x1f9ff) ||
    (code >= 0x20000 && code <= 0x3fffd)
  );
}

export function sameRow(a: Row, b: Row): boolean {
  if (a.wrapped !== b.wrapped || a.cells.length !== b.cells.length) return false;
  for (let i = 0; i < a.cells.length; i++) {
    const left = a.cells[i];
    const right = b.cells[i];
    if (!left || !right) return false;
    if (left.char !== right.char || left.width !== right.width) return false;
    if (left.bold !== right.bold || left.dim !== right.dim || left.italic !== right.italic) return false;
    if (left.underline !== right.underline || left.inverse !== right.inverse || left.invisible !== right.invisible) return false;
    if (colorKey(left.fg) !== colorKey(right.fg) || colorKey(left.bg) !== colorKey(right.bg)) return false;
  }
  return true;
}

export function inScreen(screen: Screen, pos: { row: number; col: number }): boolean {
  return pos.row >= 0 && pos.row < screen.rows && pos.col >= 0 && pos.col <= screen.cols;
}

/**
 * El cursor real, si se ve. Si el programa lo escondió, un único carácter en
 * video inverso (el bloque que dibujan las TUIs). Una fila entera en inverso
 * es una selección, no un cursor, y acá da null.
 */
export function caretOf(screen: Screen): { row: number; col: number } | null {
  if (screen.cursor.visible && inScreen(screen, screen.cursor)) {
    return { row: screen.cursor.row, col: screen.cursor.col };
  }
  const found: { row: number; col: number }[] = [];
  for (let row = 0; row < screen.rows; row++) {
    const line = screen.lines[row];
    if (!line) continue;
    const cols: number[] = [];
    for (let col = 0; col < line.cells.length; col++) {
      const cell = line.cells[col];
      if (!cell || cell.width === 0 || !cell.inverse) continue;
      cols.push(col);
    }
    if (cols.length === 1) {
      const col = cols[0];
      if (col !== undefined) found.push({ row, col });
    }
  }
  return found.length === 1 ? found[0]! : null;
}

/**
 * Estilo de selección respecto del fondo dominante de esas filas. El color de
 * letra no cuenta: `ls --color` pinta archivos y no es una selección.
 *
 * Dominante es el fondo de más filas (el de la mayoría de las letras de cada
 * una), no el de más letras: en una lista de dos, la opción elegida puede
 * tener más letras que la otra. Empatados, gana el fondo por defecto, y el
 * video inverso nunca: una lista de dos con una resaltada es un empate.
 */
export function selectionOf(screen: Screen, rows: readonly number[]): (cell: Cell) => boolean {
  const counts = new Map<string, number>();
  for (const index of rows) {
    const line = screen.lines[index];
    if (!line) continue;
    const inRow = new Map<string, number>();
    for (const cell of line.cells) {
      if (cell.width === 0) continue;
      if (cell.char === '' || cell.char === ' ') continue;
      const key = cell.inverse ? 'inv' : colorKey(cell.bg);
      inRow.set(key, (inRow.get(key) ?? 0) + 1);
    }
    const main = topKey(inRow);
    if (main !== null) counts.set(main, (counts.get(main) ?? 0) + 1);
  }
  const dominant = topKey(counts) ?? '-';
  return (cell) => (cell.inverse ? 'inv' : colorKey(cell.bg)) !== dominant;
}

/** La clave más contada; empatadas, el fondo por defecto antes que un color y un color antes que el inverso. */
function topKey(counts: ReadonlyMap<string, number>): string | null {
  const rank = (key: string) => (key === '-' ? 0 : key === 'inv' ? 2 : 1);
  let best: string | null = null;
  for (const [key, count] of counts) {
    const current = best === null ? -1 : counts.get(best)!;
    if (count > current || (count === current && best !== null && rank(key) < rank(best))) best = key;
  }
  return best;
}
