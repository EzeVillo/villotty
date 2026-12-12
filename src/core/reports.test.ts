import { test } from 'node:test';
import assert from 'node:assert/strict';
import xtermHeadless from '@xterm/headless';
import { isTerminalReport } from './reports.ts';

const { Terminal } = xtermHeadless;

/** Lo que contesta el mismo emulador que usa la app a cada pregunta. */
async function replies(queries: readonly string[]): Promise<string[]> {
  const term = new Terminal({ cols: 80, rows: 24, allowProposedApi: true });
  const out: string[] = [];
  const sub = term.onData((data) => out.push(data));
  for (const query of queries) {
    await new Promise<void>((resolve) => term.write(query, resolve));
  }
  sub.dispose();
  term.dispose();
  return out;
}

test('las respuestas reales de xterm.js son respuestas', async () => {
  const queries = [
    '\u001b[6n', // posición del cursor (la que pide PSReadLine)
    '\u001b[?6n', // DECXCPR
    '\u001b[5n', // estado
    '\u001b[c', // DA1
    '\u001b[>c', // DA2
    '\u001b[?2004$p', // DECRQM de un modo privado
    '\u001b[4$p', // DECRQM de un modo ANSI
    '\u001bP$qm\u001b\\', // DECRQSS
  ];
  const answers = await replies(queries);
  assert.equal(answers.length, queries.length, `faltan respuestas: ${JSON.stringify(answers)}`);
  for (const answer of answers) {
    assert.equal(isTerminalReport(answer), true, JSON.stringify(answer));
  }
  // Varias juntas también.
  assert.equal(isTerminalReport(answers.join('')), true);
});

test('respuestas que xterm.js no da pero otras terminales sí', () => {
  assert.equal(isTerminalReport('\u001b]11;rgb:1212/1414/1818\u0007'), true);
  assert.equal(isTerminalReport('\u001b]10;rgb:d7d7/dbdb/e3e3\u001b\\'), true);
  assert.equal(isTerminalReport('\u001bP>|xterm.js(6.0.0)\u001b\\'), true);
  assert.equal(isTerminalReport('\u001b[8;24;80t'), true);
  assert.equal(isTerminalReport('\u001b[?0u'), true);
});

test('teclas, foco y mouse no son respuestas', () => {
  const notReports = [
    '',
    'a',
    'hola',
    '\r',
    '\u0003', // Ctrl+C
    '\u001b', // Esc
    '\u001b[A', // flecha arriba
    '\u001bOA', // flecha en modo de aplicación
    '\u001b[1;5C', // Ctrl+→
    '\u001b[3~', // Supr
    '\u001b[15~', // F5
    '\u001b[I', // foco
    '\u001b[O', // sin foco
    '\u001b[<0;10;5M', // clic (SGR)
    '\u001b[M !!', // clic (X10)
    '\u001b[200~pegado\u001b[201~',
    '\u001b[6nhola', // una respuesta con texto después
    'x\u001b[1;1R', // texto antes de una respuesta
  ];
  for (const data of notReports) {
    assert.equal(isTerminalReport(data), false, JSON.stringify(data));
  }
});
