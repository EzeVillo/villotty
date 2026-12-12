import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boxMenu, editMenu, isMenuCommand, readBoxContext, readViewContext, viewMenu, viewMenuWanted, type EditContext, type MenuEntry, type ViewContext } from './context-menu.ts';
import { isMessageKey } from './i18n/index.ts';

const direct: ViewContext = { hasSelection: false, canPaste: false, inBox: false, boxHasText: false };

const field: EditContext = {
  editable: true,
  canUndo: false,
  canRedo: false,
  canCut: false,
  canCopy: false,
  canPaste: true,
  canSelectAll: true,
  hasSelection: false,
};

function items(entries: readonly MenuEntry[]): { label: string; enabled: boolean }[] {
  return entries.flatMap((entry) => (entry.type === 'item' ? [{ label: entry.label, enabled: entry.enabled }] : []));
}

function enabled(entries: readonly MenuEntry[], label: string): boolean | undefined {
  return items(entries).find((item) => item.label === label)?.enabled;
}

test('en un campo sin selección: pegar sí, cortar y copiar no', () => {
  const menu = editMenu(field, true, 'win32');
  assert.deepEqual(items(menu).map((item) => item.label), [
    'context.undo',
    'context.redo',
    'context.cut',
    'context.copy',
    'context.paste',
    'context.selectAll',
  ]);
  assert.equal(enabled(menu, 'context.cut'), false);
  assert.equal(enabled(menu, 'context.copy'), false);
  assert.equal(enabled(menu, 'context.paste'), true);
});

test('en un campo con selección se puede cortar y copiar', () => {
  const menu = editMenu({ ...field, canCut: true, canCopy: true }, true, 'win32');
  assert.equal(enabled(menu, 'context.cut'), true);
  assert.equal(enabled(menu, 'context.copy'), true);
});

test('con el portapapeles vacío, pegar queda deshabilitado', () => {
  assert.equal(enabled(editMenu(field, false, 'win32'), 'context.paste'), false);
  assert.equal(enabled(viewMenu({ ...direct, canPaste: true }, false), 'context.paste'), false);
});

test('rehacer usa el atajo de cada sistema', () => {
  const redo = (platform: string) => {
    for (const entry of editMenu(field, true, platform)) {
      if (entry.type === 'item' && entry.label === 'context.redo') return entry.accelerator;
    }
    return undefined;
  };
  assert.equal(redo('win32'), 'Ctrl+Y');
  assert.equal(redo('darwin'), 'CmdOrCtrl+Shift+Z');
});

test('fuera de un campo: sólo copiar, y sólo si hay texto elegido', () => {
  const outside = { ...field, editable: false };
  assert.deepEqual(editMenu(outside, true, 'win32'), []);
  assert.deepEqual(items(editMenu({ ...outside, hasSelection: true }, true, 'win32')), [
    { label: 'context.copy', enabled: true },
  ]);
});

test('la vista copia (limpio o tal cual) sólo con selección y pega si hay adónde', () => {
  const none = viewMenu(direct, true);
  assert.equal(enabled(none, 'context.copy'), false);
  assert.equal(enabled(none, 'context.copyRaw'), false);
  assert.equal(enabled(none, 'context.paste'), false);
  assert.equal(enabled(none, 'context.selectAll'), true);
  const all = viewMenu({ ...direct, hasSelection: true, canPaste: true }, true);
  assert.equal(enabled(all, 'context.copy'), true);
  assert.equal(enabled(all, 'context.copyRaw'), true);
  assert.equal(enabled(all, 'context.paste'), true);
});

test('en modo directo, copiar y seleccionar todo son órdenes sobre la consola; pegar es el de Chromium', () => {
  const menu = viewMenu({ ...direct, hasSelection: true, canPaste: true }, true);
  for (const entry of menu) {
    if (entry.type !== 'item') continue;
    if (entry.label === 'context.paste') assert.equal(entry.role, 'paste');
    else assert.equal(entry.role, undefined);
  }
  const commands = menu.flatMap((entry) => (entry.type === 'item' && entry.command ? [entry.command] : []));
  assert.deepEqual(commands, ['copy', 'copyRaw', 'selectAll']);
});

test('desde el cuadro, seleccionar todo es el del cuadro (como Ctrl+A) y la consola va aparte', () => {
  const box = viewMenu({ hasSelection: false, canPaste: true, inBox: true, boxHasText: true }, true);
  const selectAll = box.find((entry) => entry.type === 'item' && entry.label === 'context.selectAll');
  assert.equal(selectAll?.type === 'item' ? selectAll.role : undefined, 'selectAll');
  assert.equal(enabled(box, 'context.selectAll'), true);
  const console = box.find((entry) => entry.type === 'item' && entry.label === 'context.selectConsole');
  assert.equal(console?.type === 'item' ? console.command : undefined, 'selectAll');
  assert.equal(enabled(box, 'context.selectConsole'), true);
  const empty = viewMenu({ hasSelection: false, canPaste: true, inBox: true, boxHasText: false }, true);
  assert.equal(enabled(empty, 'context.selectAll'), false);
  assert.equal(enabled(empty, 'context.selectConsole'), true);
  assert.equal(enabled(viewMenu(direct, true), 'context.selectConsole'), undefined);
});

test('cada texto del menú está en el diccionario', () => {
  const all = [
    ...editMenu(field, true, 'win32'),
    ...viewMenu({ ...direct, hasSelection: true, canPaste: true }, true),
    ...viewMenu({ hasSelection: true, canPaste: true, inBox: true, boxHasText: true }, true),
  ];
  for (const { label } of items(all)) assert.equal(isMessageKey(label), true, label);
});

test('readViewContext rechaza lo que no tiene la forma', () => {
  const ok = { hasSelection: true, canPaste: false, inBox: true, boxHasText: false };
  assert.deepEqual(readViewContext({ ...ok, extra: 1 }), ok);
  assert.equal(readViewContext(null), null);
  assert.equal(readViewContext({ ...ok, hasSelection: 'sí' }), null);
  assert.equal(readViewContext({ hasSelection: true, canPaste: false }), null);
});

test('en modo directo, si el programa usa el mouse, el clic derecho es suyo salvo con Shift', () => {
  assert.equal(viewMenuWanted(false, true, false), true);
  assert.equal(viewMenuWanted(true, false, false), true);
  assert.equal(viewMenuWanted(true, true, false), false);
  assert.equal(viewMenuWanted(true, true, true), true);
});

test('el cuadro: deshacer y rehacer son órdenes del historial propio, no de Chromium', () => {
  const menu = boxMenu({ canUndo: true, canRedo: false, hasSelection: false, hasText: true }, true, 'win32');
  for (const entry of menu) {
    if (entry.type !== 'item') continue;
    if (entry.label === 'context.undo') {
      assert.equal(entry.command, 'undo');
      assert.equal(entry.role, undefined);
    }
    if (entry.label === 'context.redo') assert.equal(entry.command, 'redo');
  }
  assert.equal(enabled(menu, 'context.undo'), true);
  assert.equal(enabled(menu, 'context.redo'), false);
  assert.equal(enabled(menu, 'context.cut'), false);
  assert.equal(enabled(menu, 'context.selectAll'), true);
  const selected = boxMenu({ canUndo: false, canRedo: true, hasSelection: true, hasText: true }, true, 'win32');
  assert.equal(enabled(selected, 'context.undo'), false);
  assert.equal(enabled(selected, 'context.redo'), true);
  assert.equal(enabled(selected, 'context.cut'), true);
  assert.equal(enabled(selected, 'context.copy'), true);
  const empty = boxMenu({ canUndo: false, canRedo: false, hasSelection: false, hasText: false }, true, 'win32');
  assert.equal(enabled(empty, 'context.selectAll'), false);
});

test('readBoxContext e isMenuCommand rechazan lo que no tiene la forma', () => {
  const ok = { canUndo: true, canRedo: false, hasSelection: false, hasText: true };
  assert.deepEqual(readBoxContext(ok), ok);
  assert.equal(readBoxContext({ ...ok, canUndo: 1 }), null);
  assert.equal(readBoxContext('x'), null);
  assert.equal(isMenuCommand('undo'), true);
  assert.equal(isMenuCommand('selectAll'), true);
  assert.equal(isMenuCommand('quit'), false);
  assert.equal(isMenuCommand(3), false);
});
