// Marcas de shell integration (OSC 133, las de FinalTerm).
//
// Una shell que las manda avisa en qué parte del ciclo está:
//   ESC ] 133 ; A   empieza el prompt
//   ESC ] 133 ; B   terminó el prompt: desde acá escribe la persona
//   ESC ] 133 ; C   empieza a correr el comando (después de Enter)
//   ESC ] 133 ; D   terminó el comando (con o sin código de salida)
//
// Con la B la app no tiene que adivinar dónde empieza la línea: lo dice la
// shell. Es un protocolo, no un programa: vale para cualquiera que lo mande
// (fish y nushell lo hacen solos; para PowerShell, CMD, bash y zsh la app
// agrega un script al arrancarlas, ver shell-integration.ts).
//
// La posición se guarda como un marcador de xterm.js en la fila donde empieza
// la línea lógica, más la cantidad de celdas desde ahí, junto con el texto del
// prompt (esas celdas). El marcador sigue a la fila cuando la pantalla se
// desplaza. Con un cambio de ancho, xterm.js no reacomoda la línea del cursor:
// la redibuja quien corresponde (ConPTY en Windows, readline en bash). Por eso,
// antes de usar la marca se comprueba que desde el comienzo de la línea siga
// el mismo prompt. Si algo no cierra (otra pantalla, la fila dejó de ser el
// comienzo de la línea, el prompt ya no está), no hay marca y la app vuelve a
// las heurísticas de siempre.
//
// La marca deja de valer cuando la shell avanza (A, C o D) o cuando la app le
// manda un salto de línea: la línea se ejecutó y lo que se escriba después es
// para el comando que corre, aunque la shell no mande C (PowerShell y CMD no
// la mandan).

import type { InputStart } from './screen.ts';

export interface MarkerLike {
  readonly line: number;
  readonly isDisposed: boolean;
  dispose(): void;
}

export interface MarkLineLike {
  readonly isWrapped: boolean;
  translateToString(trimRight?: boolean, startColumn?: number, endColumn?: number): string;
}

export interface MarkBufferLike {
  readonly type: 'normal' | 'alternate';
  readonly cursorX: number;
  readonly cursorY: number;
  readonly viewportY: number;
  readonly baseY: number;
  getLine(y: number): MarkLineLike | undefined;
}

export interface MarkTerminalLike {
  readonly cols: number;
  readonly rows: number;
  readonly buffer: { readonly active: MarkBufferLike };
  readonly parser: {
    registerOscHandler(ident: number, callback: (data: string) => boolean | Promise<boolean>): { dispose(): void };
  };
  registerMarker(cursorYOffset?: number): MarkerLike | undefined;
}

export interface PromptMarks {
  /** Dónde empieza la entrada en el viewport, si la shell lo marcó y sigue valiendo. */
  inputStart(): InputStart | null;
  /** La app le mandó esto al programa. Un salto de línea ejecuta la línea. */
  noteSent(data: string): void;
  /** Ya llegó alguna marca de esta consola. */
  readonly seen: boolean;
  /** Consola nueva: se olvida todo. */
  reset(): void;
  dispose(): void;
}

type Phase = 'none' | 'prompt' | 'input' | 'running';

/** La letra de la marca: `B`, `D;0`, `A;k=s` → A, B, C o D. */
export function markKind(data: string): 'A' | 'B' | 'C' | 'D' | null {
  const kind = data.split(';', 1)[0];
  return kind === 'A' || kind === 'B' || kind === 'C' || kind === 'D' ? kind : null;
}

export function trackPromptMarks(term: MarkTerminalLike): PromptMarks {
  let phase: Phase = 'none';
  let marker: MarkerLike | null = null;
  /** Celdas desde el comienzo de la línea lógica hasta el ancla. */
  let offset = 0;
  /** El texto de esas celdas cuando llegó la B: el prompt. */
  let prompt = '';
  let seen = false;

  const drop = (): void => {
    marker?.dispose();
    marker = null;
  };

  const handler = term.parser.registerOscHandler(133, (data) => {
    const kind = markKind(data);
    if (!kind) return false;
    seen = true;
    if (kind === 'B') {
      drop();
      const buffer = term.buffer.active;
      if (buffer.type !== 'normal') {
        phase = 'none';
        return false;
      }
      const cursorRow = buffer.baseY + buffer.cursorY;
      let start = cursorRow;
      while (start > 0 && buffer.getLine(start)?.isWrapped) start -= 1;
      offset = (cursorRow - start) * term.cols + Math.min(buffer.cursorX, term.cols);
      prompt = logicalCells(buffer, start, offset, term.cols) ?? '';
      marker = term.registerMarker(start - cursorRow) ?? null;
      phase = marker ? 'input' : 'none';
    } else {
      drop();
      phase = kind === 'A' ? 'prompt' : kind === 'C' ? 'running' : 'none';
    }
    // No se consume: otro manejador (o una versión futura de xterm.js) puede usarla.
    return false;
  });

  return {
    inputStart() {
      const buffer = term.buffer.active;
      if (phase !== 'input' || !marker || marker.isDisposed || marker.line < 0) return null;
      if (buffer.type !== 'normal') return null;
      const cols = term.cols;
      if (cols <= 0) return null;
      const first = marker.line;
      if (first > 0 && buffer.getLine(first)?.isWrapped) return null;
      const row = first + Math.floor(offset / cols);
      const col = offset % cols;
      if (logicalCells(buffer, first, offset, cols) !== prompt) return null;
      // El ancla al principio de una fila (el prompt llenó la anterior) puede
      // estar en una fila que todavía no se escribió.
      for (let y = first + 1; y <= row; y++) {
        if (y === row && col === 0) break;
        if (!buffer.getLine(y)?.isWrapped) return null;
      }
      const viewRow = row - buffer.viewportY;
      if (viewRow < 0 || viewRow >= term.rows) return null;
      return { row: viewRow, col };
    },
    noteSent(data) {
      if (phase === 'input' && /[\r\n]/.test(data)) {
        drop();
        phase = 'running';
      }
    },
    get seen() {
      return seen;
    },
    reset() {
      drop();
      phase = 'none';
      seen = false;
    },
    dispose() {
      drop();
      handler.dispose();
    },
  };
}

/**
 * Las primeras `count` celdas de la línea lógica que empieza en `first`, con
 * el ancho actual. null si la línea se corta antes (una fila que no sigue por
 * soft wrap o que no existe).
 */
export function logicalCells(buffer: MarkBufferLike, first: number, count: number, cols: number): string | null {
  let text = '';
  let left = count;
  let y = first;
  while (left > 0) {
    const line = buffer.getLine(y);
    if (!line || (y > first && !line.isWrapped)) return null;
    const take = Math.min(cols, left);
    text += line.translateToString(false, 0, take);
    left -= take;
    y += 1;
  }
  return text;
}
