// Casos de la medición del menú de sugerencias (ver suggestions.ts).
//
// Lo esperado sale de mirar la pantalla real, no de lo que detecta la app:
// `menu: null` es «acá no hay un menú de sugerencias» (una lista sin opción
// resaltada, una salida, una pregunta); un objeto es el menú que se ve, con la
// opción resaltada y algunas que tienen que estar.

import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { KeyKind } from '../../src/core/controller.ts';

export type Expect = null | {
  /**
   * La opción resaltada. Una expresión regular si depende de la instalación;
   * null si el programa muestra la lista sin ninguna elegida todavía.
   */
  readonly selected: string | RegExp | null;
  readonly includes?: readonly string[];
  readonly excludes?: readonly string[];
  readonly count?: number;
  readonly layout?: 'vertical' | 'grid';
};

interface Timing {
  readonly quietMs?: number;
  readonly maxMs?: number;
}

export type Step =
  | ({ readonly type: 'raw'; readonly data: string } & Timing)
  | ({ readonly type: 'type'; readonly text: string; readonly gapMs?: number } & Timing)
  | ({ readonly type: 'erase'; readonly count?: number; readonly gapMs?: number } & Timing)
  | ({ readonly type: 'key'; readonly kind: KeyKind; readonly force?: string } & Timing)
  | { readonly type: 'reset' }
  | { readonly type: 'expect'; readonly label: string; readonly menu: Expect };

export interface Launch {
  readonly file: string;
  readonly args: readonly string[];
  readonly cwd?: string;
  readonly env?: Record<string, string>;
  /** id de la shell para abrirla con la integración, como la app. */
  readonly integration?: string;
  /** Archivos que tienen que existir para correr el caso (además de `file`). */
  readonly requires?: readonly string[];
}

export interface Case {
  readonly id: string;
  readonly program: string;
  readonly platform: 'win32' | 'linux' | 'any';
  readonly cols: number;
  readonly rows: number;
  readonly startQuietMs?: number;
  readonly startMaxMs?: number;
  readonly quietMs?: number;
  readonly maxMs?: number;
  launch(): Launch;
  readonly steps: readonly Step[];
}

const type = (text: string, extra: Partial<Extract<Step, { type: 'type' }>> = {}): Step => ({ type: 'type', text, ...extra });
const key = (kind: KeyKind, force?: string): Step => (force ? { type: 'key', kind, force } : { type: 'key', kind });
const raw = (data: string, extra: Timing = {}): Step => ({ type: 'raw', data, ...extra });
const expect = (label: string, menu: Expect): Step => ({ type: 'expect', label, menu });
const erase = (): Step => ({ type: 'erase' });

/** Carpeta temporal con archivos conocidos, para que el completado sea predecible. */
function folder(name: string, files: readonly string[]): string {
  const dir = join(tmpdir(), 'villotty-measure', name);
  mkdirSync(dir, { recursive: true });
  for (const file of files) {
    const path = join(dir, file);
    mkdirSync(join(path, '..'), { recursive: true });
    if (!file.endsWith('/')) writeFileSync(path, 'x\n');
  }
  return dir;
}

const FILES = ['villotty-alfa.txt', 'villotty-beta.txt', 'villotty-gama.txt', 'otro.md'];

/** Bastantes para que el completado ocupe varias filas. */
const MANY = Array.from({ length: 14 }, (_, i) => `villotty-${String(i + 1).padStart(2, '0')}.txt`);

/** Un archivo de texto con una lista, para los paginadores y editores. */
const LESS_FILES = ['lista.txt'];

function writeList(dir: string): string {
  const lines = ['Opciones:', '  > alfa', '    beta', '    gama', '', ...Array.from({ length: 40 }, (_, i) => `linea ${i} beta ${i % 3 === 0 ? 'gama' : ''}`)];
  writeFileSync(join(dir, 'lista.txt'), `${lines.join('\n')}\n`);
  return dir;
}

const POWERSHELL = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const GIT_BASH = 'C:\\Program Files\\Git\\bin\\bash.exe';
const CMD = 'C:\\Windows\\System32\\cmd.exe';
const CLAUDE = join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.local', 'bin', process.platform === 'win32' ? 'claude.exe' : 'claude');

const powershell = (dir: string): Launch => ({ file: POWERSHELL, args: [], cwd: dir, integration: 'powershell' });
const gitBash = (dir: string): Launch => ({ file: GIT_BASH, args: ['--login', '-i'], cwd: dir, integration: 'git-bash' });
const bash = (dir: string): Launch => ({ file: '/bin/bash', args: [], cwd: dir, integration: 'bash' });

/** Agrega `villotty-carpeta/`, escribible por todos y sin sticky: `ls` la pinta con fondo verde. */
function writableDir(dir: string): string {
  const path = join(dir, 'villotty-carpeta');
  mkdirSync(path, { recursive: true });
  chmodSync(path, 0o777);
  return dir;
}

/** zsh con la lista de completado en los colores de `ls`, como muchas configuraciones. Sin menu select. */
function zshColors(dir: string, extra: readonly string[] = []): Launch {
  const home = join(tmpdir(), 'villotty-measure', `zdotdir-colores${extra.length > 0 ? '-extra' : ''}`);
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, '.zshrc'), [
    ...extra,
    'eval "$(dircolors -b)"',
    'autoload -U compinit && compinit -u',
    'zmodload zsh/complist',
    "zstyle ':completion:*' list-colors ${(s.:.)LS_COLORS}",
    "PS1='%~ %# '",
  ].join('\n') + '\n');
  return { file: '/usr/bin/zsh', args: [], cwd: dir, env: { ZDOTDIR: home }, integration: 'zsh' };
}

/** zsh con una configuración propia que activa el menú con selección (`menu select`). */
function zsh(dir: string): Launch {
  const home = join(tmpdir(), 'villotty-measure', 'zdotdir');
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, '.zshrc'), [
    'autoload -U compinit && compinit -u',
    'zmodload zsh/complist',
    "zstyle ':completion:*' menu select",
    "zstyle ':completion:*:descriptions' format '%B%d%b'",
    "PS1='%~ %# '",
  ].join('\n') + '\n');
  return { file: '/usr/bin/zsh', args: [], cwd: dir, env: { ZDOTDIR: home }, integration: 'zsh' };
}

const BRANCH_LINES = ['main', 'develop', 'feature/login', 'feature/menu', 'fix/typo', 'release/1.0'].join('\\n');

const MENU_COMPLETE = 'Set-PSReadLineKeyHandler -Key Tab -Function MenuComplete\r';

export const cases: readonly Case[] = [
  // ---------------------------------------------------------------- PowerShell
  {
    id: 'ps-menucomplete-comandos',
    program: 'Windows PowerShell (PSReadLine MenuComplete)',
    platform: 'win32',
    cols: 100,
    rows: 30,
    launch: () => powershell(folder('ps', FILES)),
    steps: [
      raw(MENU_COMPLETE),
      raw('Clear-Host\r'),
      type('Get-C'),
      key('tab'),
      expect('Get-C + Tab', { selected: 'Get-Certificate', includes: ['Get-ChildItem', 'Get-Command', 'Get-Content'], layout: 'grid' }),
      key('right'),
      expect('→', { selected: 'Get-ClusteredScheduledTask', layout: 'grid' }),
      key('down'),
      expect('↓', { selected: 'Get-CmsMessage', layout: 'grid' }),
      key('escape'),
      expect('Esc', null),
    ],
  },
  {
    id: 'ps-menucomplete-archivos',
    program: 'Windows PowerShell (PSReadLine MenuComplete)',
    platform: 'win32',
    cols: 100,
    rows: 30,
    launch: () => powershell(folder('ps', FILES)),
    steps: [
      raw(MENU_COMPLETE),
      raw('Clear-Host\r'),
      type('Get-Item .\\villotty-'),
      key('tab'),
      expect('archivos + Tab', { selected: 'villotty-alfa.txt', includes: ['villotty-beta.txt', 'villotty-gama.txt'], count: 3 }),
      key('right'),
      expect('→', { selected: 'villotty-beta.txt', count: 3 }),
      key('escape'),
      expect('Esc', null),
    ],
  },
  {
    id: 'ps-menucomplete-parametros',
    program: 'Windows PowerShell (PSReadLine MenuComplete)',
    platform: 'win32',
    cols: 100,
    rows: 30,
    launch: () => powershell(folder('ps', FILES)),
    steps: [
      raw(MENU_COMPLETE),
      raw('Clear-Host\r'),
      type('Get-ChildItem -'),
      key('tab'),
      expect('parámetros + Tab', { selected: 'Path', includes: ['Filter', 'Recurse'], layout: 'grid' }),
      key('down'),
      expect('↓', { selected: 'LiteralPath', layout: 'grid' }),
      key('escape'),
      expect('Esc', null),
    ],
  },
  {
    id: 'ps-menucomplete-abajo',
    program: 'Windows PowerShell (PSReadLine MenuComplete)',
    platform: 'win32',
    cols: 100,
    rows: 30,
    // El prompt cerca del fondo: el menú hace subir la pantalla.
    launch: () => powershell(folder('ps', FILES)),
    steps: [
      raw(MENU_COMPLETE),
      raw('1..40 | ForEach-Object { "linea $_" }\r'),
      type('Get-C'),
      key('tab'),
      expect('Get-C + Tab al fondo', { selected: 'Get-Certificate', includes: ['Get-ChildItem', 'Get-Command'], layout: 'grid' }),
      key('escape'),
      expect('Esc', null),
    ],
  },
  {
    id: 'ps-menucomplete-linea-larga',
    program: 'Windows PowerShell (PSReadLine MenuComplete)',
    platform: 'win32',
    cols: 90,
    rows: 30,
    // La opción elegida no entra en la fila: la línea se parte y el menú baja.
    launch: () => powershell(folder('ps', FILES)),
    steps: [
      raw(MENU_COMPLETE),
      raw('Clear-Host\r'),
      type('Get-C'),
      key('tab'),
      expect('Get-C + Tab', { selected: 'Get-Certificate', layout: 'grid' }),
      key('down'),
      expect('↓ con la línea partida', { selected: 'Get-CertificateAutoEnrollmentPolicy', layout: 'grid' }),
      key('down'),
      expect('↓ otra vez', { selected: 'Get-CertificateEnrollmentPolicyServer', layout: 'grid' }),
      key('escape'),
      expect('Esc', null),
    ],
  },
  {
    id: 'ps-tab-comun',
    program: 'Windows PowerShell (Tab de siempre)',
    platform: 'win32',
    cols: 100,
    rows: 30,
    launch: () => powershell(folder('ps', FILES)),
    steps: [
      type('Get-Item .\\villotty-'),
      key('tab'),
      expect('Tab completa en la línea', null),
      key('tab'),
      expect('Tab otra vez', null),
    ],
  },
  {
    id: 'ps-salida',
    program: 'Windows PowerShell (salida de comandos)',
    platform: 'win32',
    cols: 100,
    rows: 30,
    launch: () => powershell(folder('ps', FILES)),
    steps: [
      raw('Get-ChildItem\r'),
      type('Get-Ch'),
      expect('escribir debajo de un listado', null),
      erase(),
      raw('Write-Host "uno"; Write-Host "dos" -BackgroundColor DarkBlue; Write-Host "tres"\r'),
      type('echo'),
      expect('escribir debajo de una salida con una línea resaltada', null),
    ],
  },
  // ------------------------------------------------------------------ Git Bash
  {
    id: 'bash-tab-doble',
    program: 'Git Bash',
    platform: 'win32',
    cols: 80,
    rows: 30,
    startQuietMs: 1200,
    launch: () => gitBash(folder('bash', FILES)),
    steps: [
      type('ls villotty-'),
      key('tab'),
      key('tab'),
      expect('Tab Tab lista sin resaltar', null),
    ],
  },
  {
    id: 'bash-colores',
    program: 'Git Bash',
    platform: 'win32',
    cols: 80,
    rows: 30,
    startQuietMs: 1200,
    launch: () => gitBash(folder('bash-color', [...FILES, 'villotty-dir/', 'villotty-dir2/x'])),
    steps: [
      raw('bind "set colored-completion-prefix on"; bind "set colored-stats on"; bind "set show-all-if-ambiguous on"; clear\r'),
      type('ls villotty-'),
      key('tab'),
      expect('lista con prefijo y carpetas en color', null),
    ],
  },
  {
    id: 'bash-menu-complete',
    program: 'Git Bash',
    platform: 'win32',
    cols: 80,
    rows: 30,
    startQuietMs: 1200,
    launch: () => gitBash(folder('bash', FILES)),
    steps: [
      raw('bind "TAB:menu-complete"; bind "set show-all-if-ambiguous on"; bind "set menu-complete-display-prefix on"; clear\r'),
      type('ls villotty-'),
      key('tab'),
      expect('menu-complete: lista sin resaltar', null),
      key('tab'),
      expect('menu-complete: segundo Tab', null),
    ],
  },
  {
    id: 'bash-pregunta',
    program: 'Git Bash',
    platform: 'win32',
    cols: 80,
    rows: 30,
    startQuietMs: 1200,
    launch: () => gitBash(folder('bash', FILES)),
    steps: [
      raw('printf "Opciones:\\n  > uno\\n    dos\\n    tres\\n"; read -p "¿Seguir? [y/n] " ans\r'),
      type('y'),
      expect('pregunta y/n debajo de una lista con >', null),
    ],
  },
  {
    id: 'bash-less-busqueda',
    program: 'less (búsqueda incremental)',
    platform: 'any',
    cols: 80,
    rows: 24,
    startQuietMs: 1200,
    launch: () => (process.platform === 'win32' ? gitBash(writeList(folder('less', LESS_FILES))) : bash(writeList(folder('less', LESS_FILES)))),
    steps: [
      raw('less --incsearch lista.txt\r'),
      raw('/'),
      type('beta'),
      expect('buscar en less resalta la coincidencia', null),
      raw('\x1b', { quietMs: 300 }),
      raw('q'),
    ],
  },
  {
    id: 'bash-nano-busqueda',
    program: 'nano (buscar)',
    platform: 'any',
    cols: 80,
    rows: 24,
    startQuietMs: 1200,
    launch: () => (process.platform === 'win32' ? gitBash(writeList(folder('less', LESS_FILES))) : bash(writeList(folder('less', LESS_FILES)))),
    steps: [
      raw('nano lista.txt\r'),
      raw('\x17'),
      type('beta'),
      expect('la barra de búsqueda de nano', null),
      raw('\x03', { quietMs: 300 }),
      raw('\x18'),
    ],
  },
  // ----------------------------------------------------------------------- CMD
  {
    id: 'cmd-tab',
    program: 'CMD',
    platform: 'win32',
    cols: 80,
    rows: 24,
    launch: () => ({ file: CMD, args: [], cwd: folder('cmd', FILES), integration: 'cmd' }),
    steps: [
      raw('dir /b\r'),
      type('type villotty-'),
      key('tab'),
      expect('Tab completa en la línea', null),
    ],
  },
  // --------------------------------------------------------------- REPL de node
  {
    id: 'node-repl',
    program: 'node (REPL)',
    platform: 'any',
    cols: 100,
    rows: 30,
    launch: () => ({ file: process.execPath, args: [], cwd: tmpdir() }),
    steps: [
      type('process.ver'),
      key('tab'),
      key('tab'),
      expect('Tab Tab lista sin resaltar', null),
    ],
  },
  // ------------------------------------------------------------- REPL de Python
  {
    id: 'python-repl',
    program: 'Python (REPL)',
    platform: 'any',
    cols: 100,
    rows: 30,
    launch: () => ({ file: process.platform === 'win32' ? 'C:\\Python314\\python.exe' : '/usr/bin/python3', args: [], cwd: tmpdir() }),
    steps: [
      raw('import os\r'),
      type('os.path.is'),
      key('tab'),
      key('tab'),
      expect('Tab Tab', null),
    ],
  },
  // --------------------------------------------------------------- Claude Code
  {
    id: 'claude-barra',
    program: 'Claude Code',
    platform: 'any',
    cols: 100,
    rows: 32,
    startQuietMs: 1500,
    startMaxMs: 30000,
    quietMs: 700,
    launch: () => ({ file: CLAUDE, args: [], cwd: join(tmpdir(), 'villotty-capture-claude') }),
    steps: [
      type('/'),
      // Las primeras opciones dependen de los comandos y skills instalados.
      expect('/', { selected: /^\//u, layout: 'vertical' }),
      type('he'),
      expect('/he', { selected: '/help', layout: 'vertical' }),
      key('down'),
      expect('/he ↓', { selected: '/theme', includes: ['/help'], layout: 'vertical' }),
      key('escape'),
      expect('Esc', null),
      erase(),
      type('hola, esto no abre ningún menú'),
      expect('texto común', null),
      erase(),
      raw('\x1b\x03\x03', { quietMs: 300, maxMs: 3000 }),
    ],
  },
  {
    id: 'claude-arroba',
    program: 'Claude Code',
    platform: 'any',
    cols: 100,
    rows: 32,
    startQuietMs: 1500,
    startMaxMs: 30000,
    quietMs: 900,
    launch: () => ({ file: CLAUDE, args: [], cwd: join(tmpdir(), 'villotty-capture-claude') }),
    steps: [
      type('@src'),
      // La lista aparece sin ninguna opción elegida: la primera flecha elige la primera.
      expect('@src', { selected: null, layout: 'vertical' }),
      key('down', '\x1b[B'),
      expect('@src ↓', { selected: /^\+ src[\\/]$/u, includes: ['+ src\\main.ts'], layout: 'vertical' }),
      key('escape'),
      expect('Esc', null),
      erase(),
      raw('\x1b\x03\x03', { quietMs: 300, maxMs: 3000 }),
    ],
  },
  // ------------------------------------------------------------ Linux (Docker)
  {
    id: 'zsh-menu-select',
    program: 'zsh (menu select)',
    platform: 'linux',
    cols: 80,
    rows: 24,
    startQuietMs: 1000,
    launch: () => zsh(folder('zsh', FILES)),
    steps: [
      type('ls villotty-'),
      key('tab'),
      expect('primer Tab: lista sin elegir', null),
      key('tab'),
      expect('segundo Tab: menú con la primera elegida', { selected: 'villotty-alfa.txt', includes: ['villotty-beta.txt', 'villotty-gama.txt'], count: 3 }),
      key('right'),
      expect('→', { selected: 'villotty-beta.txt', count: 3 }),
      key('escape', '\x1b'),
    ],
  },
  {
    id: 'zsh-menu-select-filas',
    program: 'zsh (menu select)',
    platform: 'linux',
    cols: 80,
    rows: 24,
    startQuietMs: 1000,
    launch: () => zsh(folder('zsh-many', MANY)),
    steps: [
      type('ls villotty-'),
      key('tab'),
      key('tab'),
      expect('varias filas, la primera elegida', { selected: 'villotty-01.txt', includes: ['villotty-14.txt'], count: 14, layout: 'grid' }),
      key('down'),
      expect('↓', { selected: /^villotty-\d\d\.txt$/u, count: 14, layout: 'grid' }),
      key('escape', '\x1b'),
    ],
  },
  {
    id: 'zsh-menu-select-comandos',
    program: 'zsh (menu select)',
    platform: 'linux',
    cols: 80,
    rows: 24,
    startQuietMs: 1000,
    launch: () => zsh(folder('zsh', FILES)),
    steps: [
      type('git ch'),
      key('tab'),
      key('tab'),
      expect('lista de subcomandos, sin elegir', null),
      key('tab'),
      expect('Tab otra vez: subcomandos de git con descripción', { selected: 'check-attr', includes: ['checkout', 'cherry-pick'], excludes: ['main porcelain command'] }),
      key('down'),
      expect('↓', { selected: 'check-ignore' }),
    ],
  },
  {
    id: 'fish-tab',
    program: 'fish',
    platform: 'linux',
    cols: 80,
    rows: 24,
    startQuietMs: 1500,
    launch: () => ({ file: '/usr/bin/fish', args: [], cwd: folder('fish', FILES) }),
    steps: [
      type('ls villotty-'),
      key('tab'),
      expect('primer Tab: lista sin elegir', null),
      key('tab'),
      expect('segundo Tab: la primera elegida', { selected: 'villotty-alfa.txt', includes: ['villotty-beta.txt'] }),
      key('right'),
      expect('→', { selected: 'villotty-beta.txt' }),
    ],
  },
  {
    id: 'fish-tab-filas',
    program: 'fish',
    platform: 'linux',
    cols: 80,
    rows: 24,
    startQuietMs: 1500,
    launch: () => ({ file: '/usr/bin/fish', args: [], cwd: folder('fish-many', MANY) }),
    steps: [
      type('ls villotty-'),
      key('tab'),
      key('tab'),
      expect('varias filas, la primera elegida', { selected: 'villotty-01.txt', includes: ['villotty-14.txt'], count: 14, layout: 'grid' }),
      key('right'),
      expect('→', { selected: /^villotty-\d\d\.txt$/u, count: 14, layout: 'grid' }),
    ],
  },
  {
    id: 'zsh-colores',
    program: 'zsh (lista con LS_COLORS, sin menu select)',
    platform: 'linux',
    cols: 80,
    rows: 24,
    startQuietMs: 1000,
    // Una carpeta escribible por todos se pinta con fondo entero: parece una opción elegida.
    launch: () => zshColors(writableDir(folder('colores', FILES))),
    steps: [
      type('ls villotty-'),
      key('tab'),
      expect('lista en una fila con una carpeta de fondo verde', null),
      key('tab'),
      expect('Tab otra vez', null),
    ],
  },
  {
    id: 'zsh-colores-sin-tipos',
    program: 'zsh (lista con LS_COLORS, sin menu select)',
    platform: 'linux',
    cols: 80,
    rows: 24,
    startQuietMs: 1000,
    // Sin `list_types` la carpeta va sin «/»: el nombre entero queda con fondo.
    launch: () => zshColors(writableDir(folder('colores', FILES)), ['unsetopt list_types']),
    steps: [
      type('ls villotty-'),
      key('tab'),
      expect('lista en una fila con un nombre entero de fondo verde', null),
      key('tab'),
      expect('Tab otra vez: completa la primera', null),
    ],
  },
  {
    id: 'bash-linux-colores',
    program: 'bash (colored-stats)',
    platform: 'linux',
    cols: 80,
    rows: 24,
    launch: () => bash(writableDir(folder('colores', FILES))),
    steps: [
      raw('eval "$(dircolors -b)"; bind "set colored-stats on"; bind "set colored-completion-prefix on"; clear\r'),
      type('ls villotty-'),
      key('tab'),
      key('tab'),
      expect('lista en una fila con una carpeta de fondo verde', null),
    ],
  },
  {
    id: 'bash-linux-tab',
    program: 'bash',
    platform: 'linux',
    cols: 80,
    rows: 24,
    launch: () => bash(folder('bash', FILES)),
    steps: [
      type('ls villotty-'),
      key('tab'),
      key('tab'),
      expect('Tab Tab lista sin resaltar', null),
    ],
  },
  {
    id: 'fzf-pantalla',
    program: 'fzf',
    platform: 'linux',
    cols: 80,
    rows: 24,
    launch: () => bash(folder('fzf', FILES)),
    steps: [
      raw(`printf '${BRANCH_LINES}' | fzf\r`, { quietMs: 800 }),
      type('fe'),
      // fzf ordena por puntaje y, empatados, el más corto primero.
      expect('fzf filtra', { selected: 'feature/menu', includes: ['feature/login'], count: 2 }),
      key('up', '\x1b[A'),
      expect('↑ en fzf', { selected: 'feature/login', count: 2 }),
      raw('\x1b'),
    ],
  },
  {
    id: 'fzf-altura',
    program: 'fzf',
    platform: 'linux',
    cols: 80,
    rows: 24,
    launch: () => bash(folder('fzf', FILES)),
    steps: [
      raw(`printf '${BRANCH_LINES}' | fzf --height=40% --reverse\r`, { quietMs: 800 }),
      type('fe'),
      expect('fzf --height --reverse filtra', { selected: 'feature/menu', includes: ['feature/login'], count: 2 }),
      key('down', '\x1b[B'),
      expect('↓', { selected: 'feature/login', count: 2 }),
      raw('\x1b'),
    ],
  },
  prompt('inquirer-search', 'Inquirer search', 'feature/login'),
  prompt('clack-autocomplete', 'Clack autocomplete', 'feature/login'),
  prompt('enquirer-autocomplete', 'Enquirer AutoComplete', 'feature/login'),
  prompt('prompts-autocomplete', 'prompts autocomplete', 'feature/login'),
  {
    id: 'inquirer-select',
    program: 'Inquirer select',
    platform: 'linux',
    cols: 80,
    rows: 24,
    launch: () => promptProgram('inquirer-select'),
    steps: [
      type('f'),
      expect('escribir salta a la opción', { selected: 'feature/login', includes: ['main', 'develop'] }),
      key('down', '\x1b[B'),
      expect('↓', { selected: 'feature/menu' }),
      raw('\x03'),
    ],
  },
];

/** Un programa de prueba con una biblioteca de prompts que filtra mientras se escribe. */
function prompt(name: string, program: string, first: string): Case {
  return {
    id: name,
    program,
    platform: 'linux',
    cols: 80,
    rows: 24,
    launch: () => promptProgram(name),
    steps: [
      type('fe'),
      expect('filtra al escribir', { selected: first, includes: ['feature/menu'], excludes: ['main'] }),
      key('down', '\x1b[B'),
      expect('↓', { selected: 'feature/menu', includes: [first] }),
      raw('\x03'),
    ],
  };
}

function promptProgram(name: string): Launch {
  const path = `/opt/prompts/programs/${name}.mjs`;
  return { file: process.execPath, args: [path], cwd: '/opt/prompts', requires: [path] };
}

