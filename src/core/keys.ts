// Decisiones de teclado del modo cuadro. La vista no tiene el foco: el cuadro
// decide qué se reenvía a la consola y qué se queda en el textarea.
//
// El cuadro «Como una consola» también reenvía, además de la navegación, las
// teclas que el cuadro no usa: Esc, Shift+Tab, Ctrl+letra, F1–F12 y las de
// edición. La tabla y la decisión viven acá, sin DOM.

import { matchesShortcut, type Shortcut } from './shortcut.ts';

export function isSingleLine(text: string): boolean {
  return !/[\r\n]/.test(text);
}

/**
 * ↑ en el primer renglón lleva el caret al principio y ↓ en el último, al
 * final, como en un campo de texto común. `null`: hay otro renglón hacia ese
 * lado (la flecha se mueve entre renglones) o hay una selección.
 */
export function lineEdgeCaret(
  text: string,
  selectionStart: number,
  selectionEnd: number,
  direction: 'up' | 'down',
): number | null {
  if (selectionStart !== selectionEnd) return null;
  if (direction === 'up') return text.slice(0, selectionStart).includes('\n') ? null : 0;
  return text.slice(selectionEnd).includes('\n') ? null : text.length;
}

/** DECCKM: con el modo de aplicación las flechas son `ESC O A` y no `ESC [ A`. */
export function arrowSequence(
  direction: 'up' | 'down' | 'left' | 'right',
  applicationCursorKeys: boolean,
): string {
  const letter = { up: 'A', down: 'B', right: 'C', left: 'D' }[direction];
  return applicationCursorKeys ? `\x1bO${letter}` : `\x1b[${letter}`;
}

export type CtrlCAction = 'copy-view' | 'native' | 'interrupt';

/**
 * Si la vista tiene selección, se copia esa (une los cortes visuales).
 * Si la selección está en el cuadro, el textarea copia solo: es un editor.
 * Si no hay selección en ninguno, se interrumpe el programa.
 */
export function ctrlCAction(viewHasSelection: boolean, boxHasSelection: boolean): CtrlCAction {
  if (viewHasSelection) return 'copy-view';
  if (boxHasSelection) return 'native';
  return 'interrupt';
}

/** Ctrl en Windows y Linux, Cmd en Mac. Shift y Alt no cuentan: tienen otro atajo. */
export function isPrimaryModifier(
  platform: string,
  keys: { readonly ctrlKey: boolean; readonly metaKey: boolean; readonly altKey: boolean; readonly shiftKey: boolean },
): boolean {
  if (keys.altKey || keys.shiftKey) return false;
  if (platform === 'darwin') return keys.metaKey && !keys.ctrlKey;
  return keys.ctrlKey && !keys.metaKey;
}

/** Ctrl+C (Cmd+C en Mac), sin Shift ni Alt. */
export function isCopyChord(
  platform: string,
  ev: { readonly key: string; readonly ctrlKey: boolean; readonly metaKey: boolean; readonly altKey: boolean; readonly shiftKey: boolean },
): boolean {
  return (ev.key === 'c' || ev.key === 'C') && isPrimaryModifier(platform, ev);
}

/**
 * Modo directo: el foco lo tiene la vista y xterm.js manda ^C aunque haya
 * texto seleccionado (en un programa que se maneja con teclas, como un pedido
 * de permiso, eso cancela). Con selección en la vista, Ctrl+C copia igual que
 * en el cuadro; sin selección sigue siendo ^C para el programa.
 */
export function directCtrlCCopies(
  platform: string,
  ev: { readonly key: string; readonly ctrlKey: boolean; readonly metaKey: boolean; readonly altKey: boolean; readonly shiftKey: boolean },
  viewHasSelection: boolean,
): boolean {
  return isCopyChord(platform, ev) && ctrlCAction(viewHasSelection, false) === 'copy-view';
}

export interface ProgramKeyEvent {
  readonly code: string;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly metaKey: boolean;
  /** `KeyboardEvent.getModifierState('AltGraph')`. */
  readonly altGraph: boolean;
}

export interface ProgramKeyContext {
  /** El cuadro «Como una consola» (`forwardNavigation`). */
  readonly enabled: boolean;
  readonly box: string;
  readonly menuOpen: boolean;
  readonly applicationCursorKeys: boolean;
  readonly directShortcut: Shortcut;
  readonly rereadShortcut: Shortcut;
}

export interface ProgramKeyDecision {
  /** Bytes para el programa. `null` si la tecla se queda en el cuadro. */
  readonly data: string | null;
  /** Cancelar la acción del navegador (sacar el foco, escribir un carácter). */
  readonly prevent: boolean;
}

const KEEP: ProgramKeyDecision = { data: null, prevent: false };

/**
 * Secuencias xterm sin modificadores. Inicio y Fin respetan DECCKM, igual que
 * las flechas: `ESC O H` con el modo de aplicación y `ESC [ H` sin él.
 */
export function editingKeySequence(code: string, applicationCursorKeys: boolean): string | null {
  switch (code) {
    case 'Home':
      return applicationCursorKeys ? '\x1bOH' : '\x1b[H';
    case 'End':
      return applicationCursorKeys ? '\x1bOF' : '\x1b[F';
    case 'Delete':
      return '\x1b[3~';
    case 'PageUp':
      return '\x1b[5~';
    case 'PageDown':
      return '\x1b[6~';
    default:
      return FUNCTION_KEYS[code] ?? null;
  }
}

const FUNCTION_KEYS: Readonly<Record<string, string>> = {
  F1: '\x1bOP',
  F2: '\x1bOQ',
  F3: '\x1bOR',
  F4: '\x1bOS',
  F5: '\x1b[15~',
  F6: '\x1b[17~',
  F7: '\x1b[18~',
  F8: '\x1b[19~',
  F9: '\x1b[20~',
  F10: '\x1b[21~',
  F11: '\x1b[23~',
  F12: '\x1b[24~',
};

/**
 * ¿Esta tecla se reenvía al programa? AltGr (Ctrl+Alt) y Meta nunca. Ctrl+C,
 * Ctrl+V, Ctrl+Shift+C y los atajos del modo directo y de releer tampoco: los
 * resuelve la app. Ctrl+W en Windows y Linux lo decide antes `ctrlWAction`; si llega acá
 * (en Mac, por ejemplo) es una Ctrl+letra más.
 * Con el cuadro con texto, Inicio, Fin y Ctrl+letra se quedan en el cuadro.
 * Shift+Tab sigue las mismas condiciones que Tab y, si no se manda, igual no
 * saca el foco.
 */
export function programKeyDecision(ctx: ProgramKeyContext, ev: ProgramKeyEvent): ProgramKeyDecision {
  if (isAltGr(ev) || ev.metaKey) return KEEP;
  if (matchesShortcut(ctx.directShortcut, ev) || matchesShortcut(ctx.rereadShortcut, ev) || isLiteralCopy(ev)) return KEEP;

  if (isShiftTab(ev)) {
    const forward = ctx.enabled && (ctx.menuOpen || isSingleLine(ctx.box));
    return { data: forward ? '\x1b[Z' : null, prevent: true };
  }

  if (!ctx.enabled || ctx.box !== '') return KEEP;
  if (ev.code === 'Escape' && !ev.ctrlKey && !ev.altKey && !ev.shiftKey) {
    return { data: '\x1b', prevent: true };
  }

  const control = controlChar(ev);
  if (control) return { data: control, prevent: true };
  if (ev.ctrlKey || ev.altKey || ev.shiftKey) return KEEP;

  const sequence = editingKeySequence(ev.code, ctx.applicationCursorKeys);
  if (!sequence) return KEEP;
  return { data: sequence, prevent: true };
}

function isAltGr(ev: ProgramKeyEvent): boolean {
  return ev.altGraph || (ev.ctrlKey && ev.altKey);
}

function isShiftTab(ev: ProgramKeyEvent): boolean {
  return ev.code === 'Tab' && ev.shiftKey && !ev.ctrlKey && !ev.altKey && !ev.metaKey;
}

/** Ctrl+Shift+C copia el texto tal cual. No es una tecla del programa. */
function isLiteralCopy(ev: ProgramKeyEvent): boolean {
  return ev.code === 'KeyC' && ev.ctrlKey && ev.shiftKey && !ev.altKey && !ev.metaKey;
}

/** Ctrl+letra según `code`, no según el carácter que escribe el teclado. Ctrl+W es ^W. */
function controlChar(ev: ProgramKeyEvent): string | null {
  if (!ev.ctrlKey || ev.altKey || ev.shiftKey || ev.metaKey) return null;
  const match = /^Key([A-Z])$/.exec(ev.code);
  const letter = match?.[1];
  if (!letter || letter === 'C' || letter === 'V') return null;
  return String.fromCharCode(letter.charCodeAt(0) - 64);
}

// Ctrl+W en Windows y Linux. En las consolas borra la palabra anterior (bash,
// Git Bash, Claude Code), en nano busca y en vim es el prefijo de ventanas;
// en un editor común cierra la pestaña. La opción «El cuadro funciona»
// elige entre las dos costumbres. Ctrl+Shift+W (y Cmd+W en Mac) cierra
// siempre: eso lo resuelve `tabChord`.

export type CtrlWAction = 'program' | 'deleteWord' | 'closeTab' | 'none';

export interface CtrlWContext {
  /** La pestaña activa está en modo directo. */
  readonly direct: boolean;
  /** El cuadro «Como una consola» (`forwardNavigation`). */
  readonly forward: boolean;
  readonly boxEmpty: boolean;
  /**
   * Un Ctrl+W anterior vació el cuadro y Ctrl sigue apretado: el siguiente no
   * cierra la pestaña hasta que se suelte Ctrl.
   */
  readonly guarded: boolean;
  /** Repetición por tecla sostenida (`KeyboardEvent.repeat`): nunca cierra. */
  readonly repeat?: boolean;
}

/**
 * - Modo directo: va al programa, como cualquier Ctrl+letra.
 * - Cuadro con texto (con la opción activada o no): borra la palabra anterior.
 * - Cuadro vacío con la opción activada: va al programa («todo o nada»).
 * - Cuadro vacío con la opción desactivada: cierra la pestaña, salvo con la
 *   protección o con la repetición de la tecla.
 */
export function ctrlWAction(ctx: CtrlWContext): CtrlWAction {
  if (ctx.direct) return 'program';
  if (!ctx.boxEmpty) return 'deleteWord';
  if (ctx.forward) return 'program';
  if (ctx.guarded || ctx.repeat === true) return 'none';
  return 'closeTab';
}

/** Ctrl+W sin Shift, Alt ni Meta, en Windows y Linux. En Mac Ctrl+W es una Ctrl+letra más. */
export function isPlainCtrlW(
  ev: { readonly code: string; readonly ctrlKey: boolean; readonly altKey: boolean; readonly shiftKey: boolean; readonly metaKey: boolean },
  platform: string,
): boolean {
  if (platform === 'darwin') return false;
  return ev.code === 'KeyW' && ev.ctrlKey && !ev.altKey && !ev.shiftKey && !ev.metaKey;
}

/**
 * La protección de Ctrl+W se rearma al soltar Ctrl. Cualquier `keydown` o
 * `keyup` sin Ctrl lo prueba, también si el `keyup` de Ctrl se perdió (por
 * ejemplo, porque se soltó con la ventana sin foco).
 */
export function releasesCtrlWGuard(ev: { readonly ctrlKey: boolean }): boolean {
  return !ev.ctrlKey;
}

export interface TextRange {
  readonly start: number;
  readonly end: number;
}

/**
 * Lo que borra Ctrl+W en el cuadro. Si hay selección, la selección. Si no,
 * hacia atrás desde el caret: primero los espacios en blanco y después lo que
 * no sea espacio, como `unix-word-rubout` de bash. `null` si no hay nada que
 * borrar (caret al principio).
 */
export function wordRubout(text: string, selectionStart: number, selectionEnd: number): TextRange | null {
  const a = clampIndex(Math.min(selectionStart, selectionEnd), text.length);
  const b = clampIndex(Math.max(selectionStart, selectionEnd), text.length);
  if (a !== b) return { start: a, end: b };
  let index = b;
  while (index > 0 && isBlank(text[index - 1])) index -= 1;
  while (index > 0 && !isBlank(text[index - 1])) index -= 1;
  return index === b ? null : { start: index, end: b };
}

function clampIndex(value: number, length: number): number {
  if (!Number.isFinite(value)) return length;
  return Math.max(0, Math.min(length, Math.floor(value)));
}

function isBlank(char: string | undefined): boolean {
  return char !== undefined && /\s/.test(char);
}
