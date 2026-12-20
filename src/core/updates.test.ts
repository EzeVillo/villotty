import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compareVersions,
  installMode,
  isNsisUninstaller,
  isUpdateCommand,
  readUpdatePolicy,
  readUpdateState,
  updateNeed,
  updatePrompt,
  type UpdateState,
} from './updates.ts';

test('las versiones se ordenan como semver', () => {
  assert.equal(compareVersions('0.0.1', '0.0.2'), -1);
  assert.equal(compareVersions('0.1.0', '0.0.9'), 1);
  assert.equal(compareVersions('1.10.0', '1.9.0'), 1);
  assert.equal(compareVersions('v1.2.3', '1.2.3'), 0);
  assert.equal(compareVersions('1.2.3+build.5', '1.2.3'), 0);
});

test('una versión previa va antes que la final', () => {
  assert.equal(compareVersions('1.0.0-beta.1', '1.0.0'), -1);
  assert.equal(compareVersions('1.0.0-beta.2', '1.0.0-beta.10'), -1);
  assert.equal(compareVersions('1.0.0-alpha', '1.0.0-alpha.1'), -1);
  assert.equal(compareVersions('1.0.0-1', '1.0.0-alpha'), -1);
  assert.equal(compareVersions('1.0.0-rc.1', '1.0.0-beta.9'), 1);
});

test('lo que no es una versión no se compara', () => {
  assert.equal(compareVersions('1.2', '1.2.0'), null);
  assert.equal(compareVersions('01.2.3', '1.2.3'), null);
  assert.equal(compareVersions('latest', '1.0.0'), null);
});

test('update.json: versión obligatoria, mínima opcional', () => {
  assert.deepEqual(readUpdatePolicy({ version: '0.0.3', minimumVersion: '0.0.2' }), {
    version: '0.0.3',
    minimumVersion: '0.0.2',
  });
  assert.deepEqual(readUpdatePolicy({ version: '0.0.3' }), { version: '0.0.3', minimumVersion: '0.0.0' });
  assert.equal(readUpdatePolicy({ version: 'nueva' }), null);
  assert.equal(readUpdatePolicy({ version: '0.0.3', minimumVersion: 3 }), null);
  assert.equal(readUpdatePolicy(null), null);
  assert.equal(readUpdatePolicy('0.0.3'), null);
});

test('una versión más nueva es opcional si la de la app llega a la mínima', () => {
  const policy = { version: '0.0.3', minimumVersion: '0.0.2' };
  assert.deepEqual(updateNeed('0.0.2', policy), { kind: 'optional', version: '0.0.3' });
  assert.deepEqual(updateNeed('0.0.3', policy), { kind: 'none' });
  assert.deepEqual(updateNeed('0.0.4', policy), { kind: 'none' });
});

test('más vieja que la mínima, hay que actualizar', () => {
  assert.deepEqual(updateNeed('0.0.1', { version: '0.0.3', minimumVersion: '0.0.2' }), {
    kind: 'required',
    version: '0.0.3',
  });
  // La mínima puede ser el mismo release: «esta versión es obligatoria».
  assert.deepEqual(updateNeed('0.0.2', { version: '0.0.3', minimumVersion: '0.0.3' }), {
    kind: 'required',
    version: '0.0.3',
  });
});

test('una mínima que todavía no está publicada no obliga a nada', () => {
  assert.deepEqual(updateNeed('0.0.1', { version: '0.0.2', minimumVersion: '0.0.5' }), {
    kind: 'optional',
    version: '0.0.2',
  });
});

test('una versión de la app que no se entiende no busca nada', () => {
  assert.deepEqual(updateNeed('dev', { version: '0.0.2', minimumVersion: '0.0.2' }), { kind: 'none' });
});

test('se instala sola con el instalador de Windows y el AppImage', () => {
  const base = { packaged: true, installed: false, appImage: false };
  assert.equal(installMode({ ...base, platform: 'win32', installed: true }), 'auto');
  assert.equal(installMode({ ...base, platform: 'win32' }), 'manual');
  assert.equal(installMode({ ...base, platform: 'linux', appImage: true }), 'auto');
  assert.equal(installMode({ ...base, platform: 'linux' }), 'manual');
  assert.equal(installMode({ ...base, platform: 'darwin', installed: true }), 'manual');
  assert.equal(installMode({ ...base, platform: 'win32', installed: true, packaged: false }), 'manual');
});

test('el desinstalador de NSIS se reconoce por su nombre, sea cual sea el de la app', () => {
  assert.equal(isNsisUninstaller('Uninstall Villotty.exe'), true);
  assert.equal(isNsisUninstaller('uninstall villotty.EXE'), true);
  assert.equal(isNsisUninstaller('Villotty.exe'), false);
  assert.equal(isNsisUninstaller('Uninstall Villotty.exe.bak'), false);
});

const state: UpdateState = {
  version: '0.0.3',
  current: '0.0.2',
  required: false,
  install: 'auto',
  download: 'pending',
  percent: 0,
};

test('el estado que llega por IPC se revisa', () => {
  assert.deepEqual(readUpdateState({ ...state, percent: 42.7 }), { ...state, percent: 42 });
  assert.deepEqual(readUpdateState({ ...state, percent: 140 }), { ...state, percent: 100 });
  assert.equal(readUpdateState({ ...state, version: 'x' }), null);
  assert.equal(readUpdateState({ ...state, install: 'solo' }), null);
  assert.equal(readUpdateState({ ...state, download: 'listo' }), null);
  assert.equal(readUpdateState({ ...state, required: 'sí' }), null);
  assert.equal(readUpdateState(null), null);
});

test('sólo los comandos conocidos llegan al proceso principal', () => {
  assert.equal(isUpdateCommand('restart'), true);
  assert.equal(isUpdateCommand('later'), false);
  assert.equal(isUpdateCommand('toString'), false);
});

function actions(prompt: ReturnType<typeof updatePrompt>): string[] {
  return prompt?.buttons.map((button) => (button.enabled ? button.action : `(${button.action})`)) ?? [];
}

test('opcional que se instala sola: no molesta hasta que está lista', () => {
  assert.equal(updatePrompt({ ...state, download: 'pending' }), null);
  assert.equal(updatePrompt({ ...state, download: 'downloading', percent: 30 }), null);
  const ready = updatePrompt({ ...state, download: 'ready' });
  assert.equal(ready?.modal, false);
  assert.equal(ready?.message, 'update.ready');
  assert.equal(ready?.detail, 'update.readyLater');
  assert.deepEqual(actions(ready), ['restart', 'later']);
});

test('opcional que no se pudo bajar o que se instala a mano: la página de descarga', () => {
  assert.deepEqual(actions(updatePrompt({ ...state, download: 'failed' })), ['download', 'later']);
  const manual = updatePrompt({ ...state, install: 'manual' });
  assert.equal(manual?.message, 'update.available');
  assert.deepEqual(actions(manual), ['download', 'later']);
});

test('obligatoria: un diálogo sin «Más tarde»', () => {
  const required = { ...state, required: true };
  const downloading = updatePrompt({ ...required, download: 'downloading', percent: 40 });
  assert.equal(downloading?.modal, true);
  assert.equal(downloading?.title, 'update.required.title');
  assert.equal(downloading?.detail, 'update.downloading');
  assert.equal(downloading?.params.percent, 40);
  assert.deepEqual(actions(downloading), ['(restart)', 'quit']);
  assert.deepEqual(actions(updatePrompt({ ...required, download: 'ready' })), ['restart', 'quit']);
  assert.deepEqual(actions(updatePrompt({ ...required, download: 'failed' })), ['retry', 'download', 'quit']);
  const manual = updatePrompt({ ...required, install: 'manual' });
  assert.equal(manual?.detail, 'update.required.manual');
  assert.deepEqual(actions(manual), ['download', 'quit']);
});

test('sin estado no se muestra nada', () => {
  assert.equal(updatePrompt(null), null);
});
