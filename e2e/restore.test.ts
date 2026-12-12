// Reabrir las pestañas de la última vez («Al abrir: las pestañas de la última
// vez») y «Abrir con Villotty», en la app real: se cierra la ventana con
// pestañas abiertas y se vuelve a abrir con la misma carpeta de datos, con
// carpeta y sin ella; y se abre otra vez con la app abierta.
//
// Necesita `npm run build`.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import {
  activeBox,
  closeVillotty,
  launchVillotty,
  openAgain,
  quitVillotty,
  screenText,
  waitForQuietScreen,
  waitForScreen,
  waitUntil,
  type Villotty,
} from './harness.ts';

const limit = { timeout: 240_000 };
const MARK = 'villotty-marca-reabrir.txt';
const OTHER_MARK = 'villotty-marca-otra.txt';

let current: Villotty | undefined;

after(async () => {
  await closeVillotty(current);
});

async function waitForBox(villotty: Villotty): Promise<void> {
  const box = activeBox(villotty.page);
  await box.waitFor({ state: 'visible', timeout: 30_000 });
  await waitUntil(villotty, () => box.isEnabled(), 30_000, 'el cuadro no se habilitó');
}

async function waitForTabCount(villotty: Villotty, count: number, what: string): Promise<void> {
  const tabs = villotty.page.locator('#tablist .tab');
  await waitUntil(villotty, async () => (await tabs.count()) === count, 15_000, what, async () => `pestañas: ${await tabs.count()}`);
}

/** Escribe `ls` en la pestaña visible y espera ver ese archivo: la consola arrancó en su carpeta. */
async function listShows(villotty: Villotty, file: string, what: string): Promise<void> {
  await waitForBox(villotty);
  await waitForScreen(villotty, (text) => text.trim() !== '', 30_000, 'la consola no mostró nada');
  await waitForQuietScreen(villotty);
  await activeBox(villotty.page).pressSequentially('ls');
  await activeBox(villotty.page).press('Enter');
  await waitForScreen(villotty, (text) => text.includes(file), 15_000, what);
}

test('las pestañas se reabren con su shell, su nombre, su carpeta y la activa', limit, async () => {
  // Primera vez: abierta con una carpeta, como «Abrir con Villotty».
  const first = await launchVillotty({ settings: { startup: 'tabs' } });
  current = first;
  fs.writeFileSync(path.join(first.folder, MARK), 'x\n', 'utf8');
  const tabs = first.page.locator('#tablist .tab');
  await waitForBox(first);
  await waitForTabCount(first, 1, 'no arrancó con una consola');
  const shell = await first.page.locator('.pane:not([hidden]) select.shell').inputValue();

  await first.page.locator('#tab-new').click();
  await waitForTabCount(first, 2, 'el «+» no abrió una pestaña');
  await waitForBox(first);
  await tabs.nth(1).locator('.tab-title').dblclick();
  const rename = tabs.nth(1).locator('.tab-rename');
  await rename.waitFor({ state: 'visible', timeout: 5_000 });
  await rename.fill('servidor');
  await rename.press('Enter');
  await first.page.locator('#tab-new').click();
  await waitForTabCount(first, 3, 'el «+» no abrió la tercera pestaña');
  await waitForBox(first);
  await tabs.nth(1).locator('.tab-title').click();
  await waitUntil(first, async () => (await tabs.nth(1).getAttribute('aria-selected')) === 'true', 5_000, 'el clic no activó la pestaña');

  await quitVillotty(first);
  const saved = JSON.parse(fs.readFileSync(path.join(first.userData, 'tabs.json'), 'utf8')) as {
    tabs: { shell: { id: string }; name: string | null; folder: string | null }[];
    active: number;
  };
  assert.equal(saved.tabs.length, 3, `tabs.json: ${JSON.stringify(saved)}`);
  assert.equal(saved.active, 1);
  assert.deepEqual(saved.tabs.map((tab) => tab.name), [null, 'servidor', null]);
  assert.ok(saved.tabs.every((tab) => tab.shell.id === shell && tab.folder === first.folder), JSON.stringify(saved));

  // Segunda vez: sin carpeta, como desde el menú Inicio. Vuelven las tres.
  const second = await launchVillotty({
    userData: first.userData,
    folder: first.folder,
    withoutFolderArgument: true,
    settings: { startup: 'tabs' },
  });
  current = second;
  const reopened = second.page.locator('#tablist .tab');
  await waitForTabCount(second, 3, 'no se reabrieron las tres pestañas');
  await waitForBox(second);
  assert.equal(await reopened.nth(1).getAttribute('aria-selected'), 'true', 'no quedó activa la que lo estaba');
  assert.equal(await reopened.nth(1).locator('.tab-title').textContent(), 'servidor', 'no volvió el nombre propio');
  assert.equal(await second.page.locator('.pane:not([hidden]) select.shell').inputValue(), shell, 'cambió la shell');
  assert.ok((await second.page.title()).includes('servidor'), `el título de la ventana: ${await second.page.title()}`);
  // La consola arranca en la carpeta guardada: `ls` muestra la marca.
  await listShows(second, MARK, 'la consola reabierta no arrancó en su carpeta');

  // Cerrar una y salir: la próxima vez vuelven dos.
  await reopened.nth(0).locator('.tab-close').click();
  await waitForTabCount(second, 2, 'la × no cerró la pestaña');
  await quitVillotty(second);
  const reduced = JSON.parse(fs.readFileSync(path.join(first.userData, 'tabs.json'), 'utf8')) as typeof saved;
  assert.deepEqual(reduced.tabs.map((tab) => tab.name), ['servidor', null], JSON.stringify(reduced));
  assert.equal(reduced.active, 0);

  // «Abrir con Villotty» en otra carpeta: vuelven las dos y, además, una
  // consola en esa carpeta, al final y activa.
  const otherFolder = path.join(first.folder, 'otra');
  fs.mkdirSync(otherFolder);
  fs.writeFileSync(path.join(otherFolder, OTHER_MARK), 'x\n', 'utf8');
  const third = await launchVillotty({ userData: first.userData, folder: otherFolder, settings: { startup: 'tabs' } });
  current = third;
  const all = third.page.locator('#tablist .tab');
  await waitForTabCount(third, 3, 'con una carpeta no quedaron las reabiertas más la nueva');
  assert.equal(await all.nth(2).getAttribute('aria-selected'), 'true', 'la consola de la carpeta no quedó activa');
  assert.equal(await all.nth(0).locator('.tab-title').textContent(), 'servidor');
  await listShows(third, OTHER_MARK, 'la consola nueva no arrancó en la carpeta pedida');

  // El «+» arranca en la carpeta de la pestaña que se está viendo.
  await third.page.locator('#tab-new').click();
  await waitForTabCount(third, 4, 'el «+» no abrió una pestaña');
  await listShows(third, OTHER_MARK, 'el «+» no arrancó en la carpeta de la pestaña activa');

  // Con la app abierta, otra apertura no abre otra ventana: suma una pestaña.
  await openAgain(third, first.folder);
  await waitForTabCount(third, 5, 'abrir otra vez con una carpeta no sumó la pestaña');
  assert.equal(await all.nth(4).getAttribute('aria-selected'), 'true', 'la pestaña de la segunda apertura no quedó activa');
  assert.equal((await third.app.windows()).length, 1, 'la segunda apertura abrió otra ventana');
  await listShows(third, MARK, 'la pestaña de la segunda apertura no arrancó en su carpeta');
  await openAgain(third, null);
  await waitForTabCount(third, 6, 'abrir otra vez sin carpeta no sumó una pestaña');
  await waitForBox(third);
  await quitVillotty(third);

  // Otra vez con la primera carpeta: ya hay una reabierta que arrancaba ahí
  // («servidor»), así que queda esa activa y no se suma otra.
  const fourth = await launchVillotty({ userData: first.userData, folder: first.folder, settings: { startup: 'tabs' } });
  current = fourth;
  await waitForTabCount(fourth, 6, 'no se reabrieron las seis');
  await waitForBox(fourth);
  await fourth.page.waitForTimeout(500);
  const four = fourth.page.locator('#tablist .tab');
  assert.equal(await four.count(), 6, 'se sumó una pestaña repetida para la carpeta');
  assert.equal(await four.nth(0).getAttribute('aria-selected'), 'true', 'no quedó activa la reabierta de esa carpeta');
  await quitVillotty(fourth);

  // «Una consola nueva»: tampoco reabre, aunque haya pestañas guardadas.
  fs.writeFileSync(path.join(first.userData, 'tabs.json'), JSON.stringify(saved), 'utf8');
  const fifth = await launchVillotty({
    userData: first.userData,
    folder: first.folder,
    withoutFolderArgument: true,
    settings: { startup: 'console' },
  });
  current = fifth;
  await waitForBox(fifth);
  await fifth.page.waitForTimeout(500);
  assert.equal(await fifth.page.locator('#tablist .tab').count(), 1, `«Una consola nueva» reabrió pestañas\n${await screenText(fifth.page)}`);
});
