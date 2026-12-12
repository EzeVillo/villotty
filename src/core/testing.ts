// Ayudas sólo para pruebas: arma un `Screen` real pasando secuencias ANSI por
// el mismo emulador que usa la app (@xterm/headless). No importar desde código
// de producción.

import xtermHeadless from '@xterm/headless';
import type { Screen } from './screen.ts';
import { rowsFromBuffer, snapshotFromTerminal, trackCursorVisibility } from './snapshot.ts';
import type { Row } from './screen.ts';
import type { ParserLike, TerminalLike } from './snapshot.ts';
import { trackPromptMarks, type MarkTerminalLike, type PromptMarks } from './prompt-marks.ts';

const { Terminal } = xtermHeadless;

export interface VirtualTerminal {
  /** Escribe salida del programa (ANSI) y espera a que el emulador la procese. */
  write(data: string): Promise<void>;
  resize(cols: number, rows: number): void;
  snapshot(): Screen;
  /** Marcas OSC 133 de esta consola (como en la app). */
  readonly marks: PromptMarks;
  /** Filas `[start, end)` del buffer, incluido el scrollback. */
  bufferRows(start: number, end: number): Row[];
  /** Cantidad de filas almacenadas, viewport más scrollback. */
  readonly bufferLength: number;
  /**
   * Lo que el emulador manda hacia el programa: las respuestas a sus
   * preguntas (posición del cursor, atributos…). Devuelve cómo dejar de escuchar.
   */
  onReply(listener: (data: string) => void): () => void;
  dispose(): void;
}

export function createVirtualTerminal(cols: number, rows: number, scrollback = 1000): VirtualTerminal {
  const term = new Terminal({ cols, rows, scrollback, allowProposedApi: true });
  const cursor = trackCursorVisibility(term as unknown as { parser: ParserLike });
  const marks = trackPromptMarks(term as unknown as MarkTerminalLike);
  return {
    write: (data) => new Promise<void>((resolve) => term.write(data, resolve)),
    resize: (c, r) => term.resize(c, r),
    snapshot: () => snapshotFromTerminal(term as unknown as TerminalLike, cursor.visible, marks.inputStart()),
    marks,
    bufferRows: (start, end) => rowsFromBuffer(term.buffer.active as unknown as TerminalLike['buffer']['active'], term.cols, start, end),
    get bufferLength() {
      return term.buffer.active.length;
    },
    onReply: (listener) => {
      const subscription = term.onData(listener);
      return () => subscription.dispose();
    },
    dispose: () => {
      marks.dispose();
      cursor.dispose();
      term.dispose();
    },
  };
}

/** Atajo: pantalla resultante de escribir `data` en una consola de `cols` x `rows`. */
export async function screenFromAnsi(cols: number, rows: number, data: string): Promise<Screen> {
  const vt = createVirtualTerminal(cols, rows);
  await vt.write(data);
  const screen = vt.snapshot();
  vt.dispose();
  return screen;
}
