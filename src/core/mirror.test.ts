import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyEnter, applyInput, diffByCodePoints, emptyMirror } from './mirror.ts';

const emoji = '😀';
const otherEmoji = '😁';

test('escribir desde vacío manda el texto', () => {
  const update = applyInput(emptyMirror(), 'hola');
  assert.equal(update.data, 'hola');
  assert.equal(update.state.sent, 'hola');
});

test('borrar al final manda un DEL por code point', () => {
  const update = applyInput({ sent: 'hola' }, 'hol');
  assert.equal(update.data, '\x7f');
  assert.equal(update.state.sent, 'hol');
});

test('editar en el medio borra desde el primer cambio y reescribe', () => {
  const update = applyInput({ sent: 'hola' }, 'hXla');
  assert.equal(update.data, '\x7f\x7f\x7fXla');
  assert.equal(update.state.sent, 'hXla');
});

test('reemplazar una selección del medio deja el prefijo y el resto', () => {
  const update = applyInput({ sent: 'hello' }, 'hXo');
  assert.equal(update.data, '\x7f\x7f\x7f\x7fXo');
});

test('un emoji es un solo code point: no se parte el par sustituto', () => {
  const update = applyInput({ sent: `a${emoji}` }, `a${otherEmoji}`);
  assert.equal(update.data, `\x7f${otherEmoji}`);
  assert.equal(Array.from(update.data).length, 2);
});

test('borrar un emoji manda un solo DEL', () => {
  const update = applyInput({ sent: `a${emoji}b` }, `a${emoji}`);
  assert.equal(update.data, '\x7f');
});

test('un acento compuesto (un code point) se borra entero', () => {
  const update = applyInput({ sent: 'café' }, 'caf');
  assert.equal(update.data, '\x7f');
});

test('el mismo texto no manda nada', () => {
  const update = applyInput({ sent: 'hola' }, 'hola');
  assert.equal(update.data, '');
  assert.equal(update.state.sent, 'hola');
});

test('sin modo 2004 los saltos de línea no se mandan en vivo', () => {
  const primera = applyInput(emptyMirror(), 'hola');
  const conSalto = applyInput(primera.state, 'hola\nmundo');
  assert.equal(conSalto.data, 'mundo');
  assert.equal(conSalto.state.sent, 'holamundo');

  const soloSalto = applyInput(primera.state, 'hola\n');
  assert.equal(soloSalto.data, '');
  assert.equal(soloSalto.state.sent, 'hola');
});

test('con modo 2004 cada salto se manda en vivo como pegado entre corchetes', () => {
  const primera = applyInput(emptyMirror(), 'hola', true);
  const soloSalto = applyInput(primera.state, 'hola\n', true);
  assert.equal(soloSalto.data, '\x1b[200~\n\x1b[201~');
  assert.equal(soloSalto.state.sent, 'hola\n');

  const resto = applyInput(soloSalto.state, 'hola\nmundo', true);
  assert.equal(resto.data, 'mundo');
  assert.equal(resto.state.sent, 'hola\nmundo');
});

test('con modo 2004 los saltos seguidos van en un solo pegado y CRLF cuenta como uno', () => {
  const update = applyInput(emptyMirror(), 'a\r\n\nb', true);
  assert.equal(update.data, 'a\x1b[200~\n\n\x1b[201~b');
  assert.equal(update.state.sent, 'a\n\nb');
});

test('con modo 2004 borrar un salto manda un DEL por el salto', () => {
  const update = applyInput({ sent: 'hola\nmundo' }, 'holamundo', true);
  assert.equal(update.data, '\x7f\x7f\x7f\x7f\x7f\x7fmundo');
  assert.equal(update.state.sent, 'holamundo');
});

test('con modo 2004 editar antes de un salto reescribe el salto dentro de un pegado', () => {
  const update = applyInput({ sent: 'ab\ncd' }, 'aX\ncd', true);
  assert.equal(update.data, '\x7f\x7f\x7f\x7fX\x1b[200~\n\x1b[201~cd');
});

test('Enter de una línea manda retorno y vacía el espejo', () => {
  const result = applyEnter({ sent: 'echo hola' }, 'echo hola', false);
  assert.equal(result.kind, 'submit');
  if (result.kind !== 'submit') return;
  assert.equal(result.data, '\r');
  assert.equal(result.state.sent, '');
});

test('Enter con varias líneas ya escritas en vivo sólo manda el retorno', () => {
  const result = applyEnter({ sent: 'hola\nmundo' }, 'hola\nmundo', true);
  assert.equal(result.kind, 'submit');
  if (result.kind !== 'submit') return;
  assert.equal(result.data, '\r');
  assert.equal(result.state.sent, '');
});

test('Enter con varias líneas escritas sin saltos agrega los que faltan antes del retorno', () => {
  // El programa activó el modo 2004 después de que se escribió: tiene la línea junta.
  const result = applyEnter({ sent: 'holamundo' }, 'hola\nmundo', true);
  assert.equal(result.kind, 'submit');
  if (result.kind !== 'submit') return;
  assert.equal(result.data, '\x7f\x7f\x7f\x7f\x7f\x1b[200~\n\x1b[201~mundo\r');
  assert.equal(result.state.sent, '');
});

test('Enter con varias líneas sin modo 2004 no manda nada', () => {
  const result = applyEnter({ sent: 'holamundo' }, 'hola\r\nmundo', false);
  assert.deepEqual(result, { kind: 'blocked' });
});

test('diffByCodePoints arma el prefijo común', () => {
  assert.equal(diffByCodePoints('abc', 'abXY'), '\x7fXY');
  assert.equal(diffByCodePoints('', ''), '');
});
