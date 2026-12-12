// Programa de prueba de e2e/ui.test.ts: una línea con completado que dibuja
// un menú debajo, como el de muchas shells y programas de consola. No imita a
// ninguno en particular: prompt, lo escrito y una lista vertical con la opción
// elegida en video inverso, en la pantalla normal.
//
//   node completer.mjs
//
// Tab abre el menú con las opciones que empiezan con lo escrito, ↑ ↓ lo
// recorren, Enter elige y Esc lo cierra. Con el menú cerrado, Enter muestra
// «resultado: …» y termina. Ctrl+C sale.

const ESC = '\x1b';
const PROMPT = 'elegir> ';
const OPTIONS = ['villotty-alfa', 'villotty-beta', 'villotty-gama'];

let input = '';
/** @type {{ items: string[], selected: number } | null} */
let menu = null;

const out = (text) => process.stdout.write(text);

/** Redibuja desde el principio de la línea; el cursor queda al final de lo escrito. */
function draw() {
  let frame = `\r${ESC}[J${PROMPT}${input}`;
  if (menu) {
    menu.items.forEach((item, index) => {
      frame += index === menu.selected ? `\r\n${ESC}[7m ${item} ${ESC}[0m` : `\r\n ${item} `;
    });
    frame += `${ESC}[${menu.items.length}A\r${ESC}[${PROMPT.length + input.length}C`;
  }
  out(frame);
}

function finish(result) {
  menu = null;
  draw();
  if (result !== null) out(`\r\nresultado: ${result}`);
  out('\r\n');
  process.stdin.setRawMode?.(false);
  process.exit(0);
}

/** Separa lo leído en teclas: las secuencias de escape van enteras. */
function keysOf(data) {
  const keys = [];
  let index = 0;
  while (index < data.length) {
    if (data[index] === ESC && (data[index + 1] === '[' || data[index + 1] === 'O')) {
      let end = index + 2;
      while (end < data.length && !/[A-Za-z~]/.test(data[end])) end++;
      keys.push(data.slice(index, end + 1));
      index = end + 1;
    } else {
      keys.push(data[index]);
      index++;
    }
  }
  return keys;
}

function onKey(key) {
  if (key === '\x03') return finish(null);
  if (key === '\t') {
    const items = OPTIONS.filter((option) => option.startsWith(input));
    menu = items.length > 0 ? { items, selected: 0 } : null;
  } else if (key === `${ESC}[A` || key === `${ESC}OA`) {
    if (menu) menu.selected = Math.max(0, menu.selected - 1);
  } else if (key === `${ESC}[B` || key === `${ESC}OB`) {
    if (menu) menu.selected = Math.min(menu.items.length - 1, menu.selected + 1);
  } else if (key === '\r' || key === '\n') {
    if (!menu) return finish(input);
    input = menu.items[menu.selected];
    menu = null;
  } else if (key === ESC) {
    menu = null;
  } else if (key === '\x7f' || key === '\b') {
    input = Array.from(input).slice(0, -1).join('');
    menu = null;
  } else if (!key.startsWith(ESC) && key >= ' ') {
    input += key;
    menu = null;
  }
  draw();
}

if (!process.stdin.isTTY) {
  console.error('Hace falta una consola (TTY).');
  process.exit(1);
}

process.stdin.setRawMode(true);
process.stdin.setEncoding('utf8');
draw();
process.stdin.on('data', (data) => {
  for (const key of keysOf(data)) onKey(key);
});
process.stdout.on('resize', draw);
