// Arranque compartido de las pruebas de la app real: abre Electron sobre el
// build de `out/` (o la app empaquetada con VILLOTTY_E2E_EXECUTABLE) con una
// carpeta de datos propia, y ayuda a mirar la pantalla y esperar cambios.
//
// Cada archivo de `e2e/` abre su propia instancia. La app se abre con una
// carpeta como argumento, como lo hace «Abrir con Villotty» en el menú de una
// carpeta: la consola arranca ahí.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron, type ElectronApplication, type Locator, type Page } from 'playwright-core';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packaged = process.env.VILLOTTY_E2E_EXECUTABLE ? path.resolve(root, process.env.VILLOTTY_E2E_EXECUTABLE) : null;

export interface Villotty {
  readonly app: ElectronApplication;
  readonly page: Page;
  /** Carpeta de datos de la app (settings.json, history.json). */
  readonly userData: string;
  /** Carpeta en la que arranca la consola. */
  readonly folder: string;
  /** Salida del proceso principal y consola del renderer, para los mensajes de error. */
  readonly logs: string[];
}

/**
 * Configuración de arranque: sin pantalla de inicio, directo a la consola
 * por defecto, y en español para que los textos no dependan del sistema.
 * `extra` pisa o agrega campos.
 */
function writeSettings(userData: string, extra: Readonly<Record<string, unknown>> = {}): void {
  const settings = { welcomeSeen: true, startup: 'console', language: 'es', ...extra };
  fs.writeFileSync(path.join(userData, 'settings.json'), `${JSON.stringify(settings)}\n`, 'utf8');
}

export interface LaunchOptions {
  /** Carpeta de datos de una instancia anterior, para reabrir con lo que guardó. */
  readonly userData?: string;
  /** Carpeta de la consola. Por defecto, una temporal nueva. */
  readonly folder?: string;
  /** Sin la carpeta en la línea de comandos, como al abrir la app desde el menú. */
  readonly withoutFolderArgument?: boolean;
  /** Campos de settings.json además de los de siempre. */
  readonly settings?: Readonly<Record<string, unknown>>;
  /**
   * De dónde lee la app update.json (VILLOTTY_UPDATE_URL). Por defecto no
   * busca actualizaciones: la app empaquetada iría a GitHub.
   */
  readonly updateUrl?: string;
}

function launchArgs(userData: string, folder: string | null): string[] {
  const args = packaged ? [`--user-data-dir=${userData}`] : [root, `--user-data-dir=${userData}`];
  // En Docker y en los runners de Ubuntu el sandbox de Chromium no tiene
  // espacios de nombres de usuario. La prueba no necesita el sandbox del SO.
  // El /dev/shm de Docker es chico (64 MB) y Chromium se cae si lo llena.
  if (process.platform === 'linux') args.push('--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage');
  if (folder) args.push(folder);
  return args;
}

/**
 * bash y zsh guardan el historial de las consolas de la prueba en la carpeta
 * temporal ($HISTFILE), no en el de quien corre las pruebas. En Windows no
 * hay equivalente: PSReadLine pide la carpeta AppData al sistema (no mira la
 * variable APPDATA), así que los comandos de la prueba quedan en su historial.
 */
function shellHistoryEnv(userData: string, updateUrl = 'off'): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value;
  }
  env.HISTFILE = path.join(userData, 'shell-history');
  env.VILLOTTY_UPDATE_URL = updateUrl;
  return env;
}

export async function launchVillotty(options: LaunchOptions = {}): Promise<Villotty> {
  if (packaged) {
    assert.ok(fs.existsSync(packaged), `no existe la app empaquetada: ${packaged}`);
  } else {
    assert.ok(fs.existsSync(path.join(root, 'out', 'main', 'index.js')), 'falta el build: correr `npm run build`');
  }
  const userData = options.userData ?? fs.mkdtempSync(path.join(os.tmpdir(), 'villotty-e2e-'));
  const folder = options.folder ?? fs.mkdtempSync(path.join(os.tmpdir(), 'villotty-carpeta-'));
  writeSettings(userData, options.settings);
  const logs: string[] = [];
  const app = await electron.launch({
    args: launchArgs(userData, options.withoutFolderArgument ? null : folder),
    cwd: root,
    env: shellHistoryEnv(userData, options.updateUrl),
    timeout: 60_000,
    ...(packaged ? { executablePath: packaged } : {}),
  });
  app.process().stdout?.on('data', (chunk: Buffer) => logs.push(chunk.toString()));
  app.process().stderr?.on('data', (chunk: Buffer) => logs.push(chunk.toString()));
  const page = await app.firstWindow();
  // Una acción que no puede hacerse (un botón deshabilitado) falla pronto,
  // en vez de esperar los 30 s de Playwright.
  page.setDefaultTimeout(10_000);
  page.on('console', (message) => logs.push(`[renderer] ${message.text()}`));
  page.on('pageerror', (error) => logs.push(`[renderer] ${error.message}`));
  return { app, page, userData, folder, logs };
}

/**
 * Abre la app otra vez con la misma carpeta de datos mientras sigue abierta,
 * como un segundo clic en «Abrir con Villotty». Ese proceso le pasa la carpeta
 * a la instancia abierta y termina enseguida; acá se espera que termine.
 */
export async function openAgain(villotty: Villotty, folder: string | null): Promise<void> {
  const executable = packaged ?? (createRequire(import.meta.url)('electron') as string);
  const child = spawn(executable, launchArgs(villotty.userData, folder), {
    cwd: root,
    env: shellHistoryEnv(villotty.userData),
    stdio: 'ignore',
  });
  const code = await new Promise<number | null>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('la segunda apertura no terminó: no le pasó la carpeta a la app abierta'));
    }, 30_000);
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('exit', (exitCode) => {
      clearTimeout(timer);
      resolve(exitCode);
    });
  });
  assert.equal(code, 0, 'la segunda apertura terminó con error');
}

/**
 * Cierra la ventana como la persona (la ×), para que la app guarde lo que
 * guarda al cerrar, y espera que termine. No borra sus carpetas.
 */
export async function quitVillotty(villotty: Villotty): Promise<void> {
  const exited = new Promise<void>((resolve) => {
    villotty.app.once('close', () => resolve());
  });
  await villotty.app.evaluate(({ BrowserWindow }) => {
    for (const win of BrowserWindow.getAllWindows()) win.close();
  }).catch(() => undefined);
  // En Mac la app sigue abierta sin ventanas.
  if (process.platform === 'darwin') await villotty.app.close().catch(() => undefined);
  await exited;
}

export async function closeVillotty(villotty: Villotty | undefined): Promise<void> {
  if (!villotty) return;
  await villotty.app.close().catch(() => undefined);
  fs.rmSync(villotty.userData, { recursive: true, force: true });
  fs.rmSync(villotty.folder, { recursive: true, force: true });
}

/** La pestaña visible. */
export function activePane(page: Page): Locator {
  return page.locator('.pane:not([hidden])');
}

/** El cuadro de texto de la pestaña visible. */
export function activeBox(page: Page): Locator {
  return activePane(page).locator('.box');
}

/** Texto visible de la grilla de xterm.js (renderer DOM) en la pestaña activa. */
export async function screenText(page: Page): Promise<string> {
  return activePane(page).locator('.xterm-rows').innerText();
}

/**
 * Espera hasta que `check` dé verdadero. Si se acaba el tiempo, falla con
 * `what`, lo que devuelva `detail` y los mensajes de la app.
 */
export async function waitUntil(
  villotty: Villotty,
  check: () => Promise<boolean>,
  timeout: number,
  what: string,
  detail?: () => Promise<string>,
): Promise<void> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check().catch(() => false)) return;
    await villotty.page.waitForTimeout(100);
  }
  const extra = detail ? await detail().catch((error: unknown) => String(error)) : '';
  assert.fail(`${what}\n${extra}\n--- logs ---\n${villotty.logs.join('')}`);
}

export async function waitForScreen(
  villotty: Villotty,
  predicate: (text: string) => boolean,
  timeout: number,
  what: string,
): Promise<string> {
  let text = '';
  await waitUntil(
    villotty,
    async () => {
      text = await screenText(villotty.page);
      return predicate(text);
    },
    timeout,
    what,
    async () => `--- pantalla ---\n${await screenText(villotty.page).catch(() => text)}`,
  );
  return text;
}

/**
 * Espera que la pantalla quede quieta `quiet` ms seguidos: la shell terminó
 * de dibujar el prompt. Como una persona, que escribe cuando lo ve; escribir
 * antes ubica el comienzo de la línea donde el prompt todavía no está. Una
 * pantalla vacía no cuenta: la shell todavía no dibujó nada (PowerShell puede
 * tardar más de 15 s en su primer arranque en una máquina de CI).
 */
export async function waitForQuietScreen(villotty: Villotty, quiet = 400, timeout = 60_000): Promise<void> {
  let last = await screenText(villotty.page).catch(() => '');
  let since = Date.now();
  await waitUntil(
    villotty,
    async () => {
      const text = await screenText(villotty.page);
      if (text !== last) {
        last = text;
        since = Date.now();
        return false;
      }
      return text.trim() !== '' && Date.now() - since >= quiet;
    },
    timeout,
    'la pantalla no se quedó quieta',
    async () => `--- pantalla ---\n${last}`,
  );
}

/**
 * Un `echo` cuya salida no coincide con el comando escrito: el cálculo sólo
 * aparece resuelto en la salida. `villotty-<etiqueta>-42`.
 */
export function probe(label: string): { readonly command: string; readonly output: string } {
  // En PowerShell `$(…)` dentro de una palabra se expande; en sh es `$((…))`.
  const math = process.platform === 'win32' ? '$(6*7)' : '$((6*7))';
  return { command: `echo villotty-${label}-${math}`, output: `villotty-${label}-42` };
}
