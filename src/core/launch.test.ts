import assert from 'node:assert/strict';
import { test } from 'node:test';
import { folderArgument } from './launch.ts';

test('sin carpeta no hay nada que abrir', () => {
  assert.equal(folderArgument([], 'win32'), null);
  assert.equal(folderArgument(['--user-data-dir=C:\\datos', '--inspect=0'], 'win32'), null);
});

test('toma la carpeta e ignora las opciones de Electron y Chromium', () => {
  assert.equal(
    folderArgument(['--remote-debugging-port=0', 'C:\\Users\\ana\\proyecto', '--no-sandbox'], 'win32'),
    'C:\\Users\\ana\\proyecto',
  );
  assert.equal(folderArgument(['/home/ana/proyecto'], 'linux'), '/home/ana/proyecto');
  assert.equal(folderArgument(['.'], 'darwin'), '.');
});

test('con varias, la última', () => {
  assert.equal(folderArgument(['uno', 'dos'], 'linux'), 'dos');
});

test('la raíz de un disco llega como C:" y vuelve a ser C:\\', () => {
  assert.equal(folderArgument(['C:"'], 'win32'), 'C:\\');
  assert.equal(folderArgument(['D:\\datos"'], 'win32'), 'D:\\datos\\');
});

test('fuera de Windows la comilla es parte del nombre', () => {
  assert.equal(folderArgument(['/tmp/raro"'], 'linux'), '/tmp/raro"');
});

test('una URL file:// pasa tal cual', () => {
  assert.equal(folderArgument(['file:///home/ana/mi%20proyecto'], 'linux'), 'file:///home/ana/mi%20proyecto');
});
