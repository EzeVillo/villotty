// Detección de menús de sugerencias y del texto fantasma.
// Ante la duda devuelve null: un menú que no es de sugerencias es peor que no detectar.

import type { Cell, Screen } from '../screen.ts';
import type { GridPos } from './types.ts';
import {
  atomsOf,
  atomsText,
  caretOf,
  frameOf,
  interior,
  isBlank,
  isBoxChar,
  isGapChar,
  isMuted,
  sameRow,
  selectionOf,
} from './cells.ts';
import type { Atom } from './cells.ts';

export interface SuggestionItem {
  readonly text: string;
  readonly row: number;
  readonly col: number;
  /** Texto secundario de la fila (la descripción de un comando), si se pudo separar. */
  readonly detail?: string;
  /**
   * En una grilla, fila y columna (desde 0). Hace falta porque hay programas
   * que la llenan por columnas y la última queda incompleta en el medio
   * (fish, zsh): el índice no alcanza para saber dónde está cada opción.
   */
  readonly cell?: GridCell;
}

export interface GridCell {
  readonly row: number;
  readonly col: number;
}

export interface SuggestionList {
  readonly items: readonly SuggestionItem[];
  readonly selected: number;
  readonly layout: 'vertical' | 'grid';
  readonly columns: number;
  readonly top: number;
  readonly bottom: number;
}

const STRONG_MARKERS = new Set(['❯', '▶', '►', '▸', '●', '◆', '◉', '❱', '➤', '➜']);
const WEAK_MARKERS = new Set(['>', '›', '»']);
/** Opción sin elegir de una lista tipo radio («● elegida», «○ otra»). */
const OPEN_MARKERS = new Set(['○', '◯', '◻', '□', '☐']);

interface ItemDraft {
  readonly text: string;
  readonly row: number;
  readonly col: number;
  readonly selected: boolean;
  readonly cell: GridCell;
}

/** prev es null si no hay foto anterior: sin diff no hay forma segura de saber qué apareció. */
export function detectSuggestions(prev: Screen | null, curr: Screen, input: GridPos | null): SuggestionList | null {
  if (!prev || prev.cols !== curr.cols || prev.rows !== curr.rows) return null;
  const inputRow = inputRowOf(curr, input);
  if (inputRow === null) return null;
  const changed = curr.lines.map((line, index) => {
    const before = prev.lines[index];
    return before ? !sameRow(line, before) : true;
  });
  const below = menuBeside(curr, inputRow, 1, changed);
  const above = menuBeside(curr, inputRow, -1, changed);
  if (below && above) return below.score === above.score ? null : (below.score > above.score ? below : above).list;
  return (below ?? above)?.list ?? null;
}

export function keysToSelect(list: SuggestionList, target: number, screen: Screen): string {
  if (!Number.isInteger(target) || target < 0 || target >= list.items.length || target === list.selected) return '';
  const up = screen.applicationCursorKeys ? '\u001bOA' : '\u001b[A';
  const down = screen.applicationCursorKeys ? '\u001bOB' : '\u001b[B';
  const right = screen.applicationCursorKeys ? '\u001bOC' : '\u001b[C';
  const left = screen.applicationCursorKeys ? '\u001bOD' : '\u001b[D';
  const columns = list.layout === 'vertical' ? 1 : Math.max(1, list.columns);
  if (columns === 1) {
    const delta = target - list.selected;
    return (delta > 0 ? down : up).repeat(Math.abs(delta));
  }
  const from = cellOf(list, list.selected, columns);
  const to = cellOf(list, target, columns);
  const fromRow = from.row;
  const fromCol = from.col;
  const toRow = to.row;
  const toCol = to.col;
  let keys = '';
  if (toRow > fromRow) keys += down.repeat(toRow - fromRow);
  else if (toRow < fromRow) keys += up.repeat(fromRow - toRow);
  if (toCol > fromCol) keys += right.repeat(toCol - fromCol);
  else if (toCol < fromCol) keys += left.repeat(fromCol - toCol);
  return keys;
}

/** Dónde está la opción en la grilla: la que trae o, si no trae, por filas. */
function cellOf(list: SuggestionList, index: number, columns: number): GridCell {
  return list.items[index]?.cell ?? { row: Math.floor(index / columns), col: index % columns };
}

/**
 * Texto atenuado pegado al cursor, en la misma fila. Sólo si entre el inicio
 * de la entrada y el cursor hay texto del usuario: el marcador del prompt no
 * cuenta, y un relleno atenuado con la entrada vacía tampoco. `anchor` es ese
 * inicio; sin él se mira la fila del cursor.
 */
export function detectGhostText(screen: Screen, anchor: GridPos | null = null): string | null {
  const caret = caretOf(screen);
  if (!caret) return null;
  const line = screen.lines[caret.row];
  if (!line) return null;
  if (!hasUserTextBefore(screen, caret, anchor)) return null;
  const atoms = atomsOf(line, () => false);
  const ghost = atoms.filter((atom) => atom.col >= caret.col);
  if (ghost.length === 0 || !ghost[0]?.muted) return null;
  let text = '';
  for (const atom of ghost) {
    if (!atom.muted && atom.ch !== ' ') break;
    if (!atom.muted && atom.ch === ' ' && text !== '') break;
    if (isBoxChar(atom.ch)) break;
    text += atom.ch;
  }
  const trimmed = text.replace(/\s+$/u, '');
  return trimmed === '' ? null : trimmed;
}

function hasUserTextBefore(screen: Screen, caret: GridPos, anchor: GridPos | null): boolean {
  const useAnchor = anchor !== null && anchor.row >= 0 && anchor.row <= caret.row && anchor.row < screen.rows;
  const startRow = useAnchor ? anchor.row : caret.row;
  for (let row = startRow; row <= caret.row; row++) {
    const line = screen.lines[row];
    if (!line) continue;
    const from = useAnchor && row === anchor.row ? anchor.col : 0;
    const to = row === caret.row ? caret.col : line.cells.length;
    if (from >= to) continue;
    if (hasUserText(atomsOf(line, () => false, from, to))) return true;
  }
  return false;
}

function hasUserText(atoms: readonly Atom[]): boolean {
  const letters = atoms.filter((atom) => !isGapChar(atom.ch) && !isBoxChar(atom.ch) && !atom.muted);
  if (letters.length === 0) return false;
  const prompt = new Set(['❯', '›', '>', '▶', '►', '▸', '$', '#', '%']);
  return letters.some((atom) => !prompt.has(atom.ch));
}

function inputRowOf(screen: Screen, input: GridPos | null): number | null {
  if (input && input.row >= 0 && input.row < screen.rows) return input.row;
  const caret = caretOf(screen);
  return caret ? caret.row : null;
}

interface Found {
  readonly list: SuggestionList;
  readonly score: number;
}

function menuBeside(screen: Screen, inputRow: number, dir: 1 | -1, changed: readonly boolean[]): Found | null {
  if (dir === -1) return menuFrom(screen, inputRow, inputRow, dir, changed);
  // Si la línea no entra en una fila, sigue en las siguientes y el menú
  // empieza después. La marca de continuación no alcanza para saber dónde:
  // un programa que rellena la última fila hasta el borde hace que la primera
  // del menú también figure como continuación. Se prueba desde cada una.
  let edge = inputRow;
  for (;;) {
    const found = menuFrom(screen, inputRow, edge, dir, changed);
    if (found) return found;
    if (edge + 1 >= screen.rows || !screen.lines[edge + 1]?.wrapped) return null;
    edge++;
  }
}

/** Menú pegado a la fila `edge` (la última de la línea, hacia `dir`). */
function menuFrom(screen: Screen, inputRow: number, edge: number, dir: 1 | -1, changed: readonly boolean[]): Found | null {
  let row = edge + dir;
  let skipped = 0;
  while (row >= 0 && row < screen.rows && skipped < 3) {
    const line = screen.lines[row];
    if (!line || isBlank(line) || isRule(line)) {
      row += dir;
      skipped++;
      continue;
    }
    break;
  }
  if (row < 0 || row >= screen.rows) return null;
  const content: number[] = [];
  for (let index = row; index >= 0 && index < screen.rows && index !== inputRow; index += dir) {
    const line = screen.lines[index];
    if (!line || isBlank(line) || isRule(line)) break;
    content.push(index);
    if (content.length > 40) return null;
  }
  content.sort((a, b) => a - b);
  if (!content.some((index) => changed[index])) return null;
  const parsed = parseBlock(screen, content, inputRow);
  if (!parsed) return null;
  const list = frameBounds(screen, parsed, content, inputRow);
  const score = list.items.length + (list.layout === 'grid' ? 2 : 0);
  return { list, score };
}

/**
 * Una fila que separa: sólo trazos de caja o, casi toda, una línea de trazos
 * con un dato corto al lado (el contador «2/6 ───» de fzf).
 */
function isRule(line: Screen['lines'][number]): boolean {
  if (frameOf(line).borderOnly) return true;
  let box = 0;
  let text = 0;
  for (const cell of line.cells) {
    if (cell.width === 0 || cell.char === '' || cell.char === ' ') continue;
    if (isBoxChar(cell.char)) box++;
    else text++;
  }
  return box >= 8 && box >= text * 3;
}

/**
 * Título de un grupo de opciones (zsh con `format`): la fila entera en
 * negrita, sin resaltar. Las opciones no lo están. Una fila que empieza con
 * un marcador es una opción: hay menús que ponen la elegida en negrita.
 */
function isTitle(line: Screen['lines'][number]): boolean {
  let letters = 0;
  for (const cell of line.cells) {
    if (cell.width === 0 || cell.char === '' || cell.char === ' ') continue;
    if (letters === 0 && (STRONG_MARKERS.has(cell.char) || WEAK_MARKERS.has(cell.char) || OPEN_MARKERS.has(cell.char))) return false;
    if (!cell.bold || cell.inverse || cell.bg.kind !== 'default') return false;
    letters++;
  }
  return letters > 0;
}

/** Sin los títulos de grupo. Si todas las filas lo parecen, la negrita no distingue nada y quedan. */
function withoutTitles(screen: Screen, content: readonly number[]): readonly number[] {
  const titles = content.filter((row) => {
    const line = screen.lines[row];
    return line ? isTitle(line) : false;
  });
  if (titles.length === 0 || titles.length === content.length) return content;
  return content.filter((row) => !titles.includes(row));
}

function frameBounds(screen: Screen, list: SuggestionList, content: readonly number[], inputRow: number): SuggestionList {
  const first = content[0] ?? list.top;
  const last = content[content.length - 1] ?? list.bottom;
  let top = first;
  let bottom = last;
  if (top - 1 >= 0 && top - 1 !== inputRow && frameOf(screen.lines[top - 1]!).borderOnly) top--;
  if (bottom + 1 < screen.rows && bottom + 1 !== inputRow && frameOf(screen.lines[bottom + 1]!).borderOnly) bottom++;
  return { ...list, top, bottom };
}

function parseBlock(screen: Screen, block: readonly number[], inputRow: number): SuggestionList | null {
  const content = withoutTitles(screen, block);
  if (content.length === 0) return null;
  const grid = tryStride(screen, content) ?? tryTokens(screen, content, inputRow);
  if (grid) return grid;
  if (content.length < 2) return null;
  return tryVertical(screen, content);
}

interface Span {
  readonly row: number;
  readonly start: number;
  readonly end: number;
}

function findSpans(screen: Screen, content: readonly number[]): Span[] {
  const selected = selectionOf(screen, content);
  const spans: Span[] = [];
  for (const row of content) {
    const line = screen.lines[row];
    if (!line) continue;
    let col = 0;
    while (col < line.cells.length) {
      const cell = line.cells[col];
      if (!cell || cell.width === 0 || !chosen(cell, selected)) {
        col++;
        continue;
      }
      const start = col;
      while (col < line.cells.length) {
        const next = line.cells[col];
        if (!next || next.width === 0) {
          col++;
          continue;
        }
        if (!chosen(next, selected)) break;
        col++;
      }
      const atoms = atomsOf(line, selected, start, col);
      if (atoms.some((atom) => atom.ch !== ' ')) spans.push({ row, start, end: col });
    }
  }
  return spans;
}

function chosen(cell: Cell, selected: (cell: Cell) => boolean): boolean {
  return selected(cell);
}

/** Columna de ancho fijo: el resaltado incluye el relleno (MenuComplete de PSReadLine). */
function tryStride(screen: Screen, content: readonly number[]): SuggestionList | null {
  const spans = findSpans(screen, content);
  if (spans.length !== 1) return null;
  const span = spans[0]!;
  const line = screen.lines[span.row];
  if (!line) return null;
  const painted = atomsOf(line, () => false, span.start, span.end);
  let textEnd = span.start;
  for (const atom of painted) {
    if (atom.ch !== ' ') textEnd = atom.col + 1;
  }
  if (span.end - textEnd < 2) return null;
  const stride = span.end - span.start;
  if (stride < 4) return null;
  const origin = gridOrigin(screen, content, span.start, stride);
  if (!hasTextFrom(line, origin + stride)) return null;
  const columns = columnCount(screen, content, origin, stride);
  if (columns < 2) return null;
  const slots: (ItemDraft | null)[][] = [];
  for (let rowIndex = 0; rowIndex < content.length; rowIndex++) {
    const row = content[rowIndex]!;
    const current = screen.lines[row];
    if (!current) return null;
    const line: (ItemDraft | null)[] = [];
    for (let column = 0; column < columns; column++) {
      const slot = origin + column * stride;
      const chunk = atomsOf(current, () => false, slot, slot + stride);
      const text = atomsText(chunk).trim();
      if (text === '') {
        line.push(null);
        continue;
      }
      const col = chunk.find((atom) => atom.ch !== ' ')?.col ?? slot;
      const selected = row === span.row && span.start >= slot && span.start < slot + stride;
      line.push({ text, row, col, selected, cell: { row: rowIndex, col: column } });
    }
    slots.push(line);
  }
  return gridFrom(slots, columns, content);
}

/**
 * Una grilla con las celdas vacías sólo al final, leyendo por filas (la
 * última fila incompleta) o por columnas (la última columna incompleta, como
 * en fish, zsh o PSReadLine). Un hueco en otro lugar no es una grilla.
 */
function gridFrom(slots: readonly (readonly (ItemDraft | null)[])[], columns: number, content: readonly number[]): SuggestionList | null {
  const rows = slots.length;
  const at = (row: number, col: number) => slots[row]?.[col] ?? null;
  const byRows: boolean[] = [];
  const byColumns: boolean[] = [];
  for (let row = 0; row < rows; row++) for (let col = 0; col < columns; col++) byRows.push(at(row, col) !== null);
  for (let col = 0; col < columns; col++) for (let row = 0; row < rows; row++) byColumns.push(at(row, col) !== null);
  const packed = (flags: readonly boolean[]) => flags.indexOf(false) === -1 || !flags.slice(flags.indexOf(false)).includes(true);
  if (!packed(byRows) && !packed(byColumns)) return null;
  // Cada columna tiene que tener algo: si no, sobra.
  for (let col = 0; col < columns; col++) if (!slots.some((line) => line[col])) return null;
  const items: ItemDraft[] = slots.flatMap((line) => line.filter((item): item is ItemDraft => item !== null));
  const chosen = items.flatMap((item, index) => (item.selected ? [index] : []));
  if (chosen.length !== 1) return null;
  const list = items.map(({ text, row, col, cell }) => ({ text, row, col, cell }));
  return listFrom(list, chosen[0]!, 'grid', columns, content);
}

function gridOrigin(screen: Screen, content: readonly number[], spanStart: number, stride: number): number {
  let left = spanStart;
  for (const row of content) {
    const line = screen.lines[row];
    if (!line) continue;
    const atom = atomsOf(line, () => false).find((item) => item.ch !== ' ' && !isBoxChar(item.ch));
    if (atom && atom.col < left) left = atom.col;
  }
  if ((spanStart - left) % stride === 0) return left;
  return spanStart;
}

function columnCount(screen: Screen, content: readonly number[], origin: number, stride: number): number {
  let columns = 1;
  for (const row of content) {
    const line = screen.lines[row];
    if (!line) continue;
    let count = 0;
    for (let col = origin; col < line.cells.length; col += stride) {
      if (atomsText(atomsOf(line, () => false, col, col + stride)).trim() === '') break;
      count++;
    }
    if (count > columns) columns = count;
  }
  return columns;
}

function hasTextFrom(line: Screen['lines'][number], col: number): boolean {
  return atomsOf(line, () => false, col, line.cells.length).some((atom) => atom.ch !== ' ');
}

function tryTokens(screen: Screen, content: readonly number[], inputRow: number): SuggestionList | null {
  const selected = selectionOf(screen, content);
  const perRow = content.map((row) => {
    const line = screen.lines[row];
    return line ? tokensOf(atomsOf(line, selected)) : [];
  });
  if (perRow.some((tokens) => tokens.length === 0)) return null;
  // Una sola fila (pocas opciones en fish o zsh) se parece mucho a una lista
  // con colores (ls pinta con fondo algunas carpetas). Hace falta que la
  // elegida esté resaltada entera y que ya esté escrita en la línea, como
  // hacen los programas al recorrer el menú. Un resaltado parcial es otra
  // cosa (una búsqueda, el prefijo en común).
  if (content.length === 1) {
    const tokens = perRow[0] ?? [];
    if (tokens.length < 2 || tokens.filter((token) => token.whole).length !== 1) return null;
    if (tokens.some((token) => token.selected && !token.whole)) return null;
    const pick = tokens.find((token) => token.whole)!;
    if (!lineText(screen, inputRow).includes(pick.text)) return null;
  }
  const starts = perRow.flatMap((tokens) => tokens.map((token) => token.col));
  const columns = cluster(starts);
  if (columns.length < 2) return null;
  const slots: (ItemDraft | null)[][] = [];
  for (let index = 0; index < content.length; index++) {
    const row = content[index]!;
    const tokens = perRow[index] ?? [];
    const line: (ItemDraft | null)[] = columns.map(() => null);
    for (const token of tokens) {
      const column = columns.findIndex((center) => Math.abs(token.col - center) <= 2);
      // Un texto fuera de las columnas: no es una grilla.
      if (column < 0 || line[column]) return null;
      line[column] = { text: token.text, row, col: token.col, selected: token.selected, cell: { row: index, col: column } };
    }
    slots.push(line);
  }
  return gridFrom(slots, columns.length, content);
}

/** El texto de la línea lógica que empieza en `row` (sigue en las filas de continuación). */
function lineText(screen: Screen, row: number): string {
  let text = '';
  for (let index = row; index < screen.rows; index++) {
    const line = screen.lines[index];
    if (!line || (index > row && !line.wrapped)) break;
    text += atomsText(atomsOf(line, () => false));
  }
  return text;
}

interface Token {
  readonly text: string;
  readonly col: number;
  readonly selected: boolean;
  /** Todas sus letras resaltadas. */
  readonly whole: boolean;
}

function tokensOf(atoms: readonly Atom[]): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < atoms.length) {
    while (index < atoms.length && gapAt(atoms, index)) index = skipGap(atoms, index);
    if (index >= atoms.length) break;
    const start = atoms[index]!;
    let text = '';
    let cells = 0;
    let chosen = 0;
    while (index < atoms.length && !gapAt(atoms, index)) {
      const atom = atoms[index]!;
      if (atom.ch !== ' ') {
        text += atom.ch;
        cells++;
        if (atom.selected) chosen++;
      } else if (text !== '' && !text.endsWith(' ')) {
        text += ' ';
      }
      index++;
    }
    text = text.trim();
    if (text !== '') tokens.push({ text, col: start.col, selected: cells > 0 && chosen * 2 > cells, whole: cells > 0 && chosen === cells });
  }
  return tokens;
}

function gapAt(atoms: readonly Atom[], index: number): boolean {
  const atom = atoms[index];
  const next = atoms[index + 1];
  return !!atom && !!next && atom.ch === ' ' && next.ch === ' ';
}

function skipGap(atoms: readonly Atom[], index: number): number {
  let cursor = index;
  while (cursor < atoms.length && atoms[cursor]?.ch === ' ') cursor++;
  return cursor;
}

function cluster(cols: readonly number[]): number[] {
  const sorted = [...new Set(cols)].sort((a, b) => a - b);
  const centers: number[] = [];
  for (const col of sorted) {
    const last = centers[centers.length - 1];
    if (last === undefined || col - last > 2) centers.push(col);
  }
  return centers;
}

function tryVertical(screen: Screen, content: readonly number[]): SuggestionList | null {
  const selectedStyle = selectionOf(screen, content);
  const read = content.map((row) => readOption(screen, row, selectedStyle));
  if (read.some((row) => row === null)) return null;
  const options = mergeContinuations(radioRows(read as Option[]));
  if (options.length < 2) return null;
  if (isTable(options)) return null;
  if (options.some((option) => /^\s*at\s+\S/u.test(option.raw))) return null;
  const markers = options.flatMap((option, index) => (option.marker ? [index] : []));
  const highlights = options.flatMap((option, index) => (option.highlighted ? [index] : []));
  let selected = -1;
  if (markers.length === 1) selected = markers[0]!;
  if (highlights.length === 1) {
    if (selected !== -1 && selected !== highlights[0]) return null;
    selected = highlights[0]!;
  }
  if (markers.length > 1 || highlights.length > 1) return null;
  if (selected < 0) return null;
  const marker = options[selected]?.marker;
  if (marker && WEAK_MARKERS.has(marker) && !STRONG_MARKERS.has(marker)) {
    const col = options[selected]?.textCol;
    if (options.some((option) => option.textCol !== col)) return null;
  }
  const described = splitDescriptions(options);
  const items: SuggestionItem[] = options.map((option, index) => {
    const part = described[index] ?? { text: option.text };
    const item: SuggestionItem = { text: part.text, row: option.row, col: option.textCol };
    return part.detail ? { ...item, detail: part.detail } : item;
  });
  if (items.some((item) => item.text === '')) return null;
  return listFrom(items, selected, 'vertical', 1, content);
}

/**
 * En una lista tipo radio (● la elegida, ○ las otras), las filas de los
 * bordes sin marcador no son opciones: la ayuda de las teclas, un título.
 */
function radioRows(rows: readonly Option[]): readonly Option[] {
  if (!rows.some((row) => row.open)) return rows;
  const marked = (row: Option) => row.open || row.marker !== null;
  let first = 0;
  let last = rows.length - 1;
  while (first <= last && !marked(rows[first]!)) first++;
  while (last >= first && !marked(rows[last]!)) last--;
  return rows.slice(first, last + 1);
}

/** Una fila vacía en la columna del comando, con texto sólo en la de la descripción, sigue a la opción anterior. */
function mergeContinuations(options: readonly Option[]): Option[] {
  const merged: Option[] = [];
  for (const option of options) {
    const prev = merged[merged.length - 1];
    if (prev && continuesDescription(prev, option)) {
      merged[merged.length - 1] = { ...prev, extras: [...prev.extras, option.text] };
      continue;
    }
    merged.push(option);
  }
  return merged;
}

function continuesDescription(prev: Option, option: Option): boolean {
  if (option.marker || option.open) return false;
  if (option.highlighted && !prev.highlighted) return false;
  const col = descriptionCut(prev.atoms);
  if (col === null) return false;
  return option.textCol === col;
}

interface Option {
  readonly row: number;
  readonly raw: string;
  readonly text: string;
  readonly textCol: number;
  readonly marker: string | null;
  /** Empieza con el marcador de una opción sin elegir (○). */
  readonly open: boolean;
  readonly highlighted: boolean;
  readonly atoms: readonly Atom[];
  /** Filas siguientes que sólo repiten la descripción. */
  readonly extras: readonly string[];
}

function readOption(screen: Screen, row: number, selected: (cell: Cell) => boolean): Option | null {
  const line = screen.lines[row];
  if (!line) return null;
  const box = interior(line);
  const atoms = atomsOf(line, selected, box.from, box.to);
  const raw = atomsText(atoms).trim();
  if (raw === '') return null;
  let index = 0;
  while (index < atoms.length && atoms[index]?.ch === ' ') index++;
  const markerAtom = atoms[index];
  const marker = markerAtom && (STRONG_MARKERS.has(markerAtom.ch) || WEAK_MARKERS.has(markerAtom.ch))
    ? markerAtom.ch
    : null;
  const open = !marker && !!markerAtom && OPEN_MARKERS.has(markerAtom.ch);
  let textAtoms = atoms;
  if (marker || open) {
    textAtoms = atoms.slice(index + 1);
    while (textAtoms[0]?.ch === ' ') textAtoms = textAtoms.slice(1);
  } else {
    textAtoms = atoms.slice(index);
  }
  const text = atomsText(textAtoms).trim();
  const letters = textAtoms.filter((atom) => atom.ch !== ' ');
  const highlighted = letters.length > 0 && letters.filter((atom) => atom.selected).length * 2 > letters.length;
  return {
    row,
    raw,
    text,
    textCol: textAtoms.find((atom) => atom.ch !== ' ')?.col ?? box.from,
    marker,
    open,
    highlighted,
    atoms: textAtoms,
    extras: [],
  };
}

/** Una fila resaltada con tres campos alineados es una tabla (htop), no un menú. */
function isTable(options: readonly Option[]): boolean {
  if (options.some((option) => option.marker && STRONG_MARKERS.has(option.marker))) return false;
  const counts = options.map((option) => tokensOf(option.atoms).length);
  const median = [...counts].sort((a, b) => a - b)[Math.floor(counts.length / 2)] ?? 0;
  return median >= 3;
}

function splitDescriptions(options: readonly Option[]): { text: string; detail?: string }[] {
  const cuts = options.map((option) => descriptionCut(option.atoms));
  const present = cuts.filter((cut): cut is number => cut !== null);
  const target = medianOf(present);
  const byStyle = descriptionsStyled(options, cuts, target);
  const byColumn = present.filter((cut) => Math.abs(cut - target) <= 2).length >= 2;
  return options.map((option, index) => {
    const cut = cuts[index] ?? null;
    const near = cut !== null && Math.abs(cut - target) <= 2;
    const split = cut !== null && (option.extras.length > 0 || (near && (byStyle || byColumn)));
    let text = option.text;
    const parts: string[] = [];
    if (split) {
      text = atomsText(option.atoms.filter((atom) => atom.col < cut)).trim();
      const head = atomsText(option.atoms.filter((atom) => atom.col >= cut)).trim();
      if (head !== '') parts.push(head);
    }
    parts.push(...option.extras);
    const detail = parts.join(' ');
    return detail === '' ? { text } : { text, detail };
  });
}

/** La descripción está atenuada o de otro color en bastantes filas, y cae en la misma columna. */
function descriptionsStyled(options: readonly Option[], cuts: readonly (number | null)[], target: number): boolean {
  const present = cuts.filter((cut): cut is number => cut !== null);
  if (present.length * 3 < options.length * 2) return false;
  if (cuts.some((cut) => cut !== null && Math.abs(cut - target) > 2)) return false;
  const styled = options.filter((option, index) => {
    const cut = cuts[index];
    if (cut === undefined || cut === null) return false;
    const right = option.atoms.filter((atom) => atom.col >= cut && atom.ch !== ' ');
    const left = option.atoms.filter((atom) => atom.col < cut && atom.ch !== ' ');
    if (right.length === 0 || left.length === 0) return false;
    const leftFg = left[0]?.fg;
    return right.every((atom) => atom.muted) || right.every((atom) => atom.fg !== leftFg);
  });
  return styled.length * 2 >= present.length;
}

function descriptionCut(atoms: readonly Atom[]): number | null {
  let spaces = 0;
  for (let index = 0; index < atoms.length; index++) {
    const atom = atoms[index]!;
    if (atom.ch === ' ') {
      spaces++;
      continue;
    }
    if (spaces >= 3 && index > spaces) return atom.col;
    spaces = 0;
  }
  return null;
}

function medianOf(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function listFrom(
  items: readonly SuggestionItem[],
  selected: number,
  layout: 'vertical' | 'grid',
  columns: number,
  content: readonly number[],
): SuggestionList | null {
  if (items.length < 2 || selected < 0 || selected >= items.length) return null;
  return {
    items,
    selected,
    layout,
    columns,
    top: content[0] ?? 0,
    bottom: content[content.length - 1] ?? 0,
  };
}
