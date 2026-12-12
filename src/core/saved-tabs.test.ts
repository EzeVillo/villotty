import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_SAVED_TABS,
  emptySavedTabs,
  normalizeSavedTabs,
  restoredTabInFolder,
  sameFolder,
  sameSavedTabs,
  savedTabsFromJson,
} from './saved-tabs.ts';
import { pickRestoredShell } from './shell-choice.ts';
import type { ShellSpec } from './shells.ts';

const bash = { id: 'git-bash', file: 'C:\\Program Files\\Git\\bin\\bash.exe' };
const pwsh = { id: 'pwsh', file: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe' };

test('pestañas guardadas: shell, nombre propio, carpeta y la activa', () => {
  const saved = normalizeSavedTabs({
    tabs: [
      { shell: bash, name: '  servidor  ', folder: 'C:\\proyecto' },
      { shell: pwsh, name: null, folder: null },
      { shell: { id: 'zsh', file: '/bin/zsh' }, folder: '/home/eze/src' },
    ],
    active: 1,
  });
  assert.deepEqual(saved, {
    tabs: [
      { shell: bash, name: 'servidor', folder: 'C:\\proyecto' },
      { shell: pwsh, name: null, folder: null },
      { shell: { id: 'zsh', file: '/bin/zsh' }, name: null, folder: '/home/eze/src' },
    ],
    active: 1,
  });
});

test('un archivo que falta, roto o con otra forma: sin pestañas', () => {
  assert.deepEqual(savedTabsFromJson(null), emptySavedTabs());
  assert.deepEqual(savedTabsFromJson(''), emptySavedTabs());
  assert.deepEqual(savedTabsFromJson('{roto'), emptySavedTabs());
  assert.deepEqual(savedTabsFromJson('[]'), emptySavedTabs());
  assert.deepEqual(savedTabsFromJson('{"tabs":"no"}'), emptySavedTabs());
  assert.deepEqual(savedTabsFromJson('{"tabs":[]}'), emptySavedTabs());
});

test('una pestaña que no sirve se descarta sola; la activa sigue en su lugar', () => {
  const saved = normalizeSavedTabs({
    tabs: [
      { shell: bash },
      { shell: { id: '', file: 'x' } },
      'basura',
      { shell: pwsh, name: '   ' },
      { shell: { id: 'custom:x', file: '' } },
    ],
    active: 3,
  });
  assert.equal(saved.tabs.length, 2);
  assert.equal(saved.tabs[1]?.shell.id, 'pwsh');
  assert.equal(saved.tabs[1]?.name, null);
  assert.equal(saved.active, 1);
});

test('si la activa se descartó, queda la de antes; si no hay de antes, la primera', () => {
  const tabs = [{ shell: bash }, { shell: 7 }, { shell: pwsh }];
  assert.equal(normalizeSavedTabs({ tabs, active: 1 }).active, 0);
  assert.equal(normalizeSavedTabs({ tabs: [{ shell: 7 }, { shell: bash }], active: 0 }).active, 0);
  assert.equal(normalizeSavedTabs({ tabs, active: 99 }).active, 1);
  assert.equal(normalizeSavedTabs({ tabs, active: -4 }).active, 0);
  assert.equal(normalizeSavedTabs({ tabs, active: 1.5 }).active, 0);
  assert.equal(normalizeSavedTabs({ tabs }).active, 0);
});

test('carpetas: sólo rutas absolutas', () => {
  const folder = (value: unknown) => normalizeSavedTabs({ tabs: [{ shell: bash, folder: value }] }).tabs[0]?.folder;
  assert.equal(folder('C:\\proyecto'), 'C:\\proyecto');
  assert.equal(folder('C:/proyecto'), 'C:/proyecto');
  assert.equal(folder('\\\\servidor\\compartido'), '\\\\servidor\\compartido');
  assert.equal(folder('/home/eze'), '/home/eze');
  assert.equal(folder('proyecto'), null);
  assert.equal(folder('C:'), null);
  assert.equal(folder(''), null);
  assert.equal(folder(42), null);
  assert.equal(folder('/tmp/a\0b'), null);
  assert.equal(folder(`/${'a'.repeat(5000)}`), null);
});

test('el nombre se recorta y no pasa de 500 caracteres', () => {
  const name = normalizeSavedTabs({ tabs: [{ shell: bash, name: 'ñ'.repeat(600) }] }).tabs[0]?.name;
  assert.equal(Array.from(name ?? '').length, 500);
});

test(`no se reabren más de ${MAX_SAVED_TABS} pestañas`, () => {
  const tabs = Array.from({ length: MAX_SAVED_TABS + 10 }, () => ({ shell: bash }));
  const saved = normalizeSavedTabs({ tabs, active: MAX_SAVED_TABS + 5 });
  assert.equal(saved.tabs.length, MAX_SAVED_TABS);
  assert.equal(saved.active, MAX_SAVED_TABS - 1);
});

test('sameSavedTabs compara orden, shell, nombre, carpeta y la activa', () => {
  const a = normalizeSavedTabs({ tabs: [{ shell: bash, name: 'a' }, { shell: pwsh }], active: 1 });
  assert.equal(sameSavedTabs(a, normalizeSavedTabs(JSON.parse(JSON.stringify(a)))), true);
  assert.equal(sameSavedTabs(a, { ...a, active: 0 }), false);
  assert.equal(sameSavedTabs(a, { ...a, tabs: [...a.tabs].reverse() }), false);
  assert.equal(sameSavedTabs(a, { ...a, tabs: [{ ...a.tabs[0]!, name: 'b' }, a.tabs[1]!] }), false);
  assert.equal(sameSavedTabs(a, { ...a, tabs: [{ ...a.tabs[0]!, folder: '/x' }, a.tabs[1]!] }), false);
  assert.equal(sameSavedTabs(a, { ...a, tabs: [a.tabs[0]!] }), false);
});

test('al reabrir, la misma shell si sigue; si no, la de una pestaña nueva, avisando', () => {
  const shells: ShellSpec[] = [
    { id: 'powershell', label: 'Windows PowerShell', file: 'C:\\Windows\\powershell.exe', args: [], preferred: true },
    { id: 'git-bash', label: 'Git Bash', file: bash.file, args: [], preferred: false },
    { id: 'custom:otra', label: 'otra', file: 'D:\\bin\\bash.exe', args: [], preferred: false },
  ];
  assert.deepEqual(pickRestoredShell(shells, bash, null, null), { shell: shells[1], replaced: false });
  // Cambió el id pero sigue la misma ruta.
  assert.deepEqual(pickRestoredShell(shells, { id: 'custom:vieja', file: 'D:\\bin\\bash.exe' }, null, null), {
    shell: shells[2],
    replaced: false,
  });
  assert.deepEqual(pickRestoredShell(shells, pwsh, bash, null), { shell: shells[1], replaced: true });
  assert.deepEqual(pickRestoredShell(shells, pwsh, null, null), { shell: shells[0], replaced: true });
  assert.equal(pickRestoredShell([], pwsh, null, null), null);
});

test('sameFolder: en Windows sin mayúsculas, con las dos barras y sin la barra final', () => {
  assert.equal(sameFolder('C:\\Proyecto', 'c:/proyecto/', 'win32'), true);
  assert.equal(sameFolder('C:\\', 'c:/', 'win32'), true);
  assert.equal(sameFolder('C:\\', 'C:', 'win32'), false);
  assert.equal(sameFolder('C:\\proyecto', 'C:\\proyecto2', 'win32'), false);
  assert.equal(sameFolder('/Users/eze/Src/', '/users/eze/src', 'darwin'), true);
  assert.equal(sameFolder('/home/eze/Src', '/home/eze/src', 'linux'), false);
  assert.equal(sameFolder('/home/eze/src/', '/home/eze/src', 'linux'), true);
  assert.equal(sameFolder('/', '/', 'linux'), true);
});

test('abrir con una carpeta usa la primera pestaña reabierta que arrancaba ahí', () => {
  const saved = normalizeSavedTabs({
    tabs: [
      { shell: bash, folder: null },
      { shell: pwsh, folder: 'C:\\otra' },
      { shell: bash, folder: 'C:\\Proyecto' },
      { shell: pwsh, folder: 'C:\\proyecto' },
    ],
  });
  assert.equal(restoredTabInFolder(saved, 'c:\\proyecto\\', 'win32'), 2);
  assert.equal(restoredTabInFolder(saved, 'C:\\nada', 'win32'), -1);
  assert.equal(restoredTabInFolder(emptySavedTabs(), 'C:\\proyecto', 'win32'), -1);
});
