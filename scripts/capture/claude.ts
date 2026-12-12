// Captura de Claude Code (menús / y @, y una línea larga) en una carpeta temporal.
// Si aparece el diálogo de confianza, lo acepta para esa carpeta temporal y nada más.
// Nunca manda Enter fuera de ese diálogo: no se envía ningún mensaje al modelo.
// Uso: node scripts/capture/claude.ts <salida.json>   (CLAUDE_BIN para otra ruta)
import { spawn } from 'node-pty';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir, tmpdir } from 'node:os';

const out = process.argv[2]!;
const cols = 100;
const rows = 32;
const cwd = join(tmpdir(), 'villotty-capture-claude');
mkdirSync(join(cwd, 'src'), { recursive: true });
for (const f of ['README.md', 'package.json', 'src/main.ts', 'src/parser.ts', 'src/pepito.ts', 'notas.txt']) {
  writeFileSync(join(cwd, f), `// archivo de muestra ${f}\n`);
}

const pty = spawn(process.env.CLAUDE_BIN ?? join(homedir(), '.local', 'bin', process.platform === 'win32' ? 'claude.exe' : 'claude'), [], {
  name: 'xterm-256color', cols, rows, cwd, env: { ...process.env, TERM: 'xterm-256color' } as Record<string, string>,
});
let buf = '';
pty.onData((d) => { buf += d; });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function settle(quietMs: number, maxMs: number): Promise<string> {
  const start = Date.now();
  let last = buf.length;
  let quietSince = Date.now();
  while (Date.now() - start < maxMs) {
    await sleep(50);
    if (buf.length !== last) { last = buf.length; quietSince = Date.now(); }
    else if (Date.now() - quietSince >= quietMs) break;
  }
  const chunk = buf; buf = ''; return chunk;
}
const steps: { label: string; send: string; output: string }[] = [];
async function step(label: string, send: string, quiet = 700, max = 8000, gap = 0) {
  if (gap > 0) for (const ch of send) { pty.write(ch); await sleep(gap); }
  else if (send) pty.write(send);
  steps.push({ label, send, output: await settle(quiet, max) });
  console.log(`paso ${label}: ${steps.at(-1)!.output.length} bytes`);
}

await step('inicio', '', 1500, 25000);
// ConPTY manda los espacios como `ESC [ 1 C`.
if (/trust(?: |\x1b\[1C)this(?: |\x1b\[1C)folder/i.test(steps[0]!.output)) {
  await step('confianza-abajo', '\x1b[B', 400, 3000);
  await step('confianza-enter', '\r', 2000, 25000);
}
await step('slash', '/', 800, 6000);
await step('slash-he', 'he', 800, 6000, 60);
await step('slash-abajo', '\x1b[B', 600, 4000);
await step('esc-slash', '\x1b', 500, 4000);
await step('borrar-slash', '\x7f\x7f\x7f\x7f', 500, 4000);
await step('arroba', '@', 1200, 8000);
await step('arroba-src', 'src', 1200, 8000, 60);
await step('arroba-abajo', '\x1b[B', 600, 4000);
await step('esc-arroba', '\x1b', 500, 4000);
await step('borrar-arroba', '\x7f'.repeat(6), 500, 4000);
const largo = 'este texto es largo a proposito para ver como la caja de la tui lo parte en varias filas cuando no entra';
await step('largo', largo, 900, 10000, 12);
await step('salir', '\x1b\x03\x03', 800, 4000);
pty.kill();
writeFileSync(out, JSON.stringify({
  name: 'claude', program: 'claude (Claude Code)', cols, rows,
  note: 'Carpeta temporal con archivos de muestra; confianza aceptada con autorización. Menús / y @, flecha abajo en cada uno, Esc, y una línea larga en la caja. No se envió ningún mensaje al modelo.',
  steps,
}, null, 2));
console.log('guardado', out);
process.exit(0);
