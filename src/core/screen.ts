// Modelo de pantalla compartido por todo el núcleo.
//
// Es una foto inmutable de lo que muestra la consola en un instante: la grilla
// visible (viewport), el cursor y los modos que importan para las heurísticas.
// No depende de Electron ni de xterm.js: se arma desde cualquier emulador con
// `snapshotFromTerminal` (ver snapshot.ts) o a mano en las pruebas.

export type Color =
  | { readonly kind: 'default' }
  | { readonly kind: 'palette'; readonly index: number }
  | { readonly kind: 'rgb'; readonly value: number };

export interface Cell {
  /** Texto de la celda. '' en la segunda mitad de un carácter ancho y en celdas nunca escritas. */
  readonly char: string;
  /** 1 normal, 2 carácter ancho (CJK, emoji), 0 continuación de un carácter ancho. */
  readonly width: 0 | 1 | 2;
  readonly fg: Color;
  readonly bg: Color;
  readonly bold: boolean;
  readonly dim: boolean;
  readonly italic: boolean;
  readonly underline: boolean;
  readonly inverse: boolean;
  readonly invisible: boolean;
}

export interface Row {
  readonly cells: readonly Cell[];
  /**
   * true si esta fila continúa la anterior por un corte automático de la consola
   * (soft wrap). Una TUI que corta sus párrafos a mano produce filas con false.
   */
  readonly wrapped: boolean;
}

export interface Cursor {
  /** Fila dentro del viewport (0 = primera fila visible). */
  readonly row: number;
  /** Columna (0..cols; cols significa «después de la última celda»). */
  readonly col: number;
  /** false si el programa escondió el cursor (DECTCEM, `CSI ? 25 l`). */
  readonly visible: boolean;
}

export interface Screen {
  readonly cols: number;
  /** Cantidad de filas visibles; `lines.length === rows`. */
  readonly rows: number;
  readonly lines: readonly Row[];
  readonly cursor: Cursor;
  /** true si el programa usa la pantalla alternativa (vim, htop y la mayoría de las TUIs a pantalla completa). */
  readonly altScreen: boolean;
  /** Modo 2004: el programa acepta pegado entre corchetes. */
  readonly bracketedPaste: boolean;
  /** DECCKM: las flechas se mandan como `ESC O A` en vez de `ESC [ A`. */
  readonly applicationCursorKeys: boolean;
  readonly mouseTracking: 'none' | 'x10' | 'vt200' | 'drag' | 'any';
  /**
   * Dónde empieza lo que escribe la persona, según la propia shell (marca
   * OSC 133;B, ver prompt-marks.ts), en coordenadas del viewport. Ausente o
   * null si la shell no lo marcó o la marca ya no vale: entonces se usan las
   * heurísticas.
   */
  readonly inputStart?: InputStart | null;
}

/** Fila (del viewport) y columna donde empieza la entrada. */
export interface InputStart {
  readonly row: number;
  readonly col: number;
}

export const DEFAULT_COLOR: Color = { kind: 'default' };

export const BLANK_CELL: Cell = {
  char: '',
  width: 1,
  fg: DEFAULT_COLOR,
  bg: DEFAULT_COLOR,
  bold: false,
  dim: false,
  italic: false,
  underline: false,
  inverse: false,
  invisible: false,
};

/** Texto de una fila, con las celdas vacías como espacios y sin las mitades de caracteres anchos. */
export function rowText(row: Row): string {
  let text = '';
  for (const cell of row.cells) {
    if (cell.width === 0) continue;
    text += cell.char === '' ? ' ' : cell.char;
  }
  return text;
}

/** Texto de cada fila visible, sin espacios finales. Útil en pruebas y diagnósticos. */
export function screenText(screen: Screen): string[] {
  return screen.lines.map((row) => rowText(row).replace(/\s+$/u, ''));
}
