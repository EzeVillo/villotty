import { test } from 'node:test';
import assert from 'node:assert/strict';
import { screenFromAnsi } from '../testing.ts';
import { detectGhostText, detectSuggestions, keysToSelect } from './suggestions.ts';
import type { SuggestionList } from './suggestions.ts';
import { paint, paintPair } from './test-util.ts';

const dim = (text: string) => `\u001b[2m${text}\u001b[0m`;

test('detecta una lista vertical con un marcador y separa la descripción atenuada', async () => {
  const before = ['user> np', '', '', ''];
  const after = [
    'user> np',
    `${'❯ npm'.padEnd(14, ' ')}${dim('gestor')}`,
    `${'  npx'.padEnd(14, ' ')}${dim('ejecuta')}`,
    `${'  nproc'.padEnd(14, ' ')}${dim('núcleos')}`,
  ];
  const { prev, curr } = await paintPair(40, 4, before, after, { row: 0, col: 8 });
  const list = detectSuggestions(prev, curr, { row: 0, col: 6 });
  assert.deepEqual(texts(list), ['npm', 'npx', 'nproc']);
  assert.deepEqual(details(list), ['gestor', 'ejecuta', 'núcleos']);
  assert.equal(list?.selected, 0);
  assert.equal(list?.layout, 'vertical');
  assert.equal(list?.columns, 1);
  assert.equal(list?.top, 1);
  assert.equal(list?.bottom, 3);
});

test('la elegida en negrita con un marcador no se toma por el título de un grupo', async () => {
  const bold = (text: string) => `\u001b[1m${text}\u001b[0m`;
  const before = ['user> np', '', '', ''];
  const after = ['user> np', bold('❯ npm'), '  npx', '  nproc'];
  const { prev, curr } = await paintPair(40, 4, before, after, { row: 0, col: 8 });
  const list = detectSuggestions(prev, curr, { row: 0, col: 6 });
  assert.deepEqual(texts(list), ['npm', 'npx', 'nproc']);
  assert.equal(list?.selected, 0);
});

test('separa la descripción alineada aunque no cambie el color', async () => {
  const before = ['user> np', '', '', ''];
  const after = [
    'user> np',
    `${'❯ npm'.padEnd(14, ' ')}gestor`,
    `${'  npx'.padEnd(14, ' ')}ejecuta`,
    `${'  nproc'.padEnd(14, ' ')}núcleos`,
  ];
  const { prev, curr } = await paintPair(40, 4, before, after, { row: 0, col: 8 });
  const list = detectSuggestions(prev, curr, { row: 0, col: 6 });
  // '❯ npm' son 5 columnas; al llegar a 14 quedan 9 espacios y la descripción cae en la misma columna.
  assert.deepEqual(texts(list), ['npm', 'npx', 'nproc']);
  assert.deepEqual(details(list), ['gestor', 'ejecuta', 'núcleos']);
});

test('dos espacios no alcanzan para separar una descripción', async () => {
  const before = ['user> np', '', '', ''];
  const after = [
    'user> np',
    `${'❯ npm'.padEnd(7, ' ')}gestor`,
    `${'  npx'.padEnd(7, ' ')}ejecuta`,
    `${'  nproc'.padEnd(7, ' ')}núcleos`,
  ];
  const { prev, curr } = await paintPair(40, 4, before, after, { row: 0, col: 8 });
  const list = detectSuggestions(prev, curr, { row: 0, col: 6 });
  assert.equal(list?.items[0]?.text, 'npm  gestor');
  assert.equal(list?.items[0]?.detail, undefined);
});

test('un hueco que no se repite en la misma columna no es una descripción', async () => {
  const before = ['user> np', '', '', ''];
  const after = ['user> np', '❯ npm   gestor de paquetes', '  npx ejecuta', '  nproc'];
  const { prev, curr } = await paintPair(40, 4, before, after, { row: 0, col: 8 });
  const list = detectSuggestions(prev, curr, { row: 0, col: 6 });
  assert.equal(list?.items[0]?.text, 'npm   gestor de paquetes');
  assert.equal(list?.items[0]?.detail, undefined);
});

test('una fila que sólo continúa la descripción no es otra opción', async () => {
  const line = (marker: string, name: string, detail: string) => `${marker} ${name}`.padEnd(28, ' ') + detail;
  const before = ['> /', '', '', '', ''];
  const after = [
    '> /',
    line('❯', '/doctor', 'Health-check unused'),
    `${' '.repeat(28)}extensions and hooks`,
    line(' ', '/theme', 'Change the theme'),
    '',
  ];
  const { prev, curr } = await paintPair(60, 5, before, after, { row: 0, col: 3 });
  const list = detectSuggestions(prev, curr, { row: 0, col: 2 });
  assert.deepEqual(texts(list), ['/doctor', '/theme']);
  assert.deepEqual(details(list), ['Health-check unused extensions and hooks', 'Change the theme']);
  assert.equal(list?.selected, 0);
  assert.equal(keysToSelect(list!, 1, curr), '\u001b[B');
  assert.equal(keysToSelect(list!, list!.items.length - 1, curr), '\u001b[B');
});

test('la continuación se une a la descripción aunque las demás opciones no tengan', async () => {
  const line = (marker: string, name: string, detail: string) => `${marker} ${name}`.padEnd(28, ' ') + detail;
  const before = ['> /', '', '', ''];
  const after = [
    '> /',
    line('❯', '/doctor', 'Health-check unused'),
    `${' '.repeat(28)}extensions and hooks`,
    '  /theme',
  ];
  const { prev, curr } = await paintPair(60, 4, before, after, { row: 0, col: 3 });
  const list = detectSuggestions(prev, curr, { row: 0, col: 2 });
  assert.deepEqual(texts(list), ['/doctor', '/theme']);
  assert.equal(list?.items[0]?.detail, 'Health-check unused extensions and hooks');
  assert.equal(list?.items[1]?.detail, undefined);
  assert.equal(keysToSelect(list!, 1, curr), '\u001b[B');
});

test('detecta la lista de predicción marcada con >', async () => {
  const before = ['PS> Get-Ch', '', '', ''];
  const after = ['PS> Get-Ch', '> Get-ChildItem', '  Get-Command', '  Get-Content'];
  const { prev, curr } = await paintPair(40, 4, before, after, { row: 0, col: 11 });
  const list = detectSuggestions(prev, curr, { row: 0, col: 4 });
  assert.deepEqual(texts(list), ['Get-ChildItem', 'Get-Command', 'Get-Content']);
  assert.equal(list?.selected, 0);
});

test('una fila resaltada por fondo es la selección', async () => {
  const before = ['$ git st', '', '', ''];
  const after = ['$ git st', '\u001b[7mstatus\u001b[0m', 'stash', 'switch'];
  const { prev, curr } = await paintPair(20, 4, before, after, { row: 0, col: 8 });
  const list = detectSuggestions(prev, curr, null);
  assert.deepEqual(texts(list), ['status', 'stash', 'switch']);
  assert.equal(list?.selected, 0);
});

test('una grilla con la última fila incompleta sigue siendo un menú', async () => {
  const cell = (text: string, on: boolean) => (on ? `\u001b[30;47m${text.padEnd(22, ' ')}\u001b[0m` : text.padEnd(22, ' '));
  const row = (a: string, b: string, c: string | null, onA = false) =>
    cell(a, onA) + cell(b, false) + (c === null ? '' : c);
  const before = ['PS> Get-C', '', '', ''];
  const after = [
    'PS> Get-C',
    row('Get-Certificate', 'Get-CimInstance', 'Get-ComputerRestorePoint', true),
    row('Get-ChildItem', 'Get-Content', 'Get-Counter'),
    row('Get-CimClass', 'Get-ComputerInfo', null),
  ];
  const { prev, curr } = await paintPair(80, 4, before, after, { row: 0, col: 10 });
  const list = detectSuggestions(prev, curr, { row: 0, col: 4 });
  assert.equal(list?.layout, 'grid');
  assert.equal(list?.columns, 3);
  assert.equal(list?.selected, 0);
  assert.deepEqual(texts(list), [
    'Get-Certificate', 'Get-CimInstance', 'Get-ComputerRestorePoint',
    'Get-ChildItem', 'Get-Content', 'Get-Counter',
    'Get-CimClass', 'Get-ComputerInfo',
  ]);
});

test('una grilla con una sola celda resaltada', async () => {
  const rowA = `${'Get-ChildItem'.padEnd(16, ' ')}${'Get-Command'.padEnd(16, ' ')}Get-Content`;
  const rowB = `${'Get-Culture'.padEnd(16, ' ')}${inv('Get-Clipboard')}${' '.repeat(3)}Get-Counter`;
  const { prev, curr } = await paintPair(60, 4, ['PS> Get-C', '', ''], ['PS> Get-C', rowA, rowB], { row: 0, col: 10 });
  const list = detectSuggestions(prev, curr, { row: 0, col: 4 });
  assert.equal(list?.layout, 'grid');
  assert.equal(list?.columns, 3);
  assert.deepEqual(texts(list), [
    'Get-ChildItem', 'Get-Command', 'Get-Content',
    'Get-Culture', 'Get-Clipboard', 'Get-Counter',
  ]);
  assert.equal(list?.selected, 4);
});

test('un menú dentro de una caja no incluye los bordes', async () => {
  const before = ['', '', '', '', 'user> '];
  const after = ['┌─────────────┐', '│ ❯ alpha     │', '│   beta      │', '└─────────────┘', 'user> '];
  const { prev, curr } = await paintPair(20, 5, before, after, { row: 4, col: 6 });
  const list = detectSuggestions(prev, curr, { row: 4, col: 6 });
  assert.deepEqual(texts(list), ['alpha', 'beta']);
  assert.equal(list?.top, 0);
  assert.equal(list?.bottom, 3);
});

test('no detecta listas sin resaltado, un y/n, una tabla ni dos señales distintas', async () => {
  const files = await paintPair(40, 4, ['$ ls ', '', ''], ['$ ls ', 'alpha.txt  alpine.txt', 'beta.txt'], { row: 0, col: 5 });
  assert.equal(detectSuggestions(files.prev, files.curr, { row: 0, col: 5 }), null);

  const answer = await paintPair(30, 2, ['$ '], ['¿Seguir? [y/n] '], { row: 0, col: 15 });
  assert.equal(detectSuggestions(answer.prev, answer.curr, null), null);

  const table = await paintPair(40, 4, ['$ htop', '', '', ''], [
    '$ htop',
    '\u001b[7m 1234  me    1.2  htop\u001b[0m',
    ' 5678  me    0.1  bash',
    ' 9999  me    0.0  node',
  ], { row: 0, col: 6 });
  assert.equal(detectSuggestions(table.prev, table.curr, { row: 0, col: 2 }), null);

  const clash = await paintPair(20, 4, ['$ ', '', '', ''], ['$ ', '❯ alpha', '\u001b[7m  beta\u001b[0m', '  gamma'], { row: 0, col: 2 });
  assert.equal(detectSuggestions(clash.prev, clash.curr, null), null);

  const trace = await paintPair(40, 4, ['$ ', '', '', ''], ['$ ', '> Error: boom', '  at file.ts:1:1', '  at file.ts:2:1'], { row: 0, col: 2 });
  assert.equal(detectSuggestions(trace.prev, trace.curr, null), null);
});

test('sin foto anterior o sin cambios no hay menú', async () => {
  const { curr } = await paintPair(20, 3, ['$ ', '> uno', '  dos'], ['$ ', '> uno', '  dos'], { row: 0, col: 2 });
  assert.equal(detectSuggestions(null, curr, { row: 0, col: 2 }), null);
  const same = await paintPair(20, 3, ['$ ', '> uno', '  dos'], ['$ ', '> uno', '  dos'], { row: 0, col: 2 });
  assert.equal(detectSuggestions(same.prev, same.curr, { row: 0, col: 2 }), null);
});

test('el texto fantasma es el tramo atenuado pegado al cursor', async () => {
  const dimmed = await paint(30, 1, ['Get-Ch\u001b[2mildItem\u001b[0m'], { row: 0, col: 6 });
  assert.equal(detectGhostText(dimmed), 'ildItem');

  const gray = await paint(30, 1, ['Get-Ch\u001b[90mildItem\u001b[0m'], { row: 0, col: 6 });
  assert.equal(detectGhostText(gray), 'ildItem');

  const rgb = await paint(30, 1, ['Get-Ch\u001b[38;2;128;128;128mildItem\u001b[0m'], { row: 0, col: 6 });
  assert.equal(detectGhostText(rgb), 'ildItem');

  const placeholder = await paint(40, 1, ['> \u001b[2mescribí acá\u001b[0m'], { row: 0, col: 2 });
  assert.equal(detectGhostText(placeholder), null);

  const nbsp = await paint(50, 1, ['❯\u00a0\u001b[2mTry "fix typecheck errors"\u001b[0m'], { row: 0, col: 2 });
  assert.equal(detectGhostText(nbsp), null);
  assert.equal(detectGhostText(nbsp, { row: 0, col: 2 }), null);

  const prompt = await paint(50, 1, ['C:\\repo> \u001b[2mGet-ChildItem\u001b[0m'], { row: 0, col: 9 });
  assert.equal(detectGhostText(prompt, { row: 0, col: 9 }), null);

  const typed = await paint(30, 1, ['> Get-Ch\u001b[2mildItem\u001b[0m'], { row: 0, col: 8 });
  assert.equal(detectGhostText(typed, { row: 0, col: 2 }), 'ildItem');

  const plain = await paint(20, 1, ['Get-Child'], { row: 0, col: 4 });
  assert.equal(detectGhostText(plain), null);

  const gap = await paint(30, 1, ['Get-Ch  \u001b[2mildItem\u001b[0m'], { row: 0, col: 6 });
  assert.equal(detectGhostText(gap), null);
});

test('las flechas respetan la grilla y el modo de cursores de aplicación', async () => {
  const list: SuggestionList = {
    items: [0, 1, 2, 3, 4, 5].map((index) => ({ text: `i${index}`, row: 0, col: 0 })),
    selected: 0,
    layout: 'vertical',
    columns: 1,
    top: 1,
    bottom: 6,
  };
  const normal = await screenFromAnsi(10, 1, 'x');
  assert.equal(keysToSelect(list, 2, normal), '\u001b[B\u001b[B');
  assert.equal(keysToSelect({ ...list, selected: 2 }, 0, normal), '\u001b[A\u001b[A');
  assert.equal(keysToSelect(list, 0, normal), '');
  assert.equal(keysToSelect(list, 9, normal), '');

  const grid: SuggestionList = { ...list, selected: 4, layout: 'grid', columns: 3 };
  assert.equal(keysToSelect(grid, 0, normal), '\u001b[A\u001b[D');

  const app = await screenFromAnsi(10, 1, '\u001b[?1hx');
  assert.equal(app.applicationCursorKeys, true);
  assert.equal(keysToSelect(list, 1, app), '\u001bOB');
});

function inv(text: string): string {
  return `\u001b[7m${text}\u001b[0m`;
}

function texts(list: SuggestionList | null): string[] | null {
  return list ? list.items.map((item) => item.text) : null;
}

function details(list: SuggestionList | null): (string | undefined)[] | null {
  return list ? list.items.map((item) => item.detail) : null;
}
