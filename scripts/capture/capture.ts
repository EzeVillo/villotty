// Captura la salida cruda de programas reales en una pseudoterminal de tamaño
// fijo. Las pruebas reproducen esos bytes con el mismo emulador de la app.
//
// Uso: node scripts/capture/capture.ts [nombre...]
// Sin argumentos corre todas las capturas. Nunca manda Enter a Claude Code
// después de escribir en su cuadro: Esc y Ctrl+C para salir.

import { spawn, type IPty } from 'node-pty';
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rowText, type Cell, type Screen } from '../../src/core/screen.ts';
import { createVirtualTerminal } from '../../src/core/testing.ts';

const here = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(here, '..', '..', 'src', 'core', 'heuristics', 'fixtures');

interface Step {
  readonly label: string;
  readonly send: string;
  readonly output: string;
}

interface Fixture {
  readonly name: string;
  readonly program: string;
  readonly cols: number;
  readonly rows: number;
  readonly note: string;
  readonly steps: readonly Step[];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Junta la salida hasta que haya un silencio, o hasta el tope. */
function collect(pty: IPty, quietMs: number, maxMs: number): Promise<string> {
  return new Promise((resolve) => {
    let buf = '';
    let settled = false;
    let quietTimer: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(hard);
      if (quietTimer) clearTimeout(quietTimer);
      pty.removeListener('data', onData);
      resolve(buf);
    };
    const onData = (data: string) => {
      buf += data;
      if (quietTimer) clearTimeout(quietTimer);
      quietTimer = setTimeout(finish, quietMs);
    };
    const hard = setTimeout(finish, maxMs);
    pty.on('data', onData);
  });
}

async function tap(pty: IPty, data: string, quietMs: number, maxMs: number): Promise<string> {
  const pending = collect(pty, quietMs, maxMs);
  if (data) pty.write(data);
  return pending;
}

/** Escribe tecla por tecla. El silencio se mide después de la última. */
async function tapSlow(
  pty: IPty,
  data: string,
  gapMs: number,
  quietMs: number,
  maxMs: number,
): Promise<string> {
  const pending = collect(pty, quietMs, maxMs);
  for (const ch of data) {
    pty.write(ch);
    await sleep(gapMs);
  }
  return pending;
}

function openPty(file: string, args: string[], cols: number, rows: number, cwd: string): IPty {
  return spawn(file, args, {
    name: 'xterm-256color',
    cols,
    rows,
    cwd,
    env: { ...process.env, TERM: 'xterm-256color', LANG: 'C.UTF-8' },
    useConpty: true,
  });
}

function colorKey(cell: Cell, which: 'fg' | 'bg'): string {
  const color = which === 'fg' ? cell.fg : cell.bg;
  if (color.kind === 'default') return '-';
  if (color.kind === 'palette') return `p${color.index}`;
  return `r${color.value.toString(16)}`;
}

/** Resumen legible para decidir qué debería detectar la heurística. */
function summarize(screen: Screen): string {
  const lines: string[] = [];
  for (let r = 0; r < screen.rows; r++) {
    const row = screen.lines[r];
    if (!row) continue;
    const text = rowText(row).replace(/\s+$/u, '');
    const styles = new Map<string, number>();
    for (const cell of row.cells) {
      if (cell.width === 0) continue;
      if (cell.char === '' || cell.char === ' ') {
        if (!cell.inverse && cell.bg.kind === 'default' && !cell.dim) continue;
      }
      const key = [
        cell.inverse ? 'inv' : '',
        cell.dim ? 'dim' : '',
        cell.bold ? 'b' : '',
        `fg${colorKey(cell, 'fg')}`,
        `bg${colorKey(cell, 'bg')}`,
      ].filter((part) => part.length > 0).join('');
      styles.set(key, (styles.get(key) ?? 0) + 1);
    }
    if (!text && styles.size === 0) continue;
    const styleText = [...styles].map(([key, n]) => `${key}×${n}`).join(' ');
    lines.push(`${String(r).padStart(2, ' ')} ${row.wrapped ? 'W' : '.'} ${JSON.stringify(text)}  ${styleText}`);
  }
  const c = screen.cursor;
  lines.push(
    `cursor ${c.row},${c.col} visible=${c.visible} alt=${screen.altScreen} appKeys=${screen.applicationCursorKeys}`,
  );
  return lines.join('\n');
}

async function replaySummaries(fixture: Fixture): Promise<void> {
  const vt = createVirtualTerminal(fixture.cols, fixture.rows);
  console.log(`\n===== ${fixture.name} =====`);
  for (const step of fixture.steps) {
    if (step.output) await vt.write(step.output);
    console.log(`--- ${step.label} (send ${JSON.stringify(step.send)}) ---`);
    console.log(summarize(vt.snapshot()));
  }
  vt.dispose();
}

function save(fixture: Fixture): void {
  mkdirSync(fixturesDir, { recursive: true });
  const path = join(fixturesDir, `${fixture.name}.json`);
  writeFileSync(path, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
  console.log(`guardado ${path}`);
}

async function withPty(
  file: string,
  args: string[],
  cols: number,
  rows: number,
  cwd: string,
  body: (pty: IPty, push: (label: string, send: string, output: string) => void) => Promise<string>,
  name: string,
  program: string,
): Promise<void> {
  const pty = openPty(file, args, cols, rows, cwd);
  const steps: Step[] = [];
  const push = (label: string, send: string, output: string) => {
    steps.push({ label, send, output });
  };
  let note = '';
  try {
    note = await body(pty, push);
  } finally {
    try {
      pty.kill();
    } catch {
      // El proceso ya pudo haber salido.
    }
  }
  const fixture: Fixture = { name, program, cols, rows, note, steps };
  save(fixture);
  await replaySummaries(fixture);
}

async function capturePowerShellMenu(): Promise<void> {
  const cols = 100;
  const rows = 30;
  await withPty(
    'powershell.exe',
    ['-NoLogo', '-NoProfile'],
    cols,
    rows,
    tmpdir(),
    async (pty, push) => {
      push('inicio', '', await tap(pty, '', 500, 10000));
      // Get-C tiene varias coincidencias (Get-ChildItem, Get-Command, …). Get-Ch es único
      // en esta máquina y Tab lo acepta sin abrir el menú.
      push(
        'menu-handler',
        'Set-PSReadLineKeyHandler -Key Tab -Function MenuComplete\r',
        await tap(pty, 'Set-PSReadLineKeyHandler -Key Tab -Function MenuComplete\r', 400, 8000),
      );
      push('tipo', 'Get-C', await tapSlow(pty, 'Get-C', 40, 300, 4000));
      push('tab', '\t', await tap(pty, '\t', 700, 6000));
      await tap(pty, '\x1b', 200, 2000);
      await tap(pty, 'exit\r', 200, 3000);
      return 'MenuComplete de PSReadLine 2.0 sobre Get-C. Esta versión no tiene predicciones (ListView/InlineView).';
    },
    'ps-menu',
    'powershell',
  );
}

async function capturePowerShellList(): Promise<void> {
  const cols = 80;
  const rows = 24;
  await withPty(
    'powershell.exe',
    ['-NoLogo', '-NoProfile'],
    cols,
    rows,
    tmpdir(),
    async (pty, push) => {
      push('inicio', '', await tap(pty, '', 400, 8000));
      push(
        'historial',
        'Get-ChildItem | Out-Null\r',
        await tap(pty, 'Get-ChildItem | Out-Null\r', 400, 12000),
      );
      const opt = 'Set-PSReadLineOption -PredictionSource History -PredictionViewStyle ListView\r';
      push('listview', opt, await tap(pty, opt, 400, 8000));
      push('tipo', 'Get-Ch', await tapSlow(pty, 'Get-Ch', 40, 500, 5000));
      await tap(pty, '\x1bexit\r', 200, 3000);
      return 'Predicción ListView. Si PSReadLine es viejo, el paso listview muestra el error y no hay menú.';
    },
    'ps-list',
    'powershell',
  );
}

async function capturePowerShellGhost(): Promise<void> {
  const cols = 80;
  const rows = 24;
  await withPty(
    'powershell.exe',
    ['-NoLogo', '-NoProfile'],
    cols,
    rows,
    tmpdir(),
    async (pty, push) => {
      push('inicio', '', await tap(pty, '', 400, 8000));
      push(
        'historial',
        'Get-ChildItem | Out-Null\r',
        await tap(pty, 'Get-ChildItem | Out-Null\r', 400, 12000),
      );
      const opt = 'Set-PSReadLineOption -PredictionSource History -PredictionViewStyle InlineView\r';
      push('inline', opt, await tap(pty, opt, 400, 8000));
      push('tipo', 'Get-Ch', await tapSlow(pty, 'Get-Ch', 40, 500, 5000));
      await tap(pty, '\x1bexit\r', 200, 3000);
      return 'Predicción en línea: texto atenuado después del cursor, si la versión de PSReadLine lo soporta.';
    },
    'ps-ghost',
    'powershell',
  );
}

async function captureBash(): Promise<void> {
  const cols = 80;
  const rows = 32;
  const cwd = join(tmpdir(), 'villotty-capture-bash');
  mkdirSync(cwd, { recursive: true });
  writeFileSync(join(cwd, 'alpha.txt'), 'a\n');
  writeFileSync(join(cwd, 'alpine.txt'), 'b\n');
  writeFileSync(join(cwd, 'beta.txt'), 'c\n');
  await withPty(
    'C:\\Program Files\\Git\\bin\\bash.exe',
    ['--login', '-i'],
    cols,
    rows,
    cwd,
    async (pty, push) => {
      push('inicio', '', await tap(pty, '', 800, 40000));
      push('bind', 'bind "set show-all-if-ambiguous on"\r', await tap(pty, 'bind "set show-all-if-ambiguous on"\r', 400, 8000));
      push('tipo', 'ls al', await tapSlow(pty, 'ls al', 30, 300, 4000));
      push('tab-1', '\t', await tap(pty, '\t', 400, 4000));
      push('tab-2', '\t', await tap(pty, '\t', 500, 5000));
      push('interrumpir', '\x03', await tap(pty, '\x03', 300, 3000));
      push('ls-largo', 'ls /usr/bin\r', await tap(pty, 'ls /usr/bin\r', 600, 15000));
      push(
        'yn',
        'read -p "¿Seguir? [y/n] " ans\r',
        await tap(pty, 'read -p "¿Seguir? [y/n] " ans\r', 500, 6000),
      );
      await tap(pty, '\x03', 200, 2000);
      await tap(pty, 'exit\r', 200, 3000);
      return 'Tab doble lista sin resaltar (null). ls largo (null). read y/n (null). No se responde la pregunta.';
    },
    'bash',
    'git-bash',
  );
}

/** El diálogo de Claude mete espacios como `CSI n C`, no como caracteres. */
function looksLikeTrust(text: string): boolean {
  const plain = text
    .replace(/\u001b\[(\d*)C/g, (_match, n: string) => ' '.repeat(n === '' ? 1 : Number(n)))
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '');
  return /trust this folder|do you trust|safety check|isn.t trusted|no est[aá] confiad/i.test(plain);
}

async function captureClaude(): Promise<void> {
  const cols = 100;
  const rows = 32;
  // Una carpeta ya marcada como de confianza evita el diálogo inicial (VILLOTTY_CAPTURE_CWD).
  const cwd = process.env.VILLOTTY_CAPTURE_CWD ?? join(tmpdir(), 'villotty-capture-claude');
  mkdirSync(cwd, { recursive: true });
  await withPty(
    process.env.CLAUDE_BIN ?? join(homedir(), '.local', 'bin', process.platform === 'win32' ? 'claude.exe' : 'claude'),
    [],
    cols,
    rows,
    cwd,
    async (pty, push) => {
      const startup = await tap(pty, '', 800, 25000);
      push('inicio', '', startup);
      if (looksLikeTrust(startup)) {
        await tap(pty, '\x1b\x03', 300, 3000);
        return 'BLOQUEADO: diálogo de confianza. No se aceptó ni se escribió nada más.';
      }
      push('slash', '/', await tapSlow(pty, '/', 40, 700, 6000));
      push('esc-slash', '\x1b', await tap(pty, '\x1b', 400, 4000));
      push('arroba', '@', await tapSlow(pty, '@', 40, 700, 6000));
      push('esc-arroba', '\x1b', await tap(pty, '\x1b', 400, 4000));
      const largo = 'este texto es largo a proposito para ver como la caja de la tui lo parte en varias filas';
      push('largo', largo, await tapSlow(pty, largo, 15, 700, 8000));
      // Esc y Ctrl+C. Nunca Enter: no hay que enviar un mensaje al modelo.
      await tap(pty, '\x1b\x03\x03', 300, 3000);
      return 'Menús de / y @, y una línea larga dentro de la caja. No se mandó Enter.';
    },
    'claude',
    'claude',
  );
}

async function captureBashReread(): Promise<void> {
  const cols = 80;
  const rows = 24;
  const cwd = join(tmpdir(), 'villotty-capture-reread-bash');
  mkdirSync(cwd, { recursive: true });
  writeFileSync(join(cwd, 'villotty-unico.txt'), 'z\n');
  await withPty(
    'C:\\Program Files\\Git\\bin\\bash.exe',
    ['--login', '-i'],
    cols,
    rows,
    cwd,
    async (pty, push) => {
      push('inicio', '', await tap(pty, '', 800, 40000));
      push('marca', 'echo villotty-hist-marker\r', await tap(pty, 'echo villotty-hist-marker\r', 500, 8000));
      push('arriba', '\x1b[A', await tap(pty, '\x1b[A', 500, 6000));
      push('limpiar', '\x03', await tap(pty, '\x03', 300, 3000));
      push('tipo', 'cat villotty-un', await tapSlow(pty, 'cat villotty-un', 30, 300, 5000));
      push('tab', '\t', await tap(pty, '\t', 600, 6000));
      await tap(pty, '\x03exit\r', 300, 4000);
      return 'Historial con flecha arriba y Tab que completa villotty-unico.txt.';
    },
    'bash-reread',
    'git-bash',
  );
}

async function capturePowerShellReread(): Promise<void> {
  const cols = 100;
  const rows = 24;
  const cwd = join(tmpdir(), 'villotty-capture-reread-ps');
  mkdirSync(cwd, { recursive: true });
  writeFileSync(join(cwd, 'villotty-unico.txt'), 'z\n');
  await withPty(
    'powershell.exe',
    ['-NoLogo', '-NoProfile'],
    cols,
    rows,
    cwd,
    async (pty, push) => {
      push('inicio', '', await tap(pty, '', 600, 12000));
      push('marca', 'echo villotty-hist-marker\r', await tap(pty, 'echo villotty-hist-marker\r', 500, 8000));
      push('arriba', '\x1b[A', await tap(pty, '\x1b[A', 600, 6000));
      push('limpiar', '\x03', await tap(pty, '\x03', 300, 3000));
      push('tipo', 'Get-Item .\\villotty-un', await tapSlow(pty, 'Get-Item .\\villotty-un', 25, 300, 5000));
      push('tab', '\t', await tap(pty, '\t', 800, 8000));
      await tap(pty, '\x03exit\r', 300, 4000);
      return 'Historial con flecha arriba y Tab que completa villotty-unico.txt.';
    },
    'ps-reread',
    'powershell',
  );
}

const jobs: Record<string, () => Promise<void>> = {
  'ps-menu': capturePowerShellMenu,
  'ps-list': capturePowerShellList,
  'ps-ghost': capturePowerShellGhost,
  'ps-reread': capturePowerShellReread,
  bash: captureBash,
  'bash-reread': captureBashReread,
  claude: captureClaude,
};

const wanted = process.argv.slice(2);
const names = wanted.length > 0 ? wanted : Object.keys(jobs);
for (const name of names) {
  const job = jobs[name];
  if (!job) {
    console.error(`no existe la captura ${name}`);
    process.exitCode = 1;
    continue;
  }
  console.log(`\n######## capturando ${name} ########`);
  await job();
}
