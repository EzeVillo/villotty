// Atajo del modo directo. Puro: no mira el DOM. `code` es KeyboardEvent.code,
// así que no depende de la distribución del teclado.
//
// Los textos salen como claves de `src/core/i18n/`. Quien muestra el atajo
// pasa el idioma a `formatShortcut`; los nombres Ctrl, Shift y Alt no cambian.

import { translate, type Language, type MessageKey } from './i18n/index.ts';

export interface Shortcut {
  readonly ctrl: boolean;
  readonly alt: boolean;
  readonly shift: boolean;
  readonly meta: boolean;
  readonly code: string;
}

export interface ShortcutEvent {
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly metaKey: boolean;
  readonly code: string;
}

const MODIFIERS = /^(Shift|Control|Alt|Meta)(Left|Right)$/;

export function isModifierCode(code: string): boolean {
  return MODIFIERS.test(code) || code === 'OSLeft' || code === 'OSRight';
}

/**
 * `null` si el atajo se puede grabar. Si no, la clave del motivo.
 * En Windows y Linux, Ctrl+Alt es AltGr: esa combinación no se puede grabar.
 */
export function shortcutError(shortcut: Shortcut, platform = 'win32'): MessageKey | null {
  if (shortcut.code === '') return 'shortcut.error.missing';
  if (isModifierCode(shortcut.code)) return 'shortcut.error.modifier';
  const bare = !shortcut.ctrl && !shortcut.alt && !shortcut.shift && !shortcut.meta;
  if (bare && isBareNavigation(shortcut.code)) return 'shortcut.error.navigation';
  if (platform !== 'darwin' && shortcut.ctrl && shortcut.alt && !shortcut.meta) {
    return 'shortcut.error.altGr';
  }
  if (isReservedCopy(shortcut)) {
    return shortcut.code === 'KeyC' ? 'shortcut.error.copy' : 'shortcut.error.paste';
  }
  if (isReservedTab(shortcut)) return 'shortcut.error.tabs';
  const onlyCtrlOrMeta = (shortcut.ctrl !== shortcut.meta) && !shortcut.alt && !shortcut.shift;
  if (onlyCtrlOrMeta && isLetterOrDigit(shortcut.code)) return 'shortcut.error.ctrlLetter';
  if (!(shortcut.ctrl || shortcut.alt || shortcut.meta) && !isFunctionKey(shortcut.code)) {
    return 'shortcut.error.needsModifier';
  }
  return null;
}

export function matchesShortcut(shortcut: Shortcut, ev: ShortcutEvent): boolean {
  return shortcut.ctrl === ev.ctrlKey
    && shortcut.alt === ev.altKey
    && shortcut.shift === ev.shiftKey
    && shortcut.meta === ev.metaKey
    && shortcut.code === ev.code;
}

/** «Ctrl+Shift+D», «Alt+F2», «Cmd+Shift+D» en Mac. El idioma sólo cambia teclas especiales. */
export function formatShortcut(shortcut: Shortcut, platform: string, lang: Language = 'es'): string {
  const parts: string[] = [];
  if (shortcut.ctrl) parts.push('Ctrl');
  if (shortcut.meta) parts.push(metaName(platform));
  if (shortcut.alt) parts.push('Alt');
  if (shortcut.shift) parts.push('Shift');
  parts.push(keyLabel(shortcut.code, lang));
  return parts.join('+');
}

function metaName(platform: string): string {
  if (platform === 'darwin') return 'Cmd';
  if (platform === 'win32') return 'Win';
  return 'Meta';
}

function keyLabel(code: string, lang: Language): string {
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter?.[1]) return letter[1];
  const digit = /^Digit([0-9])$/.exec(code);
  if (digit?.[1]) return digit[1];
  const numpad = /^Numpad([0-9])$/.exec(code);
  if (numpad?.[1]) return `Num ${numpad[1]}`;
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
  const named = KEY_LABEL_KEYS[code];
  if (named) return translate(lang, named);
  return KEY_NAMES[code] ?? code;
}

/** Teclas cuyo nombre cambia con el idioma. El resto del atajo queda igual. */
const KEY_LABEL_KEYS: Readonly<Partial<Record<string, MessageKey>>> = {
  Space: 'shortcut.key.space',
  Backspace: 'shortcut.key.backspace',
  Delete: 'shortcut.key.delete',
  Home: 'shortcut.key.home',
  End: 'shortcut.key.end',
  PageUp: 'shortcut.key.pageUp',
  PageDown: 'shortcut.key.pageDown',
};

const KEY_NAMES: Readonly<Record<string, string>> = {
  Enter: 'Enter',
  NumpadEnter: 'Enter',
  Escape: 'Esc',
  Tab: 'Tab',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Insert: 'Insert',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Comma: ',',
  Period: '.',
  Slash: '/',
  NumpadAdd: 'Num +',
  NumpadSubtract: 'Num -',
  NumpadMultiply: 'Num *',
  NumpadDivide: 'Num /',
  NumpadDecimal: 'Num .',
};

function isLetterOrDigit(code: string): boolean {
  return /^Key[A-Z]$/.test(code) || /^Digit[0-9]$/.test(code) || /^Numpad[0-9]$/.test(code);
}

function isFunctionKey(code: string): boolean {
  return /^F([1-9]|1[0-2])$/.test(code);
}

function isBareNavigation(code: string): boolean {
  return code === 'Tab'
    || code === 'Enter'
    || code === 'NumpadEnter'
    || code === 'Escape'
    || code === 'Backspace'
    || code === 'ArrowUp'
    || code === 'ArrowDown'
    || code === 'ArrowLeft'
    || code === 'ArrowRight';
}

/** Ctrl+Shift+C/V y lo mismo con Meta en lugar de Ctrl. Alt lo saca de la reserva. */
function isReservedCopy(shortcut: Shortcut): boolean {
  if (!shortcut.shift || shortcut.alt) return false;
  if (!shortcut.ctrl && !shortcut.meta) return false;
  return shortcut.code === 'KeyC' || shortcut.code === 'KeyV';
}

/**
 * Ctrl+Shift+T y Ctrl+Shift+W, y lo mismo con Meta, abren y cierran pestañas.
 * Cmd+W (Meta sin Shift) también cierra. Ctrl+W sin Shift no se reserva acá:
 * es del programa y, como Ctrl+letra suelta, ya lo rechaza otra regla.
 * Alt lo saca.
 */
function isReservedTab(shortcut: Shortcut): boolean {
  if (shortcut.alt) return false;
  const ctrlOnly = shortcut.ctrl && !shortcut.meta;
  const metaOnly = shortcut.meta && !shortcut.ctrl;
  if (!ctrlOnly && !metaOnly) return false;
  if (shortcut.code === 'KeyT') return shortcut.shift;
  if (shortcut.code === 'KeyW') return shortcut.shift || metaOnly;
  return false;
}
