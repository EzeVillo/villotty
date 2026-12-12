// Texto de un tramo de la consola, para copiar: el comando o su salida.

import type { Cell, Row } from '../screen.ts';

/**
 * Las filas como texto: desde `startCol` en la primera y hasta `lastCol` en la
 * última. Las filas que siguen por soft wrap se unen; se recortan los espacios
 * del final de cada línea y las líneas vacías de los bordes.
 */
export function rowsText(rows: readonly Row[], startCol = 0, lastCol?: number): string {
  const lines: string[] = [];
  rows.forEach((row, index) => {
    const from = index === 0 ? startCol : 0;
    const to = index === rows.length - 1 && lastCol !== undefined ? lastCol : row.cells.length;
    const text = cellsText(row.cells.slice(from, Math.max(from, to)));
    // Una fila que sigue a la anterior por soft wrap es la misma línea: sus
    // espacios del medio cuentan. Sólo se recorta el final de cada línea.
    if (index > 0 && row.wrapped && lines.length > 0) lines[lines.length - 1] += text;
    else lines.push(text);
  });
  return lines.map((line) => line.replace(/\s+$/u, '')).join('\n').replace(/^\n+|\n+$/gu, '');
}

/** Los caracteres anchos ocupan dos celdas pero se copian una vez. */
function cellsText(cells: readonly Cell[]): string {
  let text = '';
  for (const cell of cells) {
    if (cell.width === 0) continue;
    text += cell.char === '' ? ' ' : cell.char;
  }
  return text;
}

/** «0,4 s», «12 s», «2 min 5 s», «1 h 3 min». */
export function formatDuration(ms: number, language: 'es' | 'en'): string {
  const value = Math.max(0, ms);
  if (value < 10_000) {
    const seconds = Math.round(value / 100) / 10;
    const text = seconds.toFixed(1);
    return `${language === 'es' ? text.replace('.', ',') : text} s`;
  }
  const total = Math.round(value / 1000);
  if (total < 60) return `${total} s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes} min ${total % 60} s`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
