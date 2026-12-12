import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectionSpan } from './selection.ts';

test('un clic sin arrastre no selecciona', () => {
  assert.equal(selectionSpan(10, { col: 2, row: 3 }, { col: 2, row: 3 }), null);
});

test('el arrastre hacia adelante abarca varias filas', () => {
  assert.deepEqual(
    selectionSpan(10, { col: 2, row: 5 }, { col: 4, row: 7 }),
    { col: 2, row: 5, length: 22 },
  );
});

test('el arrastre hacia atrás invierte el origen', () => {
  assert.deepEqual(
    selectionSpan(10, { col: 4, row: 7 }, { col: 2, row: 5 }),
    { col: 2, row: 5, length: 22 },
  );
});

test('hasta el final de la fila el largo es múltiplo del ancho', () => {
  assert.deepEqual(
    selectionSpan(10, { col: 0, row: 0 }, { col: 10, row: 0 }),
    { col: 0, row: 0, length: 10 },
  );
});
