import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markKind } from './prompt-marks.ts';
import { createVirtualTerminal } from './testing.ts';

const A = '\x1b]133;A\x07';
const B = '\x1b]133;B\x07';
const C = '\x1b]133;C\x07';
const D = '\x1b]133;D;0\x07';

test('la letra de la marca, con o sin parámetros', () => {
  assert.equal(markKind('A'), 'A');
  assert.equal(markKind('B'), 'B');
  assert.equal(markKind('D;1'), 'D');
  assert.equal(markKind('A;k=s;aid=3'), 'A');
  assert.equal(markKind('P;k=i'), null);
  assert.equal(markKind(''), null);
});

test('sin marcas no hay comienzo marcado', async () => {
  const vt = createVirtualTerminal(30, 4);
  await vt.write('PS C:\\> ');
  assert.equal(vt.snapshot().inputStart, null);
  assert.equal(vt.marks.seen, false);
  vt.dispose();
});

test('la B marca dónde empieza la entrada', async () => {
  const vt = createVirtualTerminal(30, 4);
  await vt.write(`${A}PS C:\\> ${B}echo hola`);
  assert.deepEqual(vt.snapshot().inputStart, { row: 0, col: 8 });
  assert.equal(vt.marks.seen, true);
  vt.dispose();
});

test('A, C y D la invalidan; la próxima B vale de nuevo', async () => {
  const vt = createVirtualTerminal(30, 6);
  await vt.write(`${A}$ ${B}ls`);
  assert.deepEqual(vt.snapshot().inputStart, { row: 0, col: 2 });
  await vt.write(`\r\n${C}a b c\r\n`);
  assert.equal(vt.snapshot().inputStart, null);
  await vt.write(D);
  assert.equal(vt.snapshot().inputStart, null);
  await vt.write(A);
  assert.equal(vt.snapshot().inputStart, null);
  await vt.write(`$ ${B}`);
  assert.deepEqual(vt.snapshot().inputStart, { row: 2, col: 2 });
  vt.dispose();
});

test('un salto de línea mandado por la app la invalida (la shell no manda C)', async () => {
  const vt = createVirtualTerminal(30, 4);
  await vt.write(`${A}PS> ${B}`);
  vt.marks.noteSent('Read-Host');
  assert.deepEqual(vt.snapshot().inputStart, { row: 0, col: 4 });
  vt.marks.noteSent('\r');
  await vt.write('Read-Host\r\n');
  assert.equal(vt.snapshot().inputStart, null);
  vt.dispose();
});

test('el prompt largo que se corta: la marca queda en la fila del corte', async () => {
  const vt = createVirtualTerminal(10, 4);
  await vt.write(`${A}C:\\una\\carpeta> ${B}dir`);
  // «C:\una\carpeta> » ocupa 16 celdas: fila 1, columna 6.
  assert.deepEqual(vt.snapshot().inputStart, { row: 1, col: 6 });
  vt.dispose();
});

test('sigue a la línea cuando la pantalla se desplaza', async () => {
  const vt = createVirtualTerminal(20, 3);
  await vt.write(`${A}$ ${B}`);
  assert.deepEqual(vt.snapshot().inputStart, { row: 0, col: 2 });
  vt.marks.noteSent('x');
  await vt.write('x');
  // Una salida por su cuenta (un trabajo en segundo plano) no la invalida.
  assert.deepEqual(vt.snapshot().inputStart, { row: 0, col: 2 });
  vt.dispose();
});

test('cambio de ancho: vale si la línea se redibujó con el mismo prompt', async () => {
  const vt = createVirtualTerminal(40, 6);
  const input = 'abcdefghij'.repeat(3);
  await vt.write(`uno\r\ndos\r\n${A}PS C:\\Users\\alguien> ${B}${input}`);
  assert.deepEqual(vt.snapshot().inputStart, { row: 2, col: 21 });
  vt.resize(15, 6);
  // xterm.js no reacomoda la línea del cursor: así cortada no se puede confiar.
  assert.equal(vt.snapshot().inputStart, null);
  // ConPTY (o la shell) la redibuja con el ancho nuevo, sin mandar marcas.
  await vt.write(`\x1b[3;1H\x1b[0JPS C:\\Users\\alguien> ${input}`);
  // 21 celdas en 15 columnas: segunda fila de la línea lógica, columna 6.
  assert.deepEqual(vt.snapshot().inputStart, { row: 3, col: 6 });
  vt.dispose();
});

test('otro texto donde estaba el prompt: no hay marca', async () => {
  const vt = createVirtualTerminal(20, 3);
  await vt.write(`${A}$ ${B}`);
  await vt.write('\x1b[H\x1b[2Jhola');
  assert.equal(vt.snapshot().inputStart, null);
  vt.dispose();
});

test('el prompt que llena la fila: la entrada empieza en la siguiente', async () => {
  const vt = createVirtualTerminal(10, 4);
  await vt.write(`${A}0123456789${B}`);
  assert.deepEqual(vt.snapshot().inputStart, { row: 1, col: 0 });
  await vt.write('ls');
  assert.deepEqual(vt.snapshot().inputStart, { row: 1, col: 0 });
  vt.dispose();
});

test('fuera del viewport o en la pantalla alternativa no hay marca', async () => {
  const vt = createVirtualTerminal(20, 3);
  await vt.write(`${A}$ ${B}`);
  await vt.write('\x1b[?1049h');
  assert.equal(vt.snapshot().inputStart, null);
  await vt.write('\x1b[?1049l');
  assert.deepEqual(vt.snapshot().inputStart, { row: 0, col: 2 });
  await vt.write('\r\n1\r\n2\r\n3\r\n4');
  assert.equal(vt.snapshot().inputStart, null);
  vt.dispose();
});

test('borrar la pantalla y el scrollback descarta la marca', async () => {
  const vt = createVirtualTerminal(20, 3, 10);
  await vt.write(`${A}$ ${B}`);
  await vt.write('\x1bc');
  assert.equal(vt.snapshot().inputStart, null);
  vt.dispose();
});

test('reset olvida la marca y que hubo marcas', async () => {
  const vt = createVirtualTerminal(20, 3);
  await vt.write(`${A}$ ${B}`);
  vt.marks.reset();
  assert.equal(vt.snapshot().inputStart, null);
  assert.equal(vt.marks.seen, false);
  vt.dispose();
});
