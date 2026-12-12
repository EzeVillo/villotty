// Shell integration: cómo hacer que cada shell mande las marcas OSC 133
// (ver prompt-marks.ts) sin tocar los archivos de configuración de la persona.
//
// Es por shell, no por programa: la app sabe qué shell abrió (no lo adivina
// mirando la pantalla) y lo que hace es envolver su prompt. Lo que corra
// adentro (vim, Claude Code, Python) no cambia.
//
// - PowerShell (5.1 y 7): `-NoExit -Command` con un script en una línea que
//   envuelve la función `prompt` después de cargar el perfil. No usa
//   archivos .ps1, así que la política de ejecución no lo frena.
// - CMD: la variable PROMPT, con las marcas alrededor del prompt de siempre.
// - bash (Git Bash, Linux, Mac): la variable PROMPT_COMMAND, que antes de cada
//   prompt agrega las marcas a PS1 si no las tiene y la C a PS0. La D lleva
//   el código del comando ($? guardado al principio de PROMPT_COMMAND).
// - zsh: ZDOTDIR apunta a una carpeta de la app cuyos archivos cargan los de la
//   persona y, al final de .zshrc, agregan los hooks precmd y preexec.
// - fish (4.0 o más nuevo) y nushell ya mandan las marcas solos.
// - WSL, sh y el resto: nada; quedan las heurísticas.
//
// Puro: no toca el disco. Los archivos de zsh los escribe el proceso principal.

import type { ShellSpec } from './shells.ts';

export type IntegrationKind = 'powershell' | 'cmd' | 'bash' | 'zsh' | 'native' | 'none';

/** Qué shell es, por el nombre del ejecutable. WSL abre la shell de la distro: no se sabe cuál. */
export function integrationKind(shell: Pick<ShellSpec, 'id' | 'file'>): IntegrationKind {
  if (shell.id.startsWith('wsl:')) return 'none';
  const parts = shell.file.split(/[/\\]/);
  const name = (parts[parts.length - 1] ?? '').toLowerCase().replace(/\.exe$/u, '');
  if (name === 'powershell' || name === 'pwsh') return 'powershell';
  if (name === 'cmd') return 'cmd';
  if (name === 'bash') return 'bash';
  if (name === 'zsh') return 'zsh';
  if (name === 'fish' || name === 'nu') return 'native';
  return 'none';
}

/**
 * Envuelve `prompt` una sola vez. Conserva $LASTEXITCODE (el prompt de la
 * persona puede cambiarlo) y, si el prompt no devuelve nada, usa «PS>» como
 * hace PowerShell. Sin comillas dobles: va como un solo argumento.
 *
 * La D lleva el código: 0 si el comando anduvo (`$?`); si no, el de
 * $LASTEXITCODE si es distinto de 0 y el comando no dejó un error nuevo en
 * `$Error` (un programa que salió mal), y 1 si no (un error de un cmdlet:
 * $LASTEXITCODE puede ser de un programa de antes). `$?` tiene que leerse
 * primero: cualquier otra cosa lo pisa.
 *
 * Con PSReadLine, además envuelve `PSConsoleHostReadLine` para mandar la C
 * cuando la persona aprieta Enter: así se sabe dónde empieza la salida aunque
 * el comando ocupe varias líneas.
 */
export const POWERSHELL_SCRIPT = [
  'if ($null -eq $global:__villottyPrompt) {',
  '$global:__villottyPrompt = $function:prompt;',
  'function global:prompt {',
  '$ok = $global:?;',
  '$c = $global:LASTEXITCODE;',
  '$x = 0; if (-not $ok) { $x = 1; if ($c -is [int] -and $c -ne 0 -and [object]::ReferenceEquals($global:Error[0], $global:__villottyError)) { $x = $c } };',
  "$t = (& $global:__villottyPrompt) -join '';",
  "if ($t -eq '') { $t = 'PS>' };",
  '$global:LASTEXITCODE = $c;',
  '$e = [char]27; $b = [char]7;',
  "$e + ']133;D;' + $x + $b + $e + ']133;A' + $b + $t + $e + ']133;B' + $b",
  '};',
  'if (Test-Path Function:PSConsoleHostReadLine) {',
  '$global:__villottyReadLine = $function:PSConsoleHostReadLine;',
  'function global:PSConsoleHostReadLine {',
  '$l = & $global:__villottyReadLine;',
  '$global:__villottyError = $global:Error[0];',
  "[Console]::Write([string][char]27 + ']133;C' + [char]7);",
  '$l',
  '} } }',
].join(' ');

/** CMD: `$e` es ESC y `$e\` cierra la secuencia (ST). */
export function cmdPrompt(current: string | undefined): string {
  const base = current && current !== '' ? current : '$P$G';
  if (base.includes(']133;B')) return base;
  return `$e]133;D$e\\$e]133;A$e\\${base}$e]133;B$e\\`;
}

/**
 * bash: antes de cada prompt. Las marcas van entre `\[ \]` para que readline
 * no las cuente como texto. Al final deja `$?` como estaba, sin abrir un
 * subproceso (lento en Git Bash): el prompt de la persona puede mostrarlo.
 */
export const BASH_PROMPT_COMMAND = [
  '__villotty_status=$?;',
  'case "$PS1" in *"133;B"*) ;; *) PS1="\\[\\e]133;D;\\${__villotty_status}\\a\\e]133;A\\a\\]$PS1\\[\\e]133;B\\a\\]";; esac;',
  'case "$PS0" in *"133;C"*) ;; *) PS0="$PS0\\e]133;C\\a";; esac;',
  '__villotty_return() { return "$1"; };',
  '__villotty_return "$__villotty_status"',
].join(' ');

export function bashPromptCommand(current: string | undefined): string {
  if (!current || current.trim() === '') return BASH_PROMPT_COMMAND;
  if (current.includes('__villotty_status')) return current;
  return `${BASH_PROMPT_COMMAND}; ${current}`;
}

/**
 * Archivos de zsh para la carpeta de ZDOTDIR. Cada uno carga el de la
 * persona (de su ZDOTDIR o de $HOME) y vuelve a la carpeta de la app para que
 * zsh siga leyendo los siguientes desde acá. Si un archivo de la persona
 * cambia ZDOTDIR, se respeta para los siguientes. Al terminar, ZDOTDIR queda
 * como lo dejó la persona.
 */
export const ZSH_FILES: Readonly<Record<string, string>> = {
  '.zshenv': [
    '# Villotty: carga la configuración de siempre y agrega las marcas de shell integration (OSC 133).',
    'VILLOTTY_ZDOTDIR=$ZDOTDIR',
    'ZDOTDIR=${VILLOTTY_USER_ZDOTDIR:-$HOME}',
    'if [[ $ZDOTDIR != $VILLOTTY_ZDOTDIR && -f $ZDOTDIR/.zshenv ]]; then . $ZDOTDIR/.zshenv; fi',
    'VILLOTTY_USER_ZDOTDIR=$ZDOTDIR',
    'ZDOTDIR=$VILLOTTY_ZDOTDIR',
    '',
  ].join('\n'),
  '.zprofile': [
    '# Villotty: ver .zshenv.',
    'ZDOTDIR=$VILLOTTY_USER_ZDOTDIR',
    'if [[ -f $ZDOTDIR/.zprofile ]]; then . $ZDOTDIR/.zprofile; fi',
    'VILLOTTY_USER_ZDOTDIR=$ZDOTDIR',
    'ZDOTDIR=$VILLOTTY_ZDOTDIR',
    '',
  ].join('\n'),
  '.zshrc': [
    '# Villotty: ver .zshenv. Los hooks van después del .zshrc de la persona: así',
    '# corren después de los de su tema, que pueden rearmar el prompt.',
    'ZDOTDIR=$VILLOTTY_USER_ZDOTDIR',
    'if [[ -f $ZDOTDIR/.zshrc ]]; then . $ZDOTDIR/.zshrc; fi',
    'VILLOTTY_USER_ZDOTDIR=$ZDOTDIR',
    'if [[ -o interactive && -z $__villotty_hooks ]]; then',
    '  __villotty_hooks=1',
    '  __villotty_precmd() {',
    '    local status_=$?',
    "    [[ $PS1 == *'133;B'* ]] || PS1=$'%{\\e]133;D;%?\\a\\e]133;A\\a%}'\"$PS1\"$'%{\\e]133;B\\a%}'",
    '    return $status_',
    '  }',
    "  __villotty_preexec() { print -nr -- $'\\e]133;C\\a' }",
    '  autoload -Uz add-zsh-hook',
    '  add-zsh-hook precmd __villotty_precmd',
    '  add-zsh-hook preexec __villotty_preexec',
    'fi',
    'if [[ -o login ]]; then',
    '  ZDOTDIR=$VILLOTTY_ZDOTDIR',
    'else',
    '  ZDOTDIR=$VILLOTTY_USER_ZDOTDIR',
    '  unset VILLOTTY_USER_ZDOTDIR VILLOTTY_ZDOTDIR',
    'fi',
    '',
  ].join('\n'),
  '.zlogin': [
    '# Villotty: ver .zshenv.',
    'ZDOTDIR=$VILLOTTY_USER_ZDOTDIR',
    'if [[ -f $ZDOTDIR/.zlogin ]]; then . $ZDOTDIR/.zlogin; fi',
    'unset VILLOTTY_USER_ZDOTDIR VILLOTTY_ZDOTDIR',
    '',
  ].join('\n'),
};

export interface Launch {
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

/**
 * Argumentos y variables para abrir la shell con integración. `zshDir`: la
 * carpeta con `ZSH_FILES` ya escritos (null si no se pudo; entonces zsh abre
 * como siempre). `platform` decide cómo se comparan los nombres de las
 * variables (en Windows no distinguen mayúsculas).
 */
export function withShellIntegration(
  shell: Pick<ShellSpec, 'id' | 'file' | 'args'>,
  env: Readonly<Record<string, string>>,
  platform: string,
  zshDir: string | null,
): Launch {
  const kind = integrationKind(shell);
  const next = { ...env };
  if (kind === 'powershell') {
    // Con argumentos propios no se sabe dónde agregar los nuestros.
    if (shell.args.length > 0) return { args: shell.args, env };
    return { args: ['-NoExit', '-Command', POWERSHELL_SCRIPT], env };
  }
  if (kind === 'cmd') {
    const key = envKey(next, 'PROMPT', platform);
    next[key] = cmdPrompt(next[key]);
    return { args: shell.args, env: next };
  }
  if (kind === 'bash') {
    const key = envKey(next, 'PROMPT_COMMAND', platform);
    next[key] = bashPromptCommand(next[key]);
    return { args: shell.args, env: next };
  }
  if (kind === 'zsh' && zshDir) {
    const key = envKey(next, 'ZDOTDIR', platform);
    const current = next[key];
    if (current && current !== zshDir) next.VILLOTTY_USER_ZDOTDIR = current;
    next[key] = zshDir;
    return { args: shell.args, env: next };
  }
  return { args: shell.args, env };
}

/** El nombre con que ya está la variable (en Windows `Prompt` y `PROMPT` son la misma). */
function envKey(env: Record<string, string>, name: string, platform: string): string {
  if (platform !== 'win32') return name;
  const upper = name.toUpperCase();
  return Object.keys(env).find((key) => key.toUpperCase() === upper) ?? name;
}

