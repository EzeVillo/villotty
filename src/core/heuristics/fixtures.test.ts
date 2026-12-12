import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Screen } from '../screen.ts';
import { createVirtualTerminal } from '../testing.ts';
import { detectGhostText, detectSuggestions, keysToSelect } from './suggestions.ts';
import { findInputAnchor, readInputLine } from './reread.ts';
import { createController, type Action } from '../controller.ts';
import { copyClean } from './copy.ts';

interface Step {
  readonly label: string;
  readonly output: string;
}

interface Fixture {
  readonly cols: number;
  readonly rows: number;
  readonly steps: readonly Step[];
}

async function replay(name: string): Promise<{ cols: number; rows: number; screens: Screen[] }> {
  const fixture = JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8')) as Fixture;
  const vt = createVirtualTerminal(fixture.cols, fixture.rows);
  const screens: Screen[] = [];
  for (const step of fixture.steps) {
    if (step.output) await vt.write(step.output);
    screens.push(vt.snapshot());
  }
  vt.dispose();
  return { cols: fixture.cols, rows: fixture.rows, screens };
}

test('PSReadLine MenuComplete: grilla de Get-C con Get-Certificate seleccionado', async () => {
  const { screens } = await replay('ps-menu');
  const typed = screens[2]!;
  const menu = screens[3]!;
  const input = { row: menu.cursor.row, col: menu.cursor.col - 'Get-C'.length };
  const list = detectSuggestions(typed, menu, input);
  assert.equal(list?.layout, 'grid');
  assert.equal(list?.columns, 2);
  assert.equal(list?.selected, 0);
  assert.equal(list?.top, 3);
  assert.equal(list?.bottom, 12);
  assert.deepEqual(list?.items.map((item) => item.text), [
    'Get-Certificate', 'Get-ClusteredScheduledTask',
    'Get-CertificateAutoEnrollmentPolicy', 'Get-CmsMessage',
    'Get-CertificateEnrollmentPolicyServer', 'Get-Command',
    'Get-CertificateNotificationTask', 'Get-ComputerInfo',
    'Get-ChildItem', 'Get-ComputerRestorePoint',
    'Get-CimAssociatedInstance', 'Get-Content',
    'Get-CimClass', 'Get-ControlPanelItem',
    'Get-CimInstance', 'Get-Counter',
    'Get-CimSession', 'Get-Credential',
    'Get-Clipboard', 'Get-Culture',
  ]);
  assert.equal(list?.items[0]?.col, 0);
  assert.equal(list?.items[1]?.col, 39);
  assert.equal(keysToSelect(list!, 1, menu), '\u001b[C');
  assert.equal(keysToSelect(list!, 2, menu), '\u001b[B');

  const anchor = findInputAnchor(menu, 'Get-C', input);
  assert.deepEqual(anchor, input);
  assert.equal(readInputLine(menu, anchor!), 'Get-Certificate');
  assert.equal(detectGhostText(menu), null);
});

test('PSReadLine MenuComplete: el menú sigue cuando la opción elegida parte la línea en dos filas', async () => {
  // Pasos: inicio, MenuComplete, Clear-Host, Get-C, Tab, ↓.
  const { screens } = await replay('ps-menucomplete-linea-larga');
  const typed = screens[3]!;
  const opened = screens[4]!;
  const moved = screens[5]!;
  const input = moved.inputStart;
  assert.ok(input, 'la integración marca el comienzo de la línea');
  assert.equal(detectSuggestions(typed, opened, input)?.selected, 0);
  // Get-CertificateAutoEnrollmentPolicy no entra: la «y» pasa a la fila siguiente.
  assert.equal(moved.lines[input.row + 1]?.wrapped, true);
  const list = detectSuggestions(typed, moved, input);
  assert.equal(list?.layout, 'grid');
  assert.equal(list?.items[list.selected]?.text, 'Get-CertificateAutoEnrollmentPolicy');
  assert.equal(list?.top, input.row + 2);
  assert.ok(list?.items.some((item) => item.text === 'Get-Command'));
});

/** Menú entre dos pasos de una captura; el ancla es la marca de la shell o, si no hay, lo escrito. */
async function menuBetween(name: string, before: number, after: number, known: string, label = '') {
  const { screens } = await replay(name);
  const prev = screens[before]!;
  const curr = screens[after]!;
  // `label`: lo que el programa escribe antes de lo escrito, para no confundirlo con una opción.
  const found = label ? findInputAnchor(curr, `${label}${known}`, null) : null;
  const anchor = curr.inputStart
    ?? (found ? { row: found.row, col: found.col + label.length } : findInputAnchor(curr, known, null));
  return { list: detectSuggestions(prev, curr, anchor), screen: curr };
}

const texts = (list: ReturnType<typeof detectSuggestions>) => list?.items.map((item) => item.text) ?? [];
const chosen = (list: ReturnType<typeof detectSuggestions>) => (list ? list.items[list.selected]?.text : undefined);

test('fish: el segundo Tab elige en una grilla de una sola fila', async () => {
  // Pasos: inicio, ls villotty-, Tab (lista), Tab (elige), →.
  const first = await menuBetween('fish-tab', 1, 2, 'ls villotty-');
  assert.equal(first.list, null, 'el primer Tab muestra la lista sin elegir');
  const { list } = await menuBetween('fish-tab', 1, 3, 'ls villotty-');
  assert.equal(list?.layout, 'grid');
  assert.deepEqual(texts(list), ['villotty-alfa.txt', 'villotty-beta.txt', 'villotty-gama.txt']);
  assert.equal(chosen(list), 'villotty-alfa.txt');
});

test('fish: grilla llenada por columnas, con la última columna incompleta', async () => {
  const { list, screen } = await menuBetween('fish-tab-filas', 1, 3, 'ls villotty-');
  assert.equal(list?.layout, 'grid');
  assert.equal(list?.columns, 4);
  assert.equal(list?.items.length, 14);
  assert.equal(chosen(list), 'villotty-01.txt');
  const target = texts(list).indexOf('villotty-06.txt');
  // 01 está arriba a la izquierda y 06 en la segunda fila de la segunda columna.
  assert.equal(keysToSelect(list!, target, screen), '\u001b[B\u001b[C');
  const last = texts(list).indexOf('villotty-12.txt');
  assert.equal(keysToSelect(list!, last, screen), '\u001b[B\u001b[B\u001b[B\u001b[C\u001b[C');
  assert.deepEqual(list?.items.find((item) => item.text === 'villotty-12.txt')?.cell, { row: 3, col: 2 });
});

test('zsh con colores de ls: un nombre con fondo en una lista de una fila no es una opción elegida', async () => {
  // Pasos: inicio, ls villotty-, Tab (lista), Tab (completa la primera, sin menú).
  // villotty-carpeta es escribible por todos: ls la pinta con fondo verde.
  const listed = await menuBetween('zsh-colores-sin-tipos', 1, 2, 'ls villotty-');
  assert.equal(listed.list, null);
  const completed = await menuBetween('zsh-colores-sin-tipos', 1, 3, 'ls villotty-');
  assert.equal(completed.list, null);
});

test('zsh menu select: el título del grupo no es una opción', async () => {
  // Pasos: inicio, ls villotty-, Tab (completa), Tab (menú), →, Esc.
  const one = await menuBetween('zsh-menu-select', 1, 3, 'ls villotty-');
  assert.deepEqual(texts(one.list), ['villotty-alfa.txt', 'villotty-beta.txt', 'villotty-gama.txt']);
  assert.equal(chosen(one.list), 'villotty-alfa.txt');
  const many = await menuBetween('zsh-menu-select-filas', 1, 3, 'ls villotty-');
  assert.equal(many.list?.layout, 'grid');
  assert.equal(many.list?.items.length, 14);
  assert.equal(chosen(many.list), 'villotty-01.txt');
  assert.ok(!texts(many.list).includes('file'));
  const moved = await menuBetween('zsh-menu-select-filas', 1, 4, 'ls villotty-');
  assert.equal(chosen(moved.list), 'villotty-02.txt', '↓ baja una fila en la misma columna');
});

test('zsh menu select con descripciones: los títulos de los grupos no son opciones', async () => {
  // Pasos: inicio, git ch, Tab, Tab (lista), Tab (menú), ↓.
  const { list } = await menuBetween('zsh-menu-select-comandos', 1, 4, 'git ch');
  assert.equal(list?.layout, 'vertical');
  assert.equal(chosen(list), 'check-attr');
  assert.ok(!texts(list).some((text) => text.includes('command')), texts(list).join(' | '));
  assert.ok(texts(list).includes('cherry-pick'));
  const moved = await menuBetween('zsh-menu-select-comandos', 1, 5, 'git ch');
  assert.equal(chosen(moved.list), 'check-ignore');
  assert.equal(moved.list?.selected, 1);
});

test('fzf: la línea del contador entre el prompt y la lista no corta el menú', async () => {
  // Pasos: inicio, fzf, fe, ↑, Esc. Pantalla completa: la lista arriba del prompt.
  const full = await menuBetween('fzf-pantalla', 1, 2, 'fe');
  assert.deepEqual(texts(full.list).sort(), ['feature/login', 'feature/menu']);
  assert.equal(chosen(full.list), 'feature/menu');
  const up = await menuBetween('fzf-pantalla', 1, 3, 'fe');
  assert.equal(chosen(up.list), 'feature/login');
  // --height --reverse: en la pantalla normal, la lista debajo.
  const inline = await menuBetween('fzf-altura', 1, 2, 'fe');
  assert.deepEqual(texts(inline.list), ['feature/menu', 'feature/login']);
  assert.equal(chosen(inline.list), 'feature/menu');
});

test('opciones con ● y ○: el ○ no es parte del texto y la ayuda de abajo no es una opción', async () => {
  // Clack autocomplete. Pasos: inicio, fe, ↓, Ctrl+C.
  const { list } = await menuBetween('clack-autocomplete', 0, 1, 'fe', 'Search: ');
  assert.deepEqual(texts(list), ['feature/login', 'feature/menu']);
  assert.equal(chosen(list), 'feature/login');
  const moved = await menuBetween('clack-autocomplete', 0, 2, 'fe', 'Search: ');
  assert.deepEqual(texts(moved.list), ['feature/login', 'feature/menu']);
  assert.equal(chosen(moved.list), 'feature/menu');
});

test('bash: tab sin resaltado, ls largo y un y/n no son sugerencias', async () => {
  const { screens } = await replay('bash');
  const typed = screens[2]!;
  const listed = screens[3]!;
  assert.equal(detectSuggestions(typed, listed, { row: listed.cursor.row, col: listed.cursor.col }), null);

  const command = screens[6]!;
  const answer = screens[7]!;
  assert.equal(detectSuggestions(command, answer, { row: answer.cursor.row, col: answer.cursor.col }), null);
  const anchor = findInputAnchor(answer, '', null);
  assert.deepEqual(anchor, { row: answer.cursor.row, col: answer.cursor.col });
  assert.equal(readInputLine(answer, anchor!), '');
  assert.equal(detectGhostText(answer), null);
});

test('PSReadLine 2.0 no tiene predicciones: el error y el texto escrito no son un menú', async () => {
  const listed = await replay('ps-list');
  const ghost = await replay('ps-ghost');
  const listCurr = listed.screens.at(-1)!;
  const listPrev = listed.screens.at(-2)!;
  assert.equal(detectSuggestions(listPrev, listCurr, { row: listCurr.cursor.row, col: listCurr.cursor.col }), null);
  assert.equal(detectGhostText(listCurr), null);

  const ghostCurr = ghost.screens.at(-1)!;
  const ghostPrev = ghost.screens.at(-2)!;
  assert.equal(detectSuggestions(ghostPrev, ghostCurr, { row: ghostCurr.cursor.row, col: ghostCurr.cursor.col }), null);
  assert.equal(detectGhostText(ghostCurr), null);
});

function written(actions: readonly Action[]): string | undefined {
  const found = actions.find((action) => action.type === 'setBox');
  return found?.type === 'setBox' ? found.text : undefined;
}

/** Recorre una captura real: flecha arriba con el cuadro vacío, y Tab sobre el texto tipeado. */
async function rereadFixture(name: string): Promise<{ history: string; completed: string }> {
  const fixture = JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8')) as {
    cols: number;
    rows: number;
    steps: readonly { label: string; send: string; output: string }[];
  };
  const vt = createVirtualTerminal(fixture.cols, fixture.rows);
  const c = createController();
  let history = '';
  let completed = '';
  for (const step of fixture.steps) {
    if (step.label === 'tipo') c.boxChanged(step.send, step.send.length, vt.snapshot());
    if (step.label === 'arriba') c.keyForwarded('up', vt.snapshot());
    if (step.label === 'tab') c.keyForwarded('tab', vt.snapshot());
    if (step.label === 'limpiar') c.interrupted();
    if (step.output) await vt.write(step.output);
    if (step.label === 'arriba' || step.label === 'tab') {
      const actions = c.screenSettled(vt.snapshot());
      const text = written(actions) ?? c.lastDecision.reading ?? '';
      if (step.label === 'arriba') history = text;
      else completed = text;
    }
  }
  vt.dispose();
  return { history, completed };
}

test('bash real: flecha arriba y tab de un archivo único actualizan la línea', async () => {
  const { history, completed } = await rereadFixture('bash-reread');
  assert.equal(history, 'echo villotty-hist-marker');
  // bash agrega un espacio después de completar un nombre único y deja el cursor detrás.
  assert.equal(completed, 'cat villotty-unico.txt ');
});

test('PowerShell real: flecha arriba y tab de un archivo único actualizan la línea', async () => {
  const { history, completed } = await rereadFixture('ps-reread');
  assert.equal(history, 'echo villotty-hist-marker');
  assert.equal(completed, 'Get-Item .\\villotty-unico.txt');
});

test('Claude Code real pasa por el controlador: menú, relectura y sin fantasma en vacío', async () => {
  const steps = await labeled('claude');
  const c = createController();
  const largo = 'este texto es largo a proposito para ver como la caja de la tui lo parte en varias filas cuando no entra';
  const empty = steps['confianza-enter']!;
  const filteredScreen = steps['slash-he']!;
  const movedScreen = steps['slash-abajo']!;

  assert.equal(c.screenSettled(empty).some((action) => action.type === 'showGhost'), false);

  c.boxChanged('/', 1, empty);
  c.screenSettled(steps['slash']!);
  c.boxChanged('/he', 3, null);
  const filtered = c.screenSettled(filteredScreen);
  const menu = filtered.find((action) => action.type === 'showMenu');
  assert.equal(menu?.type, 'showMenu');
  if (menu?.type !== 'showMenu') return;
  assert.equal(menu.list.selected, 0);
  assert.deepEqual(menu.list.items.map((item) => item.text), ['/help', '/theme', '/schedule', '/doctor']);

  c.keyForwarded('down', filteredScreen);
  const moved = c.screenSettled(movedScreen);
  const again = moved.find((action) => action.type === 'showMenu');
  assert.equal(again?.type, 'showMenu');
  if (again?.type !== 'showMenu') return;
  assert.equal(again.list.selected, 1);
  assert.deepEqual(again.list.items.map((item) => item.text), ['/help', '/theme', '/schedule', '/doctor']);

  c.keyForwarded('down', movedScreen);
  const read = c.screenSettled(steps['largo']!);
  assert.equal(c.lastDecision.reading, largo);
  assert.equal(written(read) ?? largo, largo);

  c.boxChanged('', 0, steps['borrar-slash']!);
  assert.equal(c.screenSettled(steps['borrar-slash']!).some((action) => action.type === 'showGhost'), false);
});

test('Claude Code real: menús, fantasma y una línea cortada con sangría', async () => {
  const steps = await labeled('claude');
  const empty = steps['confianza-enter']!;
  const largo = 'este texto es largo a proposito para ver como la caja de la tui lo parte en varias filas cuando no entra';

  assert.equal(detectSuggestions(steps['inicio']!, steps['confianza-abajo']!, null), null);
  assert.equal(detectSuggestions(steps['confianza-abajo']!, empty, null), null);
  for (const label of ['confianza-enter', 'borrar-slash', 'borrar-arroba', 'salir']) {
    assert.equal(detectGhostText(steps[label]!), null, label);
  }

  const slash = menuOf(empty, steps['slash']!, '/');
  assert.equal(slash?.selected, 0);
  assert.deepEqual(slash?.items.map((item) => item.text), ['/obsidian-memoria', '/built-in-browser']);
  assert.deepEqual(slash?.items.map((item) => item.detail), [
    'Memoria persistente de Ezequiel en su Obsidian ezevillo, compartida por todos sus agentes de IA. Usar en cualquier c…',
    'Read this skill before the first step that uses the built-in browser, the browser pane inside the Claude desktop app (al…',
  ]);
  assert.equal(keysToSelect(slash!, slash!.items.length - 1, steps['slash']!), '\u001b[B');

  const filtered = menuOf(empty, steps['slash-he']!, '/he');
  assert.equal(filtered?.selected, 0);
  assert.deepEqual(filtered?.items.map((item) => item.text), ['/help', '/theme', '/schedule', '/doctor']);
  assert.equal(filtered?.items[0]?.detail, 'Show help and available commands');
  assert.equal(filtered?.items[1]?.detail, 'Change the theme');
  assert.equal(filtered?.items[2]?.detail, 'Create and manage scheduled tasks that run in the cloud');
  assert.equal(
    filtered?.items[3]?.detail,
    'Health-check your setup and fix issues: installation, unused extensions, duplicated or bloated memory files, slow hooks,…',
  );

  const moved = menuOf(empty, steps['slash-abajo']!, '/he');
  assert.equal(moved?.selected, 1);
  assert.deepEqual(moved?.items.map((item) => item.text), ['/help', '/theme', '/schedule', '/doctor']);
  assert.equal(keysToSelect(moved!, 1, steps['slash-abajo']!), '');

  assert.equal(menuOf(empty, steps['arroba']!, '@'), null);
  assert.equal(menuOf(empty, steps['arroba-src']!, '@src'), null);
  const files = menuOf(empty, steps['arroba-abajo']!, '@src');
  assert.equal(files?.selected, 0);
  assert.deepEqual(files?.items.map((item) => item.text), [
    '+ src\\',
    '+ src\\main.ts',
    '+ src\\parser.ts',
    '+ src\\pepito.ts',
    '+ C:\\Users\\usuario_villo\\.claude\\',
  ]);
  assert.equal(files?.items[0]?.detail, undefined);

  const wrapped = steps['largo']!;
  const anchor = findInputAnchor(wrapped, largo, null);
  assert.deepEqual(anchor, { row: 27, col: 2 });
  assert.equal(readInputLine(wrapped, anchor!), largo);
});

async function labeled(name: string): Promise<Record<string, Screen>> {
  const fixture = JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8')) as Fixture;
  const vt = createVirtualTerminal(fixture.cols, fixture.rows);
  const steps: Record<string, Screen> = {};
  for (const step of fixture.steps) {
    if (step.output) await vt.write(step.output);
    steps[step.label] = vt.snapshot();
  }
  vt.dispose();
  return steps;
}

function menuOf(prev: Screen, curr: Screen, known: string) {
  const anchor = findInputAnchor(curr, known, null);
  return detectSuggestions(prev, curr, anchor);
}

/**
 * Cada pedazo de salida entre dos cambios del cursor (`CSI ? 25 l/h`) se toma
 * como si fuera una foto asentada: el peor caso, un redibujo cortado justo
 * cuando el cursor está escondido.
 */
async function directVerdicts(name: string): Promise<string[]> {
  const fixture = JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8')) as Fixture;
  const vt = createVirtualTerminal(fixture.cols, fixture.rows);
  const c = createController();
  const verdicts: string[] = [];
  for (const step of fixture.steps) {
    for (const part of step.output.split(/(?=\u001b\[\?25[lh])/u)) {
      if (part) await vt.write(part);
      verdicts.push(`${step.label}:${c.observeDirect(vt.snapshot()) ?? '-'}`);
    }
  }
  vt.dispose();
  return verdicts;
}

test('Claude Code real no entra solo al modo directo aunque esconda el cursor al redibujar', async () => {
  const verdicts = await directVerdicts('claude');
  // En la pantalla alternativa esconde el cursor a mitad de cada redibujo:
  // esa foto suelta pide confirmación, pero la siguiente ya lo muestra.
  assert.equal(verdicts.some((verdict) => verdict.endsWith(':recheck')), true);
  assert.deepEqual(verdicts.filter((verdict) => verdict.endsWith(':enter')), []);
});

test('bash y PowerShell reales no entran solos al modo directo', async () => {
  for (const name of ['bash', 'bash-reread', 'ps-ghost', 'ps-list', 'ps-menu', 'ps-reread']) {
    const verdicts = await directVerdicts(name);
    assert.deepEqual(verdicts.filter((verdict) => !verdict.endsWith(':-')), [], name);
  }
});

test('Claude Code: la copia limpia une el párrafo del diálogo y deja cada opción del menú / en su fila', async () => {
  const { cols, screens } = await replay('claude');
  const all = (screen: Screen) =>
    copyClean(screen.lines, { start: { row: 0, col: 0 }, end: { row: screen.lines.length - 1, col: cols } }, cols);
  const dialog = all(screens[0]!).split('\n');
  assert.ok(
    dialog.some((line) => line.startsWith('Quick safety check:') && line.endsWith('review what\'s in this folder first.')),
    'el párrafo cortado en tres filas queda en una',
  );
  const menu = all(screens[3]!).split('\n');
  const row = (name: string) => menu.findIndex((line) => line.includes(name));
  assert.ok(row('/obsidian-memoria') >= 0 && row('/built-in-browser') >= 0);
  assert.notEqual(row('/obsidian-memoria'), row('/built-in-browser'), 'una opción recortada con «…» no se pega a la siguiente');
});
