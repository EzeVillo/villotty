// Prueba de humo de la app real: abre Electron sobre el build de `out/`,
// deja que arranque la consola por defecto del sistema y escribe un comando
// en el cuadro. Pasa si la salida del comando aparece en la vista.
//
// Corre en Windows (Windows PowerShell), Mac ($SHELL, zsh o bash) y Linux
// ($SHELL; en Docker y en CI, bash). Necesita `npm run build` antes.
// En Linux sin pantalla va bajo `xvfb-run`.
//
// Con VILLOTTY_E2E_EXECUTABLE abre la app empaquetada en vez del build
// (por ejemplo release/linux-unpacked/villotty). Así se comprueba que
// node-pty carga desde app.asar.unpacked en cada sistema.
//
// El arranque y las esperas están en harness.ts.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { activeBox, closeVillotty, launchVillotty, probe, waitForScreen, waitUntil, type Villotty } from './harness.ts';

let villotty: Villotty;

before(async () => {
  villotty = await launchVillotty();
});

after(async () => {
  await closeVillotty(villotty);
});

test('abre la ventana con una consola', async () => {
  const { page } = villotty;
  await activeBox(page).waitFor({ state: 'visible', timeout: 30_000 });
  assert.equal(await page.locator('#boot-error').isHidden(), true, 'la app mostró el error de arranque');
  const shell = await page.locator('.pane:not([hidden]) select.shell').inputValue();
  assert.notEqual(shell, '', 'no hay una shell elegida');
  // El prompt de la shell: cualquier texto en la grilla.
  await waitForScreen(villotty, (text) => text.trim() !== '', 30_000, 'la consola no mostró nada');
});

test('lo escrito en el cuadro llega a la consola y vuelve la salida', async () => {
  const box = activeBox(villotty.page);
  const { command, output } = probe('eco');
  await box.click();
  await box.pressSequentially(command);
  // El espejo manda el texto en vivo: la línea de la consola tiene que mostrarlo.
  await waitForScreen(villotty, (text) => text.includes('villotty-eco-'), 15_000, 'el texto del cuadro no llegó a la consola');
  await box.press('Enter');
  await waitForScreen(villotty, (text) => text.includes(output), 15_000, 'la salida del comando no apareció');
  assert.equal(await box.inputValue(), '', 'Enter no vació el cuadro');
});

test('la consola arranca en la carpeta pedida', async () => {
  const box = activeBox(villotty.page);
  await box.click();
  // $PWD se expande igual en PowerShell y en sh, también pegado a una palabra.
  await box.pressSequentially('echo villotty-cwd-$PWD');
  await box.press('Enter');
  // La salida empieza con una ruta (C:\… o /…); el comando escrito, con $PWD.
  // El prompt de PowerShell también muestra la carpeta: no alcanza con el nombre.
  const output = new RegExp(`villotty-cwd-(?:[A-Za-z]:)?[\\\\/]\\S*${path.basename(villotty.folder)}`);
  await waitForScreen(villotty, (screen) => output.test(screen.replace(/\n/g, '')), 15_000, `la consola no arrancó en ${villotty.folder}`);
});

test('Apoyo, en Configuración, abre el enlace de Sponsor', async () => {
  const { app, page } = villotty;
  // Sin abrir el navegador: se reemplaza openExternal y se guarda la URL.
  await app.evaluate(({ shell }) => {
    const opened: string[] = [];
    (globalThis as { villottyOpened?: string[] }).villottyOpened = opened;
    shell.openExternal = async (url: string) => {
      opened.push(url);
    };
  });
  await page.locator('#settings-open').click();
  await page.locator('#settings-dialog [data-support="sponsor"]').click();
  const opened = await app.evaluate(() => (globalThis as { villottyOpened?: string[] }).villottyOpened ?? []);
  assert.deepEqual(opened, ['https://github.com/sponsors/EzeVillo']);
  await page.locator('#settings-close').click();
});

// En Linux y Mac la terminal contesta las preguntas del programa (en Windows
// las contesta ConPTY). PowerShell 7 pide la posición del cursor al arrancar:
// si la respuesta no llega, se cuelga. Acá la pide bash y espera 5 segundos.
test('la consola recibe la respuesta a la posición del cursor', { skip: process.platform === 'win32' }, async () => {
  const box = activeBox(villotty.page);
  await box.click();
  await box.pressSequentially(
    "printf '\\033[6n'; IFS= read -rs -d R -t 5 pos && echo villotty-cpr-$((1+1)) || echo villotty-cpr-$((2+2))",
  );
  await box.press('Enter');
  const text = await waitForScreen(
    villotty,
    // El comando escrito no contiene ni «-2» ni «-4»: sólo la salida.
    (screen) => screen.includes('villotty-cpr-2') || screen.includes('villotty-cpr-4'),
    15_000,
    'el comando no terminó',
  );
  assert.ok(text.includes('villotty-cpr-2'), `la respuesta no llegó a la consola\n${text}`);
});

// A la consola sólo llega texto: una imagen pegada (una captura) se guarda en
// un archivo temporal y al cuadro va su ruta, como cuando se suelta un archivo.
test('pegar una imagen pone en el cuadro la ruta de un archivo con esa imagen', async () => {
  // PNG de 1×1.
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  await villotty.app.evaluate(async ({ clipboard, ClipboardItem }, data) => {
    const blob = new Blob([Buffer.from(data, 'base64')], { type: 'image/png' });
    await clipboard.write([new ClipboardItem({ 'image/png': blob })]);
  }, png);
  const box = activeBox(villotty.page);
  await box.click();
  await box.press('ControlOrMeta+V');
  let value = '';
  await waitUntil(
    villotty,
    async () => {
      value = await box.inputValue();
      return value.includes('.png');
    },
    10_000,
    'el cuadro no recibió la ruta de la imagen',
    async () => JSON.stringify(value),
  );
  const found = /["']?([^"']*villotty-[\d-]+\.png)["']?/.exec(value);
  assert.ok(found, `el cuadro no recibió la ruta de la imagen: ${JSON.stringify(value)}`);
  const file = found[1]!;
  try {
    assert.ok(fs.existsSync(file), `no existe ${file}`);
    assert.ok(fs.readFileSync(file).subarray(1, 4).toString('latin1') === 'PNG', 'el archivo no es un PNG');
  } finally {
    fs.rmSync(file, { force: true });
  }
  // Ctrl+Z deshace el pegado en un paso.
  await box.press('ControlOrMeta+Z');
  assert.equal(await box.inputValue(), '', 'Ctrl+Z no deshizo el pegado');
});
