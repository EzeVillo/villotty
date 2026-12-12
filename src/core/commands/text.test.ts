import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVirtualTerminal } from '../testing.ts';
import { formatDuration, rowsText } from './text.ts';

test('duración: décimas hasta 10 s, después segundos, minutos y horas', () => {
  assert.equal(formatDuration(0, 'es'), '0,0 s');
  assert.equal(formatDuration(420, 'es'), '0,4 s');
  assert.equal(formatDuration(420, 'en'), '0.4 s');
  assert.equal(formatDuration(9_940, 'es'), '9,9 s');
  assert.equal(formatDuration(12_400, 'es'), '12 s');
  assert.equal(formatDuration(125_000, 'en'), '2 min 5 s');
  assert.equal(formatDuration(3_780_000, 'es'), '1 h 3 min');
  assert.equal(formatDuration(-5, 'es'), '0,0 s');
});

test('los caracteres anchos ocupan dos celdas pero se copian una vez', async () => {
  const vt = createVirtualTerminal(12, 2);
  await vt.write('a日本b');
  assert.equal(rowsText(vt.bufferRows(0, 1)), 'a日本b');
  vt.dispose();
});

test('texto: desde una columna, hasta otra, con las líneas largas unidas y sin espacios del final', async () => {
  const vt = createVirtualTerminal(10, 5);
  await vt.write('$ git log --oneline\r\nsalida   \r\n\r\n');
  assert.equal(rowsText(vt.bufferRows(0, 2), 2), 'git log --oneline');
  assert.equal(rowsText(vt.bufferRows(0, 3), 2, 3), 'git log --oneline\nsal');
  assert.equal(rowsText(vt.bufferRows(2, 5)), 'salida');
  vt.dispose();
});
