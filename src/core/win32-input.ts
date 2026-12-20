// Modo de entrada de Windows (win32-input-mode, `CSI ? 9001 h`).
//
// En Windows la consola es ConPTY y los programas pueden leer eventos de
// teclado (ReadConsoleInput) con la tecla y sus modificadores, no bytes. Al
// arrancar, ConPTY le pide a la terminal ese modo: con él, cada tecla viaja
// como `CSI Vk ; Sc ; Uc ; Kd ; Cs ; Rc _` y llega entera al programa. Sin
// él, ConPTY reconstruye el evento desde la secuencia VT, y VT no distingue
// algunas teclas: Ctrl+Enter y Shift+Enter son `\r`, igual que Enter.
//
// xterm.js 6 no implementa el modo. Villotty lo sigue (ConPTY lo pide, o lo
// apaga con `CSI ? 9001 l`) y, mientras está pedido, codifica de esa forma
// sólo las teclas que VT pierde. Las demás siguen como VT: ConPTY acepta las
// dos formas mezcladas, y así el texto, AltGr, las teclas muertas y el IME
// quedan como siempre. Es genérico: vale para cualquier programa, y en Linux
// y Mac nadie pide el modo.

import type { ParserLike } from './snapshot.ts';

export const WIN32_INPUT_MODE = 9001;

export interface Win32KeyEvent {
  /** `KeyboardEvent.code`. */
  readonly code: string;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly metaKey: boolean;
  /** `KeyboardEvent.getModifierState('AltGraph')`. */
  readonly altGraph: boolean;
  readonly numLock: boolean;
  readonly capsLock: boolean;
}

interface Win32Key {
  /** Código de tecla virtual (VK_*). */
  readonly vk: number;
  /** Código de exploración del teclado. */
  readonly scan: number;
  /** Tecla extendida (ENHANCED_KEY): el Enter del teclado numérico. */
  readonly enhanced: boolean;
}

/** Teclas que VT no distingue con modificadores. */
const KEYS: Readonly<Record<string, Win32Key>> = {
  Enter: { vk: 0x0d, scan: 0x1c, enhanced: false },
  NumpadEnter: { vk: 0x0d, scan: 0x1c, enhanced: true },
};

// dwControlKeyState de KEY_EVENT_RECORD. El navegador no dice si el Ctrl o el
// Alt eran el izquierdo o el derecho: van como izquierdos.
const LEFT_ALT_PRESSED = 0x0002;
const LEFT_CTRL_PRESSED = 0x0008;
const SHIFT_PRESSED = 0x0010;
const NUMLOCK_ON = 0x0020;
const CAPSLOCK_ON = 0x0080;
const ENHANCED_KEY = 0x0100;

/**
 * El carácter que Windows le da a Enter según los modificadores, como en las
 * distribuciones de teclado comunes: `\r` solo o con Shift, `\n` con Ctrl,
 * ninguno con Ctrl+Shift.
 */
function enterChar(ev: Win32KeyEvent): number {
  if (!ev.ctrlKey) return 0x0d;
  return ev.shiftKey ? 0 : 0x0a;
}

/**
 * Bajada y subida de la tecla en el modo de entrada de Windows, o `null` si
 * la tecla va como siempre (VT ya la distingue). Sólo Enter con Ctrl o con
 * Shift: sin ellos es `\r`, y Alt+Enter ya es `ESC \r`. Ctrl+Alt es AltGr en
 * muchas distribuciones; Meta no existe en la consola: los dos siguen igual.
 */
export function win32KeySequence(ev: Win32KeyEvent): string | null {
  const key = KEYS[ev.code];
  if (!key) return null;
  if (ev.metaKey || ev.altGraph || (ev.ctrlKey && ev.altKey)) return null;
  if (!ev.ctrlKey && !ev.shiftKey) return null;
  let state = 0;
  if (ev.ctrlKey) state |= LEFT_CTRL_PRESSED;
  if (ev.altKey) state |= LEFT_ALT_PRESSED;
  if (ev.shiftKey) state |= SHIFT_PRESSED;
  if (ev.numLock) state |= NUMLOCK_ON;
  if (ev.capsLock) state |= CAPSLOCK_ON;
  if (key.enhanced) state |= ENHANCED_KEY;
  const char = enterChar(ev);
  const record = (down: boolean) => `\x1b[${key.vk};${key.scan};${char};${down ? 1 : 0};${state};1_`;
  return record(true) + record(false);
}

/**
 * Sigue si el modo está pedido. Escucha `CSI ? … h` y `CSI ? … l` sin
 * interferir con xterm.js (devuelve false), como `trackCursorVisibility`.
 * `reset`: una consola nueva arranca sin pedirlo.
 */
export function trackWin32InputMode(term: { readonly parser: ParserLike }): {
  readonly enabled: boolean;
  reset(): void;
  dispose(): void;
} {
  const state = { enabled: false };
  const touches = (params: (number | number[])[]) => params.some((p) => p === WIN32_INPUT_MODE);
  const set = term.parser.registerCsiHandler({ prefix: '?', final: 'h' }, (params) => {
    if (touches(params)) state.enabled = true;
    return false;
  });
  const unset = term.parser.registerCsiHandler({ prefix: '?', final: 'l' }, (params) => {
    if (touches(params)) state.enabled = false;
    return false;
  });
  return {
    get enabled() {
      return state.enabled;
    },
    reset() {
      state.enabled = false;
    },
    dispose() {
      set.dispose();
      unset.dispose();
    },
  };
}
