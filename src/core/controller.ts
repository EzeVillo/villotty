// Controlador del cuadro. Puro: no toca el DOM ni Electron.
//
// El renderer le pasa lo que pasó (el usuario escribió, una tecla se reenvió,
// la pantalla se calmó) y ejecuta las acciones que devuelve. Acá se decide
// cuándo releer la línea, contra qué foto comparar el menú y qué bytes mandar.
//
// La foto de referencia y el ancla valen sólo en la pantalla (normal o
// alternativa) en la que se tomaron. Si esa pantalla entra o sale de la
// alternativa, se descartan: el cuadro no se reescribe con esa foto y se
// vuelven a tomar la próxima vez que pasa de vacío a texto.
//
// En la pantalla alternativa la relectura es confiable si el caret queda al
// final del texto leído, o justo en el ancla cuando el ancla no salió del caret
// (un historial que deja el cursor al principio de lo recuperado). En ese caso,
// antes de la primera edición el cursor del programa se lleva al final con
// flechas: el espejo borra desde el final. Si no se puede leer, el estado pasa a desconocido:
// el cuadro queda vacío, no se borra nada en el programa y lo que se escriba
// después se agrega donde está el cursor. Un aviso ofrece ir al modo directo.
// El prefijo del prompt aprendido con el ancla se conserva en ese estado: al
// entrar de nuevo al modo directo se busca en la fila del cursor y, al salir,
// la línea se relee desde ahí.
//
// Con el cuadro «Como un editor de texto», las teclas de navegación y las que
// el cuadro no usa se quedan en el cuadro: no hay menú ni texto fantasma.
// Retroceso con el cuadro vacío y Ctrl+C siguen. El historial propio lo
// recorre el renderer.
//
// Shell integration: si la foto trae `inputStart` (la shell marcó con OSC
// 133;B dónde empieza la entrada, ver prompt-marks.ts), esa es el ancla, en
// lugar de buscar el prompt o el texto conocido. Lo demás (fin de la línea,
// texto fantasma, menú, si el caret sigue en la línea) se decide igual.
//
// Modo directo automático: si las fotos asentadas muestran la pantalla
// alternativa con el cursor oculto, el programa no espera texto (un menú que
// se maneja con teclas) y la app entra sola (`observeDirect`). Recuerda si la
// entrada fue automática o manual: sólo la automática sale cuando el cursor
// vuelve a verse.

import type { Screen, Row } from './screen.ts';
import { BLANK_CELL } from './screen.ts';
import { applyEnter, applyInput, liveText, type EnterResult } from './mirror.ts';
import { arrowSequence, isSingleLine } from './keys.ts';
import { atomsOf, atomsText, caretOf, isBoxChar } from './heuristics/cells.ts';
import {
  caretFinishesInput,
  findInputAnchor,
  inputContinues,
  readInputLine,
  readInputLineWithCaret,
  type LineReading,
} from './heuristics/reread.ts';
import { detectGhostText, detectSuggestions, keysToSelect, type SuggestionList } from './heuristics/suggestions.ts';
import type { MessageKey } from './i18n/index.ts';
import type { GridPos } from './heuristics/types.ts';

export type KeyKind = 'up' | 'down' | 'left' | 'right' | 'tab' | 'escape' | 'enter';

export type Action =
  | { readonly type: 'write'; readonly data: string }
  | { readonly type: 'setBox'; readonly text: string; readonly caret?: number }
  | { readonly type: 'showMenu'; readonly list: SuggestionList }
  | { readonly type: 'hideMenu' }
  | { readonly type: 'showGhost'; readonly text: string }
  | { readonly type: 'hideGhost' }
  | { readonly type: 'notice'; readonly key: MessageKey }
  | { readonly type: 'syncBanner'; readonly visible: boolean };

export interface Decision {
  readonly event: string;
  readonly anchor: GridPos | null;
  readonly reading: string | null;
  readonly menu: SuggestionList | null;
  readonly actions: readonly Action[];
}

/** Por encima de esto, en el último medio segundo, no conviene detectar todavía. */
export const BURST_BYTES = 64 * 1024;

export function burstBlocksSettle(bytesInLastHalfSecond: number): boolean {
  return bytesInLastHalfSecond > BURST_BYTES;
}

/**
 * Sale del modo directo al pasar de la pantalla alternativa a la normal
 * (terminó vim, htop, less…), sin importar cómo se entró.
 */
export function shouldExitDirect(direct: boolean, wasAlt: boolean, isAlt: boolean): boolean {
  return direct && wasAlt && !isAlt;
}

/** Quién decidió entrar o salir del modo directo: la persona (atajo, botón) o la app. */
export type DirectOrigin = 'manual' | 'auto';

/**
 * El programa no espera una línea de texto: usa la pantalla alternativa y
 * escondió el cursor (DECTCEM). Cada tecla es una orden, así que el cuadro no
 * sirve. vim, less y Claude Code dejan el cursor visible y no entran.
 */
export function shouldEnterDirect(screen: Screen): boolean {
  return screen.altScreen && !screen.cursor.visible;
}

/**
 * Si la app entró sola, vuelve al cuadro cuando el programa muestra otra vez el
 * cursor en la pantalla alternativa (por ejemplo, un TUI que abre un campo de
 * texto). Una entrada manual no sale por el cursor.
 */
export function shouldExitAutoDirect(origin: DirectOrigin | null, screen: Screen): boolean {
  return origin === 'auto' && screen.altScreen && screen.cursor.visible;
}

/**
 * Fotos asentadas seguidas que tienen que coincidir antes de entrar o salir
 * solo. Los programas esconden el cursor un instante mientras redibujan
 * (Claude Code lo hace en cada cuadro): una sola foto no alcanza.
 */
export const AUTO_DIRECT_PHOTOS = 2;

/** Cuánto esperar para la foto de confirmación si la salida sigue quieta. */
export const AUTO_DIRECT_RECHECK_MS = 150;

/**
 * `recheck`: la condición se vio una vez; hay que mirar otra foto asentada.
 * `live`: terminó el borrador; el cuadro vuelve a mandar en vivo.
 */
export type DirectVerdict = 'enter' | 'exit' | 'live' | 'recheck' | null;

const PASTE_NOTICE: MessageKey = 'notice.paste';
const MULTILINE_NOTICE: MessageKey = 'notice.multiline';

function hasNewline(text: string): boolean {
  return /[\r\n]/.test(text);
}
const AUTO_DIRECT_NOTICE: MessageKey = 'direct.auto';
const DRAFT_NOTICE: MessageKey = 'draft.notice';

interface AnchorShot {
  readonly screen: Screen;
  readonly pos: GridPos;
}

/** Comienzo de la línea para releer. `trusted`: no se tomó del caret de esa misma foto. */
interface Located {
  readonly pos: GridPos;
  readonly trusted: boolean;
}

/** El cursor del programa quedó antes del final del texto leído. */
interface CaretBehind {
  readonly count: number;
  readonly applicationCursorKeys: boolean;
}

/** Fotos seguidas, ya quietas, en las que la línea puede seguir igual antes del redibujo. */
const UNCHANGED_REREADS = 40;

/**
 * Con texto en el cuadro se sigue mirando, más espaciado: un completado puede
 * tardar varios segundos (el primero de PowerShell en una máquina lenta, uno
 * que consulta la red). Son unos 15 segundos más; si se escribe, se deja.
 */
const LATE_REREADS = 60;

/** Cada cuánto se mira otra foto si el programa no manda nada. */
const REREAD_MS = 40;
const LATE_REREAD_MS = 250;

interface Pending {
  readonly hintScreen: Screen;
  readonly hint: GridPos;
  readonly trusted: boolean;
  readonly accept: boolean;
  /** Si no se puede leer, no pasa a desconocido ni avisa (relectura tras Ctrl+C). */
  readonly quiet: boolean;
  readonly generation: number;
  /**
   * Cuántas fotos seguidas dejaron la línea igual. PowerShell completa
   * Shift+Tab un rato después de la primera foto quieta.
   */
  readonly unchanged: number;
  /** Comprobación tras escribir, en vez de una relectura completa. */
  readonly verify: Verify | null;
}

/**
 * Después de escribir se mira si el programa agregó algo por su cuenta: un
 * paréntesis que se cerró solo, un completado, texto que ya estaba en la
 * línea, una abreviatura que se expande. Sólo se toma la línea si es más
 * larga que lo mandado y además lo contiene entero y en orden, o la tecla
 * agregó al final y quedó justo antes del cursor del programa (el programa
 * reemplazó lo anterior); y si dos fotos seguidas la muestran igual. Cualquier otra diferencia
 * (el programa todavía no dibujó, oculta lo que se escribe) no toca el cuadro.
 */
interface Verify {
  /**
   * La edición sólo agregó al final. Entonces el cursor del cuadro va donde lo
   * dejó el programa (un completado lo lleva al final). Si hubo borrados, el
   * espejo reescribió la cola y el cursor del programa no dice dónde se
   * editaba: el del cuadro se queda junto a lo que escribió la persona.
   */
  readonly append: boolean;
  /** Lo que se acaba de escribir. */
  readonly typed: string;
  /** Lectura de la foto anterior, para confirmarla con la siguiente. */
  readonly seen: string | null;
}

/** Cierres que un programa agrega solo y que el cuadro deja pisar. */
const CLOSERS = /^[)\]}"'`]+$/u;

/** Fotos que se miran para comprobar una tecla antes de darla por buena. */
const VERIFY_LOOKS = 6;

export function createController(): InputController {
  return new InputController();
}

export class InputController {
  private box = '';
  private caret = 0;
  private sent = '';
  /** Apagado: el cuadro es la única fuente de la línea. */
  private forwardNavigation = true;
  private sync: 'known' | 'unknown' = 'known';
  private bannerVisible = false;
  private direct = false;
  /** Cómo se entró al modo directo; null fuera de él. */
  private directOrigin: DirectOrigin | null = null;
  /** Fotos asentadas seguidas que piden lo mismo (entrar o salir solo). */
  private autoStreak: { readonly verdict: 'enter' | 'exit'; readonly count: number } | null = null;
  /**
   * La persona salió a mano con la condición de entrada vigente: no se vuelve
   * a entrar solo hasta que la condición se corte.
   */
  private autoDeclined = false;
  /**
   * Fotos asentadas seguidas, durante el borrador, en las que la condición de
   * entrada no se cumple. Hacen falta `AUTO_DIRECT_PHOTOS` para terminarlo.
   */
  private declineBreaks = 0;
  private generation = 0;
  private baseline: AnchorShot | null = null;
  private inputAnchor: AnchorShot | null = null;
  /** Texto de la fila que está antes del ancla. Sobrevive a una lectura fallida. */
  private promptPrefix: string | null = null;
  private menu: SuggestionList | null = null;
  private ghost: string | null = null;
  /**
   * El menú que la persona cerró con Esc. Mientras el programa lo siga
   * dibujando igual (todavía no redibujó, o ignora Esc) no vuelve a aparecer.
   */
  private dismissed: SuggestionList | null = null;
  /**
   * ↑ o ↓ trajeron la línea desde el historial del programa y nadie la editó:
   * las flechas siguen recorriéndolo aunque el cuadro ya tenga texto.
   */
  private browsing = false;
  /**
   * Hubo un pegado al programa: la próxima edición también relee la línea. Un
   * programa puede cambiar lo pegado recién cuando llega más texto (Claude
   * Code agrega un espacio tras «[Image #1]»), y el cuadro tiene que enterarse.
   */
  private rereadNextEdit = false;
  private pending: Pending | null = null;
  /** Caracteres entre el cursor del programa y el final de la línea, si no está al final. */
  private caretBehind: CaretBehind | null = null;
  /**
   * Cierres que agregó el programa y quedaron justo después del cursor del
   * cuadro (el `)` de un paréntesis que se cerró solo). Escribir ese mismo
   * carácter lo pisa en vez de duplicarlo, como en un editor.
   */
  private typeOver: string | null = null;

  lastDecision: Decision = { event: 'init', anchor: null, reading: null, menu: null, actions: [] };

  /** Quedó una relectura en vuelo: la próxima foto puede completar lo que esta todavía no mostró. */
  awaitingReread(): boolean {
    return this.pending !== null;
  }

  /** En cuánto mirar la próxima foto de la relectura en vuelo. */
  rereadDelay(): number {
    return this.pending && this.pending.unchanged >= UNCHANGED_REREADS ? LATE_REREAD_MS : REREAD_MS;
  }

  /**
   * Borrador: la persona volvió al cuadro a mano y el programa sigue tomando
   * cada tecla como una orden (pantalla alternativa, cursor oculto). Nada va
   * en vivo; Enter lo pega todo junto y vuelve al modo directo (eso lo hace la
   * vista: `draftSent`). Ver el punto 3 del spec.
   */
  drafting(): boolean {
    return !this.direct && this.autoDeclined;
  }

  /** Hay algo que mirar cuando la salida se calme: texto, menú, fantasma o relectura. */
  needsSettle(): boolean {
    if (this.direct || this.drafting()) return false;
    if (this.pending) return true;
    if (this.menu) return true;
    if (this.ghost) return true;
    return this.box !== '';
  }

  /** True si el cuadro vacío está por recibir texto y hay que fotografiar antes de mandarlo. */
  needsPreSendScreen(nextText: string): boolean {
    if (this.direct) return false;
    if (this.rereadNextEdit && nextText !== this.box) return true;
    return this.box === '' && nextText !== '';
  }

  /** Enciende o apaga el reenvío. Al apagarlo esconde el menú y el fantasma. */
  setForwardNavigation(enabled: boolean): Action[] {
    if (this.forwardNavigation === enabled) return [];
    this.forwardNavigation = enabled;
    if (enabled) return this.finish('forwardNavigation', null, null, []);
    const actions: Action[] = [];
    if (this.menu) {
      this.menu = null;
      actions.push({ type: 'hideMenu' });
    }
    this.hideGhost(actions);
    return this.finish('forwardNavigation', null, null, actions);
  }

  handlesKey(kind: KeyKind): boolean {
    if (this.direct || this.drafting() || !this.forwardNavigation) return false;
    if (kind === 'enter' || kind === 'escape') return this.menu !== null;
    if (kind === 'left' || kind === 'right') {
      if (this.menu?.layout === 'grid') return true;
      return kind === 'right' && this.ghost !== null && this.caretAtEnd();
    }
    if (kind === 'tab') return this.menu !== null || isSingleLine(this.box);
    // El historial, como el resto de las teclas del programa, con el cuadro
    // vacío. Con texto escrito las flechas son del cuadro, salvo con un menú
    // abierto o mientras se recorre el historial.
    if (kind === 'up' || kind === 'down') {
      return this.menu !== null || this.box === '' || (this.browsing && isSingleLine(this.box));
    }
    return false;
  }

  /** `bracketedPaste`: el programa activó el modo 2004 y los saltos se mandan en vivo. */
  boxChanged(text: string, caret: number, screen: Screen | null, bracketedPaste = false): Action[] {
    // En el borrador el texto se queda en el cuadro: la línea, para el
    // controlador, sigue vacía hasta que se pegue o termine el borrador.
    if (this.drafting()) return this.finish('boxChanged', null, null, []);
    const over = this.typedOver(text, caret);
    if (over !== null) {
      // El cierre ya está en la línea: sólo avanza el cursor del cuadro.
      this.caret = over;
      return this.finish('boxChanged', null, null, [{ type: 'setBox', text: this.box, caret: over }]);
    }
    if (!this.keepsTypeOver(text, caret)) this.typeOver = null;
    const actions: Action[] = [];
    if (text !== this.box) {
      this.generation += 1;
      this.browsing = false;
    }
    this.hideGhost(actions);
    if (this.direct) {
      this.box = text;
      this.caret = caret;
      return this.finish('boxChanged', null, null, actions);
    }
    const wasEmpty = this.box === '';
    if (wasEmpty && text !== '' && screen) this.captureBaseline(screen, '');
    // Sin modo 2004 los saltos no llegan al programa y Enter no va a mandar
    // nada: se avisa con el primer salto, no recién al confirmar.
    if (!bracketedPaste && hasNewline(text) && !hasNewline(this.box)) {
      actions.push({ type: 'notice', key: MULTILINE_NOTICE });
    }
    const update = applyInput({ sent: this.sent }, text, bracketedPaste);
    this.sent = update.state.sent;
    this.box = text;
    this.caret = caret;
    if (update.data) actions.push({ type: 'write', data: this.toLineEnd() + update.data });
    if (this.rereadNextEdit && update.data && screen && text !== '') {
      this.rereadNextEdit = false;
      // En silencio: si no se puede leer, el cuadro queda como estaba.
      this.arm(screen, false, undefined, true);
    } else if (isTyping(update.data) && isSingleLine(text)) {
      this.armVerify(!update.data.includes('\x7f'), update.data);
    }
    if (text === '') {
      this.rereadNextEdit = false;
      this.baseline = null;
      this.inputAnchor = null;
    }
    return this.finish('boxChanged', this.baseline?.pos ?? null, null, actions);
  }

  /**
   * Tecla que no escribe texto (Esc, Ctrl+letra, F1–F12, Shift+Tab…).
   * Arma la relectura sin aceptar una sugerencia, igual que Tab.
   */
  injectKey(data: string, screen: Screen): Action[] {
    if (this.direct || this.drafting() || !this.forwardNavigation || data === '') return this.finish('injectKey', null, null, []);
    this.browsing = false;
    this.arm(screen, false);
    return this.finish('injectKey', null, null, [{ type: 'write', data }]);
  }

  /**
   * ¿Se puede mandar algo al programa como un pegado de verdad, en vez de
   * escribirlo letra por letra? Hace falta que el programa lo pida (modo 2004),
   * que la línea esté sincronizada y que el cursor del cuadro esté al final:
   * el pegado entra donde está el cursor del programa, que es el final de lo
   * mandado. Con el cuadro «Como un editor de texto» no: no se relee la línea.
   */
  canPasteToProgram(bracketedPaste: boolean): boolean {
    return bracketedPaste && !this.direct && !this.drafting() && this.forwardNavigation && this.sync === 'known'
      && this.sent === liveText(this.box, true) && this.caretAtEnd();
  }

  /**
   * Manda `text` al final de la línea como un pegado (entre marcas del modo
   * 2004) y relee la línea cuando el programa la redibuje. Algunos programas
   * tratan distinto lo pegado: Claude Code convierte la ruta de una imagen en
   * «[Image #1]». La relectura deja el cuadro igual a lo que muestra.
   * `prefix` y `suffix` se escriben antes y después, como texto común (los
   * espacios de separación). Si el programa igual cambia la línea cuando se
   * sigue escribiendo, la próxima edición la vuelve a leer (`rereadNextEdit`).
   */
  pasteToProgram(prefix: string, text: string, suffix: string, screen: Screen): Action[] {
    if (this.direct || this.drafting() || text === '') return this.finish('pasteToProgram', null, null, []);
    const actions: Action[] = [];
    this.hideGhost(actions);
    if (this.box === '') this.captureBaseline(screen, '');
    this.generation += 1;
    this.browsing = false;
    const data = `${this.toLineEnd()}${liveText(prefix, true)}\x1b[200~${text}\x1b[201~${liveText(suffix, true)}`;
    this.box = `${this.box}${prefix}${text}${suffix}`;
    this.caret = this.box.length;
    this.sent = liveText(this.box, true);
    this.arm(screen, false);
    this.rereadNextEdit = true;
    actions.push({ type: 'write', data });
    actions.push({ type: 'setBox', text: this.box, caret: this.box.length });
    return this.finish('pasteToProgram', this.baseline?.pos ?? null, null, actions);
  }

  /**
   * Releer a pedido (el atajo de releer): el cuadro toma ya lo que muestra la
   * línea del programa. Sirve cuando el programa cambió la línea por su cuenta
   * mientras se escribía (abreviaturas, paréntesis que se cierran solos) y el
   * cuadro no se enteró. Si no se puede leer, el aviso de siempre.
   */
  refresh(screen: Screen): Action[] {
    if (this.direct || this.drafting()) return this.finish('refresh', null, null, []);
    this.arm(screen, false);
    return this.settle(screen, 'refresh');
  }

  /** Retroceso con el cuadro vacío: se reenvía, en cualquier estado de sincronía. */
  backspace(): Action[] {
    if (this.direct || this.drafting() || this.box !== '') return this.finish('backspace', null, null, []);
    return this.finish('backspace', null, null, [{ type: 'write', data: '\x7f' }]);
  }

  caretMoved(start: number, end: number): Action[] {
    this.caret = start === end ? start : -1;
    if (!this.keepsTypeOver(this.box, this.caret)) this.typeOver = null;
    const actions: Action[] = [];
    if (this.ghost && !this.caretAtEnd()) this.hideGhost(actions);
    return this.finish('caretMoved', null, null, actions);
  }

  keyForwarded(kind: KeyKind, screen: Screen): Action[] {
    if (!this.handlesKey(kind)) return this.finish('keyForwarded', null, null, []);
    if (kind === 'escape') {
      this.dismissed = this.menu;
      this.menu = null;
      return this.finish('keyForwarded', null, null, [
        { type: 'write', data: '\x1b' },
        { type: 'hideMenu' },
      ]);
    }
    if (kind === 'enter') {
      this.arm(screen, true);
      return this.finish('keyForwarded', null, null, [{ type: 'write', data: '\r' }]);
    }
    if (kind === 'tab') {
      this.browsing = false;
      this.arm(screen, false);
      return this.finish('keyForwarded', null, null, [{ type: 'write', data: '\t' }]);
    }
    // Con un menú abierto las flechas lo recorren a él, no al historial.
    if (kind === 'up' || kind === 'down') this.browsing = this.menu === null;
    this.arm(screen, false);
    return this.finish('keyForwarded', null, null, [
      { type: 'write', data: arrowSequence(kind, screen.applicationCursorKeys) },
    ]);
  }

  optionChosen(index: number, screen: Screen): Action[] {
    if (!this.menu || !Number.isInteger(index) || index < 0 || index >= this.menu.items.length) {
      return this.finish('optionChosen', null, null, []);
    }
    const keys = keysToSelect(this.menu, index, screen);
    this.browsing = false;
    this.arm(screen, true);
    return this.finish('optionChosen', null, null, [{ type: 'write', data: `${keys}\r` }]);
  }

  screenSettled(screen: Screen): Action[] {
    if (this.drafting()) return this.finish('screenSettled', null, null, []);
    return this.settle(screen, 'screenSettled');
  }

  /**
   * La vista pegó el borrador en el programa y vuelve al modo directo: el
   * cuadro queda vacío, sin nada para deshacer.
   */
  draftSent(): Action[] {
    if (!this.drafting()) return this.finish('draftSent', null, null, []);
    return this.finish('draftSent', null, null, [{ type: 'setBox', text: '', caret: 0 }]);
  }

  /** Cómo se entró al modo directo (null fuera de él). */
  directEntry(): DirectOrigin | null {
    return this.directOrigin;
  }

  /**
   * Mira una foto asentada (nunca una intermedia) y decide si la app tiene que
   * entrar o salir sola del modo directo. Pide `AUTO_DIRECT_PHOTOS` fotos
   * seguidas que coincidan; mientras tanto devuelve `recheck`. Vale también con
   * el cuadro «Como un editor de texto»: un programa así no se usa desde el cuadro.
   */
  observeDirect(screen: Screen): DirectVerdict {
    const wantsEnter = shouldEnterDirect(screen);
    if (this.drafting()) {
      // El borrador termina con fotos seguidas sin la condición, no con una:
      // los programas muestran el cursor un instante mientras redibujan.
      this.autoStreak = null;
      if (wantsEnter) {
        this.declineBreaks = 0;
        return null;
      }
      this.declineBreaks += 1;
      if (this.declineBreaks < AUTO_DIRECT_PHOTOS) return 'recheck';
      this.autoDeclined = false;
      this.declineBreaks = 0;
      return 'live';
    }
    let want: 'enter' | 'exit' | null = null;
    if (this.direct) {
      if (shouldExitAutoDirect(this.directOrigin, screen)) want = 'exit';
    } else if (wantsEnter && !this.autoDeclined) {
      want = 'enter';
    }
    if (!want) {
      this.autoStreak = null;
      return null;
    }
    const count = this.autoStreak?.verdict === want ? this.autoStreak.count + 1 : 1;
    if (count < AUTO_DIRECT_PHOTOS) {
      this.autoStreak = { verdict: want, count };
      return 'recheck';
    }
    this.autoStreak = null;
    return want;
  }

  /**
   * Entra al modo directo. El cuadro no se toca: si tenía texto sin mandar,
   * queda ahí para cuando vuelva. Si entró la app sola, avisa por qué.
   */
  enterDirect(screen: Screen, origin: DirectOrigin = 'manual'): Action[] {
    this.direct = true;
    this.directOrigin = origin;
    this.autoStreak = null;
    this.autoDeclined = false;
    this.declineBreaks = 0;
    this.pending = null;
    this.rereadNextEdit = false;
    this.browsing = false;
    const actions: Action[] = [];
    if (this.menu) {
      this.menu = null;
      actions.push({ type: 'hideMenu' });
    }
    this.hideGhost(actions);
    this.captureBaseline(screen, liveText(this.box));
    if (origin === 'auto') actions.push({ type: 'notice', key: AUTO_DIRECT_NOTICE });
    return this.finish('enterDirect', this.baseline?.pos ?? null, null, actions);
  }

  /**
   * `origin` es quién decide salir. Si la persona sale a mano mientras el
   * programa sigue pidiendo el modo directo, la app no vuelve a entrar sola
   * hasta que eso cambie.
   */
  exitDirect(screen: Screen, origin: DirectOrigin = 'manual'): Action[] {
    this.direct = false;
    this.directOrigin = null;
    this.autoStreak = null;
    this.autoDeclined = origin === 'manual' && shouldEnterDirect(screen);
    this.declineBreaks = 0;
    if (this.autoDeclined) return this.startDraft();
    // La foto de cuando se entró incluye lo que el modo directo fue escribiendo.
    // Se reemplaza por la pantalla actual: si no, esa salida parece un menú.
    // Al volver de la pantalla alternativa esa foto ya no sirve: el cursor del
    // prompt nuevo es el inicio de la línea (less, vim, htop ya terminaron).
    const crossed = this.referenceCrossedPlane(screen);
    const fromCaret = crossed && !screen.altScreen ? caretOf(screen) : null;
    const hint = this.locateStart(screen) ?? (fromCaret ? { pos: fromCaret, trusted: false } : null);
    if (hint) {
      this.baseline = { screen, pos: hint.pos };
      this.inputAnchor = { screen, pos: hint.pos };
    } else {
      this.baseline = null;
      this.inputAnchor = null;
    }
    this.arm(screen, false, hint);
    return this.settle(screen, 'exitDirect');
  }

  /**
   * Ctrl+C sin selección: el programa descarta la línea. No se mandan DEL.
   * Con `screen`, se relee después: un programa que cancela un pedido recién
   * mandado puede devolver ese texto a la línea. Si la relectura no sirve, no
   * hay aviso: lo esperable es la línea vacía.
   */
  interrupted(screen?: Screen): Action[] {
    const actions: Action[] = [{ type: 'write', data: '\x03' }];
    const hadMenu = this.menu !== null;
    const located = screen && !this.direct && !this.drafting() ? this.locateStart(screen) : null;
    this.clearLine(actions);
    if (screen && located) this.arm(screen, false, located, true);
    this.menu = null;
    actions.push({ type: 'setBox', text: '', caret: 0 });
    if (hadMenu) actions.push({ type: 'hideMenu' });
    this.hideGhost(actions);
    return this.finish('interrupted', null, null, actions);
  }

  submitted(bracketedPaste: boolean): Action[] {
    const actions: Action[] = [];
    const result = this.sync === 'unknown'
      ? submitUnknown(this.sent, this.box, bracketedPaste)
      : applyEnter({ sent: this.sent }, this.box, bracketedPaste);
    if (result.kind === 'blocked') {
      actions.push({ type: 'notice', key: PASTE_NOTICE });
      return this.finish('submitted', null, null, actions);
    }
    // Si hay que escribir algo más que el retorno, va donde termina la línea.
    const moved = result.data === '\r' ? '' : this.toLineEnd();
    actions.push({ type: 'write', data: moved + result.data });
    this.clearLine(actions);
    actions.push({ type: 'setBox', text: '', caret: 0 });
    if (this.menu) {
      this.menu = null;
      actions.push({ type: 'hideMenu' });
    }
    this.hideGhost(actions);
    return this.finish('submitted', null, null, actions);
  }

  shellRestarted(): Action[] {
    const hadMenu = this.menu !== null;
    const actions: Action[] = [{ type: 'setBox', text: '', caret: 0 }];
    this.box = '';
    this.caret = 0;
    this.sent = '';
    this.sync = 'known';
    this.direct = false;
    this.directOrigin = null;
    this.autoStreak = null;
    this.autoDeclined = false;
    this.declineBreaks = 0;
    this.baseline = null;
    this.inputAnchor = null;
    this.promptPrefix = null;
    this.pending = null;
    this.rereadNextEdit = false;
    this.caretBehind = null;
    this.typeOver = null;
    this.menu = null;
    this.dismissed = null;
    this.ghost = null;
    this.browsing = false;
    this.generation += 1;
    if (hadMenu) actions.push({ type: 'hideMenu' });
    this.setBanner(false, actions);
    return this.finish('shellRestarted', null, null, actions);
  }

  /**
   * Empieza el borrador. La línea, para el controlador, queda vacía: lo que
   * tenga el cuadro es borrador y no se relee nada (el programa no tiene una
   * línea de texto).
   */
  private startDraft(): Action[] {
    const actions: Action[] = [];
    this.clearLine(actions);
    if (this.menu) {
      this.menu = null;
      actions.push({ type: 'hideMenu' });
    }
    this.hideGhost(actions);
    actions.push({ type: 'notice', key: DRAFT_NOTICE });
    return this.finish('exitDirect', null, null, actions);
  }

  private settle(screen: Screen, event: string): Action[] {
    const actions: Action[] = [];
    const detected = this.forwardNavigation ? this.detect(screen) : null;
    let anchor: GridPos | null = null;
    let reading: string | null = null;
    const pending = this.pending;
    this.pending = null;
    if (pending && pending.generation === this.generation) {
      const read = pending.verify
        ? this.verifyLine(screen, pending, pending.verify, detected)
        : this.reread(screen, pending, detected);
      anchor = read.anchor;
      reading = read.reading;
      actions.push(...read.actions);
    }
    this.publishMenu(detected, actions);
    if (this.forwardNavigation) this.publishGhost(screen, actions);
    else this.hideGhost(actions);
    return this.finish(event, anchor, reading, actions);
  }

  private detect(screen: Screen): SuggestionList | null {
    if (!this.baseline) return null;
    if (this.baseline.screen.altScreen !== screen.altScreen) {
      this.invalidateReference();
      return null;
    }
    if (this.box === '' && !this.menu) return null;
    const anchor = markedStart(screen) ?? correctAnchor(this.baseline.screen, this.baseline.pos, screen);
    if (!anchor) return null;
    const prev = shiftScreen(this.baseline.screen, anchor.row - this.baseline.pos.row);
    return detectSuggestions(prev, screen, anchor);
  }

  /** Si la línea todavía puede cambiar por la tecla que armó esta relectura. */
  private keepsLooking(pending: Pending): boolean {
    // Con el cuadro vacío, aceptando una sugerencia o tras Ctrl+C no se espera
    // de más: lo que llegue tarde puede ser salida de otra cosa.
    const late = this.box !== '' && !pending.accept && !pending.quiet;
    return pending.unchanged < UNCHANGED_REREADS + (late ? LATE_REREADS : 0);
  }

  private reread(
    screen: Screen,
    pending: Pending,
    menu: SuggestionList | null,
  ): { anchor: GridPos | null; reading: string | null; actions: Action[] } {
    // Tan tarde, una foto ilegible no dice nada de la tecla: no se avisa.
    const quiet = pending.quiet || pending.unchanged >= UNCHANGED_REREADS;
    const marked = markedStart(screen);
    if (pending.hint.row >= 0 && pending.hintScreen.altScreen !== screen.altScreen) {
      this.invalidateReference();
      if (!marked) {
        const actions: Action[] = [];
        if (!quiet) this.markUnreadable(actions);
        return { anchor: null, reading: null, actions };
      }
    }
    const anchor = marked ?? (pending.hint.row < 0 ? null : correctAnchor(pending.hintScreen, pending.hint, screen));
    const text = anchor ? readInputLine(screen, anchor) : '';
    if (!anchor || !readIsReliable(screen, anchor, text, menu, pending.trusted || marked !== null)) {
      const actions: Action[] = [];
      if (!quiet) this.markUnreadable(actions);
      else if (this.keepsLooking(pending)) {
        // El programa puede estar todavía en medio del redibujo: se mira otra foto.
        this.pending = { ...pending, unchanged: pending.unchanged + 1 };
      }
      return { anchor, reading: null, actions };
    }
    this.sync = 'known';
    this.sent = text;
    this.caretBehind = behindEnd(screen, anchor, text);
    this.typeOver = null;
    const executed = pending.accept && text === '';
    if (executed) {
      this.baseline = null;
      this.inputAnchor = null;
      this.promptPrefix = null;
    } else {
      this.inputAnchor = { screen, pos: anchor };
      this.rememberPrompt(screen, anchor);
    }
    const actions: Action[] = [];
    this.setBanner(false, actions);
    if (text === this.box) {
      // El programa a veces manda el redibujo después de varias fotos quietas
      // (el completado de PowerShell llega así). Se sigue mirando un rato.
      if (!executed && this.keepsLooking(pending)) {
        this.pending = { ...pending, unchanged: pending.unchanged + 1 };
      }
      return { anchor, reading: text, actions };
    }
    this.box = text;
    this.caret = text.length;
    actions.push({ type: 'setBox', text, caret: text.length });
    return { anchor, reading: text, actions };
  }

  private publishMenu(found: SuggestionList | null, actions: Action[]): void {
    const stale = found !== null && this.dismissed !== null && sameMenu(this.dismissed, found);
    if (!stale) this.dismissed = null;
    const detected = stale ? null : found;
    if (detected && !sameMenu(this.menu, detected)) actions.push({ type: 'showMenu', list: detected });
    if (!detected && this.menu) actions.push({ type: 'hideMenu' });
    this.menu = detected;
  }

  private publishGhost(screen: Screen, actions: Action[]): void {
    const anchor = this.anchorOn(screen);
    const ghost = this.box !== '' && this.caretAtEnd()
      ? detectGhostText(screen, anchor)
      : null;
    if (ghost && ghost !== this.ghost) actions.push({ type: 'showGhost', text: ghost });
    if (!ghost && this.ghost) actions.push({ type: 'hideGhost' });
    this.ghost = ghost;
  }

  private arm(screen: Screen, accept: boolean, located?: Located | null, quiet = false): void {
    const hint = located === undefined ? this.locateStart(screen) : located;
    this.pending = {
      hintScreen: screen,
      hint: hint?.pos ?? { row: -1, col: 0 },
      trusted: hint?.trusted ?? false,
      accept,
      quiet,
      generation: this.generation,
      unchanged: 0,
      verify: null,
    };
  }

  /**
   * Arma la comprobación de lo que se acaba de escribir, con la línea
   * sincronizada y un ancla conocida en la misma pantalla. Vale con las dos
   * formas del cuadro: también «Como un editor de texto» lo escrito llega en
   * vivo al programa, y Enter ejecuta la línea del programa, no la del cuadro.
   */
  private armVerify(append: boolean, typed: string): void {
    if (this.sync !== 'known') return;
    const shot = this.inputAnchor ?? this.baseline;
    if (!shot) return;
    this.pending = {
      hintScreen: shot.screen,
      hint: shot.pos,
      trusted: true,
      accept: false,
      quiet: true,
      generation: this.generation,
      unchanged: 0,
      verify: { append, typed, seen: null },
    };
  }

  /**
   * ¿El programa agregó algo a lo que se escribió? Si sí, y la próxima foto lo
   * confirma, el cuadro toma la línea con el cursor donde lo dejó el programa.
   */
  private verifyLine(
    screen: Screen,
    pending: Pending,
    verify: Verify,
    menu: SuggestionList | null,
  ): { anchor: GridPos | null; reading: string | null; actions: Action[] } {
    const actions: Action[] = [];
    const marked = markedStart(screen);
    if (!marked && pending.hintScreen.altScreen !== screen.altScreen) return { anchor: null, reading: null, actions };
    const anchor = marked ?? correctAnchor(pending.hintScreen, pending.hint, screen);
    const read = anchor ? trimFarRight(readInputLineWithCaret(screen, anchor)) : null;
    const again = (seen: string | null): void => {
      if (pending.unchanged + 1 < VERIFY_LOOKS) {
        this.pending = { ...pending, unchanged: pending.unchanged + 1, verify: { ...verify, seen } };
      }
    };
    if (!anchor || !read || !readIsReliable(screen, anchor, read.text, menu, pending.trusted)) {
      again(null);
      return { anchor, reading: null, actions };
    }
    // En sincronía: no hay nada que hacer.
    if (read.text === this.sent) return { anchor, reading: read.text, actions };
    if (!programAdded(this.sent, read.text) && !(verify.append && keyExpanded(this.sent, read, verify.typed))) {
      // El programa puede no haber dibujado todavía lo último.
      again(null);
      return { anchor, reading: read.text, actions };
    }
    if (verify.seen !== read.text) {
      again(read.text);
      return { anchor, reading: read.text, actions };
    }
    const points = Array.from(read.text);
    const after = points.slice(read.caret).join('');
    // El cursor del cuadro, en code points: dónde lo dejó el programa o, si el
    // espejo reescribió la cola, junto a lo que escribió la persona.
    const mine = this.caret < 0 ? null : Array.from(this.box.slice(0, this.caret)).length;
    const at = verify.append || mine === null ? read.caret : mapCaret(this.sent, read.text, mine);
    const tail = points.slice(at).join('');
    this.sync = 'known';
    this.sent = read.text;
    this.box = read.text;
    this.caret = points.slice(0, at).join('').length;
    this.typeOver = CLOSERS.test(tail) ? tail : null;
    // El cursor del programa es otro: el espejo lo lleva al final antes de escribir.
    this.caretBehind = after === ''
      ? null
      : { count: [...new Intl.Segmenter().segment(after)].length, applicationCursorKeys: screen.applicationCursorKeys };
    this.inputAnchor = { screen, pos: anchor };
    this.rememberPrompt(screen, anchor);
    actions.push({ type: 'setBox', text: read.text, caret: this.caret });
    return { anchor, reading: read.text, actions };
  }

  private locateStart(screen: Screen): Located | null {
    // Si ya había un ancla y no aparece en esta foto, no se inventa otra: el
    // cursor puede estar al final de un texto que no es el del usuario.
    // Cruzar entre pantalla normal y alternativa descarta la referencia.
    const marked = markedStart(screen);
    if (this.referenceCrossedPlane(screen)) {
      this.invalidateReference();
      return trustedAt(marked);
    }
    if (marked) return trustedAt(marked);
    const shot = this.inputAnchor ?? this.baseline;
    if (shot) return trustedAt(correctAnchor(shot.screen, shot.pos, screen));
    const known = liveText(this.box);
    if (known !== '') {
      const found = findInputAnchor(screen, known, null);
      if (found) return { pos: found, trusted: true };
    }
    const caret = caretOf(screen);
    return caret ? { pos: caret, trusted: false } : null;
  }

  /**
   * La persona escribió, justo antes de los cierres que puso el programa, el
   * mismo carácter que sigue: devuelve dónde queda el cursor después de pisarlo.
   */
  private typedOver(text: string, caret: number): number | null {
    const over = this.typeOver;
    if (!over || this.direct) return null;
    const at = this.box.length - over.length;
    if (this.caret !== at || caret !== at + 1) return null;
    if (text !== `${this.box.slice(0, at)}${over[0]}${this.box.slice(at)}`) return null;
    this.typeOver = over.length > 1 ? over.slice(1) : null;
    return at + 1;
  }

  /** Los cierres siguen al final y el cursor del cuadro, justo antes. */
  private keepsTypeOver(text: string, caret: number): boolean {
    const over = this.typeOver;
    return over !== null && text.endsWith(over) && caret === text.length - over.length;
  }

  /** Flechas a la derecha para llevar el cursor del programa al final, una sola vez. */
  private toLineEnd(): string {
    const behind = this.caretBehind;
    this.caretBehind = null;
    if (!behind) return '';
    return arrowSequence('right', behind.applicationCursorKeys).repeat(behind.count);
  }

  private captureBaseline(screen: Screen, known: string): void {
    const marked = markedStart(screen);
    const fromPrompt = marked ?? (known === '' ? this.anchorAfterPrompt(screen) : null);
    const anchor = fromPrompt
      ?? (known === '' ? caretOf(screen) : findInputAnchor(screen, known, caretOf(screen)));
    if (!anchor) return;
    this.baseline = { screen, pos: anchor };
    this.inputAnchor = { screen, pos: anchor };
    // Sin prefijo guardado, el cursor al final de una línea ya escrita no es el
    // comienzo: aprenderlo taparía el prompt de verdad.
    const learn = known !== '' || fromPrompt !== null || this.promptPrefix === null;
    if (learn) this.rememberPrompt(screen, anchor);
  }

  /** El prompt sigue en la fila del cursor: el ancla es justo después. */
  private anchorAfterPrompt(screen: Screen): GridPos | null {
    const prefix = this.promptPrefix;
    const caret = caretOf(screen);
    if (!prefix || !caret) return null;
    if (prefix.length > screen.cols || caret.col < prefix.length) return null;
    if (prefixUntil(screen, { row: caret.row, col: prefix.length }) !== prefix) return null;
    return { row: caret.row, col: prefix.length };
  }

  private rememberPrompt(screen: Screen, pos: GridPos): void {
    const prefix = prefixUntil(screen, pos);
    if (prefix !== '') this.promptPrefix = prefix;
  }

  private clearLine(actions: Action[]): void {
    this.box = '';
    this.caret = 0;
    this.sent = '';
    this.sync = 'known';
    this.baseline = null;
    this.inputAnchor = null;
    this.promptPrefix = null;
    this.pending = null;
    this.rereadNextEdit = false;
    this.caretBehind = null;
    this.typeOver = null;
    this.browsing = false;
    this.dismissed = null;
    this.generation += 1;
    this.setBanner(false, actions);
  }

  /** La relectura no es confiable. No se borra nada en el programa. */
  private markUnreadable(actions: Action[]): void {
    if (this.sync === 'unknown') return;
    this.sync = 'unknown';
    this.caretBehind = null;
    this.typeOver = null;
    this.browsing = false;
    const hadText = this.box !== '';
    this.box = '';
    this.caret = 0;
    this.sent = '';
    this.baseline = null;
    this.inputAnchor = null;
    if (hadText) actions.push({ type: 'setBox', text: '', caret: 0 });
    this.setBanner(true, actions);
  }

  private referenceCrossedPlane(screen: Screen): boolean {
    if (this.inputAnchor && this.inputAnchor.screen.altScreen !== screen.altScreen) return true;
    if (this.baseline && this.baseline.screen.altScreen !== screen.altScreen) return true;
    return false;
  }

  private invalidateReference(): void {
    this.baseline = null;
    this.inputAnchor = null;
    this.promptPrefix = null;
  }

  private setBanner(visible: boolean, actions: Action[]): void {
    if (this.bannerVisible === visible) return;
    this.bannerVisible = visible;
    actions.push({ type: 'syncBanner', visible });
  }

  private anchorOn(screen: Screen): GridPos | null {
    const marked = markedStart(screen);
    if (marked) return marked;
    const shot = this.inputAnchor ?? this.baseline;
    if (!shot) return null;
    return correctAnchor(shot.screen, shot.pos, screen);
  }

  private caretAtEnd(): boolean {
    return this.caret >= 0 && this.caret === this.box.length;
  }

  private hideGhost(actions: Action[]): void {
    if (!this.ghost) return;
    this.ghost = null;
    actions.push({ type: 'hideGhost' });
  }

  private finish(event: string, anchor: GridPos | null, reading: string | null, actions: Action[]): Action[] {
    this.lastDecision = { event, anchor, reading, menu: this.menu, actions };
    return actions;
  }
}

/**
 * Enter sin saber qué hay en la línea: no se borra nada. Si los saltos ya se
 * mandaron en vivo, alcanza con el retorno; si no, se pega el cuadro entero.
 */
function submitUnknown(sent: string, text: string, bracketedPaste: boolean): EnterResult {
  if (/[\r\n]/.test(text)) {
    if (!bracketedPaste) return { kind: 'blocked' };
    if (sent === liveText(text, true)) return { kind: 'submit', data: '\r', state: { sent: '' } };
    const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    return { kind: 'submit', data: `\x1b[200~${normalized}\x1b[201~\r`, state: { sent: '' } };
  }
  return { kind: 'submit', data: '\r', state: { sent: '' } };
}

/** El prompt (el texto de la fila hasta el ancla) se busca en la foto nueva. Si scrolleó, el ancla se corre. */
export function correctAnchor(base: Screen, anchor: GridPos, current: Screen): GridPos | null {
  // El alto puede cambiar (la ventana se reacomodó). El ancho no: un reflow
  // mueve las columnas y el prefijo del prompt deja de ser comparable.
  if (base.cols !== current.cols) return null;
  if (anchor.row < 0 || anchor.row >= base.rows) return null;
  const prefix = prefixUntil(base, anchor);
  if (prefix.trim() === '') return correctByLandmark(base, anchor, current);
  const hits: number[] = [];
  for (let row = 0; row < current.rows; row++) {
    if (prefixUntil(current, { row, col: anchor.col }) === prefix) hits.push(row);
  }
  const row = pickRow(hits, caretOf(current)?.row ?? anchor.row);
  return row === null ? null : { row, col: anchor.col };
}

function correctByLandmark(base: Screen, anchor: GridPos, current: Screen): GridPos | null {
  if (anchor.row <= 0) return null;
  const above = prefixUntil(base, { row: anchor.row - 1, col: base.cols }).trim();
  if (above === '') return null;
  const hits: number[] = [];
  for (let row = 0; row < current.rows; row++) {
    if (prefixUntil(current, { row, col: current.cols }).trim() === above) hits.push(row);
  }
  const row = pickRow(hits, caretOf(current)?.row ?? anchor.row);
  if (row === null || row + 1 >= current.rows) return null;
  return { row: row + 1, col: anchor.col };
}

function pickRow(hits: readonly number[], target: number): number | null {
  if (hits.length === 0) return null;
  let best = hits[0]!;
  let dist = Math.abs(best - target);
  for (const row of hits) {
    const next = Math.abs(row - target);
    if (next < dist) {
      best = row;
      dist = next;
    }
  }
  return best;
}

function prefixUntil(screen: Screen, pos: GridPos): string {
  const line = screen.lines[pos.row];
  if (!line || pos.col <= 0) return '';
  return atomsText(atomsOf(line, () => false, 0, pos.col));
}

function shiftScreen(screen: Screen, delta: number): Screen {
  if (delta === 0) return screen;
  const lines: Row[] = [];
  for (let row = 0; row < screen.rows; row++) {
    lines.push(screen.lines[row - delta] ?? blankRow(screen.cols));
  }
  return { ...screen, lines };
}

function blankRow(cols: number): Row {
  return { cells: Array.from({ length: cols }, () => BLANK_CELL), wrapped: false };
}

/**
 * El espejo escribió texto (una tecla, varias juntas, o la cola reescrita
 * tras una edición en el medio), sin saltos. Un borrado solo no se comprueba:
 * un programa atrasado todavía muestra el texto viejo, más largo.
 */
function isTyping(data: string): boolean {
  return /[^\x7f]/u.test(data) && !/[\r\n\x1b]/.test(data);
}

/**
 * Lleva un cursor de `sent` a `line`, que contiene a `sent` en orden: queda
 * justo después del mismo carácter de la persona.
 */
function mapCaret(sent: string, line: string, caret: number): number {
  if (caret <= 0) return 0;
  const mine = Array.from(sent);
  const theirs = Array.from(line);
  let index = 0;
  for (let at = 0; at < theirs.length; at++) {
    if (index < mine.length && theirs[at] === mine[index]) {
      index++;
      if (index === caret) return at + 1;
    }
  }
  return theirs.length;
}

/**
 * Lo que está después del cursor, separado por dos espacios o más, no es parte
 * de la línea: es un prompt a la derecha (RPROMPT de zsh) o una pista.
 */
function trimFarRight(read: LineReading): LineReading {
  const points = Array.from(read.text);
  if (/^ {2,}/.test(points.slice(read.caret).join(''))) {
    return { text: points.slice(0, read.caret).join(''), caret: read.caret };
  }
  return read;
}

/**
 * El programa agregó algo: la línea es más larga que lo mandado y lo contiene
 * entero y en orden.
 */
function programAdded(sent: string, text: string): boolean {
  const line = Array.from(text);
  const mine = Array.from(sent);
  if (line.length <= mine.length) return false;
  let index = 0;
  for (const ch of line) {
    if (index < mine.length && ch === mine[index]) index++;
  }
  return index === mine.length;
}

/**
 * Una tecla agregada al final hizo que el programa reescribiera la línea
 * (`ec ` pasa a `Write-Output `): quedó más larga y lo tecleado sigue justo
 * antes de su cursor.
 */
function keyExpanded(sent: string, read: LineReading, typed: string): boolean {
  const line = Array.from(read.text);
  if (line.length <= Array.from(sent).length) return false;
  return line.slice(0, read.caret).join('').endsWith(typed);
}

/** Dónde empieza la entrada según la shell (OSC 133;B), si la foto lo trae. */
function markedStart(screen: Screen): GridPos | null {
  const start = screen.inputStart;
  if (!start || screen.altScreen) return null;
  if (start.row < 0 || start.row >= screen.rows || start.col < 0 || start.col > screen.cols) return null;
  return { row: start.row, col: start.col };
}

function trustedAt(pos: GridPos | null): Located | null {
  return pos ? { pos, trusted: true } : null;
}

/**
 * `trusted`: el ancla vino de una referencia (prompt o texto conocido), no del
 * caret de la misma foto. Sólo así el caret en el ancla, con texto después,
 * cuenta como el principio de la entrada. Sin referencia, en un editor como
 * vim el caret puede estar en cualquier parte del archivo.
 */
function readIsReliable(
  screen: Screen,
  anchor: GridPos,
  text: string,
  menu: SuggestionList | null,
  trusted: boolean,
): boolean {
  if (anchor.row < 0 || anchor.row >= screen.rows || anchor.col < 0 || anchor.col > screen.cols) return false;
  if (/[\r\n\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(text)) return false;
  if (text === '' && hasCommittedDrawing(screen, anchor)) return false;
  if (!caretStaysOnLine(screen, anchor, menu)) return false;
  if (screen.altScreen && !caretFinishesInput(screen, anchor) && !(trusted && caretAtAnchor(screen, anchor))) {
    return false;
  }
  return true;
}

function caretAtAnchor(screen: Screen, anchor: GridPos): boolean {
  const caret = caretOf(screen);
  return caret !== null && caret.row === anchor.row && caret.col === anchor.col;
}

/**
 * El caret quedó en el ancla con texto después: el cursor del programa está al
 * principio y hay que moverlo tantos caracteres (grafemas) como tenga el texto.
 * En cualquier otro lado se toma como al final, igual que antes.
 */
function behindEnd(screen: Screen, anchor: GridPos, text: string): CaretBehind | null {
  if (text === '' || caretFinishesInput(screen, anchor) || !caretAtAnchor(screen, anchor)) return null;
  const count = [...new Intl.Segmenter().segment(text)].length;
  return { count, applicationCursorKeys: screen.applicationCursorKeys };
}

function hasCommittedDrawing(screen: Screen, anchor: GridPos): boolean {
  const line = screen.lines[anchor.row];
  if (!line) return false;
  for (const atom of atomsOf(line, () => false, anchor.col)) {
    if (atom.ch !== ' ' && !atom.muted && !isBoxChar(atom.ch)) return true;
  }
  return false;
}

function caretStaysOnLine(screen: Screen, anchor: GridPos, menu: SuggestionList | null): boolean {
  const caret = caretOf(screen);
  if (!caret) return true;
  if (menu && caret.row >= menu.top && caret.row <= menu.bottom) return true;
  if (caret.row === anchor.row) return caret.col >= anchor.col;
  if (caret.row < anchor.row) return false;
  for (let row = anchor.row; row < caret.row; row++) {
    if (!inputContinues(screen, row, anchor.col)) return row === caret.row - 1 && caretAfterFullRow(screen, caret);
  }
  return true;
}

/**
 * La línea llenó la fila justo hasta el borde y el cursor quedó al principio
 * de la siguiente, vacía: sigue estando al final de la línea. ConPTY lo deja
 * así cuando redibuja después de un cambio de tamaño.
 */
function caretAfterFullRow(screen: Screen, caret: GridPos): boolean {
  if (caret.col !== 0) return false;
  const full = screen.lines[caret.row - 1];
  const next = screen.lines[caret.row];
  if (!full || !next) return false;
  const last = full.cells[screen.cols - 1];
  const wideEnd = last?.width === 0 && (full.cells[screen.cols - 2]?.width ?? 1) === 2;
  if (!last || (!wideEnd && (last.char === '' || last.char === ' '))) return false;
  return next.cells.every((cell) => cell.char === '' || cell.char === ' ');
}

function sameMenu(prev: SuggestionList | null, next: SuggestionList): boolean {
  if (!prev) return false;
  if (prev.selected !== next.selected || prev.layout !== next.layout || prev.columns !== next.columns) return false;
  if (prev.items.length !== next.items.length) return false;
  for (let index = 0; index < prev.items.length; index++) {
    if (prev.items[index]?.text !== next.items[index]?.text) return false;
    if ((prev.items[index]?.detail ?? '') !== (next.items[index]?.detail ?? '')) return false;
  }
  return true;
}
