import { test } from 'node:test';
import assert from 'node:assert/strict';
import { screenFromAnsi } from '../testing.ts';
import { findInputAnchor, readInputLine } from './reread.ts';
import { paint } from './test-util.ts';

test('encuentra el texto del cursor y no el repetido en la salida', async () => {
  const screen = await paint(40, 4, ['$ echo hello world', '$ hello world'], { row: 1, col: 13 });
  const anchor = findInputAnchor(screen, 'hello world', { row: 0, col: 0 });
  assert.deepEqual(anchor, { row: 1, col: 2 });
  assert.equal(readInputLine(screen, anchor!), 'hello world');
});

test('sin texto conocido el ancla es el cursor, y un texto ausente da null', async () => {
  const screen = await paint(20, 2, ['$ '], { row: 0, col: 2 });
  assert.deepEqual(findInputAnchor(screen, '', null), { row: 0, col: 2 });
  assert.equal(findInputAnchor(screen, 'no-esta', { row: 0, col: 2 }), null);
});

test('con el texto conocido vacío el hint en pantalla gana sobre el cursor', async () => {
  // Historial: el cursor ya está al final del comando recuperado. El hint es
  // donde empezaba el texto del usuario (después del prompt).
  const screen = await paint(40, 1, ['$ echo hello'], { row: 0, col: 12 });
  const hint = { row: 0, col: 2 };
  assert.deepEqual(findInputAnchor(screen, '', hint), hint);
  assert.equal(readInputLine(screen, hint), 'echo hello');
});

test('con el cursor escondido el hint en pantalla también gana', async () => {
  const screen = await paint(
    40,
    1,
    ['> echo hello\u001b[7m \u001b[0m'],
    undefined,
    '\u001b[?25l',
  );
  assert.equal(screen.cursor.visible, false);
  const hint = { row: 0, col: 2 };
  assert.deepEqual(findInputAnchor(screen, '', hint), hint);
  assert.equal(readInputLine(screen, hint), 'echo hello');
});

test('un hint fuera de la pantalla no tapa al cursor', async () => {
  const screen = await paint(20, 1, ['$ '], { row: 0, col: 2 });
  assert.deepEqual(findInputAnchor(screen, '', { row: 9, col: 0 }), { row: 0, col: 2 });
});

test('el relleno atenuado de una entrada vacía se lee como vacío', async () => {
  const screen = await paint(40, 2, [`> \u001b[2mescribí un mensaje\u001b[0m`], { row: 0, col: 2 });
  const anchor = findInputAnchor(screen, '', null);
  assert.deepEqual(anchor, { row: 0, col: 2 });
  assert.equal(readInputLine(screen, anchor!), '');
});

test('la relectura no incluye el texto fantasma que sigue al cursor', async () => {
  const screen = await paint(40, 1, ['Get-Ch\u001b[2mildItem\u001b[0m'], { row: 0, col: 6 });
  assert.equal(readInputLine(screen, { row: 0, col: 0 }), 'Get-Ch');
});

test('con el cursor escondido usa el bloque inverso que dibuja la TUI', async () => {
  const screen = await paint(
    40,
    3,
    ['log hello from output', '> hello\u001b[7m \u001b[0m'],
    undefined,
    '\u001b[?25l\u001b[1;1H',
  );
  assert.equal(screen.cursor.visible, false);
  const anchor = findInputAnchor(screen, 'hello', { row: 0, col: 0 });
  assert.deepEqual(anchor, { row: 1, col: 2 });
  assert.equal(readInputLine(screen, anchor!), 'hello');
});

test('une el soft wrap de la línea de entrada', async () => {
  const screen = await screenFromAnsi(10, 3, 'hello mundo');
  const anchor = findInputAnchor(screen, 'hello mundo', null);
  assert.deepEqual(anchor, { row: 0, col: 0 });
  assert.equal(readInputLine(screen, anchor!), 'hello mundo');
});

test('encuentra el texto aunque la TUI lo corte entre palabras y sangre la fila siguiente', async () => {
  const text = 'este texto es largo a proposito cuando no entra';
  const screen = await paint(60, 4, [
    '❯ este texto es largo a proposito cuando',
    '  no entra',
  ], { row: 1, col: 10 });
  const anchor = findInputAnchor(screen, text, null);
  assert.deepEqual(anchor, { row: 0, col: 2 });
  assert.equal(readInputLine(screen, anchor!), text);
});

test('la relectura de un corte con sangría se detiene en una regla, una fila vacía o un borde', async () => {
  const text = 'este texto es largo a proposito cuando no entra';
  const rule = '─'.repeat(40);
  const screen = await paint(60, 6, [
    '❯ este texto es largo a proposito cuando',
    '  no entra',
    rule,
    '  no incluir',
  ], { row: 1, col: 10 });
  assert.equal(readInputLine(screen, { row: 0, col: 2 }), text);

  const blank = await paint(60, 5, [
    '❯ este texto es largo a proposito cuando',
    '  no entra',
    '',
    '  tampoco',
  ], { row: 1, col: 10 });
  assert.equal(readInputLine(blank, { row: 0, col: 2 }), text);
});

test('lo que una shell dibuja desde la columna 0 no es continuación de la entrada', async () => {
  const listed = await paint(40, 3, ['$ ls al', 'alpine.txt  alpha.txt'], { row: 0, col: 7 });
  const anchor = findInputAnchor(listed, 'ls al', null);
  assert.deepEqual(anchor, { row: 0, col: 2 });
  assert.equal(readInputLine(listed, anchor!), 'ls al');

  const bare = await paint(40, 3, ['hello mundo', 'salida de la shell'], { row: 0, col: 11 });
  assert.equal(readInputLine(bare, { row: 0, col: 0 }), 'hello mundo');
});

test('une el corte que la TUI hace dentro de una caja', async () => {
  const interior = 18;
  const content = 'texto largo que se';
  assert.equal(content.length, interior);
  const screen = await paint(30, 5, [
    `╭${'─'.repeat(interior)}╮`,
    `│${content}│`,
    `│sigue acá${' '.repeat(interior - 'sigue acá'.length)}│`,
    `╰${'─'.repeat(interior)}╯`,
  ], { row: 2, col: 10 });
  const anchor = findInputAnchor(screen, 'texto largo que se sigue acá', null);
  assert.deepEqual(anchor, { row: 1, col: 1 });
  assert.equal(readInputLine(screen, { row: 1, col: 1 }), 'texto largo que se sigue acá');
});

test('conserva el espacio final que queda antes del cursor (completado que agrega espacio)', async () => {
  const screen = await screenFromAnsi(30, 3, '❯ /model ');
  assert.deepEqual(screen.cursor, { row: 0, col: 9, visible: true });
  assert.equal(readInputLine(screen, { row: 0, col: 2 }), '/model ');
});

test('los espacios después del cursor son relleno, no texto', async () => {
  const screen = await screenFromAnsi(30, 3, '❯ /model   \x1b[3D');
  assert.equal(screen.cursor.col, 8);
  assert.equal(readInputLine(screen, { row: 0, col: 2 }), '/model');
});

test('espacio escrito seguido de texto fantasma: queda el espacio, no el fantasma', async () => {
  const screen = await screenFromAnsi(30, 3, '❯ /model \x1b[2mopus\x1b[22m\x1b[4D');
  assert.equal(screen.cursor.col, 9);
  assert.equal(readInputLine(screen, { row: 0, col: 2 }), '/model ');
});
