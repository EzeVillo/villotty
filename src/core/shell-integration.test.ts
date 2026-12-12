import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BASH_PROMPT_COMMAND,
  POWERSHELL_SCRIPT,
  ZSH_FILES,
  bashPromptCommand,
  cmdPrompt,
  integrationKind,
  withShellIntegration,
} from './shell-integration.ts';

const shell = (file: string, args: string[] = [], id = 'x') => ({ id, file, args });

test('qué shell es, por el ejecutable', () => {
  assert.equal(integrationKind(shell('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')), 'powershell');
  assert.equal(integrationKind(shell('C:\\Program Files\\PowerShell\\7\\pwsh.exe')), 'powershell');
  assert.equal(integrationKind(shell('/usr/local/bin/pwsh')), 'powershell');
  assert.equal(integrationKind(shell('C:\\Windows\\System32\\CMD.EXE')), 'cmd');
  assert.equal(integrationKind(shell('C:\\Program Files\\Git\\bin\\bash.exe', ['--login', '-i'])), 'bash');
  assert.equal(integrationKind(shell('/bin/bash')), 'bash');
  assert.equal(integrationKind(shell('/bin/zsh')), 'zsh');
  assert.equal(integrationKind(shell('/usr/bin/fish')), 'native');
  assert.equal(integrationKind(shell('/usr/bin/nu')), 'native');
  assert.equal(integrationKind(shell('/bin/sh')), 'none');
  assert.equal(integrationKind(shell('C:\\Windows\\System32\\wsl.exe', ['-d', 'Ubuntu'], 'wsl:Ubuntu')), 'none');
});

test('PowerShell: el script va como un solo argumento, sin comillas dobles', () => {
  const launch = withShellIntegration(shell('powershell.exe'), { PATH: 'x' }, 'win32', null);
  assert.deepEqual(launch.args, ['-NoExit', '-Command', POWERSHELL_SCRIPT]);
  assert.deepEqual(launch.env, { PATH: 'x' });
  assert.equal(POWERSHELL_SCRIPT.includes('"'), false);
  assert.match(POWERSHELL_SCRIPT, /\]133;A/);
  assert.match(POWERSHELL_SCRIPT, /\]133;B/);
  // El código del comando en la D y la C al apretar Enter (con PSReadLine).
  assert.match(POWERSHELL_SCRIPT, /\]133;D;' \+ \$x/);
  assert.match(POWERSHELL_SCRIPT, /function global:prompt \{ \$ok = \$global:\?;/);
  assert.match(POWERSHELL_SCRIPT, /function global:PSConsoleHostReadLine \{.*\]133;C/);
});

test('PowerShell con argumentos propios se abre como siempre', () => {
  const launch = withShellIntegration(shell('pwsh.exe', ['-NoLogo']), {}, 'win32', null);
  assert.deepEqual(launch.args, ['-NoLogo']);
});

test('CMD: las marcas rodean el prompt de la persona, sin duplicarse', () => {
  assert.equal(cmdPrompt(undefined), '$e]133;D$e\\$e]133;A$e\\$P$G$e]133;B$e\\');
  assert.equal(cmdPrompt('$T $P$G'), '$e]133;D$e\\$e]133;A$e\\$T $P$G$e]133;B$e\\');
  assert.equal(cmdPrompt(cmdPrompt('$P$G')), cmdPrompt('$P$G'));
  // En Windows las variables no distinguen mayúsculas: se reusa la que hay.
  const launch = withShellIntegration(shell('cmd.exe'), { Prompt: '$N$G' }, 'win32', null);
  assert.deepEqual(Object.keys(launch.env), ['Prompt']);
  assert.equal(launch.env.Prompt, cmdPrompt('$N$G'));
});

test('bash: PROMPT_COMMAND, antes del que ya hubiera', () => {
  const launch = withShellIntegration(shell('/bin/bash'), { HOME: '/home/a' }, 'linux', null);
  assert.equal(launch.env.PROMPT_COMMAND, BASH_PROMPT_COMMAND);
  assert.equal(bashPromptCommand('history -a'), `${BASH_PROMPT_COMMAND}; history -a`);
  assert.equal(bashPromptCommand(bashPromptCommand('history -a')), `${BASH_PROMPT_COMMAND}; history -a`);
  assert.equal(launch.env.HOME, '/home/a');
  // La D lleva el código guardado al principio, expandido en cada prompt.
  assert.match(BASH_PROMPT_COMMAND, /^__villotty_status=\$\?;/);
  assert.ok(BASH_PROMPT_COMMAND.includes('133;D;\\${__villotty_status}'), BASH_PROMPT_COMMAND);
});

test('zsh: ZDOTDIR apunta a la carpeta de la app y recuerda la de la persona', () => {
  const plain = withShellIntegration(shell('/bin/zsh'), { HOME: '/home/a' }, 'darwin', '/app/zsh');
  assert.equal(plain.env.ZDOTDIR, '/app/zsh');
  assert.equal(plain.env.VILLOTTY_USER_ZDOTDIR, undefined);
  const own = withShellIntegration(shell('/bin/zsh'), { ZDOTDIR: '/home/a/.config/zsh' }, 'linux', '/app/zsh');
  assert.equal(own.env.ZDOTDIR, '/app/zsh');
  assert.equal(own.env.VILLOTTY_USER_ZDOTDIR, '/home/a/.config/zsh');
  // Sin la carpeta (no se pudo escribir), zsh abre como siempre.
  assert.deepEqual(withShellIntegration(shell('/bin/zsh'), { HOME: '/h' }, 'linux', null).env, { HOME: '/h' });
  assert.deepEqual(Object.keys(ZSH_FILES).sort(), ['.zlogin', '.zprofile', '.zshenv', '.zshrc']);
  assert.ok(ZSH_FILES['.zshrc']?.includes('133;D;%?'), 'la D de zsh lleva el código');
});

test('las shells que ya mandan marcas, o que no se conocen, se abren como siempre', () => {
  for (const file of ['/usr/bin/fish', '/bin/sh', 'C:\\Windows\\System32\\wsl.exe']) {
    const env = { HOME: '/h' };
    const launch = withShellIntegration(shell(file, ['-l']), env, 'linux', '/app/zsh');
    assert.deepEqual(launch.args, ['-l']);
    assert.deepEqual(launch.env, env);
  }
});
