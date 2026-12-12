// Respuestas de la terminal a las preguntas del programa.
//
// Un programa puede preguntarle cosas a la terminal: dónde está el cursor
// (`CSI 6 n`), qué terminal es (`CSI c`), si un modo está activo
// (`CSI ? Pm $ p`)… xterm.js las contesta por `onData`, el mismo canal que
// usa para las teclas. Fuera del modo directo el teclado lo maneja el cuadro y
// lo que sale de `onData` no se manda; pero las respuestas sí tienen que
// llegar. Si no, el programa se queda esperando: PSReadLine en Linux y Mac
// pide la posición del cursor al arrancar y toma las teclas siguientes como
// la respuesta. En Windows no se notaba porque ConPTY contesta esa pregunta
// por su cuenta.
//
// Acá se reconocen sólo respuestas. Teclas, foco (`CSI I`, `CSI O`) y mouse
// no pasan: en modo cuadro esos eventos no son de la persona hacia el programa.

const ESC = '\u001b';

/** Cada forma de respuesta, anclada al principio de lo que falta leer. */
const REPORTS: readonly RegExp[] = [
  // Posición del cursor (CPR y DECXCPR): CSI [?] fila ; columna [; página] R
  /^\u001b\[\??\d+;\d+(?:;\d+)?R/,
  // Estado del dispositivo (DSR 5): CSI 0 n, CSI 3 n
  /^\u001b\[\d+n/,
  // Atributos del dispositivo (DA1 y DA2): CSI ? … c, CSI > … c
  /^\u001b\[[?>][\d;]*c/,
  // Estado de un modo (DECRPM): CSI [?] modo ; valor $ y
  /^\u001b\[\??\d+;\d+\$y/,
  // Tamaño de la ventana o de las celdas (XTWINOPS): CSI 4|6|8 ; alto ; ancho t
  /^\u001b\[[468];\d+;\d+t/,
  // Teclado progresivo (kitty): CSI ? flags u
  /^\u001b\[\?\d+u/,
  // Cadenas de control: DECRQSS (DCS … $ r …) y XTVERSION (DCS > | …), hasta ST
  /^\u001bP[\s\S]*?\u001b\\/,
  // Colores y otros pedidos por OSC (OSC 4, 10, 11…), hasta BEL o ST
  /^\u001b\]\d+;[^\u0007\u001b]*(?:\u0007|\u001b\\)/,
];

/**
 * `true` si `data` es una o varias respuestas de la terminal seguidas, sin
 * nada más en el medio. Lo que no sea respuesta hace que todo sea `false`.
 */
export function isTerminalReport(data: string): boolean {
  if (!data.startsWith(ESC)) return false;
  let rest = data;
  while (rest.length > 0) {
    const match = REPORTS.map((pattern) => pattern.exec(rest)).find((found) => found !== null);
    if (!match) return false;
    rest = rest.slice(match[0].length);
  }
  return true;
}
