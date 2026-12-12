// Espejo del cuadro de texto.
//
// El cuadro es la fuente de verdad. Cada cambio se traduce a lo que hay que
// escribir en la consola para que la línea del programa quede igual: se borra
// desde el primer code point distinto (DEL, `\x7f`) y se reescribe el resto.
//
// Si el usuario mueve el cursor y edita en el medio, el prefijo común es más
// corto: se borra todo lo que está después de ese punto y se vuelve a escribir.
// No hace falta saber dónde está el caret. Un emoji o un acento de un solo
// code point no se parten (no se comparan unidades UTF-16).
//
// Saltos de línea: si el programa activó el modo 2004, cada tramo de saltos se
// manda en vivo como pegado entre corchetes (`ESC[200~\nESC[201~`). Así el
// programa lo toma como un salto literal y no como Enter, y la línea del
// programa queda igual que el cuadro. Un DEL borra el salto como cualquier
// otro carácter. Sin el modo 2004, los saltos no se mandan mientras se
// escribe, y Enter con varias líneas no manda nada (el llamador avisa).

export interface MirrorState {
  /** Texto que el espejo dejó en la línea del programa. Los saltos, sólo como `\n`. */
  readonly sent: string;
}

export interface MirrorUpdate {
  readonly state: MirrorState;
  readonly data: string;
}

export type EnterResult =
  | { readonly kind: 'submit'; readonly data: string; readonly state: MirrorState }
  | { readonly kind: 'blocked' };

const DEL = '\x7f';

export function emptyMirror(): MirrorState {
  return { sent: '' };
}

/** Code points, para no cortar un par sustituto por la mitad. */
export function codePoints(text: string): string[] {
  return Array.from(text);
}

/** Prefijo común por code points, DEL por cada sobrante y después el texto nuevo. */
export function diffByCodePoints(previous: string, next: string): string {
  const prev = codePoints(previous);
  const nxt = codePoints(next);
  let index = 0;
  const limit = Math.min(prev.length, nxt.length);
  while (index < limit && prev[index] === nxt[index]) index += 1;
  return DEL.repeat(prev.length - index) + nxt.slice(index).join('');
}

/**
 * Lo que se puede escribir en vivo. Con modo 2004, el cuadro con los saltos
 * llevados a `\n`; sin el modo, el cuadro sin saltos.
 */
export function liveText(text: string, bracketedPaste = false): string {
  return text.replace(/\r\n|[\n\r]/g, bracketedPaste ? '\n' : '');
}

/** Cada tramo de saltos va pegado entre corchetes: el programa no lo toma como Enter. */
function encodeNewlines(data: string): string {
  return data.replace(/\n+/g, (run) => `\x1b[200~${run}\x1b[201~`);
}

export function applyInput(state: MirrorState, text: string, bracketedPaste = false): MirrorUpdate {
  const next = liveText(text, bracketedPaste);
  return { state: { sent: next }, data: encodeNewlines(diffByCodePoints(state.sent, next)) };
}

/**
 * Enter. Si el cuadro ya está escrito en vivo, sólo el retorno. Con varias
 * líneas y modo 2004 se mandan antes los saltos que falten (el modo pudo
 * activarse después de escribir). Varias líneas sin el modo: `blocked`, y el
 * llamador no toca el cuadro ni el estado.
 */
export function applyEnter(state: MirrorState, text: string, bracketedPaste: boolean): EnterResult {
  if (!/[\r\n]/.test(text)) {
    return { kind: 'submit', data: '\r', state: emptyMirror() };
  }
  if (!bracketedPaste) return { kind: 'blocked' };
  const update = applyInput(state, text, true);
  return { kind: 'submit', data: `${update.data}\r`, state: emptyMirror() };
}
