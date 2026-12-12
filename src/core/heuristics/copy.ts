// Copia literal y copia que limpia texto de una TUI. Puramente sobre filas.

import type { Row } from '../screen.ts';
import type { GridPos } from './types.ts';
import { atomsOf, atomsText, frameOf, textWidth } from './cells.ts';

export interface SelectionRange {
  readonly start: GridPos;
  readonly end: GridPos;
}

interface Visual {
  /** Índice en `rows`. */
  readonly row: number;
  readonly text: string;
  readonly wrapped: boolean;
  readonly interior: number | null;
}

function sliceRow(row: Row, from: number, to: number): string {
  return atomsText(atomsOf(row, () => false, from, to));
}

function visuals(rows: readonly Row[], range: SelectionRange): Visual[] {
  if (range.end.row < range.start.row) return [];
  if (range.end.row === range.start.row && range.end.col <= range.start.col) return [];
  const out: Visual[] = [];
  const last = Math.min(range.end.row, rows.length - 1);
  for (let index = range.start.row; index <= last; index++) {
    const row = rows[index];
    if (!row) continue;
    if (index === range.end.row && range.end.col <= 0 && index !== range.start.row) break;
    const from = index === range.start.row ? range.start.col : 0;
    const to = index === range.end.row ? range.end.col : row.cells.length;
    out.push({
      row: index,
      text: sliceRow(row, Math.max(0, from), Math.max(0, to)),
      wrapped: row.wrapped,
      interior: sidesOf(row),
    });
  }
  return out;
}

/**
 * El ancho entre los lados de una caja: sólo si la fila tiene texto y empieza y
 * termina con un trazo (`│ texto │`). Una regla horizontal suelta (`────`) o una
 * barra con separadores (`a │ b │ c`) no dicen dónde corta el programa.
 */
function sidesOf(row: Row): number | null {
  const frame = frameOf(row);
  if (frame.borderOnly || frame.left === null || frame.right === null || frame.right <= frame.left + 1) return null;
  let first = -1;
  let last = -1;
  for (let col = 0; col < row.cells.length; col++) {
    const cell = row.cells[col];
    if (!cell || cell.width === 0 || cell.char === '' || cell.char === ' ') continue;
    if (first < 0) first = col;
    last = col;
  }
  if (first !== frame.left || last !== frame.right) return null;
  return frame.right - frame.left - 1;
}

/**
 * Une un soft wrap. Si entre el fin de una fila y el comienzo de la siguiente
 * hay dos espacios o más, el programa rellenó hasta el borde y siguió abajo con
 * sangría: queda un solo espacio entre las palabras.
 */
function glue(left: string, right: string): string {
  const trimmed = trimEnd(left);
  const gap = left.length - trimmed.length + leadingSpaces(right);
  if (trimmed === '' || gap < 2 || right.trim() === '') return left + right;
  return joinWords(trimmed, right);
}

function trimEnd(text: string): string {
  return text.replace(/\s+$/u, '');
}

/** Une soft wraps y quita espacios finales de cada línea lógica. */
export function copyLiteral(rows: readonly Row[], range: SelectionRange): string {
  const lines: string[] = [];
  let buffer = '';
  let open = false;
  const parts = visuals(rows, range);
  for (const part of parts) {
    if (open && !part.wrapped) {
      lines.push(trimEnd(buffer));
      buffer = '';
    }
    buffer += part.text;
    open = true;
  }
  if (open) lines.push(trimEnd(buffer));
  return lines.join('\n');
}

function stripFrame(text: string): { text: string; rule: boolean } {
  const trimmed = trimEnd(text);
  if (trimmed === '') return { text: '', rule: false };
  const chars = [...trimmed];
  const boxes = chars.filter((ch) => isBox(ch));
  const letters = chars.filter((ch) => ch !== ' ' && !isBox(ch));
  if (boxes.length > 0 && letters.length === 0) return { text: '', rule: true };
  const stripped = trimEnd(trimmed.replace(/^[\u2500-\u257F]+/u, '').replace(/[\u2500-\u257F]+$/u, ''));
  return { text: stripped, rule: false };
}

function isBox(ch: string): boolean {
  const code = ch.codePointAt(0);
  return code !== undefined && code >= 0x2500 && code <= 0x257f;
}

function leadingSpaces(text: string): number {
  const match = /^ */u.exec(text);
  return match ? match[0].length : 0;
}

function isListItem(text: string): boolean {
  return /^\s*(?:[-*•]|\d+[.)])\s+\S/u.test(text);
}

function isHeading(text: string): boolean {
  return /^\s*#{1,6}(?:\s|$)/u.test(text);
}

function isFence(text: string): boolean {
  return /^\s*(?:```|~~~)/u.test(text);
}

function joinWords(left: string, right: string): string {
  const next = right.replace(/^\s+/u, '');
  if (left.endsWith(' ') || left === '' || next === '') return left + next;
  return `${left} ${next}`;
}

interface CleanLine {
  readonly text: string;
  readonly rule: boolean;
  /** Índice en `rows` de su primera fila. */
  readonly row: number;
}

/** Columnas alineadas (menú, tabla, `clave      : valor`): tres espacios seguidos dentro del texto. */
function hasColumns(text: string): boolean {
  return /\S {3,}\S/u.test(text);
}

/** Recortada por el programa: lo que sigue no es su continuación. */
function isTruncated(text: string): boolean {
  return trimEnd(text).endsWith('…');
}

/**
 * Quita el marco, la sangría común y vuelve a unir un corte de la TUI cuando
 * la primera palabra de la línea siguiente no entraba en el ancho que quedaba.
 * El ancho es el interior de la caja si hay bordes; si no, `cols`.
 * Una línea ya más larga que ese ancho viene de un soft wrap y no se reúne.
 * `breaks`: índices en `rows` donde empieza algo nuevo según la shell (el
 * prompt, la línea del comando, su salida). Esas filas nunca se unen a la anterior.
 */
export function copyClean(
  rows: readonly Row[],
  range: SelectionRange,
  cols: number,
  breaks: ReadonlySet<number> = new Set(),
): string {
  const parts = visuals(rows, range);
  const logical: CleanLine[] = [];
  let buffer = '';
  let first = 0;
  let open = false;
  const push = () => {
    // La regla se decide sobre la línea lógica entera: una regla de todo el
    // ancho seguida por texto en la fila siguiente (soft wrap) no borra el texto.
    const stripped = stripFrame(buffer);
    logical.push({ text: stripped.text, rule: stripped.rule, row: first });
    buffer = '';
  };
  for (const part of parts) {
    if (open && !part.wrapped) push();
    if (!open || !part.wrapped) first = part.row;
    buffer = open && part.wrapped ? glue(buffer, part.text) : buffer + part.text;
    open = true;
  }
  if (open) push();

  const widths = parts.map((part) => part.interior).filter((width): width is number => width !== null && width > 0);
  const width = widths.length > 0 ? median(widths) : cols;

  const indents = logical
    .filter((line) => !line.rule && line.text.trim() !== '')
    .map((line) => leadingSpaces(line.text));
  const indent = indents.length > 0 ? Math.min(...indents) : 0;
  // La sangría que se saca también achica el ancho: el borde derecho no se movió.
  const usable = Math.max(1, width - indent);
  const body = logical.map((line) => ({
    text: line.rule ? '' : line.text.slice(indent),
    rule: line.rule,
    row: line.row,
  }));

  const merged: CleanLine[] = [];
  let inCode = false;
  // La decisión mira la línea visual anterior, no el párrafo ya unido: si no,
  // la tercera línea de un corte nunca entra porque el párrafo ya supera el ancho.
  let previous = '';
  for (const line of body) {
    const fence = isFence(line.text);
    const last = merged[merged.length - 1];
    if (last && !breaks.has(line.row) && shouldJoin(previous, line.text, usable, inCode)) {
      merged[merged.length - 1] = { text: joinWords(last.text, line.text), rule: false, row: last.row };
    } else {
      merged.push(line);
    }
    previous = line.text;
    if (fence) inCode = !inCode;
  }

  let start = 0;
  let end = merged.length;
  while (start < end && merged[start]?.rule) start++;
  while (end > start && merged[end - 1]?.rule) end--;
  return merged.slice(start, end).map((line) => line.text).join('\n');
}

function shouldJoin(prev: string, next: string, width: number, inCode: boolean): boolean {
  if (inCode || prev.trim() === '' || next.trim() === '') return false;
  if (isFence(prev) || isFence(next) || isListItem(next) || isHeading(next)) return false;
  if (isTruncated(prev) || hasColumns(prev) || hasColumns(next)) return false;
  const word = next.trimStart().split(/\s+/u)[0] ?? '';
  if (word === '') return false;
  const used = textWidth(trimEnd(prev));
  // Más larga que el ancho: ya se unió un soft wrap. No es un corte de la TUI.
  if (used > width) return false;
  const gap = prev.endsWith(' ') ? 0 : 1;
  return textWidth(word) + gap > width - used;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : Math.round(((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2);
}
