import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatShortcut,
  isModifierCode,
  matchesShortcut,
  shortcutError,
  type Shortcut,
} from './shortcut.ts';

const direct: Shortcut = { ctrl: true, alt: false, shift: true, meta: false, code: 'KeyD' };

function chord(partial: Partial<Shortcut> & { code: string }): Shortcut {
  return {
    ctrl: partial.ctrl ?? false,
    alt: partial.alt ?? false,
    shift: partial.shift ?? false,
    meta: partial.meta ?? false,
    code: partial.code,
  };
}

function event(partial: {
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  metaKey?: boolean;
  code: string;
}) {
  return {
    ctrlKey: partial.ctrlKey ?? false,
    altKey: partial.altKey ?? false,
    shiftKey: partial.shiftKey ?? false,
    metaKey: partial.metaKey ?? false,
    code: partial.code,
  };
}

test('el atajo por defecto se muestra como Ctrl+Shift+D y en Mac Meta es Cmd', () => {
  assert.equal(formatShortcut(direct, 'win32'), 'Ctrl+Shift+D');
  assert.equal(formatShortcut(direct, 'linux'), 'Ctrl+Shift+D');
  assert.equal(formatShortcut(direct, 'darwin'), 'Ctrl+Shift+D');
  assert.equal(formatShortcut(chord({ meta: true, shift: true, code: 'KeyD' }), 'darwin'), 'Cmd+Shift+D');
  assert.equal(formatShortcut(chord({ alt: true, code: 'F2' }), 'win32'), 'Alt+F2');
  assert.equal(formatShortcut(chord({ code: 'F5' }), 'linux'), 'F5');
  assert.equal(formatShortcut(chord({ ctrl: true, code: 'Digit1' }), 'win32'), 'Ctrl+1');
  assert.equal(formatShortcut(chord({ meta: true, code: 'KeyM' }), 'win32'), 'Win+M');
  assert.equal(formatShortcut(chord({ meta: true, code: 'KeyM' }), 'linux'), 'Meta+M');
  assert.equal(formatShortcut(chord({ alt: true, code: 'Space' }), 'win32'), 'Alt+Espacio');
  assert.equal(formatShortcut(direct, 'win32', 'en'), 'Ctrl+Shift+D');
  assert.equal(formatShortcut(chord({ alt: true, code: 'Space' }), 'win32', 'en'), 'Alt+Space');
  assert.equal(formatShortcut(chord({ code: 'Backspace' }), 'win32', 'en'), 'Backspace');
  assert.equal(formatShortcut(chord({ code: 'Delete' }), 'win32', 'es'), 'Supr');
  assert.equal(formatShortcut(chord({ code: 'Delete' }), 'win32', 'en'), 'Delete');
  assert.equal(formatShortcut(chord({ code: 'Home' }), 'win32', 'es'), 'Inicio');
  assert.equal(formatShortcut(chord({ code: 'Home' }), 'win32', 'en'), 'Home');
  assert.equal(formatShortcut(chord({ code: 'End' }), 'win32', 'en'), 'End');
  assert.equal(formatShortcut(chord({ code: 'PageUp' }), 'win32', 'es'), 'RePág');
  assert.equal(formatShortcut(chord({ code: 'PageUp' }), 'win32', 'en'), 'PageUp');
  assert.equal(formatShortcut(chord({ code: 'PageDown' }), 'win32', 'en'), 'PageDown');
});

test('Ctrl+Shift+D, Alt+F2 y F5 solas son válidas', () => {
  assert.equal(shortcutError(direct), null);
  assert.equal(shortcutError(chord({ alt: true, code: 'F2' })), null);
  assert.equal(shortcutError(chord({ code: 'F5' })), null);
  assert.equal(shortcutError(chord({ shift: true, code: 'F5' })), null);
  assert.equal(shortcutError(chord({ ctrl: true, alt: true, code: 'KeyM' }), 'darwin'), null);
  assert.equal(shortcutError(chord({ alt: true, code: 'KeyM' })), null);
  assert.equal(shortcutError(chord({ meta: true, shift: true, code: 'KeyD' })), null);
});

test('Ctrl o Cmd solos con una letra o un dígito se rechazan', () => {
  const reason = 'shortcut.error.ctrlLetter';
  assert.equal(shortcutError(chord({ ctrl: true, code: 'KeyR' })), reason);
  assert.equal(shortcutError(chord({ ctrl: true, code: 'KeyD' })), reason);
  assert.equal(shortcutError(chord({ ctrl: true, code: 'Digit1' })), reason);
  assert.equal(shortcutError(chord({ meta: true, code: 'KeyD' })), reason);
  assert.equal(shortcutError(chord({ meta: true, code: 'Numpad3' })), reason);
});

test('sin Ctrl, Alt ni Cmd no alcanza, salvo F1 a F12', () => {
  const reason = 'shortcut.error.needsModifier';
  assert.equal(shortcutError(chord({ code: 'KeyD' })), reason);
  assert.equal(shortcutError(chord({ shift: true, code: 'KeyA' })), reason);
  assert.equal(shortcutError(chord({ code: 'F13' })), reason);
  assert.equal(shortcutError(chord({ code: '' })), 'shortcut.error.missing');
});

test('las teclas modificadoras solas no sirven', () => {
  const reason = 'shortcut.error.modifier';
  for (const code of ['ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight']) {
    assert.equal(isModifierCode(code), true);
    assert.equal(shortcutError(chord({ ctrl: true, shift: true, code })), reason);
  }
  assert.equal(isModifierCode('KeyD'), false);
});

test('Ctrl+Shift+T, Ctrl+Shift+W y Cmd+W están reservados para las pestañas', () => {
  const reason = 'shortcut.error.tabs';
  // Ctrl+W sin Shift ya no es de las pestañas: es del programa, y como toda
  // Ctrl+letra suelta tampoco se puede grabar.
  assert.equal(shortcutError(chord({ ctrl: true, code: 'KeyW' })), 'shortcut.error.ctrlLetter');
  assert.equal(shortcutError(chord({ ctrl: true, code: 'KeyW' }), 'linux'), 'shortcut.error.ctrlLetter');
  assert.equal(shortcutError(chord({ ctrl: true, code: 'KeyW' }), 'darwin'), 'shortcut.error.ctrlLetter');
  assert.equal(shortcutError(chord({ meta: true, code: 'KeyW' }), 'darwin'), reason);
  assert.equal(shortcutError(chord({ ctrl: true, alt: true, code: 'KeyW' }), 'darwin'), null);
  assert.notEqual(shortcutError(chord({ ctrl: true, code: 'KeyT' })), reason);
  assert.equal(shortcutError(chord({ ctrl: true, shift: true, code: 'KeyT' })), reason);
  assert.equal(shortcutError(chord({ ctrl: true, shift: true, code: 'KeyW' })), reason);
  assert.equal(shortcutError(chord({ ctrl: true, shift: true, code: 'KeyT' }), 'linux'), reason);
  assert.equal(shortcutError(chord({ ctrl: true, shift: true, code: 'KeyW' }), 'darwin'), reason);
  assert.equal(shortcutError(chord({ meta: true, shift: true, code: 'KeyT' }), 'darwin'), reason);
  assert.equal(shortcutError(chord({ meta: true, shift: true, code: 'KeyW' })), reason);
  assert.equal(shortcutError(chord({ ctrl: true, alt: true, shift: true, code: 'KeyT' }), 'darwin'), null);
});

test('Ctrl+Shift+C, Ctrl+Shift+V y los equivalentes con Meta están reservados', () => {
  assert.equal(
    shortcutError(chord({ ctrl: true, shift: true, code: 'KeyC' })),
    'shortcut.error.copy',
  );
  assert.equal(
    shortcutError(chord({ meta: true, shift: true, code: 'KeyC' })),
    'shortcut.error.copy',
  );
  assert.equal(
    shortcutError(chord({ ctrl: true, shift: true, code: 'KeyV' })),
    'shortcut.error.paste',
  );
  assert.equal(
    shortcutError(chord({ meta: true, shift: true, code: 'KeyV' })),
    'shortcut.error.paste',
  );
  assert.equal(shortcutError(chord({ ctrl: true, alt: true, shift: true, code: 'KeyC' }), 'darwin'), null);
});

test('Ctrl+Alt en Windows y Linux es AltGr y no se puede grabar', () => {
  const reason = 'shortcut.error.altGr';
  assert.equal(shortcutError(chord({ ctrl: true, alt: true, code: 'KeyM' })), reason);
  assert.equal(shortcutError(chord({ ctrl: true, alt: true, code: 'KeyM' }), 'linux'), reason);
  assert.equal(shortcutError(chord({ ctrl: true, alt: true, shift: true, code: 'KeyM' }), 'win32'), reason);
  assert.equal(shortcutError(chord({ ctrl: true, alt: true, shift: true, code: 'KeyC' }), 'linux'), reason);
  assert.equal(shortcutError(chord({ ctrl: true, alt: true, code: 'KeyM' }), 'darwin'), null);
});

test('Tab, Enter, Esc, Retroceso y las flechas sin modificadores se rechazan', () => {
  const reason = 'shortcut.error.navigation';
  for (const code of ['Tab', 'Enter', 'NumpadEnter', 'Escape', 'Backspace', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
    assert.equal(shortcutError(chord({ code })), reason);
  }
  assert.equal(shortcutError(chord({ ctrl: true, shift: true, code: 'ArrowUp' })), null);
  assert.equal(shortcutError(chord({ alt: true, code: 'Enter' })), null);
});

test('matchesShortcut exige los mismos modificadores y el mismo code', () => {
  assert.equal(matchesShortcut(direct, event({ ctrlKey: true, shiftKey: true, code: 'KeyD' })), true);
  assert.equal(matchesShortcut(direct, event({ ctrlKey: true, shiftKey: true, code: 'KeyM' })), false);
  assert.equal(matchesShortcut(direct, event({ ctrlKey: true, altKey: true, shiftKey: true, code: 'KeyD' })), false);
  assert.equal(matchesShortcut(direct, event({ ctrlKey: true, code: 'KeyD' })), false);
  assert.equal(matchesShortcut(direct, event({ metaKey: true, shiftKey: true, code: 'KeyD' })), false);
  assert.equal(
    matchesShortcut(chord({ meta: true, shift: true, code: 'KeyD' }), event({ metaKey: true, shiftKey: true, code: 'KeyD' })),
    true,
  );
});
