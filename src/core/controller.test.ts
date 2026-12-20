import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AUTO_DIRECT_PHOTOS,
  createController,
  burstBlocksSettle,
  shouldEnterDirect,
  shouldExitAutoDirect,
  shouldExitDirect,
  type Action,
  type InputController,
} from './controller.ts';
import { createVirtualTerminal } from './testing.ts';
import { screenText, type Screen } from './screen.ts';
import { paint } from './heuristics/test-util.ts';

function writes(actions: readonly Action[]): string {
  return actions.filter((action) => action.type === 'write').map((action) => action.data).join('');
}

function box(actions: readonly Action[]): string | undefined {
  const found = actions.find((action) => action.type === 'setBox');
  return found?.type === 'setBox' ? found.text : undefined;
}

function banner(actions: readonly Action[]): boolean | undefined {
  const found = actions.find((action) => action.type === 'syncBanner');
  return found?.type === 'syncBanner' ? found.visible : undefined;
}

test('escribir desde vacío manda el texto y lo que sigue es una diferencia', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  assert.equal(writes(c.boxChanged('n', 1, vt.snapshot())), 'n');
  await vt.write('n');
  assert.equal(writes(c.boxChanged('np', 2, null)), 'p');
  vt.dispose();
});

test('releer sigue sirviendo si cambió el alto del viewport', async () => {
  const vt = createVirtualTerminal(40, 6);
  await vt.write('$ ');
  const c = createController();
  c.keyForwarded('up', vt.snapshot());
  vt.resize(40, 8);
  await vt.write('echo hola');
  assert.equal(box(c.screenSettled(vt.snapshot())), 'echo hola');
  vt.dispose();
});

test('una relectura que todavía no cambió espera la foto siguiente', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  c.boxChanged('echo hola', 9, vt.snapshot());
  await vt.write('echo hola');
  c.enterDirect(vt.snapshot());
  const left = c.exitDirect(vt.snapshot());
  assert.equal(box(left), undefined);
  assert.equal(c.awaitingReread(), true);
  await vt.write('\x1b[Dxa');
  assert.equal(box(c.screenSettled(vt.snapshot())), 'echo holxa');
  assert.equal(c.awaitingReread(), false);
  vt.dispose();
});

test('la flecha arriba con el cuadro vacío relee el comando del historial', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  const before = vt.snapshot();
  assert.equal(writes(c.keyForwarded('up', before)), '\x1b[A');
  await vt.write('echo hello');
  const settled = c.screenSettled(vt.snapshot());
  assert.equal(box(settled), 'echo hello');
  assert.equal(c.lastDecision.reading, 'echo hello');
  assert.deepEqual(c.lastDecision.anchor, { row: before.cursor.row, col: before.cursor.col });
  vt.dispose();
});

test('la segunda flecha arriba reemplaza la línea aunque el texto anterior no esté', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  c.keyForwarded('up', vt.snapshot());
  await vt.write('echo hello');
  c.screenSettled(vt.snapshot());
  assert.equal(writes(c.keyForwarded('up', vt.snapshot())), '\x1b[A');
  await vt.write('\x1b[1;3H\x1b[Kpwd');
  assert.equal(box(c.screenSettled(vt.snapshot())), 'pwd');
  vt.dispose();
});

test('con texto escrito, ↑ y ↓ son del cuadro; Tab sigue completando', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  c.boxChanged('git st', 6, vt.snapshot());
  await vt.write('git st');
  c.screenSettled(vt.snapshot());
  assert.equal(c.handlesKey('up'), false);
  assert.equal(c.handlesKey('down'), false);
  assert.equal(writes(c.keyForwarded('up', vt.snapshot())), '');
  assert.equal(c.handlesKey('tab'), true);
  vt.dispose();
});

test('recorriendo el historial las flechas siguen yendo al programa hasta que se edita la línea', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  c.keyForwarded('up', vt.snapshot());
  await vt.write('echo hello');
  assert.equal(box(c.screenSettled(vt.snapshot())), 'echo hello');
  assert.equal(c.handlesKey('up'), true);
  assert.equal(writes(c.keyForwarded('down', vt.snapshot())), '\x1b[B');
  await vt.write('\x1b[1;3H\x1b[K');
  c.screenSettled(vt.snapshot());
  assert.equal(writes(c.keyForwarded('up', vt.snapshot())), '\x1b[A');
  await vt.write('echo hello');
  c.screenSettled(vt.snapshot());
  c.boxChanged('echo hello!', 11, vt.snapshot());
  assert.equal(c.handlesKey('up'), false);
  assert.equal(c.handlesKey('down'), false);
  vt.dispose();
});

test('un completado con Tab no cuenta como recorrer el historial', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  c.keyForwarded('up', vt.snapshot());
  await vt.write('Get-Ch');
  c.screenSettled(vt.snapshot());
  c.keyForwarded('tab', vt.snapshot());
  await vt.write('\x1b[1;3H\x1b[KGet-ChildItem');
  assert.equal(box(c.screenSettled(vt.snapshot())), 'Get-ChildItem');
  assert.equal(c.handlesKey('up'), false);
  vt.dispose();
});

test('si el usuario escribe antes de que la pantalla se calme no se pisa el cuadro', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  c.keyForwarded('up', vt.snapshot());
  assert.equal(writes(c.boxChanged('x', 1, vt.snapshot())), 'x');
  await vt.write('echo hello');
  assert.equal(box(c.screenSettled(vt.snapshot())), undefined);
  assert.equal(writes(c.boxChanged('xy', 2, null)), 'y');
  vt.dispose();
});

test('salir del modo directo no toma la salida del programa como un menú', async () => {
  const vt = createVirtualTerminal(40, 6);
  await vt.write('$ ');
  const c = createController();
  c.enterDirect(vt.snapshot());
  await vt.write('ls\r\nalpha\r\nbeta\r\n$ ');
  const actions = c.exitDirect(vt.snapshot());
  assert.equal(actions.some((action) => action.type === 'showMenu'), false);
  assert.equal(c.lastDecision.reading, '');
  vt.dispose();
});

test('salir del modo directo relee lo que quedó en la línea', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  c.enterDirect(vt.snapshot());
  await vt.write('ls -l');
  assert.equal(box(c.exitDirect(vt.snapshot())), 'ls -l');
  vt.dispose();
});

test('sin ancla el cuadro sigue vacío, aparece el aviso y lo escrito se agrega', async () => {
  const vt = createVirtualTerminal(30, 4);
  await vt.write('$ ');
  const c = createController();
  c.enterDirect(vt.snapshot());
  await vt.write('\x1b[2J\x1b[Hsin prompt');
  const left = c.exitDirect(vt.snapshot());
  assert.equal(box(left), undefined);
  assert.equal(left.some((action) => action.type === 'setBox'), false);
  assert.equal(c.lastDecision.reading, null);
  assert.equal(banner(left), true);
  const typed = c.boxChanged('hola', 4, vt.snapshot());
  assert.equal(writes(typed), 'hola');
  const more = c.boxChanged('hola!', 5, null);
  assert.equal(writes(more), '!');
  assert.equal(banner(more), undefined);
  vt.dispose();
});

test('al salir del modo directo se recupera la línea que no se pudo leer', async () => {
  const prompt = 'C:\\Users\\usuario_villo>';
  const command = 'echo villotty-marker';
  const vt = createVirtualTerminal(100, 6);
  await vt.write(prompt);
  const c = createController();
  c.boxChanged(command, command.length, vt.snapshot());
  await vt.write(command);
  c.enterDirect(vt.snapshot());
  vt.resize(60, 6);
  const lost = c.exitDirect(vt.snapshot());
  assert.equal(box(lost), '');
  assert.equal(banner(lost), true);
  assert.equal(writes(lost).includes('\x15'), false);
  c.enterDirect(vt.snapshot());
  const back = c.exitDirect(vt.snapshot());
  assert.equal(box(back), command);
  assert.equal(banner(back), false);
  vt.dispose();
});

test('en pantalla alternativa no se inventa una línea', async () => {
  const vt = createVirtualTerminal(30, 4);
  await vt.write('$ hi');
  const c = createController();
  c.boxChanged('hi', 2, vt.snapshot());
  c.enterDirect(vt.snapshot());
  await vt.write('\x1b[?1049h\x1b[2J\x1b[H~vim~');
  const left = c.exitDirect(vt.snapshot());
  assert.equal(box(left), '');
  assert.equal(c.lastDecision.reading, null);
  assert.equal(banner(left), true);
  vt.dispose();
});

test('en pantalla alternativa se relee si el cursor está al final del texto', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('\x1b[?1049h\x1b[2J\x1b[H$ ');
  const c = createController();
  const before = vt.snapshot();
  assert.equal(before.altScreen, true);
  c.keyForwarded('up', before);
  await vt.write('echo hola');
  const settled = c.screenSettled(vt.snapshot());
  assert.equal(box(settled), 'echo hola');
  assert.equal(c.lastDecision.reading, 'echo hola');
  assert.equal(banner(settled), undefined);
  vt.dispose();
});

test('en pantalla alternativa con texto a la derecha del cursor no se relee la línea', async () => {
  const vt = createVirtualTerminal(40, 6);
  await vt.write('\x1b[?1049h\x1b[2J\x1b[Hhello world\x1b[1;3H');
  const c = createController();
  const screen = vt.snapshot();
  assert.equal(screen.altScreen, true);
  assert.equal(screen.cursor.col < 'hello world'.length, true);
  c.keyForwarded('up', screen);
  const settled = c.screenSettled(screen);
  assert.equal(settled.some((action) => action.type === 'setBox'), false);
  assert.equal(c.lastDecision.reading, null);
  assert.equal(banner(settled), true);
  vt.dispose();
});

// Historial que, al bajar, deja el cursor al principio del texto recuperado
// (Claude Code lo hace en la pantalla alternativa). Con el ancla ya conocida,
// el texto se lee igual; antes de la primera edición, el cursor del programa
// va al final con flechas para que los borrados del espejo caigan donde deben.
test('en pantalla alternativa, con el ancla conocida, se relee aunque el cursor quede al principio', async () => {
  const vt = createVirtualTerminal(40, 6);
  const line = (text: string, caretCol: number) => `\x1b[2;1H\x1b[K❯ ${text}\x1b[2;${caretCol + 1}H`;
  await vt.write('\x1b[?1049h\x1b[2J\x1b[H────\r\n❯ \r\n────\x1b[2;3H');
  const c = createController();
  c.keyForwarded('up', vt.snapshot());
  await vt.write(line('/model', 8));
  assert.equal(box(c.screenSettled(vt.snapshot())), '/model');
  assert.equal(writes(c.keyForwarded('down', vt.snapshot())), '\x1b[B');
  await vt.write(line('/effort', 2));
  const settled = c.screenSettled(vt.snapshot());
  assert.equal(box(settled), '/effort');
  assert.equal(banner(settled), undefined);
  assert.equal(writes(c.boxChanged('/effort x', 9, null)), `${'\x1b[C'.repeat(7)} x`);
  assert.equal(writes(c.boxChanged('/effort xy', 10, null)), 'y', 'las flechas van una sola vez');
  vt.dispose();
});

test('en pantalla alternativa, el cursor al principio sin ancla conocida no alcanza', async () => {
  const vt = createVirtualTerminal(40, 6);
  await vt.write('\x1b[?1049h\x1b[2J\x1b[H────\r\n❯ /effort\r\n────\x1b[2;3H');
  const c = createController();
  c.keyForwarded('down', vt.snapshot());
  const settled = c.screenSettled(vt.snapshot());
  assert.equal(c.lastDecision.reading, null);
  assert.equal(banner(settled), true);
  vt.dispose();
});

test('Enter con el cursor del programa al principio no manda flechas', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  c.keyForwarded('up', vt.snapshot());
  await vt.write('echo hola\x1b[1;3H');
  assert.equal(box(c.screenSettled(vt.snapshot())), 'echo hola');
  assert.equal(writes(c.submitted(false)), '\r');
  vt.dispose();
});

test('entrar o salir de la pantalla alternativa invalida la referencia', async () => {
  const vt = createVirtualTerminal(40, 6);
  await vt.write('user> ');
  const c = createController();
  c.boxChanged('np', 2, vt.snapshot());
  await vt.write('np\x1b[2;1H❯ npm\x1b[3;1H  npx\x1b[1;9H');
  assert.equal(c.screenSettled(vt.snapshot()).some((action) => action.type === 'showMenu'), true);

  await vt.write('\x1b[?1049h\x1b[2J\x1b[H');
  const entered = c.screenSettled(vt.snapshot());
  assert.equal(entered.some((action) => action.type === 'hideMenu'), true);
  assert.equal(entered.some((action) => action.type === 'setBox'), false);

  await vt.write('\x1b[?1049l');
  const left = c.screenSettled(vt.snapshot());
  assert.equal(left.some((action) => action.type === 'showMenu'), false);

  c.boxChanged('', 0, vt.snapshot());
  await vt.write('\x1b[H\x1b[Juser> ');
  c.boxChanged('np', 2, vt.snapshot());
  await vt.write('np\x1b[2;1H❯ npm\x1b[3;1H  npx\x1b[1;9H');
  assert.equal(c.screenSettled(vt.snapshot()).some((action) => action.type === 'showMenu'), true);
  vt.dispose();
});

test('una referencia tomada en la pantalla alternativa no sirve al salir', async () => {
  const vt = createVirtualTerminal(40, 6);
  await vt.write('\x1b[?1049h\x1b[2J\x1b[Huser> ');
  const c = createController();
  c.boxChanged('np', 2, vt.snapshot());
  await vt.write('np\x1b[2;1H❯ npm\x1b[3;1H  npx\x1b[1;9H');
  const shown = c.screenSettled(vt.snapshot());
  assert.equal(shown.some((action) => action.type === 'showMenu'), true);

  await vt.write('\x1b[?1049l\x1b[H\x1b[Juser> np\x1b[2;1H❯ npm\x1b[3;1H  npx');
  const left = c.screenSettled(vt.snapshot());
  assert.equal(left.some((action) => action.type === 'showMenu'), false);
  assert.equal(box(left), undefined);
  vt.dispose();
});

test('un menú que ya no cambia sigue abierto porque se compara contra la baseline', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('user> ');
  const c = createController();
  c.boxChanged('np', 2, vt.snapshot());
  await vt.write('np\x1b[2;1H❯ npm\x1b[3;1H  npx\x1b[4;1H  nproc\x1b[1;9H');
  const first = c.screenSettled(vt.snapshot());
  const shown = first.find((action) => action.type === 'showMenu');
  assert.equal(shown?.type, 'showMenu');
  if (shown?.type !== 'showMenu') return;
  assert.deepEqual(shown.list.items.map((item) => item.text), ['npm', 'npx', 'nproc']);
  assert.equal(shown.list.selected, 0);
  const again = c.screenSettled(vt.snapshot());
  assert.equal(again.some((action) => action.type === 'hideMenu'), false);
  assert.equal(again.some((action) => action.type === 'showMenu'), false);
  assert.deepEqual(c.lastDecision.menu?.items.map((item) => item.text), ['npm', 'npx', 'nproc']);
  vt.dispose();
});

test('con el menú abierto las flechas se reenvían y Enter acepta sin ejecutar si la línea sigue', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('user> ');
  const c = createController();
  c.boxChanged('np', 2, vt.snapshot());
  await vt.write('np\x1b[2;1H❯ npm\x1b[3;1H  npx\x1b[4;1H  nproc\x1b[1;9H');
  c.screenSettled(vt.snapshot());
  assert.equal(writes(c.keyForwarded('down', vt.snapshot())), '\x1b[B');
  await vt.write('\x1b[2;1H  npm\x1b[3;1H❯ npx');
  const moved = c.screenSettled(vt.snapshot());
  const menu = moved.find((action) => action.type === 'showMenu');
  assert.equal(menu?.type === 'showMenu' ? menu.list.selected : -1, 1);
  assert.equal(writes(c.keyForwarded('enter', vt.snapshot())), '\r');
  await vt.write('\x1b[1;1Huser> npx\x1b[K\x1b[2;1H\x1b[K\x1b[3;1H\x1b[K\x1b[4;1H\x1b[K\x1b[1;10H');
  const accepted = c.screenSettled(vt.snapshot());
  assert.equal(box(accepted), 'npx');
  assert.equal(accepted.some((action) => action.type === 'hideMenu'), true);
  vt.dispose();
});

test('Enter sobre el menú vacía el cuadro si el programa ejecutó', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('user> ');
  const c = createController();
  c.boxChanged('np', 2, vt.snapshot());
  await vt.write('np\x1b[2;1H❯ npm\x1b[3;1H  npx\x1b[1;9H');
  c.screenSettled(vt.snapshot());
  c.keyForwarded('enter', vt.snapshot());
  await vt.write('\x1b[H\x1b[Juser> ');
  const settled = c.screenSettled(vt.snapshot());
  assert.equal(box(settled), '');
  assert.equal(c.screenSettled(vt.snapshot()).some((action) => action.type === 'showMenu'), false);
  vt.dispose();
});

test('Esc reenvía y cierra el menú', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('user> ');
  const c = createController();
  c.boxChanged('np', 2, vt.snapshot());
  await vt.write('np\x1b[2;1H❯ npm\x1b[3;1H  npx\x1b[1;9H');
  c.screenSettled(vt.snapshot());
  const actions = c.keyForwarded('escape', vt.snapshot());
  assert.equal(writes(actions), '\x1b');
  assert.equal(actions.some((action) => action.type === 'hideMenu'), true);
  vt.dispose();
});

test('después de Esc, el menú que el programa todavía no borró no vuelve a aparecer', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('user> ');
  const c = createController();
  c.boxChanged('np', 2, vt.snapshot());
  await vt.write('np\x1b[2;1H❯ npm\x1b[3;1H  npx\x1b[1;9H');
  c.screenSettled(vt.snapshot());
  c.keyForwarded('escape', vt.snapshot());
  // El programa redibuja en varias tandas: la primera foto todavía tiene el menú.
  assert.equal(c.screenSettled(vt.snapshot()).some((action) => action.type === 'showMenu'), false);
  await vt.write('\x1b[2;1H\x1b[J\x1b[1;9H');
  assert.equal(c.screenSettled(vt.snapshot()).some((action) => action.type === 'showMenu'), false);
  // Un menú que el programa vuelve a abrir sí se muestra.
  c.boxChanged('npx', 3, null);
  await vt.write('x\x1b[2;1H❯ npx\x1b[3;1H  npxx\x1b[1;10H');
  assert.equal(c.screenSettled(vt.snapshot()).some((action) => action.type === 'showMenu'), true);
  vt.dispose();
});

test('Esc cierra el menú aunque el programa lo vuelva a dibujar igual', async () => {
  // Si el programa ignora Esc, el menú sigue en su pantalla, pero la persona
  // ya lo cerró en la app: no vuelve hasta que cambie.
  const vt = createVirtualTerminal(40, 4);
  await vt.write('user> ');
  const c = createController();
  c.boxChanged('np', 2, vt.snapshot());
  await vt.write('np\x1b[2;1H❯ npm\x1b[3;1H  npx\x1b[1;9H');
  c.screenSettled(vt.snapshot());
  c.keyForwarded('escape', vt.snapshot());
  for (let photo = 0; photo < 3; photo++) {
    assert.equal(c.screenSettled(vt.snapshot()).some((action) => action.type === 'showMenu'), false);
    assert.equal(c.lastDecision.menu, null);
    assert.equal(c.handlesKey('down'), false, 'sin menú, ↓ con texto es del cuadro');
  }
  await vt.write('\x1b[2;1H  npm\x1b[3;1H❯ npx\x1b[1;9H');
  assert.equal(c.screenSettled(vt.snapshot()).some((action) => action.type === 'showMenu'), true);
  vt.dispose();
});

test('un clic manda las flechas hasta esa opción y después Enter', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('user> ');
  const c = createController();
  c.boxChanged('np', 2, vt.snapshot());
  await vt.write('np\x1b[2;1H❯ npm\x1b[3;1H  npx\x1b[4;1H  nproc\x1b[1;9H');
  c.screenSettled(vt.snapshot());
  assert.equal(writes(c.optionChosen(2, vt.snapshot())), '\x1b[B\x1b[B\r');
  vt.dispose();
});

test('Tab se reenvía y la relectura trae el nombre completado', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  c.boxChanged('ls al', 5, vt.snapshot());
  await vt.write('ls al');
  assert.equal(writes(c.keyForwarded('tab', vt.snapshot())), '\t');
  await vt.write('pine.txt');
  assert.equal(box(c.screenSettled(vt.snapshot())), 'ls alpine.txt');
  vt.dispose();
});

test('el texto fantasma se muestra al final y la flecha derecha lo acepta', async () => {
  const vt = createVirtualTerminal(40, 2);
  await vt.write('$ ');
  const c = createController();
  c.boxChanged('Get-Ch', 6, vt.snapshot());
  await vt.write('Get-Ch\x1b[2mildItem\x1b[0m\x1b[1;9H');
  const settled = c.screenSettled(vt.snapshot());
  const ghost = settled.find((action) => action.type === 'showGhost');
  assert.equal(ghost?.type === 'showGhost' ? ghost.text : '', 'ildItem');
  assert.equal(writes(c.keyForwarded('right', vt.snapshot())), '\x1b[C');
  assert.equal(c.handlesKey('left'), false);
  vt.dispose();
});

test('las flechas de aplicación se mandan como ESC O', async () => {
  const vt = createVirtualTerminal(20, 2);
  await vt.write('\x1b[?1h');
  const c = createController();
  assert.equal(vt.snapshot().applicationCursorKeys, true);
  assert.equal(writes(c.keyForwarded('down', vt.snapshot())), '\x1bOB');
  vt.dispose();
});

test('Enter de una línea ejecuta, vacía el cuadro y olvida la baseline', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('user> ');
  const c = createController();
  c.boxChanged('np', 2, vt.snapshot());
  await vt.write('np\x1b[2;1H❯ npm\x1b[3;1H  npx\x1b[1;9H');
  c.screenSettled(vt.snapshot());
  const actions = c.submitted(false);
  assert.equal(writes(actions), '\r');
  assert.equal(box(actions), '');
  assert.equal(actions.some((action) => action.type === 'hideMenu'), true);
  await vt.write('\x1b[H\x1b[Jnpx\r\nuser> \x1b[2;1H❯ npm');
  assert.equal(c.screenSettled(vt.snapshot()).some((action) => action.type === 'showMenu'), false);
  vt.dispose();
});

test('varias líneas sin modo 2004 no se envían', async () => {
  const vt = createVirtualTerminal(20, 2);
  await vt.write('$ ');
  const c = createController();
  c.boxChanged('a\nb', 3, vt.snapshot());
  const actions = c.submitted(false);
  assert.equal(writes(actions), '');
  assert.equal(actions.some((action) => action.type === 'notice' && action.key === 'notice.paste'), true);
  assert.equal(box(actions), undefined);
  vt.dispose();
});

test('reiniciar la shell olvida el cuadro y el menú', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('user> ');
  const c = createController();
  c.boxChanged('np', 2, vt.snapshot());
  await vt.write('np\x1b[2;1H❯ npm\x1b[3;1H  npx\x1b[1;9H');
  c.screenSettled(vt.snapshot());
  const reset = c.shellRestarted();
  assert.equal(box(reset), '');
  assert.equal(reset.some((action) => action.type === 'hideMenu'), true);
  await vt.write('\x1b[H\x1b[J$ ');
  assert.equal(writes(c.boxChanged('z', 1, vt.snapshot())), 'z');
  vt.dispose();
});

test('un menú que scrolleó respecto de la baseline se sigue viendo', async () => {
  const vt = createVirtualTerminal(30, 8);
  await vt.write('l0\r\nl1\r\nl2\r\nl3\r\nl4\r\n$ ');
  const c = createController();
  const origin = vt.snapshot();
  c.boxChanged('np', 2, origin);
  await vt.write('\x1b[H\x1b[Jl2\r\nl3\r\nl4\r\n$ np\r\n\x1b[1m❯\x1b[0m npm\r\n  npx\r\n  nproc');
  const settled = c.screenSettled(vt.snapshot());
  const shown = settled.find((action) => action.type === 'showMenu');
  assert.equal(shown?.type, 'showMenu', screenText(vt.snapshot()).join('\n'));
  if (shown?.type === 'showMenu') {
    assert.deepEqual(shown.list.items.map((item) => item.text), ['npm', 'npx', 'nproc']);
  }
  assert.equal(screenText(origin).some((line) => line.includes('l0')), true);
  assert.equal(screenText(vt.snapshot()).some((line) => line.includes('l0')), false);
  vt.dispose();
});

test('mover el caret fuera del final esconde el fantasma', async () => {
  const vt = createVirtualTerminal(40, 2);
  await vt.write('$ ');
  const c = createController();
  c.boxChanged('Get-Ch', 6, vt.snapshot());
  await vt.write('Get-Ch\x1b[2mildItem\x1b[0m\x1b[1;9H');
  c.screenSettled(vt.snapshot());
  const moved = c.caretMoved(0, 0);
  assert.equal(moved.some((action) => action.type === 'hideGhost'), true);
  assert.equal(writes(c.keyForwarded('right', vt.snapshot())), '');
  vt.dispose();
});

test('Ctrl+C interrumpe, vacía el cuadro y no manda borrados de más', async () => {
  const vt = createVirtualTerminal(30, 3);
  await vt.write('$ ');
  const c = createController();
  c.boxChanged('hola', 4, vt.snapshot());
  const actions = c.interrupted();
  assert.equal(writes(actions), '\x03');
  assert.equal(box(actions), '');
  await vt.write('\x1b[H\x1b[J$ ');
  assert.equal(writes(c.boxChanged('z', 1, vt.snapshot())), 'z');
  vt.dispose();
});

// Cancelar con Ctrl+C un pedido recién mandado: el programa (Claude Code, por
// ejemplo) devuelve el texto a su línea. El cuadro tiene que traerlo; si no, lo
// que se escribe después se suma detrás sin que el cuadro lo sepa.
test('Ctrl+C relee la línea: si el programa devuelve el texto, vuelve al cuadro', async () => {
  const vt = createVirtualTerminal(40, 6);
  await vt.write('\x1b[?1049h\x1b[2J\x1b[H────\r\n❯ \r\n────\x1b[2;3H');
  const c = createController();
  c.boxChanged('hola', 4, vt.snapshot());
  await vt.write('hola');
  c.submitted(true);
  await vt.write('\x1b[2;3H\x1b[K');
  c.screenSettled(vt.snapshot());
  const cut = c.interrupted(vt.snapshot());
  assert.equal(writes(cut), '\x03');
  assert.equal(box(cut), '');
  await vt.write('\x1b[2;3Hhola');
  const settled = c.screenSettled(vt.snapshot());
  assert.equal(box(settled), 'hola');
  assert.equal(banner(settled), undefined);
  assert.equal(writes(c.boxChanged('hola mundo', 10, null)), ' mundo');
  vt.dispose();
});

test('Ctrl+C relee aunque el texto vuelva unas fotos después', async () => {
  const vt = createVirtualTerminal(40, 6);
  await vt.write('\x1b[?1049h\x1b[2J\x1b[H────\r\n❯ \r\n────\x1b[2;3H');
  const c = createController();
  c.interrupted(vt.snapshot());
  c.screenSettled(vt.snapshot());
  await vt.write('\x1b[1;1H────');
  c.screenSettled(vt.snapshot());
  await vt.write('\x1b[2;3Hhola');
  assert.equal(box(c.screenSettled(vt.snapshot())), 'hola');
  vt.dispose();
});

test('Ctrl+C en una shell deja el cuadro vacío y sin aviso', async () => {
  const vt = createVirtualTerminal(30, 4);
  await vt.write('$ ');
  const c = createController();
  c.boxChanged('echo hi', 7, vt.snapshot());
  await vt.write('echo hi');
  c.interrupted(vt.snapshot());
  await vt.write('^C\r\n$ ');
  const settled = c.screenSettled(vt.snapshot());
  assert.equal(box(settled), undefined);
  assert.equal(banner(settled), undefined);
  assert.equal(writes(c.boxChanged('ls', 2, vt.snapshot())), 'ls');
  vt.dispose();
});

test('Ctrl+C relee también con el cuadro «Como un editor de texto»', async () => {
  const vt = createVirtualTerminal(40, 6);
  await vt.write('\x1b[?1049h\x1b[2J\x1b[H────\r\n❯ \r\n────\x1b[2;3H');
  const c = createController();
  c.setForwardNavigation(false);
  c.interrupted(vt.snapshot());
  await vt.write('\x1b[2;3Hhola');
  assert.equal(box(c.screenSettled(vt.snapshot())), 'hola');
  vt.dispose();
});

test('Ctrl+C sin poder leer la línea no avisa', async () => {
  const vt = createVirtualTerminal(30, 4);
  await vt.write('$ ');
  const c = createController();
  c.interrupted(vt.snapshot());
  await vt.write('\x1b[?1049h\x1b[2J\x1b[Hotra cosa');
  const settled = c.screenSettled(vt.snapshot());
  assert.equal(banner(settled), undefined);
  assert.equal(writes(c.boxChanged('z', 1, vt.snapshot())), 'z');
  vt.dispose();
});

test('con el cuadro vacío no se muestra el texto fantasma', async () => {
  const idle = createVirtualTerminal(40, 1);
  await idle.write('Get-Ch\x1b[2mildItem\x1b[0m\x1b[1;7H');
  const waiting = createController();
  assert.equal(waiting.screenSettled(idle.snapshot()).some((action) => action.type === 'showGhost'), false);
  idle.dispose();

  const vt = createVirtualTerminal(40, 1);
  await vt.write('$ ');
  const c = createController();
  c.boxChanged('Get-Ch', 6, vt.snapshot());
  await vt.write('Get-Ch\x1b[2mildItem\x1b[0m\x1b[1;9H');
  const shown = c.screenSettled(vt.snapshot()).find((action) => action.type === 'showGhost');
  assert.equal(shown?.type === 'showGhost' ? shown.text : '', 'ildItem');
  c.boxChanged('', 0, vt.snapshot());
  assert.equal(c.screenSettled(vt.snapshot()).some((action) => action.type === 'showGhost'), false);
  vt.dispose();
});

test('una entrada cortada en varias filas se relee entera y la tecla siguiente no reescribe la línea', async () => {
  const text = 'este texto es largo a proposito cuando no entra';
  const start = await paint(60, 4, ['❯ '], { row: 0, col: 2 });
  const wrapped = await paint(60, 4, [
    '❯ este texto es largo a proposito cuando',
    '  no entra',
  ], { row: 1, col: 10 });
  const c = createController();
  c.boxChanged(text, text.length, start);
  c.keyForwarded('tab', start);
  const settled = c.screenSettled(wrapped);
  assert.equal(c.lastDecision.reading, text);
  assert.equal(box(settled), undefined);
  assert.equal(writes(c.boxChanged(`${text}!`, text.length + 1, wrapped)), '!');
});

test('Enter en desconocido manda retorno y varias líneas se pegan sin borrar', async () => {
  const vt = createVirtualTerminal(30, 4);
  await vt.write('$ ');
  const c = createController();
  c.enterDirect(vt.snapshot());
  await vt.write('\x1b[2J\x1b[Hsin prompt');
  assert.equal(banner(c.exitDirect(vt.snapshot())), true);
  assert.equal(writes(c.boxChanged('hola', 4, vt.snapshot())), 'hola');
  const one = c.submitted(false);
  assert.equal(writes(one), '\r');
  assert.equal(box(one), '');
  assert.equal(banner(one), false);
  vt.dispose();

  const other = createVirtualTerminal(30, 4);
  await other.write('$ ');
  const many = createController();
  many.enterDirect(other.snapshot());
  await other.write('\x1b[2J\x1b[Hsin prompt');
  assert.equal(banner(many.exitDirect(other.snapshot())), true);
  many.boxChanged('a\nb', 3, other.snapshot());
  const blocked = many.submitted(false);
  assert.equal(writes(blocked), '');
  assert.equal(blocked.some((action) => action.type === 'notice' && action.key === 'notice.paste'), true);
  assert.equal(banner(blocked), undefined);
  assert.equal(writes(many.submitted(true)), '\x1b[200~a\nb\x1b[201~\r');
  other.dispose();
});

test('varias líneas escritas sin modo 2004 borran con DEL desde el primer salto y lo pegan', async () => {
  const vt = createVirtualTerminal(20, 3);
  await vt.write('$ ');
  const c = createController();
  c.boxChanged('ab', 2, vt.snapshot());
  c.boxChanged('a\nb', 3, null);
  assert.equal(writes(c.submitted(true)), '\x7f\x1b[200~\n\x1b[201~b\r');
  vt.dispose();
});

test('con modo 2004 los saltos se mandan en vivo y Enter sólo manda el retorno', async () => {
  const vt = createVirtualTerminal(20, 3);
  await vt.write('$ ');
  const c = createController();
  assert.equal(writes(c.boxChanged('a', 1, vt.snapshot(), true)), 'a');
  assert.equal(writes(c.boxChanged('a\n', 2, null, true)), '\x1b[200~\n\x1b[201~');
  assert.equal(writes(c.boxChanged('a\nb', 3, null, true)), 'b');
  assert.equal(writes(c.submitted(true)), '\r');
  vt.dispose();
});

test('sin modo 2004, el primer salto del cuadro avisa enseguida que no se va a poder enviar', async () => {
  const vt = createVirtualTerminal(20, 3);
  await vt.write('$ ');
  const c = createController();
  const notices = (actions: readonly Action[]) =>
    actions.filter((action) => action.type === 'notice').map((action) => action.type === 'notice' && action.key);
  assert.deepEqual(notices(c.boxChanged('a', 1, vt.snapshot(), false)), []);
  assert.deepEqual(notices(c.boxChanged('a\n', 2, null, false)), ['notice.multiline']);
  assert.deepEqual(notices(c.boxChanged('a\nb', 3, null, false)), [], 'no se repite mientras sigue habiendo saltos');
  assert.deepEqual(notices(c.boxChanged('ab', 2, null, false)), []);
  assert.deepEqual(notices(c.boxChanged('a\nb', 3, null, false)), ['notice.multiline'], 'vuelve a avisar con un salto nuevo');

  const live = createController();
  live.boxChanged('a', 1, vt.snapshot(), true);
  assert.deepEqual(notices(live.boxChanged('a\n', 2, null, true)), [], 'con modo 2004 no hay aviso');
  vt.dispose();
});

test('en desconocido, los saltos mandados en vivo no se vuelven a pegar', async () => {
  const vt = createVirtualTerminal(30, 4);
  await vt.write('$ ');
  const c = createController();
  c.enterDirect(vt.snapshot());
  await vt.write('\x1b[2J\x1b[Hsin prompt');
  assert.equal(banner(c.exitDirect(vt.snapshot())), true);
  assert.equal(writes(c.boxChanged('a\nb', 3, vt.snapshot(), true)), 'a\x1b[200~\n\x1b[201~b');
  assert.equal(writes(c.submitted(true)), '\r');
  vt.dispose();
});

test('el retroceso con el cuadro vacío se reenvía en cualquier estado', async () => {
  const vt = createVirtualTerminal(30, 4);
  await vt.write('$ ');
  const c = createController();
  assert.equal(writes(c.backspace()), '\x7f');
  c.boxChanged('a', 1, vt.snapshot());
  assert.equal(writes(c.backspace()), '');
  c.enterDirect(vt.snapshot());
  assert.equal(writes(c.backspace()), '');
  await vt.write('\x1b[2J\x1b[Hsin prompt');
  c.exitDirect(vt.snapshot());
  assert.equal(writes(c.backspace()), '\x7f');
  vt.dispose();
});

test('Ctrl+C, reiniciar la shell o una relectura confiable esconden el aviso', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const lost = createController();
  lost.enterDirect(vt.snapshot());
  await vt.write('\x1b[2J\x1b[Hsin prompt');
  assert.equal(banner(lost.exitDirect(vt.snapshot())), true);
  const cut = lost.interrupted();
  assert.equal(writes(cut), '\x03');
  assert.equal(banner(cut), false);

  const restarted = createController();
  await vt.write('\x1b[2J\x1b[H$ ');
  restarted.enterDirect(vt.snapshot());
  await vt.write('\x1b[2J\x1b[Hsin prompt');
  assert.equal(banner(restarted.exitDirect(vt.snapshot())), true);
  assert.equal(banner(restarted.shellRestarted()), false);

  const again = createController();
  await vt.write('\x1b[2J\x1b[H$ ');
  again.enterDirect(vt.snapshot());
  await vt.write('\x1b[2J\x1b[Hsin prompt');
  assert.equal(banner(again.exitDirect(vt.snapshot())), true);
  await vt.write('\x1b[2J\x1b[H$ ');
  again.keyForwarded('up', vt.snapshot());
  await vt.write('echo hola');
  const settled = again.screenSettled(vt.snapshot());
  assert.equal(box(settled), 'echo hola');
  assert.equal(banner(settled), false);
  vt.dispose();
});

test('otra relectura fallida no borra lo que se escribió mientras era desconocido', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  c.enterDirect(vt.snapshot());
  await vt.write('\x1b[2J\x1b[Hsin prompt');
  c.exitDirect(vt.snapshot());
  assert.equal(writes(c.boxChanged('hola', 4, vt.snapshot())), 'hola');
  c.keyForwarded('up', vt.snapshot());
  vt.resize(22, 4);
  const again = c.screenSettled(vt.snapshot());
  assert.equal(box(again), undefined);
  assert.equal(c.lastDecision.reading, null);
  assert.equal(writes(c.boxChanged('hola!', 5, null)), '!');
  vt.dispose();
});

test('no se corre la detección si no hay nada que hacer, y un chorro grande la frena', async () => {
  const c = createController();
  assert.equal(c.needsSettle(), false);
  assert.equal(burstBlocksSettle(64 * 1024), false);
  assert.equal(burstBlocksSettle(64 * 1024 + 1), true);
});

const NAV_KEYS = ['up', 'down', 'left', 'right', 'tab', 'enter', 'escape'] as const;

test('sin reenvío de navegación no aparece el menú y esas teclas se quedan en el cuadro', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('user> ');
  const c = createController();
  c.setForwardNavigation(false);
  c.boxChanged('np', 2, vt.snapshot());
  await vt.write('np\x1b[2;1H❯ npm\x1b[3;1H  npx\x1b[4;1H  nproc\x1b[1;9H');
  const settled = c.screenSettled(vt.snapshot());
  assert.equal(settled.some((action) => action.type === 'showMenu'), false);
  assert.equal(c.lastDecision.menu, null);
  for (const kind of NAV_KEYS) {
    assert.equal(c.handlesKey(kind), false, kind);
    assert.equal(writes(c.keyForwarded(kind, vt.snapshot())), '', kind);
  }
  assert.equal(writes(c.boxChanged('npx', 3, null)), 'x');
  assert.equal(writes(c.backspace()), '');
  c.boxChanged('', 0, vt.snapshot());
  assert.equal(writes(c.backspace()), '\x7f');
  vt.dispose();
});

test('desactivar el reenvío oculta el menú que estaba visible', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('user> ');
  const c = createController();
  c.boxChanged('np', 2, vt.snapshot());
  await vt.write('np\x1b[2;1H❯ npm\x1b[3;1H  npx\x1b[1;9H');
  assert.equal(c.screenSettled(vt.snapshot()).some((action) => action.type === 'showMenu'), true);
  const hidden = c.setForwardNavigation(false);
  assert.equal(hidden.some((action) => action.type === 'hideMenu'), true);
  assert.equal(c.lastDecision.menu, null);
  const again = c.screenSettled(vt.snapshot());
  assert.equal(again.some((action) => action.type === 'showMenu'), false);
  assert.equal(c.setForwardNavigation(true).some((action) => action.type === 'showMenu'), false);
  const back = c.screenSettled(vt.snapshot());
  assert.equal(back.some((action) => action.type === 'showMenu'), true);
  assert.equal(c.handlesKey('down'), true);
  assert.equal(writes(c.keyForwarded('down', vt.snapshot())), '\x1b[B');
  vt.dispose();
});

test('desactivar el reenvío oculta el texto fantasma y no lo vuelve a mostrar', async () => {
  const vt = createVirtualTerminal(40, 2);
  await vt.write('$ ');
  const c = createController();
  c.boxChanged('Get-Ch', 6, vt.snapshot());
  await vt.write('Get-Ch\x1b[2mildItem\x1b[0m\x1b[1;9H');
  assert.equal(c.screenSettled(vt.snapshot()).some((action) => action.type === 'showGhost'), true);
  const hidden = c.setForwardNavigation(false);
  assert.equal(hidden.some((action) => action.type === 'hideGhost'), true);
  assert.equal(c.handlesKey('right'), false);
  assert.equal(c.screenSettled(vt.snapshot()).some((action) => action.type === 'showGhost'), false);
  vt.dispose();
});

test('al volver de la pantalla alternativa se relee el prompt y no queda el aviso', async () => {
  const vt = createVirtualTerminal(40, 6);
  await vt.write('$ ');
  const c = createController();
  await vt.write('\x1b[?1049h\x1b[2J\x1b[H/etc/profile');
  c.enterDirect(vt.snapshot());
  await vt.write('\x1b[?1049l\x1b[2J\x1b[H$ ');
  const left = c.exitDirect(vt.snapshot());
  assert.equal(vt.snapshot().altScreen, false);
  assert.equal(c.lastDecision.reading, '');
  assert.equal(banner(left), undefined);
  assert.equal(box(left), undefined);
  vt.dispose();
});

test('salir de la pantalla alternativa suelta el modo directo, se haya entrado como se haya entrado', () => {
  assert.equal(shouldExitDirect(true, true, false), true);
  assert.equal(shouldExitDirect(true, false, true), false);
  assert.equal(shouldExitDirect(true, true, true), false);
  assert.equal(shouldExitDirect(true, false, false), false);
  assert.equal(shouldExitDirect(false, true, false), false);
});

test('el completado que llega después de varias fotos quietas entra al cuadro', async () => {
  const vt = createVirtualTerminal(60, 4);
  await vt.write('PS> ');
  const c = createController();
  c.boxChanged('Get-Ch', 6, vt.snapshot());
  await vt.write('Get-Ch');
  assert.equal(writes(c.injectKey('\x1b[Z', vt.snapshot())), '\x1b[Z');
  for (let i = 0; i < 8; i += 1) {
    assert.equal(box(c.screenSettled(vt.snapshot())), undefined);
    assert.equal(c.awaitingReread(), true);
  }
  await vt.write('\x1b[1;5H\x1b[KGet-ChildItem');
  assert.equal(box(c.screenSettled(vt.snapshot())), 'Get-ChildItem');
  assert.equal(c.awaitingReread(), false);
  vt.dispose();
});

test('un completado que tarda varios segundos también entra al cuadro', async () => {
  const vt = createVirtualTerminal(60, 4);
  await vt.write('PS> ');
  const c = createController();
  c.boxChanged('Get-Ch', 6, vt.snapshot());
  await vt.write('Get-Ch');
  c.keyForwarded('tab', vt.snapshot());
  for (let i = 0; i < 60; i += 1) assert.equal(box(c.screenSettled(vt.snapshot())), undefined);
  assert.equal(c.awaitingReread(), true);
  await vt.write('\x1b[1;5H\x1b[KGet-ChildItem');
  assert.equal(box(c.screenSettled(vt.snapshot())), 'Get-ChildItem');
  assert.equal(c.awaitingReread(), false);
  vt.dispose();
});

test('la espera del completado se espacia y se termina', async () => {
  const vt = createVirtualTerminal(60, 4);
  await vt.write('PS> ');
  const c = createController();
  c.boxChanged('Get-Ch', 6, vt.snapshot());
  await vt.write('Get-Ch');
  c.keyForwarded('tab', vt.snapshot());
  let waited = 0;
  let looks = 0;
  assert.equal(c.rereadDelay(), 40);
  while (c.awaitingReread() && looks < 1000) {
    waited += c.rereadDelay();
    looks += 1;
    c.screenSettled(vt.snapshot());
  }
  assert.ok(waited > 10_000 && waited < 20_000, `esperó ${waited} ms`);
  assert.ok(looks < 150, `miró ${looks} fotos`);
  vt.dispose();
});

test('una foto ilegible mientras se espera un completado lento no vacía el cuadro ni avisa', async () => {
  const vt = createVirtualTerminal(60, 4);
  await vt.write('PS> ');
  const c = createController();
  c.boxChanged('Get-Ch', 6, vt.snapshot());
  await vt.write('Get-Ch');
  c.keyForwarded('tab', vt.snapshot());
  for (let i = 0; i < 60; i += 1) c.screenSettled(vt.snapshot());
  await vt.write('\x1b[2J\x1b[H');
  const actions = c.screenSettled(vt.snapshot());
  assert.equal(box(actions), undefined);
  assert.equal(banner(actions), undefined);
  vt.dispose();
});

test('si se escribe mientras se espera un completado lento, gana lo escrito', async () => {
  const vt = createVirtualTerminal(60, 4);
  await vt.write('PS> ');
  const c = createController();
  c.boxChanged('Get-Ch', 6, vt.snapshot());
  await vt.write('Get-Ch');
  c.keyForwarded('tab', vt.snapshot());
  for (let i = 0; i < 60; i += 1) c.screenSettled(vt.snapshot());
  assert.equal(c.rereadDelay(), 250);
  c.boxChanged('dir', 3, vt.snapshot());
  // Ya no se espera el completado: la línea vieja no pisa lo nuevo.
  assert.equal(c.rereadDelay(), 40);
  for (let i = 0; i < 10; i += 1) assert.equal(box(c.screenSettled(vt.snapshot())), undefined);
  assert.equal(c.awaitingReread(), false);
  vt.dispose();
});

test('con el cuadro vacío no se espera de más: lo que llega tarde no entra', async () => {
  const vt = createVirtualTerminal(60, 4);
  await vt.write('$ ');
  const c = createController();
  c.keyForwarded('up', vt.snapshot());
  for (let i = 0; i < 60; i += 1) c.screenSettled(vt.snapshot());
  assert.equal(c.awaitingReread(), false);
  await vt.write('aviso de otro programa');
  assert.equal(box(c.screenSettled(vt.snapshot())), undefined);
  vt.dispose();
});

test('una tecla reenviada con el cuadro vacío se relee sin aceptar sugerencia', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  const actions = c.injectKey('\x0c', vt.snapshot());
  assert.equal(writes(actions), '\x0c');
  assert.equal(c.awaitingReread(), true);
  await vt.write('echo hola');
  assert.equal(box(c.screenSettled(vt.snapshot())), 'echo hola');
  vt.dispose();
});

test('con el reenvío apagado una tecla extra no sale del cuadro', async () => {
  const vt = createVirtualTerminal(40, 2);
  await vt.write('$ ');
  const c = createController();
  c.setForwardNavigation(false);
  assert.equal(writes(c.injectKey('\x0c', vt.snapshot())), '');
  assert.equal(c.awaitingReread(), false);
  vt.dispose();
});

test('sin reenvío, salir del modo directo sigue releyendo la línea', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  c.setForwardNavigation(false);
  c.enterDirect(vt.snapshot());
  await vt.write('ls -l');
  assert.equal(box(c.exitDirect(vt.snapshot())), 'ls -l');
  c.shellRestarted();
  assert.equal(c.handlesKey('up'), false);
  vt.dispose();
});

// Un TUI de menús como los de Bubble Tea: pantalla alternativa, cursor oculto
// y un menú que se maneja con j/k y Enter.
const TUI_ITEMS = ['[ Choose the branch ]', '[ Type a branch name ]', '[ Skip ]'];

function tuiFrame(selected: number): string {
  let out = '\x1b[H\x1b[2JWhich branch do pull requests land on in this repo?\r\n';
  TUI_ITEMS.forEach((item, index) => {
    out += index === selected ? `\x1b[36m> ${item}\x1b[0m\r\n` : `  ${item}\r\n`;
  });
  out += '\r\n\x1b[2mj:up  k:down  enter:select  r:refresh  ::actions  m:mouse off  q:quit\x1b[0m';
  return out;
}

function notices(actions: readonly Action[]): string[] {
  return actions.flatMap((action) => (action.type === 'notice' ? [action.key] : []));
}

/** Mira fotos asentadas hasta que el controlador decida algo distinto de `recheck`. */
function settleDirect(c: InputController, screen: Screen): string | null {
  for (let photo = 1; photo <= AUTO_DIRECT_PHOTOS; photo += 1) {
    const verdict = c.observeDirect(screen);
    if (verdict !== 'recheck') return verdict;
  }
  return 'recheck';
}

test('pantalla alternativa con el cursor oculto pide el modo directo; vim con el cursor visible no', async () => {
  const vt = createVirtualTerminal(80, 10);
  await vt.write('$ ');
  assert.equal(shouldEnterDirect(vt.snapshot()), false);
  await vt.write('\x1b[?25l');
  assert.equal(shouldEnterDirect(vt.snapshot()), false, 'pantalla normal con el cursor oculto');
  await vt.write('\x1b[?25h\x1b[?1049h~\r\n~\r\n"a.txt" 2L');
  assert.equal(shouldEnterDirect(vt.snapshot()), false, 'vim deja el cursor visible');
  await vt.write(`\x1b[?25l${tuiFrame(0)}`);
  const tui = vt.snapshot();
  assert.equal(shouldEnterDirect(tui), true);
  assert.equal(shouldExitAutoDirect('auto', tui), false);
  await vt.write('\x1b[?25h');
  assert.equal(shouldExitAutoDirect('auto', vt.snapshot()), true);
  assert.equal(shouldExitAutoDirect('manual', vt.snapshot()), false);
  vt.dispose();
});

test('un TUI de menús entra solo al modo directo después de dos fotos y avisa', async () => {
  const vt = createVirtualTerminal(80, 10);
  await vt.write('$ ');
  const c = createController();
  await vt.write(`\x1b[?1049h\x1b[?25l${tuiFrame(0)}`);
  const screen = vt.snapshot();
  assert.equal(c.observeDirect(screen), 'recheck');
  assert.equal(c.observeDirect(screen), 'enter');
  const entered = c.enterDirect(screen, 'auto');
  assert.deepEqual(notices(entered), ['direct.auto']);
  assert.equal(writes(entered), '');
  assert.equal(c.directEntry(), 'auto');
  // Ya adentro, el mismo programa no pide nada más.
  assert.equal(c.observeDirect(screen), null);
  vt.dispose();
});

test('una sola foto con el cursor oculto no alcanza para entrar', async () => {
  const vt = createVirtualTerminal(80, 10);
  const c = createController();
  await vt.write(`\x1b[?1049h\x1b[?25l${tuiFrame(0)}`);
  assert.equal(c.observeDirect(vt.snapshot()), 'recheck');
  await vt.write('\x1b[?25h');
  assert.equal(c.observeDirect(vt.snapshot()), null);
  await vt.write('\x1b[?25l');
  assert.equal(c.observeDirect(vt.snapshot()), 'recheck', 'la cuenta vuelve a empezar');
  vt.dispose();
});

test('entrar solo no borra ni manda lo que había en el cuadro', async () => {
  const vt = createVirtualTerminal(80, 10);
  await vt.write('$ ');
  const c = createController();
  c.boxChanged('git', 3, vt.snapshot());
  await vt.write('git');
  await vt.write(`\x1b[?1049h\x1b[?25l${tuiFrame(0)}`);
  const screen = vt.snapshot();
  assert.equal(settleDirect(c, screen), 'enter');
  const entered = c.enterDirect(screen, 'auto');
  assert.equal(writes(entered), '');
  assert.equal(box(entered), undefined);
  assert.equal(c.needsPreSendScreen('git'), false, 'el cuadro sigue con su texto');
  vt.dispose();
});

test('la entrada automática vale también con el reenvío de teclas apagado', async () => {
  const vt = createVirtualTerminal(80, 10);
  const c = createController();
  c.setForwardNavigation(false);
  await vt.write(`\x1b[?1049h\x1b[?25l${tuiFrame(0)}`);
  assert.equal(settleDirect(c, vt.snapshot()), 'enter');
  vt.dispose();
});

test('si entró sola, vuelve al cuadro cuando el programa muestra el cursor en la pantalla alternativa', async () => {
  const vt = createVirtualTerminal(80, 10);
  const c = createController();
  await vt.write(`\x1b[?1049h\x1b[?25l${tuiFrame(1)}`);
  c.enterDirect(vt.snapshot(), 'auto');
  // El TUI abre un campo de texto y muestra el cursor ahí.
  await vt.write('\x1b[H\x1b[2JBranch name: \x1b[?25h');
  assert.equal(c.observeDirect(vt.snapshot()), 'recheck');
  assert.equal(c.observeDirect(vt.snapshot()), 'exit');
  c.exitDirect(vt.snapshot(), 'auto');
  assert.equal(c.directEntry(), null);
  // Si vuelve al menú con el cursor oculto, entra de nuevo.
  await vt.write(`\x1b[?25l${tuiFrame(1)}`);
  assert.equal(settleDirect(c, vt.snapshot()), 'enter');
  vt.dispose();
});

test('si la persona entró a mano, el cursor visible no la saca del modo directo', async () => {
  const vt = createVirtualTerminal(80, 10);
  const c = createController();
  await vt.write(`\x1b[?1049h\x1b[?25l${tuiFrame(0)}`);
  c.enterDirect(vt.snapshot());
  assert.equal(c.directEntry(), 'manual');
  await vt.write('\x1b[H\x1b[2JBranch name: \x1b[?25h');
  for (let photo = 0; photo < 4; photo += 1) assert.equal(c.observeDirect(vt.snapshot()), null);
  // La regla de siempre sí vale: salir de la pantalla alternativa.
  assert.equal(shouldExitDirect(true, true, false), true);
  vt.dispose();
});

test('volver al cuadro a mano no vuelve a entrar solo hasta que el programa cambie', async () => {
  const vt = createVirtualTerminal(80, 10);
  const c = createController();
  await vt.write(`\x1b[?1049h\x1b[?25l${tuiFrame(0)}`);
  c.enterDirect(vt.snapshot(), 'auto');
  c.exitDirect(vt.snapshot());
  for (let photo = 0; photo < 4; photo += 1) assert.equal(c.observeDirect(vt.snapshot()), null);
  await vt.write('\x1b[?25h');
  assert.equal(settleDirect(c, vt.snapshot()), 'live');
  await vt.write('\x1b[?25l');
  assert.equal(settleDirect(c, vt.snapshot()), 'enter');
  vt.dispose();
});

// Borrador (spec, punto 3): volver al cuadro a mano con un programa que toma
// cada tecla como una orden. El caso del reporte: `n` en un TUI de revisión
// pasaba a la entrada siguiente aunque el cuadro la mostrara como pendiente.

/** Un TUI de menús abierto y la persona que vuelve al cuadro a mano. */
async function draftOver(boxText = ''): Promise<{ vt: ReturnType<typeof createVirtualTerminal>; c: InputController; left: Action[] }> {
  const vt = createVirtualTerminal(80, 10);
  await vt.write('$ ');
  const c = createController();
  if (boxText !== '') {
    c.boxChanged(boxText, boxText.length, vt.snapshot());
    await vt.write(boxText);
  }
  await vt.write(`\x1b[?1049h\x1b[?25l${tuiFrame(0)}`);
  c.enterDirect(vt.snapshot(), 'auto');
  const left = c.exitDirect(vt.snapshot());
  return { vt, c, left };
}

test('volver al cuadro a mano con un TUI de menús empieza un borrador y lo avisa', async () => {
  const { vt, c, left } = await draftOver();
  assert.equal(c.drafting(), true);
  assert.deepEqual(notices(left), ['draft.notice']);
  assert.equal(writes(left), '');
  assert.equal(box(left), undefined);
  assert.notEqual(banner(left), true, 'no hay una línea que leer: no aparece el aviso de línea ilegible');
  vt.dispose();
});

test('en el borrador nada va al programa', async () => {
  const { vt, c } = await draftOver();
  const screen = vt.snapshot();
  assert.equal(writes(c.boxChanged('n', 1, c.needsPreSendScreen('n') ? screen : null)), '', 'la n se queda en el cuadro');
  assert.equal(writes(c.boxChanged('nf', 2, null, true)), '');
  assert.equal(writes(c.boxChanged('nf\nq', 4, null, true)), '', 'tampoco los saltos con el modo 2004');
  for (const kind of ['enter', 'tab', 'up', 'down', 'left', 'right', 'escape'] as const) {
    assert.equal(c.handlesKey(kind), false, `${kind} es del cuadro`);
  }
  assert.equal(writes(c.injectKey('\x1b', screen)), '', 'Esc no va');
  assert.equal(writes(c.injectKey('\x06', screen)), '', 'Ctrl+F no va');
  assert.equal(writes(c.boxChanged('', 0, null)), '');
  assert.equal(writes(c.backspace()), '', 'Retroceso con el cuadro vacío no va');
  assert.equal(c.canPasteToProgram(true), false, 'una ruta soltada se queda en el cuadro');
  assert.equal(writes(c.pasteToProgram('', 'a.png', ' ', screen)), '');
  assert.deepEqual(c.screenSettled(screen), [], 'no hay menú ni relectura');
  assert.deepEqual(c.refresh(screen), [], 'el atajo de releer no lee nada');
  assert.equal(c.needsSettle(), false);
  vt.dispose();
});

test('el borrador conserva lo que ya había en el cuadro', async () => {
  const { vt, c, left } = await draftOver('git');
  assert.equal(c.drafting(), true);
  assert.equal(box(left), undefined, 'el cuadro no se toca');
  assert.equal(writes(left), '');
  vt.dispose();
});

test('Ctrl+C en el borrador sí llega al programa y vacía el cuadro', async () => {
  const { vt, c } = await draftOver();
  c.boxChanged('n', 1, null);
  const stop = c.interrupted(vt.snapshot());
  assert.equal(writes(stop), '\x03');
  assert.equal(box(stop), '');
  assert.equal(c.awaitingReread(), false);
  vt.dispose();
});

test('pegar el borrador vacía el cuadro; al volver al modo directo termina', async () => {
  const { vt, c } = await draftOver();
  c.boxChanged('nota', 4, null);
  assert.equal(box(c.draftSent()), '');
  c.enterDirect(vt.snapshot(), 'auto');
  assert.equal(c.drafting(), false);
  assert.equal(c.directEntry(), 'auto');
  vt.dispose();
});

test('fuera del borrador, draftSent no hace nada', () => {
  assert.deepEqual(createController().draftSent(), []);
});

test('el borrador termina con dos fotos sin la condición, no con una', async () => {
  const { vt, c } = await draftOver();
  // Un redibujo que muestra el cursor un instante no lo termina.
  await vt.write('\x1b[?25h');
  assert.equal(c.observeDirect(vt.snapshot()), 'recheck');
  await vt.write('\x1b[?25l');
  assert.equal(c.observeDirect(vt.snapshot()), null);
  assert.equal(c.drafting(), true);
  await vt.write('\x1b[?25h');
  assert.equal(settleDirect(c, vt.snapshot()), 'live');
  assert.equal(c.drafting(), false);
  vt.dispose();
});

test('al terminar el borrador, el cuadro vuelve al espejo y manda lo que tiene', async () => {
  const { vt, c } = await draftOver();
  c.boxChanged('ab', 2, null);
  // El programa abre un campo de texto con el cursor visible.
  await vt.write('\x1b[H\x1b[2JBranch: \x1b[?25h');
  assert.equal(settleDirect(c, vt.snapshot()), 'live');
  assert.equal(c.needsPreSendScreen('ab'), true, 'para el controlador, la línea estaba vacía');
  assert.equal(writes(c.boxChanged('ab', 2, vt.snapshot())), 'ab');
  await vt.write('ab');
  assert.equal(writes(c.boxChanged('abc', 3, null)), 'c', 'y sigue en vivo');
  vt.dispose();
});

test('dejar la pantalla alternativa también termina el borrador', async () => {
  const { vt, c } = await draftOver();
  await vt.write('\x1b[?25h\x1b[?1049l');
  assert.equal(settleDirect(c, vt.snapshot()), 'live');
  assert.equal(c.drafting(), false);
  vt.dispose();
});

test('con el cursor visible (vim, less) volver al cuadro no es un borrador', async () => {
  const vt = createVirtualTerminal(80, 10);
  const c = createController();
  await vt.write('\x1b[?1049h~\r\n~\r\n"a.txt" 2L');
  c.enterDirect(vt.snapshot());
  const left = c.exitDirect(vt.snapshot());
  assert.equal(c.drafting(), false);
  assert.deepEqual(notices(left), []);
  vt.dispose();
});

test('reiniciar la shell termina el borrador', async () => {
  const { vt, c } = await draftOver();
  c.shellRestarted();
  assert.equal(c.drafting(), false);
  vt.dispose();
});

test('reiniciar la shell olvida cómo se entró al modo directo', async () => {
  const vt = createVirtualTerminal(80, 10);
  const c = createController();
  await vt.write(`\x1b[?1049h\x1b[?25l${tuiFrame(0)}`);
  c.enterDirect(vt.snapshot(), 'auto');
  c.shellRestarted();
  assert.equal(c.directEntry(), null);
  assert.equal(c.observeDirect(vt.snapshot()), 'recheck');
  vt.dispose();
});

// Etapa 13, punto 4: «Enter no hizo nada» en el TUI de menús. Con el cursor
// visible (para que no entre la regla nueva) y parado en la fila elegida, la
// heurística de menús toma las otras opciones como sugerencias. Aun así, Enter
// manda `\r` al programa: no se queda en el cuadro. Lo que sí pasa es que el
// cuadro conserva `jkjk` y la relectura falla (aviso de línea ilegible).
test('TUI de menús con el cursor visible: Enter manda el retorno aunque se detecte un menú', async () => {
  const vt = createVirtualTerminal(80, 10);
  const c = createController();
  let selected = 0;
  const frame = () => `${tuiFrame(selected)}\x1b[${selected + 2};1H\x1b[?25h`;
  await vt.write(`\x1b[?1049h${frame()}`);
  assert.equal(c.observeDirect(vt.snapshot()), null, 'cursor visible: no entra solo');
  let text = '';
  let sawMenu = false;
  for (const key of 'jkjk') {
    const next = text + key;
    const screen = c.needsPreSendScreen(next) ? vt.snapshot() : null;
    assert.equal(writes(c.boxChanged(next, next.length, screen)), key, 'cada letra sale en el momento');
    text = next;
    selected = key === 'k' ? Math.min(TUI_ITEMS.length - 1, selected + 1) : Math.max(0, selected - 1);
    await vt.write(frame());
    if (c.screenSettled(vt.snapshot()).some((action) => action.type === 'showMenu')) sawMenu = true;
  }
  assert.equal(sawMenu, true, 'la heurística ve un menú que no es de sugerencias');
  assert.equal(c.handlesKey('enter'), true);
  const enter = c.keyForwarded('enter', vt.snapshot());
  assert.equal(writes(enter), '\r', 'Enter llega al programa');
  assert.equal(box(enter), undefined, 'el cuadro conserva jkjk');
  await vt.write(frame());
  assert.equal(banner(c.screenSettled(vt.snapshot())), true, 'la relectura no puede leer la línea');
  vt.dispose();
});

test('una ruta pegada al final le llega al programa como pegado y el cuadro toma lo que muestra', async () => {
  const vt = createVirtualTerminal(60, 4);
  await vt.write('$ ');
  const c = createController();
  assert.equal(c.canPasteToProgram(true), true, 'cuadro vacío');
  assert.equal(c.canPasteToProgram(false), false, 'sin modo 2004 no');
  const pasted = c.pasteToProgram('', 'C:/tmp/a.png', ' ', vt.snapshot());
  assert.equal(writes(pasted), '\x1b[200~C:/tmp/a.png\x1b[201~ ');
  assert.equal(box(pasted), 'C:/tmp/a.png ');
  // El programa reemplaza la ruta por su marca: el cuadro la sigue.
  await vt.write('[Image #1] ');
  assert.equal(box(c.screenSettled(vt.snapshot())), '[Image #1] ');
  // Lo que se escribe después es una diferencia sobre lo que se leyó.
  assert.equal(writes(c.boxChanged('[Image #1] mirá', 15, null, true)), 'mirá');
  vt.dispose();
});

test('con texto antes, el espacio de separación va escrito y la ruta pegada', async () => {
  const vt = createVirtualTerminal(60, 4);
  await vt.write('$ ');
  const c = createController();
  c.boxChanged('mirá', 4, vt.snapshot(), true);
  await vt.write('mirá');
  assert.equal(writes(c.pasteToProgram(' ', '/a.png', ' ', vt.snapshot())), ' \x1b[200~/a.png\x1b[201~ ');
  vt.dispose();
});

test('no se pega al programa con el cursor del cuadro en el medio', async () => {
  const vt = createVirtualTerminal(60, 4);
  await vt.write('$ ');
  const c = createController();
  c.boxChanged('hola', 4, vt.snapshot(), true);
  c.caretMoved(2, 2);
  assert.equal(c.canPasteToProgram(true), false);
  c.caretMoved(4, 4);
  assert.equal(c.canPasteToProgram(true), true);
  vt.dispose();
});

test('si el programa cambia lo pegado al seguir escribiendo, la próxima edición relee la línea', async () => {
  const vt = createVirtualTerminal(60, 4);
  await vt.write('$ ');
  const c = createController();
  c.pasteToProgram('', 'C:/tmp/a.png', '', vt.snapshot());
  await vt.write('[Image #1]');
  assert.equal(box(c.screenSettled(vt.snapshot())), '[Image #1]');
  // El programa mete un espacio propio antes de lo que se escribe.
  assert.equal(c.needsPreSendScreen('[Image #1]q'), true);
  assert.equal(writes(c.boxChanged('[Image #1]q', 11, vt.snapshot(), true)), 'q');
  await vt.write(' q');
  assert.equal(box(c.screenSettled(vt.snapshot())), '[Image #1] q');
  // Una sola vez: después vuelve a ser el espejo de siempre.
  assert.equal(c.needsPreSendScreen('[Image #1] qu'), false);
  vt.dispose();
});

test('releer a pedido trae al cuadro lo que el programa cambió por su cuenta', async () => {
  const vt = createVirtualTerminal(60, 4);
  await vt.write('$ ');
  const c = createController();
  c.boxChanged('git co', 6, vt.snapshot());
  await vt.write('git co');
  c.screenSettled(vt.snapshot());
  // El programa expande la abreviatura sin que el cuadro se entere.
  await vt.write('\b\bcheckout');
  assert.equal(box(c.refresh(vt.snapshot())), 'git checkout');
  // Lo que sigue es una diferencia sobre lo leído.
  assert.equal(writes(c.boxChanged('git checkout main', 17, null)), ' main');
  vt.dispose();
});

function boxCaret(actions: readonly Action[]): number | undefined {
  const found = actions.find((action) => action.type === 'setBox');
  return found?.type === 'setBox' ? found.caret : undefined;
}

test('un paréntesis que el programa cierra solo entra al cuadro, con el cursor en el medio', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  c.boxChanged('echo', 4, vt.snapshot());
  await vt.write('echo');
  assert.equal(box(c.screenSettled(vt.snapshot())), undefined);
  c.boxChanged('echo(', 5, null);
  // El programa escribe el par y deja el cursor entre los dos.
  await vt.write('()\b');
  // La primera foto no alcanza: puede ser un redibujo a medias.
  assert.equal(box(c.screenSettled(vt.snapshot())), undefined);
  const confirmed = c.screenSettled(vt.snapshot());
  assert.equal(box(confirmed), 'echo()');
  assert.equal(boxCaret(confirmed), 5);
  // Lo siguiente lleva antes el cursor del programa al final, y borra desde ahí.
  assert.equal(writes(c.boxChanged('echo(x)', 6, null)), '\x1b[C\x7fx)');
  vt.dispose();
});

test('un completado que llega con una tecla común entra al cuadro', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  c.boxChanged('git ch', 6, vt.snapshot());
  await vt.write('git ch');
  c.screenSettled(vt.snapshot());
  c.boxChanged('git che', 7, null);
  await vt.write('eckout ');
  c.screenSettled(vt.snapshot());
  assert.equal(box(c.screenSettled(vt.snapshot())), 'git checkout ');
  assert.equal(writes(c.boxChanged('git checkout m', 14, null)), 'm');
  vt.dispose();
});

test('el texto que ya estaba en la línea entra al cuadro con la primera tecla', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  // El cuadro aprende el prompt al escribir y vaciar.
  c.boxChanged('a', 1, vt.snapshot());
  await vt.write('a');
  c.boxChanged('', 0, null);
  await vt.write('\b \b');
  c.screenSettled(vt.snapshot());
  // El programa pone texto en la línea por su cuenta.
  await vt.write('ls -l');
  c.boxChanged('a', 1, vt.snapshot());
  await vt.write('a');
  c.screenSettled(vt.snapshot());
  assert.equal(box(c.screenSettled(vt.snapshot())), 'ls -la');
  vt.dispose();
});

test('un programa que todavía no dibujó lo escrito no cambia el cuadro', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  c.boxChanged('ech', 3, vt.snapshot());
  await vt.write('ec');
  assert.equal(box(c.screenSettled(vt.snapshot())), undefined);
  assert.equal(box(c.screenSettled(vt.snapshot())), undefined);
  await vt.write('h');
  assert.equal(c.screenSettled(vt.snapshot()).length, 0);
  assert.equal(c.awaitingReread(), false);
  vt.dispose();
});

test('una línea distinta que no contiene lo escrito no cambia el cuadro', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  c.boxChanged('secreto', 7, vt.snapshot());
  // El programa oculta lo que se escribe.
  await vt.write('**********');
  for (let look = 0; look < 8; look++) assert.equal(box(c.screenSettled(vt.snapshot())), undefined);
  assert.equal(c.awaitingReread(), false);
  vt.dispose();
});

test('un prompt a la derecha no entra al cuadro', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ \x1b[1;30H~/proyecto\x1b[1;3H');
  const c = createController();
  c.boxChanged('ls', 2, vt.snapshot());
  await vt.write('ls');
  assert.equal(box(c.screenSettled(vt.snapshot())), undefined);
  assert.equal(box(c.screenSettled(vt.snapshot())), undefined);
  vt.dispose();
});

test('después de borrar no se comprueba: un programa atrasado muestra el texto viejo', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  c.boxChanged('abcdef', 6, vt.snapshot());
  await vt.write('abcdef');
  c.screenSettled(vt.snapshot());
  c.boxChanged('abc', 3, null);
  assert.equal(c.awaitingReread(), false);
  assert.equal(box(c.screenSettled(vt.snapshot())), undefined);
  vt.dispose();
});

test('si se sigue escribiendo antes de la foto de confirmación, no se pisa el cuadro', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  c.boxChanged('f(', 2, vt.snapshot());
  await vt.write('f()\b');
  c.screenSettled(vt.snapshot());
  c.boxChanged('f(x', 3, null);
  // El programa redibuja lo que sigue al cursor: x y el cierre.
  await vt.write('x)\b');
  // La foto ahora muestra f(x) y lo escrito es f(x: es la nueva comprobación.
  assert.equal(box(c.screenSettled(vt.snapshot())), undefined);
  assert.equal(box(c.screenSettled(vt.snapshot())), 'f(x)');
  vt.dispose();
});

test('con el cuadro «Como un editor de texto» también se comprueba lo escrito', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  c.setForwardNavigation(false);
  c.boxChanged('f(', 2, vt.snapshot());
  await vt.write('f()\b');
  assert.equal(box(c.screenSettled(vt.snapshot())), undefined);
  const adopted = c.screenSettled(vt.snapshot());
  assert.equal(box(adopted), 'f()');
  assert.equal(boxCaret(adopted), 2);
  // El cierre se pisa igual que en el otro modo.
  const over = c.boxChanged('f())', 3, null);
  assert.equal(writes(over), '');
  assert.equal(box(over), 'f()');
  vt.dispose();
});

/** Programa de prueba que cierra solo los paréntesis: deja el par y vuelve el cursor. */
async function adoptPair(vt: Awaited<ReturnType<typeof createVirtualTerminal>>, c: InputController, text: string): Promise<void> {
  c.boxChanged(text, text.length, vt.snapshot());
  await vt.write(`${text})\b`);
  c.screenSettled(vt.snapshot());
  assert.equal(box(c.screenSettled(vt.snapshot())), `${text})`);
}

test('escribir el cierre que puso el programa lo pisa en vez de duplicarlo', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  await adoptPair(vt, c, 'echo(');
  // Lo de adentro se escribe antes del cierre.
  assert.equal(writes(c.boxChanged('echo(1)', 6, null)), '\x1b[C\x7f1)');
  await vt.write('\b1)');
  // El `)` tecleado no se manda: ya está en la línea.
  const over = c.boxChanged('echo(1))', 7, null);
  assert.equal(writes(over), '');
  assert.equal(box(over), 'echo(1)');
  assert.equal(boxCaret(over), 7);
  // Ya no queda cierre que pisar: otro `)` se escribe.
  assert.equal(writes(c.boxChanged('echo(1))', 8, null)), ')');
  vt.dispose();
});

test('mover el cursor del cuadro olvida el cierre que se podía pisar', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  await adoptPair(vt, c, 'f(');
  c.caretMoved(0, 0);
  c.caretMoved(2, 2);
  // El `)` se agrega: el cuadro queda con dos.
  const typed = c.boxChanged('f())', 3, null);
  assert.equal(writes(typed), '\x1b[C)');
  assert.equal(box(typed), undefined);
  vt.dispose();
});

test('si el programa agrega un cierre al reescribir la cola, el cursor del cuadro sigue donde se escribía', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  await adoptPair(vt, c, 'f(');
  // Se escribe `(` adentro: el espejo borra el `)` y reescribe `()`.
  assert.equal(writes(c.boxChanged('f(()', 3, null)), '\x1b[C\x7f()');
  // El programa cierra otra vez el `(` y después recibe el `)`: f(()) con su cursor antes del último.
  await vt.write('\x1b[1;5H())\x1b[1;7H');
  c.screenSettled(vt.snapshot());
  const adopted = c.screenSettled(vt.snapshot());
  assert.equal(box(adopted), 'f(())');
  assert.equal(boxCaret(adopted), 3);
  vt.dispose();
});

test('una abreviatura que el programa expande con el espacio entra al cuadro', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('$ ');
  const c = createController();
  c.boxChanged('ec', 2, vt.snapshot());
  await vt.write('ec');
  c.screenSettled(vt.snapshot());
  c.boxChanged('ec ', 3, null);
  await vt.write('\b\bWrite-Output ');
  c.screenSettled(vt.snapshot());
  const adopted = c.screenSettled(vt.snapshot());
  assert.equal(box(adopted), 'Write-Output ');
  assert.equal(boxCaret(adopted), 13);
  vt.dispose();
});

// Shell integration: la shell marca con OSC 133;B dónde empieza la entrada.
const MARK_A = '\x1b]133;A\x07';
const MARK_B = '\x1b]133;B\x07';

test('con la marca de la shell, releer trae el texto que ya estaba aunque el cuadro no conozca el prompt', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write(`${MARK_A}PS C:\\> ${MARK_B}Get-ChildItem`);
  const c = createController();
  assert.equal(box(c.refresh(vt.snapshot())), 'Get-ChildItem');
  assert.deepEqual(c.lastDecision.anchor, { row: 0, col: 8 });
  // Lo que sigue es una diferencia sobre lo leído.
  assert.equal(writes(c.boxChanged('Get-ChildItem -Force', 20, null)), ' -Force');
  vt.dispose();
});

test('sin la marca, el mismo caso no puede saber que el texto ya estaba', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write('PS C:\\> Get-ChildItem');
  const c = createController();
  assert.equal(box(c.refresh(vt.snapshot())), undefined);
  vt.dispose();
});

test('con la marca, lo escrito antes de que aparezca el prompt queda anclado después del prompt', async () => {
  const vt = createVirtualTerminal(40, 4);
  const c = createController();
  // Consola recién abierta: todavía no hay prompt y el cursor está en la columna 0.
  c.boxChanged('ec', 2, vt.snapshot());
  // La shell dibuja el prompt y después lo que se escribió.
  await vt.write(`${MARK_A}PS C:\\> ${MARK_B}ec`);
  c.screenSettled(vt.snapshot());
  assert.deepEqual(c.lastDecision.anchor, { row: 0, col: 8 });
  assert.equal(c.lastDecision.reading, 'ec');
  // El programa agrega algo por su cuenta y la comprobación lo toma.
  assert.equal(writes(c.boxChanged('ech', 3, null)), 'h');
  await vt.write('ho');
  c.screenSettled(vt.snapshot());
  assert.equal(box(c.screenSettled(vt.snapshot())), 'echo');
  vt.dispose();
});

test('con la marca, la relectura sigue sirviendo después de un cambio de ancho', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write(`${MARK_A}$ ${MARK_B}`);
  const c = createController();
  c.keyForwarded('up', vt.snapshot());
  vt.resize(30, 4);
  // La shell (o ConPTY) redibuja la línea con el ancho nuevo.
  await vt.write('\x1b[1;1H\x1b[0J$ echo hola');
  assert.equal(box(c.screenSettled(vt.snapshot())), 'echo hola');
  assert.equal(c.lastDecision.anchor?.col, 2);
  vt.dispose();
});

test('después de Enter la marca vieja no se usa para leer lo que pide el comando', async () => {
  const vt = createVirtualTerminal(40, 6);
  await vt.write(`${MARK_A}$ ${MARK_B}`);
  const c = createController();
  c.boxChanged('python', 6, vt.snapshot());
  await vt.write('python');
  c.screenSettled(vt.snapshot());
  const sent = writes(c.submitted(false));
  vt.marks.noteSent(sent);
  await vt.write('\r\nPython 3\r\n>>> ');
  assert.equal(vt.snapshot().inputStart, null);
  c.keyForwarded('up', vt.snapshot());
  await vt.write('1 + 1');
  assert.equal(box(c.screenSettled(vt.snapshot())), '1 + 1');
  assert.deepEqual(c.lastDecision.anchor, { row: 2, col: 4 });
  vt.dispose();
});

test('el texto fantasma se detecta desde la marca', async () => {
  const vt = createVirtualTerminal(40, 4);
  await vt.write(`${MARK_A}PS> ${MARK_B}`);
  const c = createController();
  c.boxChanged('git', 3, vt.snapshot());
  await vt.write('git\x1b[2m status\x1b[0m\x1b[7D');
  const actions = c.screenSettled(vt.snapshot());
  const ghost = actions.find((action) => action.type === 'showGhost');
  assert.equal(ghost?.type === 'showGhost' ? ghost.text : undefined, ' status');
  vt.dispose();
});

test('la línea que llena la fila justo hasta el borde, con el cursor al principio de la siguiente, se relee', async () => {
  const vt = createVirtualTerminal(20, 4);
  await vt.write('$ ');
  const c = createController();
  c.keyForwarded('up', vt.snapshot());
  // 2 + 18 = 20 columnas; ConPTY deja el cursor en la fila de abajo.
  await vt.write('echo 1234567890123\x1b[2;1H');
  const actions = c.screenSettled(vt.snapshot());
  assert.equal(box(actions), 'echo 1234567890123');
  assert.equal(banner(actions), undefined);
  vt.dispose();
});

test('el cursor al principio de la fila siguiente no alcanza si la fila de arriba no está llena', async () => {
  const vt = createVirtualTerminal(20, 4);
  await vt.write('$ ');
  const c = createController();
  c.keyForwarded('up', vt.snapshot());
  await vt.write('echo hola\x1b[2;1H');
  assert.equal(banner(c.screenSettled(vt.snapshot())), true);
  vt.dispose();
});
