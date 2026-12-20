// Actualizaciones: busca `update.json` del último release, baja la versión
// nueva con electron-updater donde se puede instalar sola y le cuenta a las
// ventanas qué mostrar (src/core/updates.ts decide qué).
//
// VILLOTTY_UPDATE_URL cambia de dónde se leen `update.json` y los
// `latest*.yml` (una carpeta servida por HTTP, para probar); `off` apaga la
// búsqueda. Sin la variable, sólo busca la app empaquetada.

import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, net, shell } from 'electron';
import type { AppUpdater } from 'electron-updater';
import {
  checkInterval,
  downloadPage,
  firstCheckDelay,
  installMode,
  isNsisUninstaller,
  readUpdatePolicy,
  updateFeed,
  updateNeed,
  type InstallMode,
  type UpdateCommand,
  type UpdateState,
} from '../core/updates.ts';
import { channels } from '../shared/channels.ts';

let state: UpdateState | null = null;
let updater: AppUpdater | null = null;
let checking = false;
let downloading = false;

function feed(): string | null {
  const override = process.env.VILLOTTY_UPDATE_URL;
  if (override === 'off') return null;
  if (override) return override.endsWith('/') ? override : `${override}/`;
  return app.isPackaged ? updateFeed : null;
}

function currentInstallMode(): InstallMode {
  const folder = path.dirname(process.execPath);
  return installMode({
    platform: process.platform,
    packaged: app.isPackaged,
    installed: process.platform === 'win32' && hasUninstaller(folder),
    appImage: process.platform === 'linux' && Boolean(process.env.APPIMAGE),
  });
}

function hasUninstaller(folder: string): boolean {
  try {
    return fs.readdirSync(folder).some(isNsisUninstaller);
  } catch {
    return false;
  }
}

/** El estado actual, para una ventana que recién arranca. */
export function updateState(): UpdateState | null {
  return state;
}

function publish(next: UpdateState | null): void {
  state = next;
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channels.updateChanged, state);
  }
}

function patch(changes: Partial<UpdateState>): void {
  if (state) publish({ ...state, ...changes });
}

async function fetchPolicy(base: string): Promise<unknown> {
  const response = await net.fetch(`${base}update.json`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  });
  // Un release sin update.json (los anteriores a esta función) no anuncia nada.
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`update.json: HTTP ${response.status}`);
  return response.json();
}

async function loadUpdater(base: string): Promise<AppUpdater> {
  if (updater) return updater;
  const { autoUpdater } = (await import('electron-updater')).default;
  autoUpdater.autoDownload = false;
  // «Más tarde» con la versión ya bajada: se instala al cerrar la app.
  autoUpdater.autoInstallOnAppQuit = true;
  // Los instaladores tienen siempre el mismo nombre (la landing los enlaza
  // así): el .blockmap «viejo» que buscaría la descarga diferencial sería el
  // nuevo. Se baja entero.
  autoUpdater.disableDifferentialDownload = true;
  // El instalador es el completo, no el «web installer» de NSIS.
  autoUpdater.disableWebInstaller = true;
  autoUpdater.setFeedURL({ provider: 'generic', url: base });
  autoUpdater.on('download-progress', (progress) => {
    patch({ download: 'downloading', percent: progress.percent });
  });
  autoUpdater.on('update-downloaded', (info) => {
    patch({ download: 'ready', percent: 100, version: info.version });
  });
  updater = autoUpdater;
  return autoUpdater;
}

async function download(base: string): Promise<void> {
  if (downloading || !state || state.install !== 'auto' || state.download === 'ready') return;
  downloading = true;
  patch({ download: 'downloading', percent: 0 });
  try {
    const autoUpdater = await loadUpdater(base);
    const result = await autoUpdater.checkForUpdates();
    if (!result?.isUpdateAvailable) throw new Error('electron-updater: no newer version in latest.yml');
    await autoUpdater.downloadUpdate();
    // Normalmente `update-downloaded` ya la marcó lista.
    if (updateState()?.download !== 'ready') patch({ download: 'ready', percent: 100 });
  } catch (error) {
    console.error('update: download failed', error);
    patch({ download: 'failed' });
  } finally {
    downloading = false;
  }
}

async function check(): Promise<void> {
  const base = feed();
  if (!base || checking) return;
  // Ya bajada: queda esperando el reinicio. Si después sale otra, la ve la
  // próxima vez que se abra la app.
  if (state?.download === 'ready') return;
  checking = true;
  try {
    const policy = readUpdatePolicy(await fetchPolicy(base));
    if (!policy) return;
    const current = app.getVersion();
    const need = updateNeed(current, policy);
    if (need.kind === 'none') return;
    const install = currentInstallMode();
    const sameVersion = state?.version === need.version;
    publish({
      version: need.version,
      current,
      required: need.kind === 'required',
      install,
      download: sameVersion && state ? state.download : 'pending',
      percent: sameVersion && state ? state.percent : 0,
    });
    if (install === 'auto' && state?.download !== 'downloading') await download(base);
  } catch (error) {
    // Sin conexión o GitHub caído: se vuelve a intentar en la próxima vuelta.
    console.error('update: check failed', error);
  } finally {
    checking = false;
  }
}

export function runUpdateCommand(command: UpdateCommand): void {
  switch (command) {
    case 'restart':
      if (updater && state?.download === 'ready') {
        // Silenciosa y vuelve a abrir la app. Las ventanas se cierran antes
        // (y guardan sus pestañas como al cerrar con la ×).
        updater.quitAndInstall(true, true);
      }
      return;
    case 'download':
      void shell.openExternal(downloadPage);
      return;
    case 'retry': {
      const base = feed();
      if (base) void download(base);
      return;
    }
    case 'quit':
      app.quit();
      return;
  }
}

/** Busca al rato de abrir y después cada tanto, mientras la app esté abierta. */
export function startUpdateChecks(): void {
  if (!feed()) return;
  setTimeout(() => void check(), firstCheckDelay);
  setInterval(() => void check(), checkInterval).unref();
}
