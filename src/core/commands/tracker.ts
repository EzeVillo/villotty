// Los comandos de la consola, para marcarlos sobre la terminal: dónde empieza
// cada uno, qué se escribió, con qué código terminó y cuánto tardó. Salen de
// las marcas de shell integration (OSC 133, ver prompt-marks.ts):
//
//   A  empieza el prompt     B  empieza lo que escribe la persona
//   C  empieza la salida     D;código  terminó el comando
//
// Cada comando queda anclado con marcadores de xterm.js, que siguen a su fila
// cuando la pantalla se desplaza y se descartan solos cuando la fila sale del
// historial. La salida no se guarda: se lee del buffer entre las marcas cuando
// alguien la pide (copiar). En Windows la salida pasa por ConPTY, que no manda
// el texto crudo sino «escribí esto en la fila 5», y una barra de progreso se
// redibuja sobre sí misma: el buffer tiene el resultado final, lo que se ve.
//
// Sin C (CMD; PowerShell sin PSReadLine) la salida empieza en la fila
// siguiente a la línea del comando. Sin código en la D (CMD), no se sabe si
// salió bien.
//
// Un comando sólo vale mientras su fila siga mostrando su prompt: si la
// pantalla se borró (Ctrl+L, `clear`) o un programa dibujó encima, la marca
// no se muestra. Un prompt nuevo descarta los comandos de su fila o de más
// abajo (después de borrar la pantalla, el prompt vuelve arriba). Un Enter
// sin comando no deja marca. `CSI 3 J` (borrar el historial: `clear`, `cls`)
// descarta todos, también el que lo pidió.
//
// Un comando que borra la pantalla entera (`CSI 2 J`) mientras corre la tomó
// para él, como un programa de pantalla completa que no usa la pantalla
// alternativa (en Git Bash, MSYS se la come y el programa dibuja en la
// normal): lo que quedó no es salida para copiar.
//
// Puro respecto de la app: recibe la consola (xterm.js o @xterm/headless) y un
// reloj.

import type { Row } from '../screen.ts';
import { logicalCells, markKind, type MarkBufferLike, type MarkerLike } from '../prompt-marks.ts';
import { rowsFromBuffer, type BufferLike } from '../snapshot.ts';
import { rowsText } from './text.ts';

export interface CommandMark {
  readonly id: number;
  /** La fila donde empieza su prompt (en el buffer normal). */
  readonly marker: MarkerLike;
  readonly command: string;
  /** `null`: la shell no lo dijo (CMD) o todavía corre. */
  readonly exitCode: number | null;
  readonly running: boolean;
  readonly startedAt: number;
  readonly endedAt: number | null;
}

type CommandBufferLike = BufferLike & MarkBufferLike & { readonly length: number };

export interface CommandTerminalLike {
  readonly cols: number;
  readonly buffer: { readonly active: CommandBufferLike; readonly normal: CommandBufferLike };
  readonly parser: {
    registerOscHandler(ident: number, callback: (data: string) => boolean | Promise<boolean>): { dispose(): void };
    registerCsiHandler(
      id: { prefix?: string; final: string },
      callback: (params: (number | number[])[]) => boolean | Promise<boolean>,
    ): { dispose(): void };
  };
  registerMarker(cursorYOffset?: number): MarkerLike | undefined;
}

export interface CommandMarks {
  /** Los comandos que siguen en pantalla o en el historial, del más viejo al más nuevo. */
  list(): readonly CommandMark[];
  /**
   * La salida de un comando, leída ahora del buffer (la del que corre, hasta
   * donde va). `null` si ya no está o si tomó la pantalla entera.
   */
  output(id: number): string | null;
  /**
   * Filas del buffer normal donde empieza algo según la shell: cada prompt, la
   * línea donde se escribe el comando y la primera fila de su salida. La copia
   * limpia no une esas filas con la anterior.
   */
  breaks(): readonly number[];
  /** La shell espera un comando (llegó la B y todavía no se mandó Enter). */
  readonly atPrompt: boolean;
  /** Ya llegó alguna marca: la shell avisa dónde empieza cada comando. */
  readonly seen: boolean;
  /** La app le mandó esto al programa. Un salto de línea en el prompt ejecuta el comando. */
  noteSent(data: string): void;
  /** Avisa cuando un comando empieza, termina o se descarta. */
  onChange(listener: () => void): { dispose(): void };
  /** Consola nueva: se olvida todo. */
  reset(): void;
  dispose(): void;
}

/** Los comandos que se recuerdan; los más viejos se descartan. */
export const MAX_COMMANDS = 500;

type Phase = 'none' | 'prompt' | 'input' | 'running';

interface Pos {
  readonly marker: MarkerLike;
  readonly col: number;
}

/** Donde escribe la persona: celdas desde el comienzo de la línea lógica, y el prompt que las ocupa. */
interface Input {
  readonly marker: MarkerLike;
  readonly offset: number;
  readonly prompt: string;
}

interface Entry {
  readonly id: number;
  readonly top: MarkerLike;
  input: Input | null;
  output: Pos | null;
  end: Pos | null;
  command: string;
  exitCode: number | null;
  running: boolean;
  startedAt: number;
  endedAt: number | null;
  /** Un `CSI 2 J` mientras corría: tomó la pantalla entera. */
  takeover: boolean;
  /** Un `CSI 3 J` mientras corría. */
  cleared: boolean;
}

export function trackCommands(term: CommandTerminalLike, now: () => number = Date.now): CommandMarks {
  let phase: Phase = 'none';
  let entries: Entry[] = [];
  /** El prompt que se muestra ahora: será un comando si se manda algo. */
  let pending: Entry | null = null;
  let current: Entry | null = null;
  let serial = 0;
  let seen = false;
  const listeners = new Set<() => void>();

  const emit = (): void => {
    for (const listener of listeners) listener();
  };

  const normal = (): CommandBufferLike => term.buffer.normal;
  const onNormal = (): boolean => term.buffer.active.type === 'normal';

  const alive = (marker: MarkerLike | null | undefined): marker is MarkerLike =>
    marker !== null && marker !== undefined && !marker.isDisposed && marker.line >= 0;

  const here = (): Pos | null => {
    if (!onNormal()) return null;
    const marker = term.registerMarker(0);
    if (!marker) return null;
    return { marker, col: term.buffer.active.cursorX };
  };

  const dropEntry = (entry: Entry | null): void => {
    if (!entry) return;
    entry.top.dispose();
    entry.input?.marker.dispose();
    entry.output?.marker.dispose();
    entry.end?.marker.dispose();
  };

  const rows = (start: number, end: number): Row[] => rowsFromBuffer(normal(), term.cols, start, end);

  /** Última fila de la línea lógica que empieza en `row`. */
  const logicalEnd = (row: number): number => {
    const buffer = normal();
    let end = row;
    while (end + 1 < buffer.length && buffer.getLine(end + 1)?.isWrapped) end += 1;
    return end;
  };

  /** Fila y columna donde empieza lo que escribe la persona. */
  const inputCell = (input: Input): { row: number; col: number } | null => {
    const cols = term.cols;
    if (!alive(input.marker) || cols <= 0) return null;
    return { row: input.marker.line + Math.floor(input.offset / cols), col: input.offset % cols };
  };

  /** Fila donde empieza la salida: la de la C, o la siguiente a la línea del comando. */
  const outputStartRow = (entry: Entry): number | null => {
    if (entry.output) {
      if (!alive(entry.output.marker)) return null;
      // La C al final de la línea del comando (PowerShell): la salida va en la siguiente.
      return entry.output.col > 0 ? entry.output.marker.line + 1 : entry.output.marker.line;
    }
    if (!entry.input || !alive(entry.input.marker)) return null;
    return logicalEnd(entry.input.marker.line) + 1;
  };

  /** El comando: desde donde escribe la persona hasta el fin de esa línea (o hasta la C). */
  const readCommand = (entry: Entry): string => {
    if (!entry.input) return '';
    const cell = inputCell(entry.input);
    if (!cell) return '';
    const outputRow = outputStartRow(entry);
    const last = outputRow === null ? logicalEnd(entry.input.marker.line) : Math.max(cell.row, outputRow - 1);
    return rowsText(rows(cell.row, last + 1), cell.col);
  };

  /** Última fila con algo escrito, desde `from`, contando la del cursor. */
  const lastWritten = (from: number): number => {
    const buffer = normal();
    let last = Math.max(from - 1, buffer.baseY + buffer.cursorY);
    for (let y = buffer.length - 1; y > last; y--) {
      if (rowsText(rows(y, y + 1)) !== '') {
        last = y;
        break;
      }
    }
    return last;
  };

  const readOutput = (entry: Entry): string | null => {
    if (entry.takeover) return null;
    const start = outputStartRow(entry);
    if (start === null) return null;
    let endRow: number;
    let endCol: number | undefined;
    if (entry.running) {
      endRow = lastWritten(start);
    } else if (entry.end && alive(entry.end.marker)) {
      endRow = entry.end.col > 0 ? entry.end.marker.line : entry.end.marker.line - 1;
      endCol = entry.end.col > 0 ? entry.end.col : undefined;
    } else {
      return null;
    }
    if (endRow < start) return '';
    return rowsText(rows(start, endRow + 1), 0, endCol);
  };

  /** Su fila sigue mostrando su prompt. */
  const valid = (entry: Entry): boolean => {
    if (!alive(entry.top)) return false;
    if (!entry.input) return true;
    if (!alive(entry.input.marker)) return false;
    const cells = logicalCells(normal(), entry.input.marker.line, entry.input.offset, term.cols);
    return cells === entry.input.prompt;
  };

  const keep = (entry: Entry): void => {
    entries.push(entry);
    while (entries.length > MAX_COMMANDS) dropEntry(entries.shift() ?? null);
  };

  const start = (): void => {
    if (current || !pending) return;
    const entry = pending;
    pending = null;
    entry.running = true;
    entry.startedAt = now();
    entry.command = readCommand(entry);
    current = entry;
    phase = 'running';
    keep(entry);
  };

  const finish = (end: Pos | null, exitCode: number | null): void => {
    const entry = current;
    current = null;
    if (!entry) return;
    // Sin C, la línea se lee de nuevo: al mandar Enter la consola quizás
    // todavía no había mostrado todo lo escrito (CMD por ConPTY).
    if (!entry.output) entry.command = readCommand(entry);
    entry.running = false;
    entry.end = end;
    entry.exitCode = exitCode;
    entry.endedAt = now();
    const output = readOutput(entry);
    // Enter sin nada, o el comando que borró el historial: no queda marca.
    if (entry.cleared || (entry.command === '' && (output === null || output === ''))) {
      entries = entries.filter((other) => other !== entry);
      dropEntry(entry);
    }
  };

  /** Un prompt nuevo en `line`: lo de esa fila o de más abajo ya no está (se borró la pantalla). */
  const dropFrom = (line: number): void => {
    const gone = entries.filter((entry) => entry !== current && (!alive(entry.top) || entry.top.line >= line));
    if (gone.length === 0) return;
    entries = entries.filter((entry) => !gone.includes(entry));
    for (const entry of gone) dropEntry(entry);
  };

  const newPending = (top: MarkerLike): Entry => ({
    id: ++serial,
    top,
    input: null,
    output: null,
    end: null,
    command: '',
    exitCode: null,
    running: false,
    startedAt: 0,
    endedAt: null,
    takeover: false,
    cleared: false,
  });

  const osc = term.parser.registerOscHandler(133, (data) => {
    const kind = markKind(data);
    if (!kind || !onNormal()) return false;
    seen = true;
    if (kind === 'A') {
      if (current) {
        const at = here();
        finish(at, null);
      }
      dropEntry(pending);
      pending = null;
      const at = here();
      if (at) {
        dropFrom(at.marker.line);
        pending = newPending(at.marker);
      }
      phase = 'prompt';
    } else if (kind === 'B') {
      const buffer = term.buffer.active;
      const cursorRow = buffer.baseY + buffer.cursorY;
      let first = cursorRow;
      while (first > 0 && buffer.getLine(first)?.isWrapped) first -= 1;
      const offset = (cursorRow - first) * term.cols + Math.min(buffer.cursorX, term.cols);
      const marker = term.registerMarker(first - cursorRow);
      if (!pending) {
        // Sin A: el comando empieza en la línea del prompt.
        const top = term.registerMarker(first - cursorRow);
        if (top) {
          dropFrom(top.line);
          pending = newPending(top);
        }
      }
      if (pending && marker) {
        pending.input?.marker.dispose();
        pending.input = { marker, offset, prompt: logicalCells(buffer, first, offset, term.cols) ?? '' };
        phase = 'input';
      } else {
        marker?.dispose();
      }
    } else if (kind === 'C') {
      if (phase === 'input' || phase === 'prompt') start();
      if (current && !current.output) {
        current.output = here();
        // Con la C la línea ya quedó como se ejecutó (sin sugerencias en gris).
        current.command = readCommand(current);
      }
    } else {
      if (current) finish(here(), exitCodeOf(data));
      phase = 'none';
    }
    emit();
    return false;
  });

  // `CSI 3 J`: borrar el historial. `CSI 2 J` con un comando corriendo: tomó
  // la pantalla. Fuera de un comando `CSI 2 J` no descarta nada (Ctrl+L en
  // bash; ConPTY lo manda por su cuenta): las filas que ya no muestran su
  // prompt dejan de valer solas.
  const csi = term.parser.registerCsiHandler({ final: 'J' }, (params) => {
    if (!onNormal()) return false;
    if (params[0] === 2 && current && !current.takeover) {
      current.takeover = true;
      return false;
    }
    if (params[0] !== 3) return false;
    const gone = entries.filter((entry) => entry !== current);
    if (gone.length === 0 && !current) return false;
    for (const entry of gone) dropEntry(entry);
    entries = current ? [current] : [];
    if (current) current.cleared = true;
    emit();
    return false;
  });

  const forget = (): void => {
    for (const entry of entries) dropEntry(entry);
    dropEntry(pending);
    entries = [];
    pending = null;
    current = null;
  };

  return {
    list() {
      return entries.filter(valid).map((entry) => ({
        id: entry.id,
        marker: entry.top,
        // Corriendo y sin C: la línea puede haber terminado de mostrarse después del Enter.
        command: entry.running && !entry.output ? readCommand(entry) || entry.command : entry.command,
        exitCode: entry.exitCode,
        running: entry.running,
        startedAt: entry.startedAt,
        endedAt: entry.endedAt,
      }));
    },
    breaks() {
      const rows = new Set<number>();
      const all = pending ? [...entries, pending] : entries;
      for (const entry of all) {
        if (!valid(entry)) continue;
        rows.add(entry.top.line);
        if (entry.input && alive(entry.input.marker)) rows.add(entry.input.marker.line);
        // Un prompt que todavía no se ejecutó no tiene salida.
        if (entry === pending) continue;
        const output = outputStartRow(entry);
        if (output !== null) rows.add(output);
      }
      return [...rows].sort((a, b) => a - b);
    },
    output(id) {
      const entry = entries.find((candidate) => candidate.id === id);
      return entry && valid(entry) ? readOutput(entry) : null;
    },
    get atPrompt() {
      return phase === 'input';
    },
    get seen() {
      return seen;
    },
    noteSent(data) {
      if (phase === 'input' && /[\r\n]/.test(data)) {
        start();
        emit();
      }
    },
    onChange(listener) {
      listeners.add(listener);
      return {
        dispose() {
          listeners.delete(listener);
        },
      };
    },
    reset() {
      forget();
      phase = 'none';
      seen = false;
      emit();
    },
    dispose() {
      forget();
      osc.dispose();
      csi.dispose();
      listeners.clear();
    },
  };
}

/** `D;1` → 1. `D` o algo que no es un número → null. */
export function exitCodeOf(data: string): number | null {
  const value = data.split(';')[1];
  if (value === undefined || !/^-?\d+$/u.test(value.trim())) return null;
  const code = Number(value.trim());
  return Number.isSafeInteger(code) ? code : null;
}
