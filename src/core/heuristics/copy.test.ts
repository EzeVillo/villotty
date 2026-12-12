import { test } from 'node:test';
import assert from 'node:assert/strict';
import { screenFromAnsi } from '../testing.ts';
import { copyClean, copyLiteral } from './copy.ts';
import { paint } from './test-util.ts';
import { textWidth } from './cells.ts';

test('la copia literal une el soft wrap y respeta un corte manual', async () => {
  const wrapped = await screenFromAnsi(10, 4, '$ echo hola mundo largo');
  assert.equal(
    copyLiteral(wrapped.lines, { start: { row: 0, col: 0 }, end: { row: 2, col: 3 } }),
    '$ echo hola mundo largo',
  );

  const hard = await screenFromAnsi(20, 3, '\u001b[1;1HHola, esto es una\u001b[2;1Hrespuesta larga');
  assert.equal(
    copyLiteral(hard.lines, { start: { row: 0, col: 0 }, end: { row: 1, col: 15 } }),
    'Hola, esto es una\nrespuesta larga',
  );
});

test('la copia literal es exclusiva en el final y quita espacios finales', async () => {
  const screen = await screenFromAnsi(20, 1, 'hello world   ');
  assert.equal(copyLiteral(screen.lines, { start: { row: 0, col: 0 }, end: { row: 0, col: 5 } }), 'hello');
  assert.equal(copyLiteral(screen.lines, { start: { row: 0, col: 0 }, end: { row: 0, col: 14 } }), 'hello world');
  assert.equal(copyLiteral(screen.lines, { start: { row: 0, col: 3 }, end: { row: 0, col: 3 } }), '');
});

test('la copia literal no duplica un carácter ancho', async () => {
  const screen = await screenFromAnsi(6, 1, '中a');
  assert.equal(copyLiteral(screen.lines, { start: { row: 0, col: 0 }, end: { row: 0, col: 2 } }), '中');
  assert.equal(copyLiteral(screen.lines, { start: { row: 0, col: 0 }, end: { row: 0, col: 3 } }), '中a');
});

test('la copia limpia quita el marco y une el párrafo cortado por la caja', async () => {
  const interior = 20;
  const top = `╭${'─'.repeat(interior)}╮`;
  const line = `│${'Este texto se corta'.padEnd(interior, ' ')}│`;
  const next = `│${'aquí mismo.'.padEnd(interior, ' ')}│`;
  const bottom = `╰${'─'.repeat(interior)}╯`;
  const screen = await paint(40, 6, [top, line, next, bottom]);
  assert.equal('Este texto se corta'.length, 19);
  assert.equal(
    copyClean(screen.lines, { start: { row: 0, col: 0 }, end: { row: 3, col: interior + 2 } }, 40),
    'Este texto se corta aquí mismo.',
  );
});

test('la copia limpia no une ítems, títulos ni un bloque de código', async () => {
  const cols = 24;
  const full = 'abcdefghijklmnopqrstuvwx';
  assert.equal(full.length, cols);
  const screen = await paint(cols, 12, [
    full,
    '- segundo ítem',
    '# Título',
    'texto suelto',
    '```',
    full,
    'zzzz',
    '```',
    'sigue',
  ]);
  const copied = copyClean(screen.lines, { start: { row: 0, col: 0 }, end: { row: 8, col: 5 } }, cols);
  assert.equal(
    copied,
    [full, '- segundo ítem', '# Título', 'texto suelto', '```', full, 'zzzz', '```', 'sigue'].join('\n'),
  );
});

test('la copia limpia deja separadas dos líneas si la palabra siguiente entraba', async () => {
  const screen = await paint(30, 3, ['Hola', 'mundo']);
  assert.equal(
    copyClean(screen.lines, { start: { row: 0, col: 0 }, end: { row: 1, col: 5 } }, 30),
    'Hola\nmundo',
  );
});

test('la copia limpia saca la sangría común y una regla horizontal interna', async () => {
  const screen = await paint(12, 5, ['╭────╮', '│  A │', '├────┤', '│  B │', '╰────╯']);
  assert.equal(
    copyClean(screen.lines, { start: { row: 0, col: 0 }, end: { row: 4, col: 6 } }, 12),
    'A\n\nB',
  );
});

test('un soft wrap ya unido no se pega al párrafo siguiente', async () => {
  const screen = await screenFromAnsi(10, 4, '0123456789abcdefghij\r\notro');
  const copied = copyClean(screen.lines, { start: { row: 0, col: 0 }, end: { row: 2, col: 4 } }, 10);
  assert.equal(copied, '0123456789abcdefghij\notro');
});

test('la copia limpia no une filas de un menú ni de una tabla alineada', async () => {
  const cols = 40;
  const screen = await paint(cols, 3, [
    'Get-Certificate          Get-Clustered',
    'Get-CertificateAutoEnrollmentPolicy',
    'clave        : un valor bastante largo x',
  ]);
  assert.equal(textWidth('Get-Certificate          Get-Clustered'), 38);
  const copied = copyClean(screen.lines, { start: { row: 0, col: 0 }, end: { row: 2, col: cols } }, cols);
  assert.equal(
    copied,
    ['Get-Certificate          Get-Clustered', 'Get-CertificateAutoEnrollmentPolicy', 'clave        : un valor bastante largo x'].join('\n'),
  );
});

test('la copia limpia no une una fila recortada con «…»', async () => {
  const cols = 30;
  const cut = 'Revisa la configuración y arr…';
  assert.equal(cut.length, cols);
  const screen = await paint(cols, 2, [cut, '/schedule crea tareas']);
  const copied = copyClean(screen.lines, { start: { row: 0, col: 0 }, end: { row: 1, col: cols } }, cols);
  assert.equal(copied, `${cut}\n/schedule crea tareas`);
});

test('una regla horizontal de todo el ancho no achica el ancho del párrafo', async () => {
  // Como un diálogo de Claude Code: regla arriba, texto con un espacio de margen a cada lado.
  const cols = 30;
  const screen = await paint(cols, 4, [
    '─'.repeat(cols),
    ' Este párrafo lo cortó el',
    ' programa justo en el borde de',
    ' su ancho.',
  ]);
  assert.equal(' programa justo en el borde de'.length, cols);
  const copied = copyClean(screen.lines, { start: { row: 0, col: 0 }, end: { row: 3, col: cols } }, cols);
  assert.equal(copied, 'Este párrafo lo cortó el programa justo en el borde de su ancho.');
});

test('una regla seguida por texto en soft wrap no borra el texto y el relleno queda como un espacio', async () => {
  // La regla llena la fila y lo que sigue cae en la fila siguiente como soft wrap.
  // El programa rellena con espacios hasta el borde y sigue abajo.
  const cols = 20;
  const first = '❯ una entrada larga';
  const screen = await screenFromAnsi(cols, 4, `${'─'.repeat(cols)}${first.padEnd(cols, ' ')}  que sigue`);
  assert.equal(screen.lines[1]?.wrapped, true);
  assert.equal(screen.lines[2]?.wrapped, true);
  const copied = copyClean(screen.lines, { start: { row: 0, col: 0 }, end: { row: 2, col: cols } }, cols);
  assert.equal(copied, '❯ una entrada larga que sigue');
});

test('la copia limpia no une filas que la shell marcó como prompt o salida', async () => {
  const cols = 30;
  const command = 'PS C:\\proyecto> echo resultado';
  assert.equal(command.length, cols);
  const screen = await paint(cols, 3, [command, 'resultado', 'PS C:\\proyecto>']);
  const range = { start: { row: 0, col: 0 }, end: { row: 2, col: cols } };
  assert.equal(copyClean(screen.lines, range, cols), `${command} resultado\nPS C:\\proyecto>`, 'sin marcas se une');
  assert.equal(copyClean(screen.lines, range, cols, new Set([1, 2])), `${command}\nresultado\nPS C:\\proyecto>`);
});
