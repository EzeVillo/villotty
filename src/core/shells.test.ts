import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseStartupShell, pickStartupShell } from './shell-choice.ts';
import {
  bashPathBesideGit,
  customShell,
  customShellToRestore,
  customShellsToRestore,
  shellDisplayLabel,
  decodeWslOutput,
  parseWslQuietList,
  unixShells,
  windowsShells,
  type ShellSpec,
} from './shells.ts';

test('bash.exe queda en bin junto al git.exe del PATH', () => {
  assert.equal(
    bashPathBesideGit('C:\\Program Files\\Git\\cmd\\git.exe'),
    'C:\\Program Files\\Git\\bin\\bash.exe',
  );
  assert.equal(
    bashPathBesideGit('C:\\Program Files\\Git\\bin\\git.exe'),
    'C:\\Program Files\\Git\\bin\\bash.exe',
  );
});

test('Windows lista PowerShell, pwsh, CMD, Git Bash y las distros', () => {
  const shells = windowsShells({
    windowsPowerShell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    pwsh: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe',
    cmd: 'C:\\Windows\\System32\\cmd.exe',
    gitBash: [
      'C:\\Program Files\\Git\\bin\\bash.exe',
      'c:\\program files\\git\\bin\\bash.exe',
    ],
    wslExe: 'C:\\Windows\\System32\\wsl.exe',
    wslDistros: ['Ubuntu', 'Debian'],
  });
  assert.deepEqual(shells.map((shell) => shell.label), [
    'Windows PowerShell',
    'PowerShell 7',
    'CMD',
    'Git Bash',
    'WSL: Ubuntu',
    'WSL: Debian',
  ]);
  assert.equal(shells[0]?.preferred, true);
  assert.deepEqual(shells[3]?.args, ['--login', '-i']);
  assert.equal(shells[3]?.file, 'C:\\Program Files\\Git\\bin\\bash.exe');
  assert.deepEqual(shells[4]?.args, ['-d', 'Ubuntu']);
  assert.equal(shells[4]?.file, 'C:\\Windows\\System32\\wsl.exe');
});

test('sin pwsh ni Git Bash no se inventan entradas', () => {
  const shells = windowsShells({
    windowsPowerShell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    pwsh: null,
    cmd: 'C:\\Windows\\System32\\cmd.exe',
    gitBash: [],
    wslExe: 'C:\\Windows\\System32\\wsl.exe',
    wslDistros: [],
  });
  assert.deepEqual(shells.map((shell) => shell.id), ['powershell', 'cmd']);
});

test('la lista quieta de WSL sale en UTF-16LE', () => {
  const encoded = Buffer.from('Ubuntu\r\nDebian\r\n', 'utf16le');
  assert.deepEqual(parseWslQuietList(decodeWslOutput(encoded)), ['Ubuntu', 'Debian']);
});

test('la lista de WSL acepta BOM y el nombre por defecto', () => {
  const withBom = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Ubuntu (Default)\r\n', 'utf16le')]);
  assert.deepEqual(parseWslQuietList(decodeWslOutput(withBom)), ['Ubuntu']);
});

test('si WSL ya habla UTF-8 no se reinterpretan los bytes', () => {
  const encoded = Buffer.from('Ubuntu\n', 'utf8');
  assert.equal(decodeWslOutput(encoded), 'Ubuntu\n');
});

test('en Unix $SHELL queda primera y se ignoran comentarios', () => {
  const shells = unixShells('# comentario\n\n/bin/sh\n/bin/bash\n/usr/bin/zsh\n', '/usr/bin/zsh');
  assert.equal(shells[0]?.file, '/usr/bin/zsh');
  assert.equal(shells[0]?.preferred, true);
  assert.deepEqual(shells.map((shell) => shell.file), ['/usr/bin/zsh', '/bin/sh', '/bin/bash']);
});

test('una shell que no está en /etc/shells igual se ofrece', () => {
  const shells = unixShells('/bin/bash\n', '/usr/local/bin/fish');
  assert.equal(shells[0]?.file, '/usr/local/bin/fish');
  assert.equal(shells[1]?.file, '/bin/bash');
});

test('dos shells con el mismo nombre muestran la ruta', () => {
  const shells = unixShells('/bin/bash\n/usr/local/bin/bash\n', '/bin/bash');
  assert.equal(shells[0]?.label, '/bin/bash');
  assert.equal(shells[1]?.label, '/usr/local/bin/bash');
});

test('la etiqueta personalizada se traduce y el nombre detectado no', () => {
  const custom = customShell('D:\\tools\\nu.exe');
  assert.equal(shellDisplayLabel(custom, 'es'), 'Personalizada (nu.exe)');
  assert.equal(shellDisplayLabel(custom, 'en'), 'Custom (nu.exe)');
  const git = { id: 'git-bash', label: 'Git Bash', file: 'bash.exe' };
  assert.equal(shellDisplayLabel(git, 'es'), 'Git Bash');
  assert.equal(shellDisplayLabel(git, 'en'), 'Git Bash');
});

test('la ruta personalizada no agrega argumentos', () => {
  const shell = customShell('D:\\tools\\nu.exe');
  assert.equal(shell.file, 'D:\\tools\\nu.exe');
  assert.deepEqual(shell.args, []);
  assert.equal(shell.preferred, false);
  assert.match(shell.id, /^custom:/);
});

function listed(id: string, preferred = false, file = `${id}.exe`): ShellSpec {
  return { id, label: id, file, args: [], preferred };
}

test('al abrir se elige la última shell si sigue, y si no la de siempre', () => {
  const ps = listed('powershell', true, 'powershell.exe');
  const bash = listed('git-bash', false, 'bash.exe');
  assert.equal(pickStartupShell([ps, bash], null, { id: 'git-bash', file: 'bash.exe' })?.id, 'git-bash');
  assert.equal(pickStartupShell([ps, bash], null, { id: 'no-esta', file: 'bash.exe' })?.id, 'git-bash');
  assert.equal(pickStartupShell([ps, bash], null, { id: 'no-esta', file: '' })?.id, 'powershell');
  assert.equal(pickStartupShell([bash], null, null)?.id, 'git-bash');
  assert.equal(pickStartupShell([], null, { id: 'git-bash', file: 'bash.exe' }), null);
});

test('la consola por defecto gana sobre la última si sigue en la lista', () => {
  const ps = listed('powershell', true, 'powershell.exe');
  const bash = listed('git-bash', false, 'bash.exe');
  const cmd = listed('cmd', false, 'cmd.exe');
  const lastBash = { id: 'git-bash', file: 'bash.exe' };
  assert.equal(pickStartupShell([ps, bash, cmd], { id: 'cmd', file: 'cmd.exe' }, lastBash)?.id, 'cmd');
  // Por ruta, si el id cambió.
  assert.equal(pickStartupShell([ps, bash, cmd], { id: 'otro', file: 'cmd.exe' }, lastBash)?.id, 'cmd');
  // Si ya no está, vale la última; y si tampoco, la de siempre.
  assert.equal(pickStartupShell([ps, bash], { id: 'cmd', file: 'cmd.exe' }, lastBash)?.id, 'git-bash');
  assert.equal(pickStartupShell([ps, bash], { id: 'cmd', file: '' }, null)?.id, 'powershell');
  assert.equal(pickStartupShell([], { id: 'cmd', file: 'cmd.exe' }, lastBash), null);
});

test('el motivo distingue la consola por defecto de la última usada', () => {
  const ps = listed('powershell', true, 'powershell.exe');
  const bash = listed('git-bash', false, 'bash.exe');
  const cmd = listed('cmd', false, 'cmd.exe');
  const lastBash = { id: 'git-bash', file: 'bash.exe' };
  const reason = (preferred: { id: string; file: string } | null, last: { id: string; file: string } | null) =>
    chooseStartupShell([ps, bash, cmd], preferred, last)?.reason;
  assert.equal(reason({ id: 'cmd', file: 'cmd.exe' }, lastBash), 'default');
  assert.equal(reason(null, lastBash), 'last');
  // La por defecto ya no está: se abre la última, y la marca lo dice.
  assert.equal(reason({ id: 'nu', file: 'nu.exe' }, lastBash), 'last');
  // Sin ninguna de las dos, la predeterminada de siempre.
  assert.equal(reason(null, null), 'default');
  assert.equal(chooseStartupShell([], null, lastBash), null);
});

test('una shell personalizada se vuelve a armar si el archivo sigue', () => {
  const last = { id: 'custom:D:\\tools\\nu.exe', file: 'D:\\tools\\nu.exe' };
  const restored = customShellToRestore(last, [], (file) => file === last.file);
  assert.equal(restored?.id, 'custom:D:\\tools\\nu.exe');
  assert.equal(restored?.file, last.file);
  assert.equal(customShellToRestore(last, [], () => false), null);
  assert.equal(customShellToRestore({ id: 'powershell', file: 'powershell.exe' }, [], () => true), null);
  assert.equal(customShellToRestore(last, [customShell(last.file)], () => true), null);
});

test('se restauran la personalizada por defecto y la última, sin repetir', () => {
  const nu = { id: 'custom:D:\\tools\\nu.exe', file: 'D:\\tools\\nu.exe' };
  const fish = { id: 'custom:D:\\tools\\fish.exe', file: 'D:\\tools\\fish.exe' };
  const exists = () => true;
  assert.deepEqual(
    customShellsToRestore([nu, fish], [], exists).map((shell) => shell.id),
    [nu.id, fish.id],
  );
  assert.deepEqual(customShellsToRestore([nu, nu], [], exists).map((shell) => shell.id), [nu.id]);
  assert.deepEqual(customShellsToRestore([null, nu], [], exists).map((shell) => shell.id), [nu.id]);
  assert.deepEqual(
    customShellsToRestore([nu, { id: 'powershell', file: 'powershell.exe' }], [customShell(nu.file)], exists),
    [],
  );
  assert.deepEqual(customShellsToRestore([nu, fish], [], (file) => file === fish.file).map((shell) => shell.id), [fish.id]);
});
