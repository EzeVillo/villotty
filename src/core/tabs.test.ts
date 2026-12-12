import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  activateTab,
  addTab,
  appendTab,
  closeTab,
  dropIndex,
  emptyStrip,
  moveTab,
  nextTab,
  previousTab,
  tabChord,
  tabTitle,
  type TabStrip,
} from './tabs.ts';

function strip(ids: readonly string[], activeId: string | null): TabStrip {
  return { ids, activeId };
}

function chord(partial: {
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

test('agregar deja la pestaña activa, a la derecha de la activa', () => {
  const next = addTab(strip(['a', 'b', 'c'], 'b'), 'd');
  assert.deepEqual(next, strip(['a', 'b', 'd', 'c'], 'd'));
});

test('agregar en una lista vacía o con la activa al final la pone al final', () => {
  assert.deepEqual(addTab(emptyStrip(), 'a'), strip(['a'], 'a'));
  assert.deepEqual(addTab(strip(['a', 'b'], 'b'), 'c'), strip(['a', 'b', 'c'], 'c'));
});

test('«Abrir con Villotty» con la app abierta: al final y activa', () => {
  assert.deepEqual(appendTab(strip(['a', 'b', 'c'], 'a'), 'd'), strip(['a', 'b', 'c', 'd'], 'd'));
  assert.deepEqual(appendTab(emptyStrip(), 'a'), strip(['a'], 'a'));
  const current = strip(['a', 'b'], 'a');
  assert.equal(appendTab(current, 'b'), current);
  assert.equal(appendTab(current, ''), current);
});

test('agregar un id que ya está no duplica la pestaña', () => {
  const current = strip(['a', 'b'], 'a');
  assert.equal(addTab(current, 'b'), current);
});

test('cerrar la activa pasa a la de la derecha', () => {
  assert.deepEqual(closeTab(strip(['a', 'b', 'c'], 'b'), 'b'), strip(['a', 'c'], 'c'));
});

test('cerrar la activa del extremo pasa a la de la izquierda', () => {
  assert.deepEqual(closeTab(strip(['a', 'b', 'c'], 'c'), 'c'), strip(['a', 'b'], 'b'));
});

test('cerrar una pestaña que no está activa deja la activa donde está', () => {
  assert.deepEqual(closeTab(strip(['a', 'b', 'c'], 'b'), 'a'), strip(['b', 'c'], 'b'));
  assert.deepEqual(closeTab(strip(['a', 'b', 'c'], 'b'), 'c'), strip(['a', 'b'], 'b'));
});

test('cerrar la única pestaña deja la lista vacía', () => {
  assert.deepEqual(closeTab(strip(['a'], 'a'), 'a'), emptyStrip());
});

test('cerrar o activar un id desconocido no cambia la lista', () => {
  const current = strip(['a', 'b'], 'a');
  assert.equal(closeTab(current, 'z'), current);
  assert.equal(activateTab(current, 'z'), current);
});

test('activar cambia sólo la pestaña activa', () => {
  assert.deepEqual(activateTab(strip(['a', 'b', 'c'], 'a'), 'c'), strip(['a', 'b', 'c'], 'c'));
  const current = strip(['a', 'b'], 'b');
  assert.equal(activateTab(current, 'b'), current);
});

test('siguiente y anterior dan la vuelta', () => {
  assert.deepEqual(nextTab(strip(['a', 'b', 'c'], 'c')), strip(['a', 'b', 'c'], 'a'));
  assert.deepEqual(previousTab(strip(['a', 'b', 'c'], 'a')), strip(['a', 'b', 'c'], 'c'));
  assert.deepEqual(nextTab(strip(['a', 'b', 'c'], 'a')), strip(['a', 'b', 'c'], 'b'));
  assert.deepEqual(previousTab(strip(['a', 'b', 'c'], 'b')), strip(['a', 'b', 'c'], 'a'));
});

test('con una sola pestaña siguiente y anterior se quedan', () => {
  const current = strip(['a'], 'a');
  assert.equal(nextTab(current), current);
  assert.equal(previousTab(current), current);
  const empty = emptyStrip();
  assert.equal(nextTab(empty), empty);
  assert.equal(previousTab(empty), empty);
});

test('mover coloca la pestaña en el índice final', () => {
  assert.deepEqual(moveTab(strip(['a', 'b', 'c'], 'b'), 'c', 0), strip(['c', 'a', 'b'], 'b'));
  assert.deepEqual(moveTab(strip(['a', 'b', 'c'], 'a'), 'a', 2), strip(['b', 'c', 'a'], 'a'));
  assert.deepEqual(moveTab(strip(['a', 'b', 'c'], 'b'), 'a', 1), strip(['b', 'a', 'c'], 'b'));
});

test('mover un índice fuera de rango lo recorta y un id desconocido no cambia nada', () => {
  assert.deepEqual(moveTab(strip(['a', 'b'], 'a'), 'a', 9), strip(['b', 'a'], 'a'));
  assert.deepEqual(moveTab(strip(['a', 'b'], 'a'), 'b', -4), strip(['b', 'a'], 'a'));
  const current = strip(['a', 'b'], 'a');
  assert.equal(moveTab(current, 'z', 0), current);
  assert.equal(moveTab(current, 'a', 0), current);
});

test('soltar antes o después de un objetivo calcula el índice final', () => {
  assert.equal(dropIndex(0, 2, true), 1);
  assert.equal(dropIndex(0, 2, false), 2);
  assert.equal(dropIndex(2, 0, true), 0);
  assert.equal(dropIndex(2, 0, false), 1);
  assert.equal(dropIndex(1, 1, true), 1);
});

test('el título propio gana, después el del programa y al final la shell', () => {
  assert.equal(tabTitle({ custom: 'mía', program: 'titulo-prueba', shell: 'Git Bash' }), 'mía');
  assert.equal(tabTitle({ custom: '   ', program: 'titulo-prueba', shell: 'Git Bash' }), 'titulo-prueba');
  assert.equal(tabTitle({ custom: null, program: '  ', shell: 'Git Bash' }), 'Git Bash');
  assert.equal(tabTitle({ custom: '', program: '', shell: '  PowerShell  ' }), 'PowerShell');
  assert.equal(tabTitle({ custom: null, program: null, shell: null }), '');
  // Un título que es la ruta del ejecutable de la shell no aporta: queda la etiqueta.
  const exe = 'C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
  assert.equal(tabTitle({ program: exe, shell: 'Windows PowerShell', shellFile: exe.toLowerCase() }), 'Windows PowerShell');
  assert.equal(tabTitle({ program: 'C:/WINDOWS/System32/WindowsPowerShell/v1.0/powershell.exe', shell: 'PS', shellFile: exe }), 'PS');
  assert.equal(tabTitle({ program: 'MINGW64:/c/Users', shell: 'Git Bash', shellFile: 'C:/Git/bin/bash.exe' }), 'MINGW64:/c/Users');
});

test('el título visible recorta espacios y no pasa de 60 caracteres', () => {
  const long = 'a'.repeat(61);
  assert.equal(tabTitle({ custom: long, program: '', shell: '' }), `${'a'.repeat(59)}…`);
  assert.equal(tabTitle({ custom: 'a'.repeat(60), program: '', shell: '' }), 'a'.repeat(60));
  assert.equal(tabTitle({ custom: '  hola  ', program: 'otro', shell: 'bash' }), 'hola');
});

test('Ctrl+Shift+T abre, Ctrl+Shift+W cierra y Tab o AvPág y RePág cambian de pestaña', () => {
  assert.equal(tabChord(chord({ ctrlKey: true, shiftKey: true, code: 'KeyT' }), 'win32'), 'new');
  assert.equal(tabChord(chord({ ctrlKey: true, shiftKey: true, code: 'KeyW' }), 'win32'), 'close');
  assert.equal(tabChord(chord({ ctrlKey: true, shiftKey: true, code: 'KeyW' }), 'linux'), 'close');
  // Ctrl+W sin Shift no es un atajo de pestañas: lo decide ctrlWAction.
  assert.equal(tabChord(chord({ ctrlKey: true, code: 'KeyW' }), 'win32'), null);
  assert.equal(tabChord(chord({ ctrlKey: true, code: 'KeyW' }), 'linux'), null);
  assert.equal(tabChord(chord({ ctrlKey: true, code: 'KeyT' }), 'win32'), null);
  assert.equal(tabChord(chord({ ctrlKey: true, altKey: true, code: 'KeyW' }), 'win32'), null);
  assert.equal(tabChord(chord({ code: 'KeyW' }), 'win32'), null);
  assert.equal(tabChord(chord({ shiftKey: true, code: 'KeyW' }), 'win32'), null);
  assert.equal(tabChord(chord({ ctrlKey: true, code: 'Tab' }), 'win32'), 'next');
  assert.equal(tabChord(chord({ ctrlKey: true, shiftKey: true, code: 'Tab' }), 'win32'), 'previous');
  assert.equal(tabChord(chord({ ctrlKey: true, code: 'PageDown' }), 'linux'), 'next');
  assert.equal(tabChord(chord({ ctrlKey: true, code: 'PageUp' }), 'linux'), 'previous');
});

test('en Mac las pestañas usan Cmd y Alt o la tecla suelta no cambian de pestaña', () => {
  assert.equal(tabChord(chord({ metaKey: true, shiftKey: true, code: 'KeyT' }), 'darwin'), 'new');
  assert.equal(tabChord(chord({ metaKey: true, code: 'KeyW' }), 'darwin'), 'close');
  assert.equal(tabChord(chord({ metaKey: true, shiftKey: true, code: 'KeyW' }), 'darwin'), 'close');
  assert.equal(tabChord(chord({ ctrlKey: true, code: 'KeyW' }), 'darwin'), null);
  assert.equal(tabChord(chord({ metaKey: true, code: 'KeyW' }), 'win32'), null);
  assert.equal(tabChord(chord({ metaKey: true, code: 'Tab' }), 'darwin'), 'next');
  assert.equal(tabChord(chord({ metaKey: true, shiftKey: true, code: 'Tab' }), 'darwin'), 'previous');
  assert.equal(tabChord(chord({ ctrlKey: true, shiftKey: true, code: 'KeyT' }), 'darwin'), null);
  assert.equal(tabChord(chord({ ctrlKey: true, altKey: true, shiftKey: true, code: 'KeyT' }), 'win32'), null);
  assert.equal(tabChord(chord({ code: 'KeyT' }), 'win32'), null);
  assert.equal(tabChord(chord({ ctrlKey: true, shiftKey: true, code: 'KeyD' }), 'win32'), null);
  assert.equal(tabChord(chord({ metaKey: true, ctrlKey: true, code: 'Tab' }), 'win32'), null);
});
