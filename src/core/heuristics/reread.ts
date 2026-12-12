// Anclaje y relectura de la línea que el usuario escribió.

import type { Screen } from '../screen.ts';
import type { GridPos } from './types.ts';
import { atomsOf, caretOf, frameOf, inScreen, interior, isBlank, isGapChar } from './cells.ts';
import type { Atom } from './cells.ts';

interface Placed {
  readonly ch: string;
  readonly row: number;
  readonly col: number;
  readonly muted: boolean;
}

/** Dónde empieza en pantalla el texto que el usuario escribió. */
export function findInputAnchor(screen: Screen, knownText: string, hint: GridPos | null): GridPos | null {
  const needle = knownText.replace(/\s+$/u, '');
  if (needle === '') {
    // El cursor (o el bloque inverso de una TUI) queda al final de lo que el
    // programa recuperó. El hint, si está en pantalla, es el comienzo del
    // texto del usuario: hay que leer desde ahí.
    if (hint && inScreen(screen, hint)) return hint;
    return caretOf(screen);
  }
  const matches = findAll(screen, needle);
  if (matches.length === 0) return null;
  const caret = caretOf(screen);
  let best = matches[0]!;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const match of matches) {
    let score = match.row;
    if (caret) {
      score -= Math.abs(match.row - caret.row) * 10;
      if (match.row === caret.row) score += 100;
      const endCol = match.col + needle.length;
      if (caret.row === match.row && caret.col >= match.col && caret.col <= endCol) score += 50;
      if (caret.row === match.row && caret.col === endCol) score += 30;
    }
    if (hint && inScreen(screen, hint)) {
      score -= Math.abs(match.row - hint.row) * 3;
      if (hint.row === match.row && hint.col === match.col) score += 40;
    }
    if (score > bestScore) {
      bestScore = score;
      best = match;
    }
  }
  return best;
}

/**
 * Desde el ancla hasta el fin de la línea lógica. Une el soft wrap, el corte
 * de una TUI dentro de una caja y el corte con sangría (la fila siguiente está
 * vacía antes de la columna del ancla). El relleno atenuado de una entrada
 * vacía se lee como ''. El texto fantasma del final no entra: todavía no lo
 * escribió el usuario.
 */
/**
 * El caret está al final de la línea lógica: después de él sólo hay espacio,
 * borde o texto atenuado. Sin caret (ni cursor real ni el dibujado) da false.
 */
export function caretFinishesInput(screen: Screen, anchor: GridPos): boolean {
  const caret = caretOf(screen);
  if (!caret) return false;
  const units = readUnits(screen, anchor);
  const rows = new Set<number>([anchor.row]);
  for (const unit of units) rows.add(unit.row);
  if (!rows.has(caret.row)) return false;
  for (const unit of units) {
    if (unit.row < caret.row) continue;
    if (unit.row === caret.row && unit.col < caret.col) continue;
    if (isGapChar(unit.ch) || isBox(unit.ch) || unit.muted) continue;
    return false;
  }
  return true;
}

export function readInputLine(screen: Screen, anchor: GridPos): string {
  if (!inScreen(screen, anchor) || anchor.row >= screen.lines.length) return '';
  const units = readUnits(screen, anchor);
  const content = units.filter((unit) => unit.ch !== ' ' && !isBox(unit.ch));
  if (content.length > 0 && content.every((unit) => unit.muted)) {
    const first = content[0]!;
    const caret = caretOf(screen);
    // El cursor todavía está al principio del relleno: la entrada está vacía.
    if (!caret || (caret.row === anchor.row && caret.col <= first.col)) return '';
  }
  const cut = dropGhost(units);
  let text = '';
  for (const unit of cut) {
    if (isBox(unit.ch)) continue;
    text += unit.ch;
  }
  return text.replace(/\s+$/u, '') + typedTrailingSpaces(screen, units);
}

/** La línea leída y dónde quedó el cursor del programa dentro de ella. */
export interface LineReading {
  readonly text: string;
  /** Code points de `text` antes del cursor. Sin cursor en la línea, el final. */
  readonly caret: number;
}

/**
 * Como `readInputLine`, pero dice también dónde está el cursor del programa.
 * Hace falta cuando el programa dejó texto a la derecha del cursor (un
 * paréntesis que se cerró solo).
 */
export function readInputLineWithCaret(screen: Screen, anchor: GridPos): LineReading {
  const text = readInputLine(screen, anchor);
  const length = Array.from(text).length;
  const caret = caretOf(screen);
  if (!caret || text === '') return { text, caret: length };
  // Sin recortar: los espacios escritos antes del cursor cuentan. Lo que se
  // recortó queda después del cursor, y el mínimo con el largo lo deja afuera.
  const units = readUnits(screen, anchor).filter((unit) => !isBox(unit.ch));
  const onLine = units.some((unit) => unit.row === caret.row) || caret.row === anchor.row;
  if (!onLine) return { text, caret: length };
  let before = 0;
  for (const unit of units) {
    if (unit.row < caret.row || (unit.row === caret.row && unit.col < caret.col)) before++;
  }
  return { text, caret: Math.min(before, length) };
}

/**
 * Espacios finales que el usuario escribió: los que quedan antes del cursor,
 * en su misma fila (por ejemplo `/model ` después de aceptar un completado).
 * Los espacios después del cursor son relleno de la pantalla y no cuentan.
 */
function typedTrailingSpaces(screen: Screen, units: readonly Placed[]): string {
  const caret = caretOf(screen);
  if (!caret) return '';
  let last = -1;
  for (let index = 0; index < units.length; index++) {
    const unit = units[index]!;
    if (unit.ch !== ' ' && !isBox(unit.ch) && !unit.muted) last = index;
  }
  if (last < 0) return '';
  let spaces = '';
  for (let index = last + 1; index < units.length; index++) {
    const unit = units[index]!;
    if (unit.ch !== ' ' || unit.row !== caret.row || unit.col >= caret.col) break;
    spaces += ' ';
  }
  return spaces;
}

function dropGhost(units: readonly Placed[]): readonly Placed[] {
  let end = units.length;
  while (end > 0 && units[end - 1]?.ch === ' ') end--;
  let lastUser = -1;
  for (let index = 0; index < end; index++) {
    const unit = units[index];
    if (!unit || unit.ch === ' ' || unit.muted || isBox(unit.ch)) continue;
    lastUser = index;
  }
  if (lastUser < 0) return units.slice(0, end);
  const tail = units.slice(lastUser + 1, end).filter((unit) => unit.ch !== ' ' && !isBox(unit.ch));
  if (tail.length > 0 && tail.every((unit) => unit.muted)) return units.slice(0, lastUser + 1);
  return units.slice(0, end);
}

function readUnits(screen: Screen, anchor: GridPos): Placed[] {
  const units: Placed[] = [];
  const anchorCol = anchor.col;
  let row = anchor.row;
  let from = anchor.col;
  let kind: 'start' | 'soft' | 'box' | 'indent' = 'start';
  for (let guard = 0; row < screen.rows && guard < screen.rows; guard++) {
    const line = screen.lines[row];
    if (!line) break;
    const box = interior(line);
    const start = kind === 'start' ? from : box.from;
    const atoms = atomsOf(line, () => false, start, box.to);
    append(units, row, atoms, kind);
    const next = screen.lines[row + 1];
    if (!next) break;
    if (continuesInBox(screen, row)) {
      row++;
      kind = 'box';
      continue;
    }
    // Un corte con sangría puede venir marcado como soft wrap: igual se une
    // con un solo espacio, no con el relleno que la TUI dejó al borde.
    if (continuesIndented(screen, row, anchorCol)) {
      row++;
      kind = 'indent';
      continue;
    }
    if (next.wrapped) {
      row++;
      from = 0;
      kind = 'soft';
      continue;
    }
    break;
  }
  return units;
}

/** La fila siguiente sigue siendo la misma línea de entrada. */
export function inputContinues(screen: Screen, row: number, anchorCol: number): boolean {
  const next = screen.lines[row + 1];
  if (!next) return false;
  if (next.wrapped) return true;
  if (continuesInBox(screen, row)) return true;
  return continuesIndented(screen, row, anchorCol);
}

function append(units: Placed[], row: number, atoms: readonly Atom[], kind: 'start' | 'soft' | 'box' | 'indent'): void {
  if (kind === 'indent') {
    while (units.length > 0 && isGapChar(units[units.length - 1]!.ch)) units.pop();
  }
  let slice = atoms;
  if (kind === 'box' || kind === 'indent') {
    let index = 0;
    while (index < slice.length && isGapChar(slice[index]?.ch ?? ' ')) index++;
    slice = slice.slice(index);
    const prev = units[units.length - 1];
    if (slice.length > 0 && prev && !isGapChar(prev.ch)) {
      units.push({ ch: ' ', row, col: slice[0]?.col ?? 0, muted: false });
    }
  }
  for (const atom of slice) {
    units.push({ ch: atom.ch, row, col: atom.col, muted: atom.muted });
  }
}

/**
 * La TUI cortó entre palabras: no dibujó el espacio y la fila siguiente
 * empieza con sangría, vacía antes de la columna donde arranca el texto.
 * Una lista de la shell empieza en la columna 0 y no entra acá.
 */
function continuesIndented(screen: Screen, row: number, anchorCol: number): boolean {
  if (anchorCol <= 0) return false;
  const next = screen.lines[row + 1];
  if (!next || isBlank(next) || isRule(next)) return false;
  const before = atomsOf(next, () => false, 0, anchorCol);
  if (before.some((atom) => !isGapChar(atom.ch))) return false;
  const after = atomsOf(next, () => false, anchorCol);
  return after.some((atom) => !isGapChar(atom.ch) && !isBox(atom.ch));
}

function isRule(row: Screen['lines'][number]): boolean {
  if (frameOf(row).borderOnly) return true;
  let marks = 0;
  let other = 0;
  for (const cell of row.cells) {
    if (!cell || cell.width === 0) continue;
    const ch = cell.char === '' ? ' ' : cell.char;
    if (isGapChar(ch)) continue;
    if (isDash(ch)) marks++;
    else other++;
  }
  return marks >= 3 && other === 0;
}

function isDash(ch: string): boolean {
  return ch === '-' || ch === '\u2013' || ch === '\u2014' || ch === '\u2500' || ch === '\u2501'
    || ch === '\u2504' || ch === '\u2505' || ch === '\u2508' || ch === '\u2509'
    || ch === '\u254c' || ch === '\u254d' || ch === '\u2550';
}

function continuesInBox(screen: Screen, row: number): boolean {
  const line = screen.lines[row];
  const next = screen.lines[row + 1];
  if (!line || !next || next.wrapped || isBlank(next)) return false;
  const current = frameOf(line);
  const following = frameOf(next);
  if (current.left === null || current.right === null) return false;
  if (following.left !== current.left || following.right !== current.right) return false;
  if (following.borderOnly) return false;
  return lineIsFull(screen, row);
}

function lineIsFull(screen: Screen, row: number): boolean {
  const line = screen.lines[row];
  if (!line) return false;
  const box = interior(line);
  if (box.width === null) return false;
  let used = 0;
  let pending = 0;
  for (const atom of atomsOf(line, () => false, box.from, box.to)) {
    if (atom.ch === ' ') pending++;
    else {
      used += pending + 1;
      pending = 0;
    }
  }
  return used >= box.width - 1;
}

function findAll(screen: Screen, needle: string): GridPos[] {
  const found: GridPos[] = [];
  const seen = new Set<string>();
  for (const line of searchLines(screen)) {
    const hay = line.map((unit) => unit.ch).join('');
    let from = 0;
    while (from <= hay.length - needle.length) {
      const at = hay.indexOf(needle, from);
      if (at < 0) break;
      const pos = line[at];
      if (pos) {
        const key = `${pos.row}:${pos.col}`;
        if (!seen.has(key)) {
          seen.add(key);
          found.push({ row: pos.row, col: pos.col });
        }
      }
      from = at + 1;
    }
  }
  return found;
}

function searchLines(screen: Screen): Placed[][] {
  const lines: Placed[][] = [];
  let current: Placed[] | null = null;
  for (let row = 0; row < screen.rows; row++) {
    const line = screen.lines[row];
    if (!line) continue;
    if (!line.wrapped || current === null) {
      current = [];
      lines.push(current);
    }
    for (const atom of atomsOf(line, () => false)) {
      current.push({ ch: atom.ch, row, col: atom.col, muted: atom.muted });
    }
  }
  // Cortes de una TUI dentro de una caja: no son soft wrap, pero el texto sigue.
  for (let row = 0; row < screen.rows; row++) {
    const line = screen.lines[row];
    if (!line || !lineIsFull(screen, row)) continue;
    const frame = frameOf(line);
    const joined: Placed[] = [];
    let cursor = row;
    while (cursor < screen.rows) {
      const piece = screen.lines[cursor];
      if (!piece) break;
      const edge = frameOf(piece);
      if (edge.left !== frame.left || edge.right !== frame.right) break;
      if (!edge.borderOnly) {
        let atoms = atomsOf(piece, () => false, interior(piece).from, interior(piece).to);
        while (atoms.length > 0 && atoms[atoms.length - 1]?.ch === ' ') atoms = atoms.slice(0, -1);
        if (joined.length > 0) {
          let skip = 0;
          while (skip < atoms.length && atoms[skip]?.ch === ' ') skip++;
          atoms = atoms.slice(skip);
          const prev = joined[joined.length - 1];
          if (atoms.length > 0 && prev && prev.ch !== ' ') {
            joined.push({ ch: ' ', row: cursor, col: atoms[0]?.col ?? 0, muted: false });
          }
        }
        for (const atom of atoms) joined.push({ ch: atom.ch, row: cursor, col: atom.col, muted: atom.muted });
      }
      if (edge.borderOnly || !lineIsFull(screen, cursor)) break;
      cursor++;
    }
    if (joined.length > 0) lines.push(joined);
  }
  // Corte con sangría: el texto conocido puede seguir en la fila de abajo.
  for (let row = 0; row < screen.rows; row++) {
    const next = screen.lines[row + 1];
    if (!next) continue;
    const col = indentColumn(next);
    if (col === null || !continuesIndented(screen, row, col)) continue;
    const units = readUnits(screen, { row, col });
    if (units.some((unit) => unit.row !== row)) lines.push(units);
  }
  return lines;
}

function indentColumn(row: Screen['lines'][number]): number | null {
  if (isBlank(row) || isRule(row)) return null;
  for (const atom of atomsOf(row, () => false)) {
    if (isGapChar(atom.ch)) continue;
    if (isBox(atom.ch)) return null;
    return atom.col > 0 ? atom.col : null;
  }
  return null;
}

function isBox(ch: string): boolean {
  const code = ch.codePointAt(0);
  return code !== undefined && code >= 0x2500 && code <= 0x257f;
}
