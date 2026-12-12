import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  lineEdgeCaret,
  arrowSequence,
  ctrlCAction,
  ctrlWAction,
  directCtrlCCopies,
  editingKeySequence,
  isCopyChord,
  isPlainCtrlW,
  isPrimaryModifier,
  isSingleLine,
  programKeyDecision,
  releasesCtrlWGuard,
  wordRubout,
  type CtrlWContext,
  type ProgramKeyContext,
  type ProgramKeyEvent,
} from './keys.ts';
import { DEFAULT_DIRECT_SHORTCUT, DEFAULT_REREAD_SHORTCUT, type Shortcut } from './settings.ts';

test('una sola línea no tiene saltos', () => {
  assert.equal(isSingleLine('echo hola'), true);
  assert.equal(isSingleLine(''), true);
  assert.equal(isSingleLine('a\nb'), false);
  assert.equal(isSingleLine('a\r\nb'), false);
});

test('flechas normales y de aplicación', () => {
  assert.equal(arrowSequence('up', false), '\x1b[A');
  assert.equal(arrowSequence('down', false), '\x1b[B');
  assert.equal(arrowSequence('left', false), '\x1b[D');
  assert.equal(arrowSequence('right', false), '\x1b[C');
  assert.equal(arrowSequence('up', true), '\x1bOA');
  assert.equal(arrowSequence('down', true), '\x1bOB');
  assert.equal(arrowSequence('left', true), '\x1bOD');
  assert.equal(arrowSequence('right', true), '\x1bOC');
});

test('Ctrl+C copia la vista si hay selección ahí', () => {
  assert.equal(ctrlCAction(true, true), 'copy-view');
  assert.equal(ctrlCAction(true, false), 'copy-view');
});

test('Ctrl+C deja copiar el cuadro si la selección está en el cuadro', () => {
  assert.equal(ctrlCAction(false, true), 'native');
});

test('Ctrl+C interrumpe si no hay selección', () => {
  assert.equal(ctrlCAction(false, false), 'interrupt');
});

test('el modificador de copiar es Ctrl, y Cmd en Mac', () => {
  assert.equal(isPrimaryModifier('win32', { ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }), true);
  assert.equal(isPrimaryModifier('win32', { ctrlKey: true, metaKey: false, altKey: false, shiftKey: true }), false);
  assert.equal(isPrimaryModifier('darwin', { ctrlKey: false, metaKey: true, altKey: false, shiftKey: false }), true);
  assert.equal(isPrimaryModifier('darwin', { ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }), false);
});

const plainCtrlC = { key: 'c', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false };

test('Ctrl+C y Cmd+C son el atajo de copiar; con Shift o con otra letra, no', () => {
  assert.equal(isCopyChord('win32', plainCtrlC), true);
  assert.equal(isCopyChord('win32', { ...plainCtrlC, key: 'C' }), true);
  assert.equal(isCopyChord('win32', { ...plainCtrlC, shiftKey: true }), false);
  assert.equal(isCopyChord('win32', { ...plainCtrlC, key: 'v' }), false);
  assert.equal(isCopyChord('darwin', { ...plainCtrlC, ctrlKey: false, metaKey: true }), true);
});

test('en modo directo Ctrl+C copia si la vista tiene selección', () => {
  assert.equal(directCtrlCCopies('win32', plainCtrlC, true), true);
});

test('en modo directo Ctrl+C sin selección sigue siendo ^C para el programa', () => {
  assert.equal(directCtrlCCopies('win32', plainCtrlC, false), false);
  assert.equal(directCtrlCCopies('win32', { ...plainCtrlC, key: 'x' }, true), false);
});

function ctx(partial: Partial<ProgramKeyContext> = {}): ProgramKeyContext {
  return {
    enabled: true,
    box: '',
    menuOpen: false,
    applicationCursorKeys: false,
    directShortcut: DEFAULT_DIRECT_SHORTCUT,
    rereadShortcut: DEFAULT_REREAD_SHORTCUT,
    ...partial,
  };
}

function key(partial: Partial<ProgramKeyEvent> & { code: string }): ProgramKeyEvent {
  return {
    ctrlKey: partial.ctrlKey ?? false,
    altKey: partial.altKey ?? false,
    shiftKey: partial.shiftKey ?? false,
    metaKey: partial.metaKey ?? false,
    altGraph: partial.altGraph ?? false,
    code: partial.code,
  };
}

test('AltGr, Meta, Ctrl+C, Ctrl+V y los atajos de la app no se reenvían', () => {
  assert.equal(programKeyDecision(ctx(), key({ code: 'Digit2', ctrlKey: true, altKey: true, altGraph: true })).data, null);
  assert.equal(programKeyDecision(ctx(), key({ code: 'KeyL', ctrlKey: true, altKey: true })).data, null);
  assert.equal(programKeyDecision(ctx(), key({ code: 'KeyL', ctrlKey: true, altKey: true })).prevent, false);
  assert.equal(programKeyDecision(ctx(), key({ code: 'KeyL', metaKey: true })).data, null);
  assert.equal(programKeyDecision(ctx(), key({ code: 'KeyC', ctrlKey: true })).data, null);
  assert.equal(programKeyDecision(ctx(), key({ code: 'KeyV', ctrlKey: true })).data, null);
  assert.equal(programKeyDecision(ctx(), key({ code: 'KeyC', ctrlKey: true, shiftKey: true })).data, null);
  assert.equal(
    programKeyDecision(ctx(), key({ code: 'KeyD', ctrlKey: true, shiftKey: true })).data,
    null,
  );
  const f5: Shortcut = { ctrl: false, alt: false, shift: false, meta: false, code: 'F5' };
  assert.equal(programKeyDecision(ctx({ directShortcut: f5 }), key({ code: 'F5' })).data, null);
  assert.equal(programKeyDecision(ctx({ directShortcut: f5 }), key({ code: 'F6' })).data, '\x1b[17~');
});

test('el atajo de releer tampoco llega al programa, aunque sea una tecla que sí iría', () => {
  assert.equal(programKeyDecision(ctx(), key({ code: 'KeyR', ctrlKey: true, shiftKey: true })).data, null);
  const f9: Shortcut = { ctrl: false, alt: false, shift: false, meta: false, code: 'F9' };
  assert.equal(programKeyDecision(ctx(), key({ code: 'F9' })).data, '\x1b[20~');
  assert.equal(programKeyDecision(ctx({ rereadShortcut: f9 }), key({ code: 'F9' })).data, null);
});

test('Ctrl+L va al programa con el cuadro vacío y se queda si hay texto o la opción está apagada', () => {
  assert.equal(programKeyDecision(ctx(), key({ code: 'KeyL', ctrlKey: true })).data, '\x0c');
  assert.equal(programKeyDecision(ctx(), key({ code: 'KeyA', ctrlKey: true })).data, '\x01');
  assert.equal(programKeyDecision(ctx(), key({ code: 'KeyZ', ctrlKey: true })).data, '\x1a');
  assert.equal(programKeyDecision(ctx({ box: 'hola' }), key({ code: 'KeyL', ctrlKey: true })).data, null);
  assert.equal(programKeyDecision(ctx({ enabled: false }), key({ code: 'KeyL', ctrlKey: true })).data, null);
  assert.equal(programKeyDecision(ctx(), key({ code: 'KeyL', ctrlKey: true, shiftKey: true })).data, null);
});

test('Esc con el cuadro vacío se reenvía y con texto no', () => {
  assert.equal(programKeyDecision(ctx(), key({ code: 'Escape' })).data, '\x1b');
  assert.equal(programKeyDecision(ctx({ box: 'x' }), key({ code: 'Escape' })).data, null);
  assert.equal(programKeyDecision(ctx({ enabled: false }), key({ code: 'Escape' })).data, null);
});

test('Shift+Tab manda la secuencia inversa en una línea o con menú, y no saca el foco', () => {
  assert.equal(programKeyDecision(ctx(), key({ code: 'Tab', shiftKey: true })).data, '\x1b[Z');
  assert.equal(programKeyDecision(ctx({ box: 'Get-Ch' }), key({ code: 'Tab', shiftKey: true })).data, '\x1b[Z');
  const multiline = programKeyDecision(ctx({ box: 'a\nb' }), key({ code: 'Tab', shiftKey: true }));
  assert.equal(multiline.data, null);
  assert.equal(multiline.prevent, true);
  assert.equal(programKeyDecision(ctx({ box: 'a\nb', menuOpen: true }), key({ code: 'Tab', shiftKey: true })).data, '\x1b[Z');
  const off = programKeyDecision(ctx({ enabled: false }), key({ code: 'Tab', shiftKey: true }));
  assert.equal(off.data, null);
  assert.equal(off.prevent, true);
});

test('Inicio y Fin respetan el modo de aplicación; F1–F12, Supr y las páginas usan xterm', () => {
  assert.equal(editingKeySequence('Home', false), '\x1b[H');
  assert.equal(editingKeySequence('Home', true), '\x1bOH');
  assert.equal(editingKeySequence('End', false), '\x1b[F');
  assert.equal(editingKeySequence('End', true), '\x1bOF');
  assert.equal(programKeyDecision(ctx(), key({ code: 'Home' })).data, '\x1b[H');
  assert.equal(programKeyDecision(ctx({ applicationCursorKeys: true }), key({ code: 'Home' })).data, '\x1bOH');
  assert.equal(programKeyDecision(ctx({ applicationCursorKeys: true }), key({ code: 'End' })).data, '\x1bOF');
  assert.equal(programKeyDecision(ctx({ box: 'hola' }), key({ code: 'Home' })).data, null);
  assert.equal(programKeyDecision(ctx({ box: 'hola' }), key({ code: 'End' })).prevent, false);
  assert.equal(programKeyDecision(ctx(), key({ code: 'Delete' })).data, '\x1b[3~');
  assert.equal(programKeyDecision(ctx(), key({ code: 'PageUp' })).data, '\x1b[5~');
  assert.equal(programKeyDecision(ctx(), key({ code: 'PageDown' })).data, '\x1b[6~');
  assert.equal(programKeyDecision(ctx(), key({ code: 'F1' })).data, '\x1bOP');
  assert.equal(programKeyDecision(ctx(), key({ code: 'F4' })).data, '\x1bOS');
  assert.equal(programKeyDecision(ctx(), key({ code: 'F5' })).data, '\x1b[15~');
  assert.equal(programKeyDecision(ctx(), key({ code: 'F12' })).data, '\x1b[24~');
  assert.equal(programKeyDecision(ctx(), key({ code: 'F5', shiftKey: true })).data, null);
  assert.equal(programKeyDecision(ctx({ enabled: false }), key({ code: 'Home' })).data, null);
});

test('Ctrl+W vuelve a ser ^W para el programa, como cualquier Ctrl+letra', () => {
  assert.equal(programKeyDecision(ctx(), key({ code: 'KeyW', ctrlKey: true })).data, '\x17');
  assert.equal(programKeyDecision(ctx({ box: 'hola' }), key({ code: 'KeyW', ctrlKey: true })).data, null);
  assert.equal(programKeyDecision(ctx({ enabled: false }), key({ code: 'KeyW', ctrlKey: true })).data, null);
});

function ctrlW(partial: Partial<CtrlWContext> = {}): CtrlWContext {
  return { direct: false, forward: true, boxEmpty: true, guarded: false, ...partial };
}

test('Ctrl+W según el modo: la tabla entera', () => {
  // Modo directo: siempre al programa, con o sin la opción, con o sin texto.
  for (const forward of [true, false]) {
    for (const boxEmpty of [true, false]) {
      for (const guarded of [true, false]) {
        assert.equal(ctrlWAction(ctrlW({ direct: true, forward, boxEmpty, guarded })), 'program');
      }
    }
  }
  // Cuadro vacío con la opción activada: al programa («todo o nada»).
  assert.equal(ctrlWAction(ctrlW({ forward: true, boxEmpty: true })), 'program');
  // Cuadro con texto, con la opción activada o desactivada: borra la palabra.
  assert.equal(ctrlWAction(ctrlW({ forward: true, boxEmpty: false })), 'deleteWord');
  assert.equal(ctrlWAction(ctrlW({ forward: false, boxEmpty: false })), 'deleteWord');
  // Cuadro vacío con la opción desactivada: cierra la pestaña.
  assert.equal(ctrlWAction(ctrlW({ forward: false, boxEmpty: true })), 'closeTab');
});

test('la protección de Ctrl+W y la repetición nunca cierran la pestaña', () => {
  assert.equal(ctrlWAction(ctrlW({ forward: false, guarded: true })), 'none');
  assert.equal(ctrlWAction(ctrlW({ forward: false, repeat: true })), 'none');
  assert.equal(ctrlWAction(ctrlW({ forward: false, guarded: true, repeat: true })), 'none');
  // Con texto, la repetición sigue borrando palabras.
  assert.equal(ctrlWAction(ctrlW({ forward: false, boxEmpty: false, guarded: true, repeat: true })), 'deleteWord');
  // La protección sólo frena el cierre: con la opción activada va al programa.
  assert.equal(ctrlWAction(ctrlW({ forward: true, guarded: true })), 'program');
  // Se rearma al soltar Ctrl: cualquier evento sin Ctrl.
  assert.equal(releasesCtrlWGuard({ ctrlKey: false }), true);
  assert.equal(releasesCtrlWGuard({ ctrlKey: true }), false);
});

test('Ctrl+W sin Shift en Windows y Linux; en Mac no, y con otros modificadores tampoco', () => {
  const ev = { code: 'KeyW', ctrlKey: true, altKey: false, shiftKey: false, metaKey: false };
  assert.equal(isPlainCtrlW(ev, 'win32'), true);
  assert.equal(isPlainCtrlW(ev, 'linux'), true);
  assert.equal(isPlainCtrlW(ev, 'darwin'), false);
  assert.equal(isPlainCtrlW({ ...ev, shiftKey: true }, 'win32'), false);
  assert.equal(isPlainCtrlW({ ...ev, altKey: true }, 'win32'), false);
  assert.equal(isPlainCtrlW({ ...ev, metaKey: true }, 'win32'), false);
  assert.equal(isPlainCtrlW({ ...ev, ctrlKey: false }, 'win32'), false);
  assert.equal(isPlainCtrlW({ ...ev, code: 'KeyQ' }, 'win32'), false);
});

test('borrar la palabra anterior: espacios primero y después la palabra, como unix-word-rubout', () => {
  assert.deepEqual(wordRubout('git commit -m', 13, 13), { start: 11, end: 13 });
  assert.deepEqual(wordRubout('git commit   ', 13, 13), { start: 4, end: 13 });
  assert.deepEqual(wordRubout('hola', 4, 4), { start: 0, end: 4 });
  // Desde el medio: sólo lo que está antes del caret.
  assert.deepEqual(wordRubout('echo hola mundo', 9, 9), { start: 5, end: 9 });
  assert.deepEqual(wordRubout('echo hola mundo', 10, 10), { start: 5, end: 10 });
  // La puntuación no corta: lo que no es espacio es la palabra.
  assert.deepEqual(wordRubout('cd ../src/core', 14, 14), { start: 3, end: 14 });
  // Tabuladores y saltos de línea cuentan como espacio.
  assert.deepEqual(wordRubout('a\n\tb', 4, 4), { start: 3, end: 4 });
  assert.deepEqual(wordRubout('a\n\t', 3, 3), { start: 0, end: 3 });
  // Sólo espacios: se van todos.
  assert.deepEqual(wordRubout('   ', 3, 3), { start: 0, end: 3 });
  // Caret al principio o texto vacío: nada que borrar.
  assert.equal(wordRubout('hola', 0, 0), null);
  assert.equal(wordRubout('', 0, 0), null);
  // Un emoji (dos unidades UTF-16) se borra entero.
  assert.deepEqual(wordRubout('ok 😀', 5, 5), { start: 3, end: 5 });
});

test('borrar la palabra anterior con selección borra la selección', () => {
  assert.deepEqual(wordRubout('echo hola mundo', 5, 9), { start: 5, end: 9 });
  assert.deepEqual(wordRubout('echo hola mundo', 9, 5), { start: 5, end: 9 });
  assert.deepEqual(wordRubout('echo hola', 0, 9), { start: 0, end: 9 });
  // Fuera de rango se recorta.
  assert.deepEqual(wordRubout('hola', 99, 99), { start: 0, end: 4 });
  assert.equal(wordRubout('hola', -3, -3), null);
});

test('en el primer renglón ↑ va al principio y en el último ↓ va al final', () => {
  assert.equal(lineEdgeCaret('git status', 4, 4, 'up'), 0);
  assert.equal(lineEdgeCaret('git status', 4, 4, 'down'), 10);
  assert.equal(lineEdgeCaret('uno\ndos', 6, 6, 'up'), null);
  assert.equal(lineEdgeCaret('uno\ndos', 6, 6, 'down'), 7);
  assert.equal(lineEdgeCaret('uno\ndos', 1, 1, 'up'), 0);
  assert.equal(lineEdgeCaret('uno\ndos', 1, 1, 'down'), null);
  assert.equal(lineEdgeCaret('git status', 0, 3, 'up'), null);
});
