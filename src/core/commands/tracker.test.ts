import { test } from 'node:test';
import assert from 'node:assert/strict';
import xtermHeadless from '@xterm/headless';
import { exitCodeOf, trackCommands, type CommandMarks, type CommandTerminalLike } from './tracker.ts';

const { Terminal } = xtermHeadless;

const A = '\x1b]133;A\x07';
const B = '\x1b]133;B\x07';
const C = '\x1b]133;C\x07';
const D = (code?: number) => (code === undefined ? '\x1b]133;D\x07' : `\x1b]133;D;${code}\x07`);

interface Rig {
  readonly marks: CommandMarks;
  write(data: string): Promise<void>;
  /** Avanza el reloj. */
  tick(ms: number): void;
  /** Fila del buffer donde está anclado cada comando. */
  lines(): number[];
  dispose(): void;
}

function rig(cols = 40, rows = 8, scrollback = 1000): Rig {
  const term = new Terminal({ cols, rows, scrollback, allowProposedApi: true });
  let clock = 1000;
  const marks = trackCommands(term as unknown as CommandTerminalLike, () => clock);
  return {
    marks,
    write: (data) => new Promise<void>((resolve) => term.write(data, resolve)),
    tick: (ms) => {
      clock += ms;
    },
    lines: () => marks.list().map((mark) => mark.marker.line),
    dispose: () => {
      marks.dispose();
      term.dispose();
    },
  };
}

/** Lo que hace una shell como bash: prompt con A y B, Enter, C, salida y D;código. */
async function runCommand(r: Rig, prompt: string, command: string, output: string, code?: number): Promise<void> {
  await r.write(`${A}${prompt}${B}${command}`);
  r.marks.noteSent('\r');
  await r.write(`\r\n${C}${output}`);
  r.tick(250);
  await r.write(D(code));
}

function outputOf(r: Rig, index: number): string | null {
  const mark = r.marks.list()[index];
  return mark ? r.marks.output(mark.id) : null;
}

test('el código de la D', () => {
  assert.equal(exitCodeOf('D;0'), 0);
  assert.equal(exitCodeOf('D;127'), 127);
  assert.equal(exitCodeOf('D;-1'), -1);
  assert.equal(exitCodeOf('D'), null);
  assert.equal(exitCodeOf('D;'), null);
  assert.equal(exitCodeOf('D;abc'), null);
});

test('cada comando queda anclado a la fila de su prompt, con el código y lo que tardó', async () => {
  const r = rig();
  await runCommand(r, '~/src $ ', 'ls', 'a.txt\r\nb.txt\r\n', 0);
  await runCommand(r, '~/src $ ', 'cat nada', 'cat: nada: No such file\r\n', 1);
  await r.write(`${A}~/src $ ${B}`);
  const [first, second] = r.marks.list();
  assert.equal(r.marks.list().length, 2);
  assert.deepEqual(r.lines(), [0, 3]);
  assert.equal(first?.command, 'ls');
  assert.equal(first?.exitCode, 0);
  assert.equal(first?.running, false);
  assert.equal((first?.endedAt ?? 0) - (first?.startedAt ?? 0), 250);
  assert.equal(outputOf(r, 0), 'a.txt\nb.txt');
  assert.equal(second?.command, 'cat nada');
  assert.equal(second?.exitCode, 1);
  assert.equal(outputOf(r, 1), 'cat: nada: No such file');
  assert.equal(r.marks.atPrompt, true);
  assert.equal(r.marks.seen, true);
  r.dispose();
});

test('los cortes: cada prompt, la línea del comando y el comienzo de la salida', async () => {
  const r = rig();
  // Prompt de dos líneas, como el de Git Bash.
  await runCommand(r, 'yo@pc ~/src\r\n$ ', 'ls', 'a.txt\r\nb.txt\r\n', 0);
  await r.write(`${A}yo@pc ~/src\r\n$ ${B}`);
  // 0 prompt, 1 línea del comando, 2 salida; 4 el prompt nuevo y 5 donde se escribe.
  assert.deepEqual(r.marks.breaks(), [0, 1, 2, 4, 5]);
  r.dispose();
});

test('los cortes sin C (PowerShell, CMD): la salida empieza después de la línea del comando', async () => {
  const r = rig();
  await r.write(`${A}PS C:\\> ${B}echo hola`);
  r.marks.noteSent('\r');
  await r.write('\r\nhola\r\n');
  assert.deepEqual(r.marks.breaks(), [0, 1], 'mientras corre');
  await r.write(`${D(0)}${A}PS C:\\> ${B}`);
  assert.deepEqual(r.marks.breaks(), [0, 1, 2]);
  r.dispose();
});

test('el que corre aparece al mandar Enter y su salida se lee hasta donde va', async () => {
  const r = rig();
  await r.write(`${A}$ ${B}make`);
  assert.equal(r.marks.list().length, 0, 'un prompt sin comando no es un comando');
  r.marks.noteSent('\r');
  assert.equal(r.marks.atPrompt, false);
  const [running] = r.marks.list();
  assert.equal(running?.running, true);
  assert.equal(running?.command, 'make');
  assert.equal(running?.exitCode, null);
  await r.write(`\r\n${C}compilando 1\r\ncompilando 2`);
  assert.equal(outputOf(r, 0), 'compilando 1\ncompilando 2');
  await r.write(`\r\n${D(0)}`);
  assert.equal(r.marks.list()[0]?.running, false);
  r.dispose();
});

test('una barra de progreso que se redibuja se copia como terminó', async () => {
  const r = rig();
  await runCommand(r, '$ ', 'npm i', '[##   ] 40%\r[#####] 100%\r\nlisto\r\n', 0);
  assert.equal(outputOf(r, 0), '[#####] 100%\nlisto');
  r.dispose();
});

test('sin C (CMD): la salida empieza después de la línea del comando y sin código no hay estado', async () => {
  const r = rig();
  await r.write(`${A}C:\\>${B}dir`);
  r.marks.noteSent('\r');
  await r.write('\r\n archivo.txt\r\n\r\n');
  await r.write(`${D()}${A}C:\\>${B}`);
  const [mark] = r.marks.list();
  assert.equal(mark?.command, 'dir');
  assert.equal(mark?.exitCode, null);
  assert.equal(outputOf(r, 0), ' archivo.txt', 'los espacios del principio son de la salida');
  r.dispose();
});

test('sin C: el comando que la consola termina de mostrar después del Enter queda entero', async () => {
  const r = rig();
  await r.write(`${A}C:\\>${B}ec`);
  r.marks.noteSent('\r');
  await r.write('ho hola');
  assert.equal(r.marks.list()[0]?.command, 'echo hola', 'mientras corre');
  await r.write('\r\nhola\r\n\r\n');
  await r.write(`${D()}${A}C:\\>${B}`);
  assert.equal(r.marks.list()[0]?.command, 'echo hola');
  assert.equal(outputOf(r, 0), 'hola');
  r.dispose();
});

test('la C al final de la línea del comando (PowerShell): la salida va en la fila siguiente', async () => {
  const r = rig();
  await r.write(`${A}PS C:\\> ${B}Get-Date`);
  r.marks.noteSent('\r');
  await r.write(`${C}\r\nlunes\r\n`);
  await r.write(`${D(0)}${A}PS C:\\> ${B}`);
  assert.equal(r.marks.list()[0]?.command, 'Get-Date');
  assert.equal(outputOf(r, 0), 'lunes');
  r.dispose();
});

test('con la C manda la línea como se ejecutó: sin la sugerencia en gris del final', async () => {
  const r = rig();
  await r.write(`${A}PS> ${B}git st\x1b[90matus --short\x1b[0m\x1b[12D`);
  r.marks.noteSent('\r');
  // Al aceptar, PSReadLine borra la sugerencia y después manda la C.
  await r.write(`\x1b[K${C}\r\nM a.txt\r\n`);
  await r.write(`${D(0)}${A}PS> ${B}`);
  assert.equal(r.marks.list()[0]?.command, 'git st');
  r.dispose();
});

test('las líneas largas se unen (soft wrap), en el comando y en la salida', async () => {
  const r = rig(10, 8);
  await runCommand(r, '$ ', 'git log --oneline', `${'x'.repeat(14)}\r\n`, 0);
  await r.write(`${A}$ ${B}`);
  assert.equal(r.marks.list()[0]?.command, 'git log --oneline');
  assert.equal(outputOf(r, 0), 'x'.repeat(14));
  r.dispose();
});

test('una salida sin salto final no se mezcla con el prompt siguiente', async () => {
  const r = rig();
  await runCommand(r, '$ ', 'printf hola', 'hola', 0);
  await r.write(`${A}$ ${B}`);
  assert.equal(outputOf(r, 0), 'hola');
  r.dispose();
});

test('Enter sin comando no deja marca', async () => {
  const r = rig();
  await runCommand(r, '$ ', '', '', 0);
  await r.write(`${A}$ ${B}`);
  assert.equal(r.marks.list().length, 0);
  r.dispose();
});

test('CSI 3 J (clear) descarta todos los comandos, también el que lo pidió', async () => {
  const r = rig();
  await runCommand(r, '$ ', 'ls', 'a\r\n', 0);
  await runCommand(r, '$ ', 'clear', '\x1b[H\x1b[2J\x1b[3J', 0);
  await r.write(`${A}$ ${B}`);
  assert.equal(r.marks.list().length, 0);
  await runCommand(r, '$ ', 'pwd', '/src\r\n', 0);
  assert.deepEqual(r.marks.list().map((mark) => mark.command), ['pwd']);
  r.dispose();
});

test('Ctrl+L (CSI 2 J sin comando): los de la pantalla borrada se van, los del historial quedan', async () => {
  const r = rig(40, 6);
  await runCommand(r, '$ ', 'seq 4', '1\r\n2\r\n3\r\n4\r\n', 0);
  await runCommand(r, '$ ', 'pwd', '/src\r\n', 0);
  await r.write(`${A}$ ${B}`);
  // `seq 4` ya subió al historial; `pwd` sigue en pantalla.
  assert.deepEqual(r.marks.list().map((mark) => mark.command), ['seq 4', 'pwd']);
  await r.write(`\x1b[H\x1b[2J${A}$ ${B}`);
  assert.deepEqual(r.marks.list().map((mark) => mark.command), ['seq 4']);
  r.dispose();
});

test('un programa que escribe encima del prompt borra su marca', async () => {
  const r = rig();
  await runCommand(r, '$ ', 'ls', 'a\r\n', 0);
  await runCommand(r, '$ ', 'pwd', '/src\r\n', 0);
  await r.write(`${A}$ ${B}`);
  await r.write('\x1b7\x1b[1;1Hotra cosa\x1b8');
  assert.deepEqual(r.marks.list().map((mark) => mark.command), ['pwd']);
  r.dispose();
});

test('cuando la fila sale del historial, el comando se descarta', async () => {
  const r = rig(40, 4, 3);
  await runCommand(r, '$ ', 'viejo', 'a\r\n', 0);
  for (let i = 0; i < 4; i++) await runCommand(r, '$ ', `cmd${i}`, 'b\r\n', 0);
  const commands = r.marks.list().map((mark) => mark.command);
  assert.equal(commands.includes('viejo'), false);
  assert.equal(commands.at(-1), 'cmd3');
  r.dispose();
});

test('un comando que toma la pantalla entera (Git Bash, MSYS) no tiene salida para copiar', async () => {
  const r = rig();
  await r.write(`${A}$ ${B}node menu.mjs`);
  r.marks.noteSent('\r');
  await r.write(`\r\n${C}\x1b[H\x1b[2J> uno\r\n  dos`);
  await r.write(`\x1b[H\x1b[2J${D(0)}${A}$ ${B}`);
  const marks = r.marks.list();
  // Su fila se borró: ni siquiera se ve. Y aunque se viera, no hay salida.
  assert.equal(marks.length, 0);
  r.dispose();
});

test('después de un comando, la D sin A (fin de un subproceso) no rompe el siguiente', async () => {
  const r = rig();
  await runCommand(r, '$ ', 'bash', '', 0);
  await r.write(D(0));
  await runCommand(r, '$ ', 'ls', 'a\r\n', 0);
  assert.deepEqual(r.marks.list().map((mark) => mark.command), ['bash', 'ls']);
  r.dispose();
});

test('avisa los cambios y reset olvida todo', async () => {
  const r = rig();
  let changes = 0;
  r.marks.onChange(() => {
    changes += 1;
  });
  await runCommand(r, '$ ', 'ls', 'a\r\n', 0);
  assert.ok(changes >= 2, 'al empezar y al terminar');
  r.marks.reset();
  assert.equal(r.marks.list().length, 0);
  assert.equal(r.marks.seen, false);
  assert.equal(r.marks.atPrompt, false);
  r.dispose();
});
