// Pruebas de la interfaz en la app real: lo que conecta el núcleo con el DOM
// en tab.ts y renderer.ts (teclas, foco, modo directo, menú de sugerencias,
// historial y pestañas). Las piezas puras tienen sus pruebas en src/core; acá
// se comprueba que estén bien enchufadas.
//
// Corren en orden sobre una sola instancia. Cada prueba empieza con una
// pestaña nueva y sólo esa: si una falla con un programa todavía abierto, la
// siguiente no hereda esa consola. Los programas de prueba son genéricos y se
// copian a la carpeta de la consola para no depender de rutas con espacios ni
// de cómo cita cada shell:
// - e2e/fixtures/completer.mjs: una línea con un menú de completado debajo.
// - scripts/tui/menu.mjs: un menú de pantalla completa que se maneja con teclas.
// - e2e/fixtures/keys.mjs: muestra en hexadecimal lo que le llega por la entrada.
//
// La consola por defecto es la de cada sistema: PowerShell en Windows, bash en
// Linux (Docker) y zsh en Mac. Las tres se abren con shell integration (las
// marcas OSC 133), salvo en la prueba que la apaga.
//
// Necesita `npm run build` y `node` en el PATH (lo ejecuta la shell).

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import {
  activeBox,
  activePane,
  closeVillotty,
  launchVillotty,
  probe,
  root,
  screenText,
  waitForQuietScreen,
  waitForScreen,
  waitUntil,
  type Villotty,
} from './harness.ts';

let villotty: Villotty;

before(async () => {
  villotty = await launchVillotty();
  fs.copyFileSync(path.join(root, 'e2e', 'fixtures', 'completer.mjs'), path.join(villotty.folder, 'completer.mjs'));
  fs.copyFileSync(path.join(root, 'scripts', 'tui', 'menu.mjs'), path.join(villotty.folder, 'menu.mjs'));
  fs.copyFileSync(path.join(root, 'e2e', 'fixtures', 'keys.mjs'), path.join(villotty.folder, 'keys.mjs'));
  await waitForBox();
  await waitUntil(villotty, () => villotty.page.locator('#tab-new').isEnabled(), 30_000, 'la app no terminó de arrancar');
});

beforeEach(async () => {
  await freshConsole();
});

after(async () => {
  await closeVillotty(villotty);
});

/** Límite de cada prueba: un fallo no deja la corrida colgada. */
const limit = { timeout: 120_000 };

/**
 * Deja una sola pestaña, nueva, con la consola por defecto lista y el foco en
 * el cuadro. Cierra Configuración si quedó abierta.
 */
async function freshConsole(): Promise<void> {
  const { page } = villotty;
  if (await page.locator('#settings-dialog').evaluate((dialog) => (dialog as HTMLDialogElement).open)) {
    await page.locator('#settings-close').click();
  }
  if (await page.locator('#home').isVisible()) await page.locator('#home-shells .home-shell.default').click();
  else await page.locator('#tab-new').click();
  const others = page.locator('#tablist .tab[aria-selected="false"] .tab-close');
  while ((await others.count()) > 0) await others.first().click();
  assert.equal(await page.locator('#tablist .tab').count(), 1, 'no quedó una sola pestaña');
  await waitForBox();
  await waitForScreen(villotty, (text) => text.trim() !== '', 30_000, 'la consola nueva no mostró nada');
  await waitForQuietScreen(villotty);
  await waitUntil(villotty, boxHasFocus, 5_000, 'el cuadro de la consola nueva no tomó el foco');
}

/** El cuadro de la pestaña visible está habilitado (la consola está lista y no hay modo directo). */
async function waitForBox(timeout = 30_000): Promise<void> {
  const box = activeBox(villotty.page);
  await box.waitFor({ state: 'visible', timeout });
  await waitUntil(villotty, () => box.isEnabled(), timeout, 'el cuadro no se habilitó');
}

async function inDirect(): Promise<boolean> {
  return activePane(villotty.page).evaluate((pane) => pane.classList.contains('direct'));
}

/** La pestaña visible está en el borrador (volvió al cuadro con un programa que toma cada tecla como orden). */
async function inDraft(): Promise<boolean> {
  return activePane(villotty.page).evaluate((pane) => pane.classList.contains('draft'));
}

async function boxHasFocus(): Promise<boolean> {
  return activeBox(villotty.page).evaluate((box) => document.activeElement === box);
}

async function waitForBoxValue(expected: string, what: string, timeout = 10_000): Promise<void> {
  const box = activeBox(villotty.page);
  await waitUntil(
    villotty,
    async () => (await box.inputValue()) === expected,
    timeout,
    what,
    async () => `cuadro: ${JSON.stringify(await box.inputValue())}\n--- pantalla ---\n${await screenText(villotty.page)}`,
  );
}

/**
 * Escribe un comando en el cuadro y lo manda; espera que vuelva la salida y
 * el prompt. Antes de escribir espera el prompt, como quien teclea.
 */
async function runProbe(label: string): Promise<string> {
  const { command, output } = probe(label);
  const box = activeBox(villotty.page);
  await waitForQuietScreen(villotty);
  await box.pressSequentially(command);
  await box.press('Enter');
  await waitForScreen(villotty, (text) => text.includes(output), 15_000, `no apareció ${output}`);
  await waitForBoxValue('', 'Enter no vació el cuadro');
  await waitForQuietScreen(villotty);
  return command;
}

/** Elige «El cuadro funciona» en Configuración y cierra el diálogo. */
async function setBoxMode(mode: 'console' | 'editor'): Promise<void> {
  const { page } = villotty;
  await page.locator('#settings-open').click();
  await page.locator('#box-mode').selectOption(mode);
  await page.locator('#settings-close').click();
  const file = path.join(villotty.userData, 'settings.json');
  await waitUntil(
    villotty,
    async () => JSON.parse(fs.readFileSync(file, 'utf8')).forwardNavigation === (mode === 'console'),
    10_000,
    `no se guardó «El cuadro funciona: ${mode}»`,
  );
  await waitUntil(villotty, boxHasFocus, 5_000, 'el cuadro no recuperó el foco al cerrar Configuración');
}

test('el menú de sugerencias del programa aparece sobre el cuadro y se elige con un clic', limit, async () => {
  const { page } = villotty;
  const box = activeBox(page);
  await box.pressSequentially('node completer.mjs');
  await box.press('Enter');
  await waitForScreen(villotty, (text) => text.includes('elegir>'), 15_000, 'el programa de prueba no arrancó');
  await waitForBoxValue('', 'Enter no vació el cuadro');

  await box.pressSequentially('vil');
  await waitForScreen(villotty, (text) => text.includes('elegir> vil'), 10_000, 'lo escrito no llegó al programa');
  await box.press('Tab');

  const menu = activePane(page).locator('.menu');
  const options = menu.locator('[role="option"]');
  await waitUntil(
    villotty,
    async () => (await menu.isVisible()) && (await options.count()) === 3,
    10_000,
    'el menú de sugerencias no apareció en la app',
    async () => `--- pantalla ---\n${await screenText(page)}`,
  );
  assert.deepEqual(await options.allTextContents(), ['villotty-alfa', 'villotty-beta', 'villotty-gama']);
  assert.equal(await options.nth(0).getAttribute('aria-selected'), 'true', 'la primera opción no figura elegida');
  assert.ok(await boxHasFocus(), 'el cuadro perdió el foco al abrirse el menú');

  // El clic lleva la selección del programa hasta la opción y la confirma.
  await options.nth(1).click();
  await waitForBoxValue('villotty-beta', 'el cuadro no tomó la opción elegida');
  await waitUntil(villotty, async () => menu.isHidden(), 10_000, 'el menú no se cerró');
  assert.ok(await boxHasFocus(), 'el cuadro perdió el foco al elegir con el mouse');

  await box.press('Enter');
  await waitForScreen(villotty, (text) => text.includes('resultado: villotty-beta'), 10_000, 'el programa no recibió la opción');
  await waitForBoxValue('', 'Enter no vació el cuadro');
  await runProbe('tras-menu');
});

test('un programa de pantalla completa pone la app sola en modo directo y la saca al terminar', limit, async () => {
  const { page } = villotty;
  const box = activeBox(page);
  await box.pressSequentially('node menu.mjs');
  await box.press('Enter');

  await waitUntil(villotty, inDirect, 15_000, 'la app no entró sola en modo directo', async () => screenText(page));
  assert.equal(await activePane(page).locator('.direct-toggle').getAttribute('aria-pressed'), 'true');
  assert.ok(await box.isDisabled(), 'el cuadro sigue habilitado en modo directo');

  // Las teclas van al programa: k baja dos veces hasta «[ Skip ]» y Enter lo elige.
  await page.keyboard.press('k');
  await page.keyboard.press('k');
  await page.keyboard.press('Enter');
  await waitForScreen(villotty, (text) => text.includes('Elegido: [ Skip ]'), 10_000, 'las teclas no llegaron al programa');

  // Un campo de texto con el cursor visible: la app vuelve sola al cuadro.
  await page.keyboard.press('t');
  await waitUntil(villotty, async () => !(await inDirect()), 10_000, 'la app no volvió sola al cuadro en el campo de texto', async () => screenText(page));
  await waitForBox(10_000);
  // Esc vuelve al menú, que esconde el cursor: la app entra sola otra vez.
  await box.press('Escape');
  await waitUntil(villotty, inDirect, 10_000, 'la app no volvió a entrar sola en modo directo', async () => screenText(page));

  // q sale del programa: deja la pantalla alternativa y la app vuelve al cuadro.
  await page.keyboard.press('q');
  await waitUntil(villotty, async () => !(await inDirect()), 10_000, 'la app no salió del modo directo al terminar el programa', async () => screenText(page));
  await waitForBox(10_000);
  await waitUntil(villotty, boxHasFocus, 5_000, 'el cuadro no recuperó el foco');
  await runProbe('tras-tui');
});

// Borrador (spec, punto 3): volver al cuadro a mano con un programa que toma
// cada tecla como una orden. Las letras se quedan en el cuadro y Enter las
// pega todas juntas; sin el modo 2004 no se manda nada.
test('volver al cuadro con un programa de pantalla completa abierto: el cuadro es un borrador y Enter lo pega', limit, async () => {
  const { page } = villotty;
  const box = activeBox(page);
  await box.pressSequentially('node menu.mjs');
  await box.press('Enter');
  await waitUntil(villotty, inDirect, 15_000, 'la app no entró sola en modo directo', async () => screenText(page));
  await page.keyboard.press('Control+Shift+D');
  await waitUntil(villotty, async () => !(await inDirect()), 5_000, 'el atajo no volvió al cuadro');
  await waitForBox(5_000);
  assert.ok(await inDraft(), 'el cuadro no quedó como borrador');
  assert.match(await box.getAttribute('placeholder') ?? '', /Borrador|Draft/);

  // k bajaría una opción y q cerraría el programa: se quedan en el cuadro.
  await box.pressSequentially('kq');
  await waitForQuietScreen(villotty);
  assert.match(await screenText(page), /> \[ Choose the branch \]/, 'una letra del borrador llegó al programa');
  assert.equal(await box.inputValue(), 'kq');
  assert.equal(await inDirect(), false, 'la app volvió sola al modo directo');

  // Enter lo pega entero (no como órdenes) y vuelve al modo directo.
  await box.press('Enter');
  await waitForScreen(villotty, (text) => text.includes('Pegado: kq'), 10_000, 'el borrador no llegó como pegado');
  await waitUntil(villotty, inDirect, 5_000, 'Enter no volvió al modo directo');
  assert.equal(await inDraft(), false);
  assert.equal(await box.inputValue(), '', 'el cuadro no se vació al pegar');
  assert.match(await screenText(page), /> \[ Choose the branch \]/, 'el pegado se tomó como órdenes');

  await page.keyboard.press('q');
  await waitUntil(villotty, async () => !(await inDirect()), 10_000, 'la app no salió del modo directo al terminar el programa', async () => screenText(page));
  await waitForBox(10_000);
  await runProbe('tras-borrador');
});

test('en el borrador, si el programa no acepta pegados, Enter no manda nada', limit, async () => {
  const { page } = villotty;
  const box = activeBox(page);
  await box.pressSequentially('node menu.mjs --sin-pegado');
  await box.press('Enter');
  await waitUntil(villotty, inDirect, 15_000, 'la app no entró sola en modo directo', async () => screenText(page));
  await page.keyboard.press('Control+Shift+D');
  await waitUntil(villotty, async () => !(await inDirect()), 5_000, 'el atajo no volvió al cuadro');
  await waitForBox(5_000);
  assert.ok(await inDraft(), 'el cuadro no quedó como borrador');

  await box.pressSequentially('k');
  await box.press('Enter');
  await waitUntil(
    villotty,
    async () => /2004/.test(await activePane(page).locator('.notice').textContent() ?? ''),
    5_000,
    'no apareció el aviso de que el programa no acepta pegados',
  );
  await waitForQuietScreen(villotty);
  assert.equal(await box.inputValue(), 'k', 'el borrador no se quedó en el cuadro');
  assert.equal(await inDirect(), false);
  assert.match(await screenText(page), /> \[ Choose the branch \]/, 'algo del borrador llegó al programa');

  // Ctrl+C (Cmd+C en Mac) sí llega: cierra el programa, vacía el cuadro y
  // termina el borrador.
  await box.press('ControlOrMeta+C');
  await waitForBoxValue('', 'Ctrl+C no vació el cuadro');
  await waitUntil(villotty, async () => !(await inDraft()), 10_000, 'el borrador no terminó al cerrar el programa', async () => screenText(page));
  await runProbe('tras-sin-pegado');
});

test('el atajo del modo directo manda el teclado al programa y vuelve al cuadro', limit, async () => {
  const { page } = villotty;
  const box = activeBox(page);
  // El atajo de fábrica es Ctrl+Shift+D en todos los sistemas.
  await page.keyboard.press('Control+Shift+D');
  await waitUntil(villotty, inDirect, 5_000, 'el atajo no activó el modo directo');
  assert.ok(await box.isDisabled(), 'el cuadro sigue habilitado en modo directo');
  assert.equal(await activePane(page).locator('.direct-toggle').getAttribute('aria-pressed'), 'true');

  const { command, output } = probe('directo');
  await page.keyboard.type(command);
  await page.keyboard.press('Enter');
  await waitForScreen(villotty, (text) => text.includes(output), 15_000, 'lo tecleado en modo directo no llegó al programa');
  assert.equal(await box.inputValue(), '', 'lo tecleado en modo directo quedó en el cuadro');

  await page.keyboard.press('Control+Shift+D');
  await waitUntil(villotty, async () => !(await inDirect()), 5_000, 'el atajo no volvió al cuadro');
  await waitForBox(5_000);
  await waitUntil(villotty, boxHasFocus, 5_000, 'el cuadro no recuperó el foco al salir del modo directo');

  // El botón de la barra hace lo mismo que el atajo.
  await activePane(page).locator('.direct-toggle').click();
  await waitUntil(villotty, inDirect, 5_000, 'el botón no activó el modo directo');
  await activePane(page).locator('.direct-toggle').click();
  await waitUntil(villotty, async () => !(await inDirect()), 5_000, 'el botón no volvió al cuadro');
  await waitForBox(5_000);
  await runProbe('tras-directo');
});

// ConPTY pide el modo de entrada de Windows (`CSI ? 9001 h`): con él, la
// tecla llega como evento de consola con sus modificadores. Sin él, Ctrl+Enter
// sería un Enter más (0d) para el programa.
test('en Windows, Ctrl+Enter llega al programa distinto de Enter', { ...limit, skip: process.platform !== 'win32' }, async () => {
  const { page } = villotty;
  const box = activeBox(page);
  await box.pressSequentially('node keys.mjs');
  await box.press('Enter');
  await waitForScreen(villotty, (text) => text.includes('teclas listas'), 15_000, 'el programa de teclas no arrancó');
  await page.keyboard.press('Control+Shift+D');
  await waitUntil(villotty, inDirect, 5_000, 'el atajo no activó el modo directo');

  await page.keyboard.press('Enter');
  await waitForScreen(villotty, (text) => text.includes('recibido: 0d'), 10_000, 'Enter no llegó como 0d');
  await page.keyboard.press('Control+Enter');
  await waitForScreen(villotty, (text) => text.includes('recibido: 0a'), 10_000, 'Ctrl+Enter no llegó como 0a');
  // Una tecla común sigue llegando igual que siempre.
  await page.keyboard.press('x');
  await waitForScreen(villotty, (text) => text.includes('recibido: 78'), 10_000, 'x no llegó como 78');

  await page.keyboard.press('q');
  await waitForScreen(villotty, (text) => text.includes('recibido: 71'), 10_000, 'q no llegó');
  await page.keyboard.press('Control+Shift+D');
  await waitUntil(villotty, async () => !(await inDirect()), 5_000, 'el atajo no volvió al cuadro');
  await waitForBox(5_000);
  await runProbe('tras-teclas');
});

test('como consola, ↑ con el cuadro vacío trae el comando anterior de la shell', limit, async () => {
  const box = activeBox(villotty.page);
  const command = await runProbe('historial-shell');
  await box.press('ArrowUp');
  await waitForBoxValue(command, 'el cuadro no tomó la línea que trajo la shell con ↑');
  await box.press('ArrowDown');
  await waitForBoxValue('', 'con ↓ la shell no volvió a la línea vacía o el cuadro no la siguió');
  await runProbe('tras-historial-shell');
});

test('como editor de texto, ↑ y ↓ recorren el historial de Villotty y lo guardan', limit, async () => {
  await setBoxMode('editor');
  try {
    const box = activeBox(villotty.page);
    const first = await runProbe('historial-uno');
    const second = await runProbe('historial-dos');
    await box.press('ArrowUp');
    await waitForBoxValue(second, '↑ no trajo el último comando');
    await box.press('ArrowUp');
    await waitForBoxValue(first, '↑ no trajo el comando anterior');
    await box.press('ArrowDown');
    await waitForBoxValue(second, '↓ no volvió al comando siguiente');
    await box.press('ArrowDown');
    await waitForBoxValue('', '↓ no volvió al cuadro vacío');

    // Escribir corta el recorrido: con texto, ↑ mueve el cursor y no cambia el cuadro.
    await box.pressSequentially('echo a');
    await box.press('ArrowUp');
    assert.equal(await box.inputValue(), 'echo a', '↑ con texto escrito cambió el cuadro');
    assert.equal(await box.evaluate((el) => (el as HTMLTextAreaElement).selectionStart), 0, '↑ no llevó el cursor al principio');
    await box.press('ControlOrMeta+A');
    await box.press('Backspace');
    await waitForBoxValue('', 'no se pudo vaciar el cuadro');

    const file = path.join(villotty.userData, 'history.json');
    await waitUntil(
      villotty,
      async () => {
        const saved = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
        return saved.includes(JSON.stringify(first).slice(1, -1)) && saved.includes(JSON.stringify(second).slice(1, -1));
      },
      10_000,
      'el historial no se guardó en history.json',
    );
  } finally {
    await setBoxMode('console');
  }
});

test('pestañas: abrir, cambiar, renombrar y cerrar', limit, async () => {
  const { page } = villotty;
  const tabs = page.locator('#tablist .tab');
  assert.equal(await tabs.count(), 1);

  await page.locator('#tab-new').click();
  await waitUntil(villotty, async () => (await tabs.count()) === 2, 5_000, 'el «+» no abrió una pestaña');
  assert.equal(await tabs.nth(1).getAttribute('aria-selected'), 'true', 'la pestaña nueva no quedó activa');
  assert.equal(await page.locator('.pane:not([hidden])').count(), 1, 'se ve más de una pestaña a la vez');
  await waitForBox();
  await waitUntil(villotty, boxHasFocus, 5_000, 'el cuadro de la pestaña nueva no tomó el foco');
  await waitForScreen(villotty, (text) => text.trim() !== '', 30_000, 'la consola de la pestaña nueva no mostró nada');
  const { output } = probe('pestana-dos');
  await runProbe('pestana-dos');

  // Cada pestaña tiene su consola: la primera no muestra lo de la segunda.
  await page.keyboard.press('ControlOrMeta+Tab');
  await waitUntil(villotty, async () => (await tabs.nth(0).getAttribute('aria-selected')) === 'true', 5_000, 'Ctrl+Tab no cambió de pestaña');
  assert.ok(!(await screenText(page)).includes(output), 'la primera pestaña muestra la salida de la segunda');
  await waitUntil(villotty, boxHasFocus, 5_000, 'el cuadro no tomó el foco al cambiar de pestaña');
  await page.keyboard.press('ControlOrMeta+Shift+Tab');
  await waitUntil(villotty, async () => (await tabs.nth(1).getAttribute('aria-selected')) === 'true', 5_000, 'Ctrl+Shift+Tab no cambió de pestaña');
  await waitForScreen(villotty, (text) => text.includes(output), 5_000, 'la segunda pestaña perdió su salida');

  // Clic en una pestaña la activa.
  await tabs.nth(0).locator('.tab-title').click();
  await waitUntil(villotty, async () => (await tabs.nth(0).getAttribute('aria-selected')) === 'true', 5_000, 'el clic no activó la pestaña');

  // Doble clic para renombrar; Enter confirma y el título de la ventana lo sigue.
  await tabs.nth(0).locator('.tab-title').dblclick();
  const rename = tabs.nth(0).locator('.tab-rename');
  await rename.waitFor({ state: 'visible', timeout: 5_000 });
  await rename.fill('mi-consola');
  await rename.press('Enter');
  await waitUntil(villotty, async () => (await tabs.nth(0).locator('.tab-title').textContent()) === 'mi-consola', 5_000, 'el nombre no quedó en la pestaña');
  assert.ok((await page.title()).includes('mi-consola'), `el título de la ventana no sigue el nombre: ${await page.title()}`);
  // Esc cancela el renombrado.
  await tabs.nth(0).locator('.tab-title').dblclick();
  await rename.fill('otro-nombre');
  await rename.press('Escape');
  await waitUntil(villotty, async () => (await tabs.nth(0).locator('.tab-title').textContent()) === 'mi-consola', 5_000, 'Esc no canceló el renombrado');

  // La × cierra la segunda, que está de fondo; queda la primera, activa y con
  // el teclado en su cuadro.
  await tabs.nth(1).locator('.tab-close').click();
  await waitUntil(villotty, async () => (await tabs.count()) === 1, 5_000, 'la × no cerró la pestaña');
  assert.equal(await tabs.nth(0).getAttribute('aria-selected'), 'true');
  await waitUntil(villotty, boxHasFocus, 5_000, 'cerrar otra pestaña con la × dejó el foco fuera del cuadro');

  // Con atajos: Ctrl+Shift+T abre y Ctrl+Shift+W cierra (Cmd en Mac).
  await page.keyboard.press('ControlOrMeta+Shift+T');
  await waitUntil(villotty, async () => (await tabs.count()) === 2, 5_000, 'Ctrl+Shift+T no abrió una pestaña');
  await waitForBox();
  await page.keyboard.press('ControlOrMeta+Shift+W');
  await waitUntil(villotty, async () => (await tabs.count()) === 1, 5_000, 'Ctrl+Shift+W no cerró la pestaña');
  assert.equal(await tabs.nth(0).locator('.tab-title').textContent(), 'mi-consola', 'se cerró la pestaña equivocada');
  await waitForBox();
  await waitUntil(villotty, boxHasFocus, 5_000, 'el cuadro no tomó el foco al cerrar la otra pestaña');
  await runProbe('tras-pestanas');
});

test('cerrar la última pestaña deja la pantalla de inicio y desde ahí se abre otra consola', limit, async () => {
  const { page } = villotty;
  await page.locator('#tablist .tab .tab-close').click();
  await page.locator('#home').waitFor({ state: 'visible', timeout: 5_000 });
  assert.equal(await page.locator('#tablist .tab').count(), 0);
  const shells = page.locator('#home-shells .home-shell');
  assert.ok((await shells.count()) > 0, 'la pantalla de inicio no ofrece shells');
  // La destacada es la de siempre: la que se acaba de usar.
  await page.locator('#home-shells .home-shell.default').click();
  await page.locator('#home').waitFor({ state: 'hidden', timeout: 5_000 });
  await waitForBox();
  await waitForScreen(villotty, (text) => text.trim() !== '', 30_000, 'la consola nueva no mostró nada');
  await runProbe('desde-inicio');
});

/**
 * Un comando que dice si la shell se abrió con shell integration:
 * `integracion-True` o `integracion-False`. La palabra no aparece escrita en
 * el comando (sólo en la salida).
 */
function integrationProbe(): string {
  if (process.platform === 'win32') return 'echo "integracion-$([bool]$global:__villottyPrompt)"';
  return "echo integracion-$([[ $PS1 == *'133;B'* ]] && echo Tr''ue || echo Fa''lse)";
}

async function integrationState(): Promise<'True' | 'False'> {
  const box = activeBox(villotty.page);
  await waitForQuietScreen(villotty);
  await box.pressSequentially(integrationProbe());
  await box.press('Enter');
  const text = await waitForScreen(
    villotty,
    (screen) => /integracion-(True|False)/.test(screen),
    15_000,
    'no se supo si la shell tiene la integración',
  );
  await waitForBoxValue('', 'Enter no vació el cuadro');
  await waitForQuietScreen(villotty);
  return text.includes('integracion-True') ? 'True' : 'False';
}

/** Cambia el ancho de la ventana y espera que la consola se acomode. */
async function resizeWindow(delta: number): Promise<void> {
  const before = await villotty.page.locator('.pane:not([hidden]) .size').textContent();
  await villotty.app.evaluate(({ BrowserWindow }, change) => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) return;
    if (win.isMaximized()) win.unmaximize();
    const [width, height] = win.getSize();
    win.setSize(Math.max(700, (width ?? 900) + change), height ?? 700);
  }, delta);
  await waitUntil(
    villotty,
    async () => (await villotty.page.locator('.pane:not([hidden]) .size').textContent()) !== before,
    10_000,
    'la consola no cambió de tamaño',
  );
  await waitForQuietScreen(villotty);
}

test('shell integration: la shell marca dónde empieza la línea y Tab se relee aunque cambie el ancho', limit, async () => {
  const { page } = villotty;
  assert.equal(await integrationState(), 'True', 'la consola por defecto no se abrió con la integración');
  fs.writeFileSync(path.join(villotty.folder, 'villotty-archivo-marcado.txt'), '');
  const box = activeBox(page);
  await box.pressSequentially('echo villotty-archivo-mar');
  await waitForQuietScreen(villotty);
  // Sin la marca, el prompt con otro ancho no se puede comparar con el de
  // antes y la línea sería ilegible.
  await resizeWindow(-220);
  try {
    await box.press('Tab');
    await waitUntil(
      villotty,
      async () => (await box.inputValue()).includes('villotty-archivo-marcado.txt'),
      10_000,
      'Tab completó en la consola pero el cuadro no lo tomó',
      async () => `cuadro: ${JSON.stringify(await box.inputValue())}\n--- pantalla ---\n${await screenText(page)}`,
    );
    assert.equal(await activePane(page).locator('.sync-banner').isVisible(), false, 'apareció el aviso de línea ilegible');
    // Lo que sigue es una diferencia sobre lo leído: el comando corre entero.
    await box.press('Enter');
    await waitForBoxValue('', 'Enter no vació el cuadro');
    await waitForQuietScreen(villotty);
  } finally {
    await resizeWindow(220);
  }
});

/** Define en la shell un completado que tarda 4 segundos en responder a `lento comp`. */
function slowCompletion(): string {
  if (process.platform === 'win32') {
    return "Register-ArgumentCompleter -Native -CommandName lento -ScriptBlock { Start-Sleep 4; 'completado-tarde' }";
  }
  return "_lento() { sleep 4; COMPREPLY=(completado-tarde); }; complete -F _lento lento";
}

// En Mac la shell es zsh, que no tiene `complete` sin cargar antes su módulo.
test('un completado que tarda varios segundos también entra al cuadro', { ...limit, skip: process.platform === 'darwin' }, async () => {
  const box = activeBox(villotty.page);
  await waitForQuietScreen(villotty);
  await box.pressSequentially(slowCompletion());
  await box.press('Enter');
  await waitForBoxValue('', 'Enter no vació el cuadro');
  await waitForQuietScreen(villotty);
  await box.pressSequentially('lento comp');
  await waitForQuietScreen(villotty);
  await box.press('Tab');
  await waitUntil(
    villotty,
    async () => (await box.inputValue()).startsWith('lento completado-tarde'),
    15_000,
    'el cuadro no tomó el completado lento',
    async () => `cuadro: ${JSON.stringify(await box.inputValue())}\n--- pantalla ---\n${await screenText(villotty.page)}`,
  );
});

test('shell integration apagada en Configuración: la consola nueva se abre como siempre', limit, async () => {
  const { page } = villotty;
  const file = path.join(villotty.userData, 'settings.json');
  const setIntegration = async (value: 'on' | 'off') => {
    await page.locator('#settings-open').click();
    await page.locator('#shell-integration').selectOption(value);
    await page.locator('#settings-close').click();
    await waitUntil(
      villotty,
      async () => JSON.parse(fs.readFileSync(file, 'utf8')).shellIntegration === (value === 'on'),
      10_000,
      `no se guardó «Integración con la shell: ${value}»`,
    );
  };
  await setIntegration('off');
  try {
    // La consola que ya estaba abierta sigue igual; la nueva, sin integración.
    await freshConsole();
    assert.equal(await integrationState(), 'False', 'la consola nueva se abrió con la integración apagada');
    await runProbe('sin-integracion');
  } finally {
    await setIntegration('on');
  }
  await freshConsole();
  assert.equal(await integrationState(), 'True', 'al volver a encenderla, la consola nueva no la tiene');
});
