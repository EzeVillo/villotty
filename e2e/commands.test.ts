// Marcas de los comandos sobre la terminal, en la app real (src/core/commands/
// y src/renderer/src/command-marks.ts): un punto por comando con cómo terminó,
// su menú (copiar comando, copiar salida, volver a ejecutar) y Ctrl+↑/↓.
//
// Corre con la consola por defecto de cada sistema (PowerShell en Windows,
// bash en Linux, zsh en Mac), que se abre con shell integration. Necesita
// `npm run build` y `node` en el PATH (para el programa de pantalla completa).

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import {
  activeBox,
  activePane,
  closeVillotty,
  launchVillotty,
  probe,
  root,
  screenText,
  waitForQuietScreen,
  waitUntil,
  type Villotty,
} from './harness.ts';

let villotty: Villotty;
const limit = { timeout: 120_000 };
/** Un comando que sale con código 3 en cualquier shell de las pruebas. */
const FAIL = process.platform === 'win32' ? 'cmd /c exit 3' : '(exit 3)';
const JUMP = process.platform === 'darwin' ? 'Meta' : 'Control';

before(async () => {
  villotty = await launchVillotty();
  fs.copyFileSync(path.join(root, 'scripts', 'tui', 'menu.mjs'), path.join(villotty.folder, 'menu.mjs'));
  await waitForBox();
});

after(async () => {
  await closeVillotty(villotty);
});

async function waitForBox(timeout = 30_000): Promise<void> {
  const box = activeBox(villotty.page);
  await box.waitFor({ state: 'visible', timeout });
  await waitUntil(villotty, () => box.isEnabled(), timeout, 'el cuadro no se habilitó');
}

function dots() {
  return activePane(villotty.page).locator('.cmd-mark .cmd-dot');
}

function dotOf(command: string) {
  return activePane(villotty.page).locator(`.cmd-dot[aria-label^=${JSON.stringify(`${command} — `)}]`).last();
}

function popup() {
  return activePane(villotty.page).locator('.cmd-popup');
}

async function boxHasFocus(): Promise<boolean> {
  return activeBox(villotty.page).evaluate((el) => document.activeElement === el);
}

/** Escribe el comando en el cuadro, lo manda y espera su marca terminada. */
async function run(command: string): Promise<void> {
  const box = activeBox(villotty.page);
  await waitForQuietScreen(villotty);
  await box.pressSequentially(command);
  await box.press('Enter');
  await waitUntil(
    villotty,
    async () => (await dotOf(command).count()) > 0
      && (await dotOf(command).evaluate((dot) => dot.closest('.cmd-mark')?.getAttribute('data-status'))) !== 'running',
    15_000,
    `no apareció la marca terminada de «${command}»`,
    async () => `marcas: ${JSON.stringify(await dots().evaluateAll((all) => all.map((dot) => dot.getAttribute('aria-label'))))}\n${await screenText(villotty.page)}`,
  );
}

async function statusOf(command: string): Promise<string | null> {
  return dotOf(command).evaluate((dot) => dot.closest('.cmd-mark')?.getAttribute('data-status') ?? null);
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function clipboardText(): Promise<string> {
  return villotty.app.evaluate(({ clipboard }) => clipboard.readText());
}

test('cada comando tiene su marca: verde si salió bien, roja con el código si no', limit, async () => {
  const { command } = probe('marca');
  await run(command);
  assert.equal(await statusOf(command), 'ok');
  assert.match((await dotOf(command).getAttribute('aria-label')) ?? '', /Salió bien · \d+,\d s$/);
  await run(FAIL);
  assert.equal(await statusOf(FAIL), 'failed');
  assert.match((await dotOf(FAIL).getAttribute('aria-label')) ?? '', /Código 3/);
  // El punto está en el margen, a la izquierda de la terminal, y se puede tocar.
  const dotBox = await dotOf(FAIL).boundingBox();
  const termBox = await activePane(villotty.page).locator('.xterm-screen').boundingBox();
  assert.ok(dotBox && termBox && dotBox.x + dotBox.width <= termBox.x + 1, 'el punto no quedó en el margen');
  if (process.env.VILLOTTY_SHOT) await villotty.page.screenshot({ path: process.env.VILLOTTY_SHOT });
});

test('el menú del punto copia el comando y la salida, y devuelve el foco al cuadro', limit, async () => {
  const { command, output } = probe('copiar');
  await run(command);
  await dotOf(command).click();
  await waitUntil(villotty, () => popup().isVisible(), 5_000, 'no se abrió el menú del comando');
  assert.equal(await popup().locator('.cmd-popup-command').textContent(), command);
  assert.match((await popup().locator('.cmd-popup-status').textContent()) ?? '', /Salió bien/);
  await popup().getByRole('button', { name: 'Copiar salida' }).click();
  await waitUntil(villotty, async () => (await clipboardText()).trim() === output, 5_000, 'no se copió la salida', clipboardText);
  assert.equal(await popup().isVisible(), false, 'el menú quedó abierto');
  await waitUntil(villotty, boxHasFocus, 5_000, 'el foco no volvió al cuadro');

  await dotOf(command).click();
  await popup().getByRole('button', { name: 'Copiar comando' }).click();
  await waitUntil(villotty, async () => (await clipboardText()) === command, 5_000, 'no se copió el comando', clipboardText);

  // Escape cierra sin hacer nada.
  await dotOf(command).click();
  await waitUntil(villotty, () => popup().isVisible(), 5_000, 'no se abrió el menú');
  await villotty.page.keyboard.press('Escape');
  await waitUntil(villotty, async () => !(await popup().isVisible()), 5_000, 'Escape no cerró el menú');
  await waitUntil(villotty, boxHasFocus, 5_000, 'el foco no volvió al cuadro');
});

test('«Volver a ejecutar» corre el comando otra vez', limit, async () => {
  const { command } = probe('otra-vez');
  await run(command);
  await dotOf(command).click();
  await popup().getByRole('button', { name: 'Volver a ejecutar' }).click();
  await waitUntil(
    villotty,
    async () => (await activePane(villotty.page).locator(`.cmd-dot[aria-label^=${JSON.stringify(`${command} — `)}]`).count()) === 2,
    15_000,
    'no apareció la marca del comando vuelto a ejecutar',
    async () => screenText(villotty.page),
  );
  assert.equal(await activeBox(villotty.page).inputValue(), '');
});

test('Ctrl+↑ y Ctrl+↓ saltan de un comando al otro', limit, async () => {
  const { page } = villotty;
  const long = process.platform === 'win32' ? '1..80' : 'seq 80';
  // Su prompt sale de la vista antes de dibujarse: xterm.js sólo arma la marca de una fila visible.
  await waitForQuietScreen(villotty);
  await activeBox(page).pressSequentially(long);
  await activeBox(page).press('Enter');
  await waitForQuietScreen(villotty);
  const last = probe('ultimo').command;
  await run(last);
  const firstRow = async () => (await screenText(page)).split('\n')[0] ?? '';
  assert.doesNotMatch(await firstRow(), new RegExp(escape(long)), 'la salida no alcanzó para desplazar');
  await activeBox(page).press(`${JUMP}+ArrowUp`);
  // Arriba de todo queda la fila del comando largo.
  await waitUntil(villotty, async () => (await firstRow()).includes(long), 5_000, 'Ctrl+↑ no llevó al comando anterior', firstRow);
  await waitUntil(villotty, async () => (await statusOf(long)) === 'ok', 5_000, 'la marca del comando largo no se ve o no salió bien');
  assert.equal(await activeBox(page).inputValue(), '', 'el atajo escribió en el cuadro');
  assert.equal(await dotOf(last).isVisible(), false, 'la vista no se movió');
  await activeBox(page).press(`${JUMP}+ArrowDown`);
  await waitUntil(villotty, () => dotOf(last).isVisible(), 5_000, 'Ctrl+↓ no volvió al final');
});

test('un programa de pantalla completa tapa las marcas; al salir vuelven', limit, async () => {
  const { page } = villotty;
  const visibleDots = () => dots().evaluateAll((all) => all.filter((dot) => dot.getClientRects().length > 0).length);
  await waitUntil(villotty, async () => (await visibleDots()) > 0, 5_000, 'no hay marcas a la vista');
  const box = activeBox(page);
  await waitForQuietScreen(villotty);
  await box.pressSequentially('node menu.mjs');
  await box.press('Enter');
  const inDirect = () => activePane(page).evaluate((pane) => pane.classList.contains('direct'));
  await waitUntil(villotty, inDirect, 15_000, 'la app no entró sola en modo directo', async () => screenText(page));
  await waitUntil(villotty, async () => (await visibleDots()) === 0, 5_000, 'las marcas quedaron sobre el programa');
  await page.keyboard.press('q');
  await waitForBox();
  await waitUntil(villotty, async () => (await visibleDots()) > 0, 10_000, 'no volvieron las marcas');
});

test('clear borra las marcas anteriores', limit, async () => {
  await run(probe('antes-de-clear').command);
  const box = activeBox(villotty.page);
  await waitForQuietScreen(villotty);
  await box.pressSequentially('clear');
  await box.press('Enter');
  await waitUntil(villotty, async () => (await dots().count()) === 0, 10_000, 'clear no borró las marcas');
  await run(probe('despues-de-clear').command);
  assert.equal(await dots().count(), 1);
});

test('la copia limpia no une la línea del comando con su salida ni la salida con el prompt siguiente', limit, async () => {
  // Una salida de una sola palabra casi tan ancha como la consola: sin las
  // marcas, la copia limpia la tomaría por la continuación de la línea del
  // comando (la palabra no entraba en lo que quedaba) y le pegaría el prompt.
  const size = 'node -e "console.log(\'cols-\'+process.stdout.columns)"';
  await run(size);
  const cols = Number(/cols-(\d+)/.exec(await screenText(villotty.page))?.[1]);
  assert.ok(cols > 40, `no se leyó el ancho de la consola: ${cols}`);
  const word = 'a'.repeat(cols - 2);
  const command = `node -e "console.log('a'.repeat(${cols - 2}))"`;
  await run(command);
  await waitForQuietScreen(villotty);
  const send = (what: string) =>
    villotty.app.evaluate(({ BrowserWindow }, what) => BrowserWindow.getAllWindows()[0]?.webContents.send('menu:command', what), what);
  await villotty.app.evaluate(({ clipboard }) => clipboard.writeText(''));
  await send('selectAll');
  await send('copy');
  await waitUntil(villotty, async () => (await clipboardText()).includes(word), 5_000, 'no se copió la pantalla', clipboardText);
  const lines = (await clipboardText()).split('\n');
  assert.ok(lines.includes(word), `la salida no quedó sola en su línea:\n${lines.join('\n')}`);
  assert.ok(lines.some((line) => line.endsWith(command)), `la línea del comando no quedó sola:\n${lines.join('\n')}`);
});
