import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rowText, screenText } from './screen.ts';
import { createVirtualTerminal, screenFromAnsi } from './testing.ts';

test('texto, cursor y soft wrap', async () => {
  const screen = await screenFromAnsi(10, 4, '$ echo hola mundo largo');
  assert.deepEqual(screenText(screen), ['$ echo hol', 'a mundo la', 'rgo', '']);
  assert.equal(screen.lines[0]!.wrapped, false);
  assert.equal(screen.lines[1]!.wrapped, true);
  assert.equal(screen.lines[2]!.wrapped, true);
  assert.deepEqual(screen.cursor, { row: 2, col: 3, visible: true });
});

test('corte manual de una TUI no es soft wrap', async () => {
  const screen = await screenFromAnsi(20, 3, '\x1b[1;1HHola, esto es una\x1b[2;1Hrespuesta larga');
  assert.deepEqual(screenText(screen), ['Hola, esto es una', 'respuesta larga', '']);
  assert.equal(screen.lines[1]!.wrapped, false);
});

test('atributos: inverso y colores', async () => {
  const screen = await screenFromAnsi(10, 2, 'a\x1b[7mb\x1b[0m\x1b[31mc\x1b[38;2;1;2;3md');
  const [a, b, c, d] = screen.lines[0]!.cells;
  assert.equal(a!.inverse, false);
  assert.equal(b!.inverse, true);
  assert.deepEqual(c!.fg, { kind: 'palette', index: 1 });
  assert.deepEqual(d!.fg, { kind: 'rgb', value: 0x010203 });
});

test('modos: pantalla alternativa, pegado entre corchetes y cursor escondido', async () => {
  const vt = createVirtualTerminal(10, 3);
  await vt.write('\x1b[?1049h\x1b[?2004h\x1b[?25l');
  let screen = vt.snapshot();
  assert.equal(screen.altScreen, true);
  assert.equal(screen.bracketedPaste, true);
  assert.equal(screen.cursor.visible, false);
  await vt.write('\x1b[?25h\x1b[?1049l');
  screen = vt.snapshot();
  assert.equal(screen.altScreen, false);
  assert.equal(screen.cursor.visible, true);
  vt.dispose();
});

test('un rango del buffer incluye el scrollback que el viewport ya no muestra', async () => {
  const vt = createVirtualTerminal(8, 3, 50);
  await vt.write('uno\r\ndos\r\ntres\r\ncuatro\r\n');
  const visible = screenText(vt.snapshot());
  assert.equal(visible.includes('uno'), false);
  const stored = vt.bufferRows(0, vt.bufferLength).map((row) => rowText(row).replace(/\s+$/u, ''));
  assert.equal(stored.includes('uno'), true);
  assert.equal(stored.includes('dos'), true);
  assert.deepEqual(stored.slice(-visible.length), visible);
  vt.dispose();
});

test('caracteres anchos ocupan dos celdas', async () => {
  const screen = await screenFromAnsi(6, 1, '中a');
  const cells = screen.lines[0]!.cells;
  assert.equal(cells[0]!.width, 2);
  assert.equal(cells[1]!.width, 0);
  assert.equal(screenText(screen)[0], '中a');
});
