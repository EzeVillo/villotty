// Aviso de actualización en la app real, con un update.json servido acá
// (VILLOTTY_UPDATE_URL). Sin el instalador de Windows ni un AppImage la
// versión nueva se baja a mano, así que se ve el aviso de «Descargar»: la
// barra con «Más tarde» si es opcional y el diálogo que no se cierra si es
// obligatoria. «Descargar» no se toca: abriría el navegador.
//
// Necesita `npm run build`.

import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { activeBox, closeVillotty, launchVillotty, waitUntil, type Villotty } from './harness.ts';

const limit = { timeout: 120_000 };

/** Retiene el cierre de la app; vive en el proceso principal de Electron. */
interface QuitHold {
  requested: boolean;
  release(): unknown;
}

let policy: Record<string, string> = {};
let server: http.Server;
let feed = '';
let current: Villotty | undefined;

before(async () => {
  server = http.createServer((request, response) => {
    if (request.url === '/update.json') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(policy));
      return;
    }
    response.writeHead(404);
    response.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  feed = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});

after(async () => {
  await closeVillotty(current);
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function waitForBox(villotty: Villotty): Promise<void> {
  const box = activeBox(villotty.page);
  await box.waitFor({ state: 'visible', timeout: 30_000 });
  await waitUntil(villotty, () => box.isEnabled(), 30_000, 'el cuadro no se habilitó');
}

test('sin conexión no aparece nada y la app se usa igual', limit, async () => {
  // Un puerto que nadie escucha: la conexión se rechaza, como sin internet.
  const closed = http.createServer();
  await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
  const port = (closed.address() as AddressInfo).port;
  await new Promise<void>((resolve) => closed.close(() => resolve()));
  const villotty = await launchVillotty({ updateUrl: `http://127.0.0.1:${port}/` });
  current = villotty;
  const { page } = villotty;
  await waitForBox(villotty);
  await waitUntil(villotty, async () => villotty.logs.join('').includes('update: check failed'), 30_000, 'la búsqueda no terminó');
  assert.equal(await page.locator('#update-bar').isVisible(), false);
  assert.equal(await page.locator('#update-dialog').evaluate((dialog) => (dialog as HTMLDialogElement).open), false);
  await activeBox(page).click();
  await activeBox(page).pressSequentially('hola');
  assert.equal(await activeBox(page).inputValue(), 'hola');
  await closeVillotty(villotty);
  current = undefined;
});

test('una versión nueva opcional: barra con «Descargar» y «Más tarde»', limit, async () => {
  policy = { version: '99.0.0', minimumVersion: '0.0.0' };
  const villotty = await launchVillotty({ updateUrl: feed });
  current = villotty;
  const { page } = villotty;
  await waitForBox(villotty);
  const bar = page.locator('#update-bar');
  await bar.waitFor({ state: 'visible', timeout: 30_000 });
  assert.match(await page.locator('#update-text').innerText(), /99\.0\.0/);
  const buttons = await bar.locator('#update-actions button').evaluateAll((items) =>
    items.map((item) => (item as HTMLElement).dataset.update),
  );
  assert.deepEqual(buttons, ['download', 'later']);
  assert.equal(await page.locator('#update-dialog').evaluate((dialog) => (dialog as HTMLDialogElement).open), false);

  // Se puede seguir usando la consola con la barra arriba.
  await activeBox(page).click();
  await activeBox(page).pressSequentially('hola');
  assert.equal(await activeBox(page).inputValue(), 'hola');

  await bar.locator('[data-update="later"]').click();
  await bar.waitFor({ state: 'hidden' });
  await waitUntil(
    villotty,
    () => activeBox(page).evaluate((box) => box === document.activeElement),
    5_000,
    '«Más tarde» no devolvió el foco al cuadro',
  );
  await closeVillotty(villotty);
  current = undefined;
});

test('una versión obligatoria: diálogo sin «Más tarde» que no deja usar la app', limit, async () => {
  policy = { version: '99.0.0', minimumVersion: '99.0.0' };
  const villotty = await launchVillotty({ updateUrl: feed });
  current = villotty;
  const { page } = villotty;
  await waitForBox(villotty);
  const dialog = page.locator('#update-dialog');
  await dialog.waitFor({ state: 'visible', timeout: 30_000 });
  assert.match(await page.locator('#update-dialog-text').innerText(), /99\.0\.0/);
  const buttons = await dialog.locator('button').evaluateAll((items) =>
    items.map((item) => (item as HTMLElement).dataset.update),
  );
  assert.deepEqual(buttons, ['download', 'quit']);
  assert.equal(await page.locator('#update-bar').isVisible(), false);

  // Esc no lo cierra, los atajos de la app no corren y no se escribe en el cuadro.
  const tabs = await page.locator('#tablist .tab').count();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Shift+T');
  await page.keyboard.type('x');
  await page.waitForTimeout(500);
  assert.equal(await dialog.evaluate((item) => (item as HTMLDialogElement).open), true);
  assert.equal(await page.locator('#tablist .tab').count(), tabs);
  assert.equal(await activeBox(page).inputValue(), '');

  // «Salir» cierra la app. Si se cerrara durante el clic, Playwright podría
  // perder la conexión antes de confirmarlo y la prueba fallaría según quién
  // llegue primero. Por eso el pedido de cierre se retiene y se anota:
  // el clic termina con la app abierta, y después se la cierra de verdad.
  await villotty.app.evaluate(({ app }) => {
    const hold: QuitHold = {
      requested: false,
      release: () => app.removeListener('before-quit', onQuit),
    };
    const onQuit = (event: { preventDefault(): void }): void => {
      event.preventDefault();
      hold.requested = true;
    };
    app.on('before-quit', onQuit);
    (globalThis as { quitHold?: QuitHold }).quitHold = hold;
  });
  try {
    await dialog.locator('[data-update="quit"]').click();
    await waitUntil(
      villotty,
      () => villotty.app.evaluate(() => (globalThis as { quitHold?: QuitHold }).quitHold?.requested === true),
      10_000,
      '«Salir» no pidió cerrar la app',
    );
  } finally {
    // Aunque falle: retenida, la app tampoco se cerraría al terminar la prueba.
    await villotty.app.evaluate(() => (globalThis as { quitHold?: QuitHold }).quitHold?.release());
  }
  await closeVillotty(villotty);
  current = undefined;
});
