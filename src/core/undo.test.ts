import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  canRedo,
  canUndo,
  editKindOf,
  freshUndo,
  moveSelection,
  recordEdit,
  redoEdit,
  undoChord,
  undoEdit,
  type BoxState,
  type UndoHistory,
} from './undo.ts';

function at(text: string, caret = text.length): BoxState {
  return { text, start: caret, end: caret };
}

/** Escribe letra por letra al final, como el teclado. */
function type(history: UndoHistory, text: string): UndoHistory {
  let h = history;
  for (const ch of text) h = recordEdit(h, at(h.current.text + ch), 'typing');
  return h;
}

function backspace(history: UndoHistory, times: number): UndoHistory {
  let h = history;
  for (let i = 0; i < times; i++) h = recordEdit(h, at(h.current.text.slice(0, -1)), 'deleting');
  return h;
}

/** Deshace todo y devuelve los textos por los que pasa. */
function undoAll(history: UndoHistory): string[] {
  const seen: string[] = [];
  let h = history;
  for (let step = undoEdit(h); step; step = undoEdit(h)) {
    h = step.history;
    seen.push(step.state.text);
  }
  return seen;
}

test('recién abierto no hay nada para deshacer ni rehacer', () => {
  const h = freshUndo();
  assert.equal(canUndo(h), false);
  assert.equal(canRedo(h), false);
  assert.equal(undoEdit(h), null);
  assert.equal(redoEdit(h), null);
});

test('lo escrito se deshace por palabras, no letra por letra', () => {
  const h = type(freshUndo(), 'echo hola mundo');
  assert.deepEqual(undoAll(h), ['echo hola ', 'echo ', '']);
});

test('los espacios seguidos quedan con la palabra anterior', () => {
  assert.deepEqual(undoAll(type(freshUndo(), 'a  b')), ['a  ', '']);
});

test('los Backspace seguidos son un solo paso', () => {
  const h = backspace(type(freshUndo(), 'hola'), 3);
  assert.equal(h.current.text, 'h');
  const step = undoEdit(h);
  assert.equal(step?.state.text, 'hola');
});

test('escribir y borrar son pasos distintos', () => {
  const h = type(backspace(type(freshUndo(), 'hola'), 2), 'ja');
  assert.deepEqual(undoAll(h), ['ho', 'hola', '']);
});

test('mover el caret corta el tramo: lo que sigue es otro paso', () => {
  let h = type(freshUndo(), 'abc');
  h = moveSelection(h, 1, 1);
  h = recordEdit(h, { text: 'aXbc', start: 2, end: 2 }, 'typing');
  const first = undoEdit(h);
  assert.equal(first?.state.text, 'abc');
  assert.equal(first?.state.start, 1);
});

test('una inserción que no sigue a la anterior no se suma aunque no se mueva el caret a mano', () => {
  let h = type(freshUndo(), 'abc');
  // Inserción en otro lugar sin que se haya anotado el movimiento.
  h = recordEdit(h, { text: 'Xabc', start: 1, end: 1 }, 'typing');
  assert.deepEqual(undoAll(h), ['abc', '']);
});

test('pegar, cortar o el historial son un paso solo', () => {
  let h = type(freshUndo(), 'ls ');
  h = recordEdit(h, at('ls -la'), 'other');
  h = recordEdit(h, at('ls -lah'), 'typing');
  assert.deepEqual(undoAll(h), ['ls -la', 'ls ', '']);
});

test('deshacer devuelve el caret donde estaba antes de esa edición', () => {
  let h = type(freshUndo(), 'abc');
  h = moveSelection(h, 0, 3);
  h = recordEdit(h, at('x'), 'typing');
  const step = undoEdit(h);
  assert.deepEqual(step?.state, { text: 'abc', start: 0, end: 3 });
});

test('rehacer vuelve a lo deshecho; una edición nueva lo descarta', () => {
  const h = type(freshUndo(), 'uno dos');
  const back = undoEdit(h);
  assert.ok(back);
  assert.equal(canRedo(back.history), true);
  const again = redoEdit(back.history);
  assert.equal(again?.state.text, 'uno dos');
  const edited = recordEdit(back.history, at('uno tres'), 'other');
  assert.equal(canRedo(edited), false);
});

test('después de rehacer, escribir abre otro paso', () => {
  const back = undoEdit(type(freshUndo(), 'abc'));
  assert.ok(back);
  const forward = redoEdit(back.history);
  assert.ok(forward);
  const h = recordEdit(forward.history, at('abcd'), 'typing');
  assert.equal(undoEdit(h)?.state.text, 'abc');
});

test('cambiar sólo la selección no es un paso', () => {
  const h = recordEdit(freshUndo(at('hola')), { text: 'hola', start: 0, end: 4 }, 'other');
  assert.equal(canUndo(h), false);
  assert.deepEqual(h.current, { text: 'hola', start: 0, end: 4 });
});

test('freshUndo vacía el historial (al mandar con Enter, por ejemplo)', () => {
  const h = freshUndo(at(''));
  assert.equal(canUndo(h), false);
  assert.equal(h.current.text, '');
});

test('el historial no crece sin límite', () => {
  let h = freshUndo();
  for (let i = 0; i < 500; i++) h = recordEdit(h, at(String(i)), 'other');
  assert.equal(h.past.length, 200);
});

test('editKindOf: escribir, borrar de a uno y lo demás', () => {
  assert.equal(editKindOf('insertText'), 'typing');
  assert.equal(editKindOf('deleteContentBackward'), 'deleting');
  assert.equal(editKindOf('deleteContentForward'), 'deleting');
  assert.equal(editKindOf('insertFromPaste'), 'other');
  assert.equal(editKindOf('deleteByCut'), 'other');
  assert.equal(editKindOf('insertLineBreak'), 'other');
  assert.equal(editKindOf('deleteWordBackward'), 'other');
});

test('undoChord: Ctrl+Z, Ctrl+Y y Ctrl+Shift+Z; en Mac, Cmd', () => {
  const key = (code: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }>) => ({
    code,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...mods,
  });
  assert.equal(undoChord('win32', key('KeyZ', { ctrlKey: true })), 'undo');
  assert.equal(undoChord('win32', key('KeyY', { ctrlKey: true })), 'redo');
  assert.equal(undoChord('win32', key('KeyZ', { ctrlKey: true, shiftKey: true })), 'redo');
  assert.equal(undoChord('win32', key('KeyZ', { ctrlKey: true, altKey: true })), null);
  assert.equal(undoChord('win32', key('KeyZ', {})), null);
  assert.equal(undoChord('darwin', key('KeyZ', { metaKey: true })), 'undo');
  assert.equal(undoChord('darwin', key('KeyZ', { metaKey: true, shiftKey: true })), 'redo');
  assert.equal(undoChord('darwin', key('KeyZ', { ctrlKey: true })), null);
  assert.equal(undoChord('darwin', key('KeyY', { metaKey: true })), null);
});
