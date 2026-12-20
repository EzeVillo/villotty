// TUI de prueba para el modo directo automático (etapa 13).
//
// Imita un menú de pantalla completa del estilo de Bubble Tea: entra en la
// pantalla alternativa, esconde el cursor y lee teclas en modo raw.
//
//   node scripts/tui/menu.mjs [--sin-pegado]
//
// Teclas:
//   j / k      sube / baja (como el programa del reporte)
//   ↑ / ↓      también mueven
//   Enter      elige la opción; «Escribir un nombre» abre un campo de texto
//   t          abre el campo de texto directamente
//   q / Ctrl+C sale (vuelve a la pantalla normal y muestra lo elegido)
//
// En el campo de texto el cursor se ve (`CSI ? 25 h`): la app tiene que volver
// sola al cuadro si había entrado sola. Enter confirma el texto y Esc vuelve
// al menú; los dos esconden el cursor otra vez.
//
// Acepta pegados entre corchetes (modo 2004), como los TUIs de Bubble Tea: un
// pegado en el menú no es una orden, se muestra como «Pegado: …»; en el campo
// de texto se agrega al campo. Con `--sin-pegado` no activa el modo 2004 (para
// el borrador del cuadro, que entonces no manda nada).

const ESC = '\x1b';
const PASTE_START = `${ESC}[200~`;
const PASTE_END = `${ESC}[201~`;
const bracketedPaste = !process.argv.includes('--sin-pegado');
const items = ['[ Choose the branch ]', '[ Type a branch name ]', '[ Skip ]'];
let selected = 0;
let mode = 'menu';
let field = '';
let last = '';
let pasted = '';

const out = (text) => process.stdout.write(text);

function drawMenu() {
  let frame = `${ESC}[?25l${ESC}[H${ESC}[2J`;
  frame += 'Which branch do pull requests land on in this repo?\r\n';
  items.forEach((item, index) => {
    frame += index === selected ? `${ESC}[36m> ${item}${ESC}[0m\r\n` : `  ${item}\r\n`;
  });
  frame += '\r\n';
  if (last) frame += `${ESC}[32mElegido: ${last}${ESC}[0m\r\n`;
  if (pasted) frame += `Pegado: ${pasted}\r\n`;
  frame += `\r\n${ESC}[2mj:up  k:down  enter:select  t:text  q:quit${ESC}[0m`;
  out(frame);
}

function drawField() {
  let frame = `${ESC}[H${ESC}[2J`;
  frame += 'Type a branch name (Enter confirma, Esc vuelve):\r\n\r\n';
  frame += `Branch: ${field}`;
  frame += `${ESC}[?25h`;
  out(frame);
}

function draw() {
  if (mode === 'menu') drawMenu();
  else drawField();
}

function quit() {
  out(`${bracketedPaste ? `${ESC}[?2004l` : ''}${ESC}[?25h${ESC}[?1049l`);
  if (last) out(`Elegido: ${last}\n`);
  process.stdin.setRawMode?.(false);
  process.exit(0);
}

function onMenuKey(key) {
  if (key === 'q' || key === '\x03') return quit();
  if (key === 'j' || key === `${ESC}[A` || key === `${ESC}OA`) selected = Math.max(0, selected - 1);
  else if (key === 'k' || key === `${ESC}[B` || key === `${ESC}OB`) selected = Math.min(items.length - 1, selected + 1);
  else if (key === 't') {
    mode = 'field';
    field = '';
  } else if (key === '\r' || key === '\n') {
    if (selected === 1) {
      mode = 'field';
      field = '';
    } else {
      last = items[selected];
    }
  }
  draw();
}

function onFieldKey(key) {
  if (key === '\x03') return quit();
  if (key === ESC) {
    mode = 'menu';
  } else if (key === '\r' || key === '\n') {
    last = field ? `branch ${field}` : last;
    mode = 'menu';
  } else if (key === '\x7f' || key === '\b') {
    field = Array.from(field).slice(0, -1).join('');
  } else if (!key.startsWith(ESC)) {
    field += key.replace(/[\x00-\x1f]/g, '');
  }
  draw();
}

if (!process.stdin.isTTY) {
  console.error('Hace falta una consola (TTY).');
  process.exit(1);
}

process.stdin.setRawMode(true);
process.stdin.setEncoding('utf8');
out(`${ESC}[?1049h${bracketedPaste ? `${ESC}[?2004h` : ''}`);
draw();

function onPaste(text) {
  const clean = text.replace(/\r\n?|\n/g, ' ').replace(/[\x00-\x1f]/g, '');
  if (mode === 'menu') pasted = clean;
  else field += clean;
  draw();
}

function onKeys(data) {
  // Las flechas llegan enteras; lo demás puede venir de a varias letras juntas.
  const keys = data.startsWith(ESC) ? [data] : Array.from(data);
  for (const key of keys) {
    if (mode === 'menu') onMenuKey(key);
    else onFieldKey(key);
  }
}

// Un pegado puede llegar partido en varias lecturas: se junta hasta la marca de cierre.
let paste = null;
process.stdin.on('data', (data) => {
  let rest = data;
  while (rest !== '') {
    if (paste !== null) {
      const end = rest.indexOf(PASTE_END);
      if (end < 0) {
        paste += rest;
        return;
      }
      onPaste(paste + rest.slice(0, end));
      paste = null;
      rest = rest.slice(end + PASTE_END.length);
      continue;
    }
    const start = rest.indexOf(PASTE_START);
    if (start < 0) {
      onKeys(rest);
      return;
    }
    if (start > 0) onKeys(rest.slice(0, start));
    paste = '';
    rest = rest.slice(start + PASTE_START.length);
  }
});
process.stdout.on('resize', draw);
