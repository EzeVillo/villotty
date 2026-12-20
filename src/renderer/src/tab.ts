// Una pestaña: su vista, su cuadro, su controlador y su consola.
// Lo que es de la ventana (configuración, historial, barra) vive en renderer.ts.

import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import {
  AUTO_DIRECT_RECHECK_MS,
  burstBlocksSettle,
  createController,
  shouldExitDirect,
  type Action,
  type DirectOrigin,
  type KeyKind,
} from '../../core/controller.ts';
import { padInsertion, pathsText, pathStyleFor } from '../../core/attach.ts';
import { viewMenuWanted, type MenuCommand } from '../../core/context-menu.ts';
import { copyClean, copyLiteral } from '../../core/heuristics/copy.ts';
import {
  canRedo,
  canUndo,
  editKindOf,
  freshUndo,
  moveSelection,
  recordEdit,
  redoEdit,
  undoChord,
  undoEdit,
  type BoxState,
  type EditKind,
  type UndoHistory,
} from '../../core/undo.ts';
import type { SuggestionList } from '../../core/heuristics/suggestions.ts';
import { historyEdited, historyIdle, historyNewer, historyOlder, recallAllowed, type HistoryPlace } from '../../core/history.ts';
import { ctrlCAction, directCtrlCCopies, isCopyChord, lineEdgeCaret, programKeyDecision, wordRubout, type ProgramKeyEvent } from '../../core/keys.ts';
import type { MessageKey } from '../../core/i18n/index.ts';
import type { SavedTab } from '../../core/saved-tabs.ts';
import type { Settings } from '../../core/settings.ts';
import { trackCommands, type CommandMarks, type CommandTerminalLike } from '../../core/commands/tracker.ts';
import { CommandMarkView } from './command-marks.ts';
import { formatShortcut } from '../../core/shortcut.ts';
import { selectionSpan, type CellPos } from '../../core/selection.ts';
import { isTerminalReport } from '../../core/reports.ts';
import { pickStartupShell } from '../../core/shell-choice.ts';
import { shellDisplayLabel } from '../../core/shell-label.ts';
import type { ShellSpec } from '../../core/shells.ts';
import { currentLanguage, t } from './i18n.ts';
import { rowsFromBuffer, snapshotFromTerminal, trackCursorVisibility, type BufferLike } from '../../core/snapshot.ts';
import { trackPromptMarks, type PromptMarks } from '../../core/prompt-marks.ts';
import { trackWin32InputMode, win32KeySequence } from '../../core/win32-input.ts';
import { tabTitle, tabTitleSource } from '../../core/tabs.ts';
import type { VillottyApi } from '../../preload/api.ts';

const CUSTOM = '__custom__';

type NoticeHold =
  | { readonly key: MessageKey; readonly params?: Readonly<Record<string, string | number>> }
  | { readonly text: string };

export interface TabHooks {
  villotty: VillottyApi;
  getSettings(): Settings;
  historyEntries(shellId: string): readonly string[];
  commitHistory(shellId: string, line: string, onError: () => void): void;
  rememberLastShell(shell: ShellSpec): void;
  knownShells(): readonly ShellSpec[];
  /** Una shell nueva (ruta personalizada) entra en la lista de todas las pestañas. */
  adoptShell(shell: ShellSpec): void;
  isActive(): boolean;
  onTitle(): void;
}

export class ConsoleTab {
  readonly id: string;
  readonly root: HTMLElement;
  private readonly hooks: TabHooks;
  private readonly term: Terminal;
  private readonly fit: FitAddon;
  private readonly cursorTracker: { readonly visible: boolean; dispose(): void };
  /** ConPTY pidió el modo de entrada de Windows. Ver src/core/win32-input.ts. */
  private readonly win32Input: { readonly enabled: boolean; reset(): void; dispose(): void };
  /** Marcas OSC 133 de la shell: dónde empieza la línea, si la shell lo dice. */
  private readonly marks: PromptMarks;
  private readonly controller = createController();
  private readonly view: HTMLElement;
  private readonly termHost: HTMLElement;
  /** Los comandos de la shell (con shell integration) y sus marcas sobre la terminal. */
  private readonly commands: CommandMarks;
  private readonly commandView: CommandMarkView;
  private readonly box: HTMLTextAreaElement;
  private readonly menu: HTMLElement;
  private readonly ghost: HTMLElement;
  private readonly ghostTyped: HTMLElement;
  private readonly ghostRest: HTMLElement;
  private readonly shellSelect: HTMLSelectElement;
  private readonly directButton: HTMLButtonElement;
  private readonly directLabel: HTMLElement;
  private readonly directKey: HTMLElement;
  private readonly syncBanner: HTMLElement;
  private readonly syncText: HTMLElement;
  private readonly syncFix: HTMLButtonElement;
  private readonly shellLabelEl: HTMLElement;
  private readonly directFlag: HTMLElement;
  private readonly notice: HTMLElement;
  private readonly sizeLabel: HTMLElement;
  private observer: ResizeObserver | null = null;
  private ownName: string | null = null;
  private readonly folder: string | null;
  private programTitle = '';
  private shellId = '';
  private shellRawLabel = '';
  private shellLabel = '';
  private shellFile = '';
  private direct = false;
  /** Deshacer propio del cuadro (ver `undo.ts`). */
  private undo: UndoHistory = freshUndo();
  /** Tipo de la próxima edición, cuando no lo dice el `inputType` (Ctrl+W). */
  private nextEditKind: EditKind | null = null;
  private shellReady = false;
  private currentShellId = '';
  private historyPlace: HistoryPlace = historyIdle();
  private recalling = false;
  private sawAltScreen = false;
  private epoch = 0;
  private composing = false;
  private applying = false;
  private disposed = false;
  private noticeTimer = 0;
  private noticeSerial = 0;
  private noticeHold: NoticeHold | null = null;
  private fitTimer = 0;
  private settleTimer = 0;
  private readonly burst: { at: number; bytes: number }[] = [];

  /**
   * `folder`: dónde arrancan sus consolas. La de la ventana para una pestaña
   * nueva; la guardada para una reabierta. `null` es la carpeta personal.
   */
  constructor(id: string, template: HTMLTemplateElement, hooks: TabHooks, folder: string | null = null) {
    this.id = id;
    this.hooks = hooks;
    this.folder = folder;
    const fragment = template.content.cloneNode(true);
    if (!(fragment instanceof DocumentFragment)) throw new Error('No se pudo clonar la plantilla.');
    const root = fragment.querySelector('.pane');
    if (!(root instanceof HTMLElement)) throw new Error('Falta .pane en la plantilla.');
    this.root = root;
    this.root.id = `pane-${id}`;
    this.root.setAttribute('role', 'tabpanel');
    this.view = must(root, '.view', HTMLElement);
    this.termHost = must(root, '.term', HTMLElement);
    this.box = must(root, '.box', HTMLTextAreaElement);
    this.menu = must(root, '.menu', HTMLElement);
    this.ghost = must(root, '.ghost', HTMLElement);
    this.ghostTyped = must(root, '.ghost-typed', HTMLElement);
    this.ghostRest = must(root, '.ghost-rest', HTMLElement);
    this.shellSelect = must(root, '.shell', HTMLSelectElement);
    this.directButton = must(root, '.direct-toggle', HTMLButtonElement);
    this.directLabel = must(root, '.direct-label', HTMLElement);
    this.directKey = must(root, '.direct-key', HTMLElement);
    this.syncBanner = must(root, '.sync-banner', HTMLElement);
    this.notice = must(root, '.notice', HTMLElement);
    this.sizeLabel = must(root, '.size', HTMLElement);
    this.syncText = must(root, '.sync-text', HTMLElement);
    this.syncFix = must(root, '.sync-fix', HTMLButtonElement);
    this.shellLabelEl = must(root, '.shell-label', HTMLElement);
    this.directFlag = must(root, '.direct-flag', HTMLElement);
    this.box.disabled = true;
    this.paintStatic();

    this.term = new Terminal({
      cursorBlink: true,
      fontFamily: 'ui-monospace, "Cascadia Mono", Consolas, monospace',
      fontSize: 15,
      scrollback: 5000,
      // Las decoraciones (marcas de los comandos) todavía son API propuesta.
      allowProposedApi: true,
      theme: {
        background: '#121418',
        foreground: '#d7dbe3',
        cursor: '#d7dbe3',
        cursorAccent: '#121418',
        selectionBackground: '#3d5278',
        selectionInactiveBackground: '#3d5278',
      },
    });
    this.fit = new FitAddon();
    this.term.loadAddon(this.fit);
    this.cursorTracker = trackCursorVisibility(this.term);
    this.win32Input = trackWin32InputMode(this.term);
    this.marks = trackPromptMarks(this.term);
    this.commands = trackCommands(this.term as unknown as CommandTerminalLike);
    this.commandView = new CommandMarkView(this.term, this.commands, this.view, {
      copy: (text) => {
        this.hooks.villotty.copy(text);
        this.showMessage('notice.copied');
      },
      rerun: (command) => {
        this.rerunCommand(command);
      },
      canRerun: () => this.canRerun(),
      restoreFocus: () => {
        this.focus();
      },
    });
    this.commands.onChange(() => {
      this.commandView.refresh();
    });
    this.run(this.controller.setForwardNavigation(hooks.getSettings().forwardNavigation));

    this.syncFix.addEventListener('click', () => {
      if (!this.shellReady || this.direct) return;
      this.setDirect(true);
    });
    this.directButton.addEventListener('click', () => {
      this.toggleDirect();
    });
  }

  get inDirect(): boolean {
    return this.direct;
  }

  get panelId(): string {
    return this.root.id;
  }

  get customName(): string | null {
    return this.ownName;
  }

  title(): string {
    return tabTitle({ custom: this.ownName, program: this.programTitle, shell: this.shellLabel, shellFile: this.shellFile });
  }

  titleSource(): string {
    return tabTitleSource({ custom: this.ownName, program: this.programTitle, shell: this.shellLabel, shellFile: this.shellFile });
  }

  /** Dónde arrancan sus consolas. `null` es la carpeta personal. */
  get startFolder(): string | null {
    return this.folder;
  }

  /** Lo que hace falta para reabrirla. `null` si nunca tuvo una shell. */
  savedState(): SavedTab | null {
    if (!this.shellId) return null;
    return { shell: { id: this.shellId, file: this.shellFile }, name: this.ownName, folder: this.folder };
  }

  setCustomName(name: string | null): void {
    const trimmed = name?.trim() ?? '';
    this.ownName = trimmed ? trimmed : null;
    this.hooks.onTitle();
  }

  mount(parent: HTMLElement): void {
    parent.append(this.root);
    this.term.open(this.termHost);
    this.term.onTitleChange((title) => {
      if (this.disposed) return;
      this.programTitle = title;
      this.hooks.onTitle();
    });
    this.term.onData((data) => {
      // Las respuestas a preguntas del programa (posición del cursor,
      // atributos…) pasan siempre, también fuera del modo directo y antes de
      // que la consola figure como lista: la pregunta puede llegar primero.
      // xterm.js sólo ve salida de la consola actual (handleData filtra por
      // epoch). Ver src/core/reports.ts.
      const report = isTerminalReport(data);
      if (!report && (!this.direct || !this.shellReady)) return;
      if (this.hooks.villotty.debug) console.info(`[villotty ${this.id}] directo ${JSON.stringify(data)}`);
      this.send(data);
    });
    // En modo directo xterm.js manda ^C aunque haya selección: con selección,
    // Ctrl+C copia (también frena el `keypress` de la misma tecla).
    // Con el modo de entrada de Windows pedido, las teclas que VT confunde
    // (Ctrl+Enter es `\r`, como Enter) van como evento de consola.
    this.term.attachCustomKeyEventHandler((ev) => {
      if (!this.direct || ev.type === 'keyup') return true;
      if (this.win32Input.enabled && !ev.isComposing) {
        const sequence = win32KeySequence({
          code: ev.code,
          ctrlKey: ev.ctrlKey,
          altKey: ev.altKey,
          shiftKey: ev.shiftKey,
          metaKey: ev.metaKey,
          altGraph: ev.getModifierState('AltGraph'),
          numLock: ev.getModifierState('NumLock'),
          capsLock: ev.getModifierState('CapsLock'),
        });
        if (sequence) {
          ev.preventDefault();
          if (ev.type === 'keydown' && this.shellReady) {
            if (this.hooks.villotty.debug) console.info(`[villotty ${this.id}] directo ${JSON.stringify(sequence)}`);
            this.send(sequence);
          }
          return false;
        }
      }
      if (!directCtrlCCopies(this.hooks.villotty.platform, ev, this.term.hasSelection())) return true;
      ev.preventDefault();
      if (ev.type === 'keydown') this.copySelection(true);
      return false;
    });
    this.term.onResize(() => {
      this.publishSize();
    });
    this.term.textarea?.addEventListener('focus', () => {
      if (!this.direct && this.hooks.isActive()) this.box.focus();
    });
    this.wireBox();
    this.wireMouse();
    this.wirePaste();
    this.wireShells();
    this.observer = new ResizeObserver(() => {
      this.scheduleFit();
    });
    this.observer.observe(this.view);
    this.paintShortcut();
  }

  /** Muestra u oculta. Oculta no se mide: un fit en 0 no se manda a la consola. */
  setActive(active: boolean): void {
    const shown = !this.root.hidden;
    if (shown === active) return;
    this.root.hidden = !active;
    if (!active) return;
    this.fitSoon();
    this.focus();
  }

  focus(): void {
    if (this.disposed || !this.hooks.isActive()) return;
    if (this.direct && this.shellReady) this.term.focus();
    else if (!this.box.disabled) this.box.focus();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.clearTimeout(this.noticeTimer);
    window.clearTimeout(this.fitTimer);
    window.clearTimeout(this.settleTimer);
    this.observer?.disconnect();
    this.cursorTracker.dispose();
    this.win32Input.dispose();
    this.marks.dispose();
    this.commandView.dispose();
    this.commands.dispose();
    this.hooks.villotty.closeShell(this.id);
    this.term.dispose();
    this.root.remove();
  }

  handleData(eventEpoch: number, data: string): void {
    if (this.disposed || eventEpoch !== this.epoch) return;
    this.noteBurst(data.length);
    this.term.write(data, () => {
      if (this.disposed || eventEpoch !== this.epoch) return;
      this.noteAltScreen();
      this.commandView.refresh();
      this.scheduleSettle();
    });
  }

  handleExit(eventEpoch: number, exitCode: number): void {
    if (this.disposed || eventEpoch !== this.epoch) return;
    this.shellReady = false;
    this.direct = false;
    this.sawAltScreen = false;
    this.historyPlace = historyIdle();
    this.paintDirect();
    this.box.disabled = true;
    this.shellSelect.value = '';
    this.run(this.controller.shellRestarted());
    this.paintDraft();
    this.showMessage('shell.ended', { code: exitCode });
  }

  fillShells(shells: readonly ShellSpec[]): void {
    const selected = this.shellSelect.value;
    this.shellSelect.replaceChildren();
    const closed = document.createElement('option');
    closed.value = '';
    closed.textContent = t('shell.closed');
    this.shellSelect.append(closed);
    for (const shell of shells) {
      const option = document.createElement('option');
      option.value = shell.id;
      option.textContent = shellDisplayLabel(shell, currentLanguage());
      option.title = shell.file;
      this.shellSelect.append(option);
    }
    const custom = document.createElement('option');
    custom.value = CUSTOM;
    custom.textContent = t('shell.customOption');
    this.shellSelect.append(custom);
    const values = Array.from(this.shellSelect.options, (option) => option.value);
    if (values.includes(selected)) this.shellSelect.value = selected;
  }

  /** `shellId` elige la shell (la pantalla de inicio); sin él, la consola por defecto. */
  async openInitial(shellId?: string): Promise<void> {
    const shells = this.hooks.knownShells();
    this.fillShells(shells);
    const settings = this.hooks.getSettings();
    const asked = shellId ? shells.find((shell) => shell.id === shellId) : undefined;
    const chosen = asked ?? pickStartupShell(shells, settings.defaultShell, settings.lastShell);
    if (!chosen) {
      this.showMessage('shell.none');
      return;
    }
    this.shellSelect.value = chosen.id;
    await this.openShell(chosen.id);
  }

  applyForward(turnedOn: boolean): void {
    if (this.disposed) return;
    this.run(this.controller.setForwardNavigation(this.hooks.getSettings().forwardNavigation));
    if (turnedOn && this.shellReady && !this.direct) this.run(this.controller.screenSettled(this.takeScreen()));
  }

  paintShortcut(): void {
    const settings = this.hooks.getSettings();
    const label = formatShortcut(settings.directShortcut, this.hooks.villotty.platform, currentLanguage());
    this.directButton.title = t('direct.shortcut', { label });
    this.directKey.textContent = label;
  }

  toggleDirect(): void {
    if (!this.shellReady) return;
    this.setDirect(!this.direct);
  }

  /**
   * El atajo de releer: el cuadro toma lo que muestra la línea del programa.
   * Avisa si cambió algo o si ya coincidían; si no se puede leer, el aviso de
   * línea ilegible.
   */
  rereadLine(): void {
    if (this.disposed || this.direct || !this.shellReady || this.box.disabled) return;
    // En el borrador el programa no tiene una línea de texto que leer.
    if (this.controller.drafting()) return;
    const before = this.box.value;
    const actions = this.controller.refresh(this.takeScreen());
    this.run(actions);
    if (actions.some((action) => action.type === 'syncBanner' && action.visible)) return;
    this.showMessage(this.box.value === before ? 'notice.rereadSame' : 'notice.reread');
  }

  copyView(clean: boolean): void {
    this.copySelection(clean);
  }

  /** Lo elegido en el menú del clic derecho (sobre la vista o sobre el cuadro). */
  runMenuCommand(command: MenuCommand): void {
    if (this.disposed) return;
    if (command === 'undo' || command === 'redo') {
      this.stepUndo(command === 'redo');
      return;
    }
    if (command === 'selectAll') {
      // Hasta la última línea con texto: las filas vacías de abajo no se copian.
      const buffer = this.term.buffer.active;
      for (let line = buffer.length - 1; line >= 0; line--) {
        if (buffer.getLine(line)?.translateToString(true).trim()) {
          this.term.selectLines(0, line);
          return;
        }
      }
      this.term.clearSelection();
      return;
    }
    this.copySelection(command === 'copy');
  }

  /** Lo que mira `ctrlWAction` de esta pestaña. */
  ctrlWState(): { readonly direct: boolean; readonly boxEmpty: boolean } {
    return { direct: this.direct, boxEmpty: this.box.value === '' };
  }

  /** ^W al programa: en modo directo tal cual; en el cuadro, como otra Ctrl+letra. */
  sendCtrlW(): void {
    if (this.disposed || !this.shellReady) return;
    if (this.direct) {
      this.send('\x17');
      return;
    }
    this.run(this.controller.injectKey('\x17', this.takeScreen()));
  }

  /**
   * Ctrl+W dentro del cuadro: borra la selección o la palabra anterior. Pasa
   * por `execCommand`, como una edición común: dispara `input` (el espejo
   * manda la diferencia) y Ctrl+Z la deshace. Devuelve si el cuadro quedó vacío.
   */
  deleteWordBefore(): boolean {
    if (this.disposed || this.direct || !this.shellReady || this.box.disabled) return false;
    const range = wordRubout(this.box.value, this.box.selectionStart, this.box.selectionEnd);
    if (!range) return this.box.value === '';
    if (document.activeElement !== this.box) this.box.focus();
    this.box.setSelectionRange(range.start, range.end);
    // Un paso de deshacer propio, aunque siga a un Backspace.
    this.nextEditKind = 'other';
    if (!document.execCommand('delete')) {
      this.box.setRangeText('', range.start, range.end, 'end');
      this.noteEdit('other');
      this.syncFromBox();
    }
    this.nextEditKind = null;
    return this.box.value === '';
  }

  /**
   * Archivos soltados sobre la ventana. A la consola sólo llega texto: van sus
   * rutas, al cuadro o, en modo directo, al programa (como un pegado).
   */
  dropFiles(files: readonly File[]): void {
    if (this.disposed || !this.shellReady) return;
    const paths = files.map((file) => this.hooks.villotty.pathForFile(file)).filter((file) => file !== '');
    if (paths.length === 0) {
      this.showMessage('notice.noFilePath');
      return;
    }
    this.insertPaths(paths);
    this.focus();
  }

  /** Aviso ya traducido (por ejemplo un error que armó el proceso principal). */
  showNotice(text: string): void {
    this.holdNotice({ text });
  }

  showMessage(key: MessageKey, params?: Readonly<Record<string, string | number>>): void {
    this.holdNotice(params ? { key, params } : { key });
  }

  /** Vuelve a pintar los textos de esta pestaña con el idioma vigente. */
  applyLanguage(): void {
    if (this.disposed) return;
    this.paintStatic();
    this.fillShells(this.hooks.knownShells());
    if (this.shellId) {
      this.shellLabel = shellDisplayLabel({
        id: this.shellId,
        label: this.shellRawLabel,
        file: this.shellFile,
      }, currentLanguage());
    }
    this.paintDirect();
    this.paintShortcut();
    this.commandView.repaint();
    if (this.noticeHold && 'key' in this.noticeHold) {
      this.notice.textContent = t(this.noticeHold.key, this.noticeHold.params);
    }
    this.hooks.onTitle();
  }

  private holdNotice(hold: NoticeHold): void {
    if (this.disposed) return;
    this.noticeHold = hold;
    const text = 'key' in hold ? t(hold.key, hold.params) : hold.text;
    this.notice.textContent = text;
    const serial = ++this.noticeSerial;
    window.clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => {
      if (this.noticeSerial !== serial) return;
      this.notice.textContent = '';
      this.noticeHold = null;
    }, 4000);
  }

  private paintStatic(): void {
    this.syncText.textContent = t('sync.unread');
    this.syncFix.textContent = t('sync.fix');
    this.menu.setAttribute('aria-label', t('menu.suggestions'));
    this.box.setAttribute('aria-label', t('box.label'));
    this.paintDraft();
    this.shellLabelEl.textContent = t('shell.label');
    this.shellSelect.setAttribute('aria-label', t('shell.label'));
    this.directFlag.textContent = t('direct.flag');
    this.paintDirect();
  }

  private wireBox(): void {
    this.box.addEventListener('compositionstart', () => {
      this.composing = true;
    });
    this.box.addEventListener('compositionend', () => {
      this.composing = false;
      this.noteEdit('other');
      this.syncFromBox();
    });
    // Deshacer y rehacer que no pasan por el teclado (el menú Edición de Mac).
    this.box.addEventListener('beforeinput', (ev) => {
      if (ev.inputType !== 'historyUndo' && ev.inputType !== 'historyRedo') return;
      ev.preventDefault();
      this.stepUndo(ev.inputType === 'historyRedo');
    });
    this.box.addEventListener('input', (ev) => {
      if (this.composing || this.applying) return;
      const inputType = ev instanceof InputEvent ? ev.inputType : '';
      this.noteEdit(this.nextEditKind ?? editKindOf(inputType));
      this.syncFromBox();
    });
    this.box.addEventListener('contextmenu', (ev) => {
      if (this.box.disabled) return;
      ev.preventDefault();
      this.hooks.villotty.showBoxMenu({
        canUndo: canUndo(this.undo),
        canRedo: canRedo(this.undo),
        hasSelection: this.box.selectionStart !== this.box.selectionEnd,
        hasText: this.box.value !== '',
      });
    });
    this.box.addEventListener('scroll', () => {
      this.ghost.scrollTop = this.box.scrollTop;
      this.ghost.scrollLeft = this.box.scrollLeft;
    });
    const trackCaret = () => {
      if (this.applying) return;
      this.undo = moveSelection(this.undo, this.box.selectionStart, this.box.selectionEnd);
      this.run(this.controller.caretMoved(this.box.selectionStart, this.box.selectionEnd));
    };
    this.box.addEventListener('keyup', trackCaret);
    this.box.addEventListener('click', trackCaret);
    this.box.addEventListener('select', trackCaret);
    this.box.addEventListener('keydown', (ev) => {
      if (this.direct || !this.shellReady) return;
      if (ev.isComposing) return;

      // Con algo para deshacer (o con texto), Ctrl+Z es del cuadro. Con el
      // cuadro vacío y nada que deshacer sigue como cualquier Ctrl+letra.
      const chord = undoChord(this.hooks.villotty.platform, ev);
      if (chord) {
        const available = chord === 'undo' ? canUndo(this.undo) : canRedo(this.undo);
        if (available || this.box.value !== '') {
          ev.preventDefault();
          this.stepUndo(chord === 'redo');
          return;
        }
      }

      if (ev.key === 'Backspace' && plainKey(ev) && this.box.value === '') {
        ev.preventDefault();
        this.run(this.controller.backspace());
        return;
      }

      // Ctrl+↑ y Ctrl+↓ (⌘ en Mac): saltar de un comando al otro, si la shell los marca.
      if (this.commands.seen && jumpChord(this.hooks.villotty.platform, ev)) {
        ev.preventDefault();
        this.commandView.jump(ev.key === 'ArrowUp' ? -1 : 1);
        return;
      }

      const settings = this.hooks.getSettings();
      // En el borrador el historial de la shell no tiene nada que hacer.
      const recall = !settings.forwardNavigation && !this.controller.drafting();
      if (recall && plainKey(ev) && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown')) {
        if (this.recallHistory(ev)) return;
      }

      const kind = keyKind(ev);
      if (kind && plainKey(ev)) {
        if (kind === 'enter') {
          ev.preventDefault();
          if (this.controller.handlesKey('enter')) this.run(this.controller.keyForwarded('enter', this.takeScreen()));
          else this.submitBox();
          return;
        }
        if (kind === 'tab') {
          ev.preventDefault();
          if (this.controller.handlesKey('tab')) this.run(this.controller.keyForwarded('tab', this.takeScreen()));
          return;
        }
        if (this.controller.handlesKey(kind)) {
          ev.preventDefault();
          this.run(this.controller.keyForwarded(kind, this.takeScreen()));
          return;
        }
        // Las flechas son del texto: en el primer renglón ↑ va al principio y
        // en el último ↓ va al final, como en cualquier campo de texto.
        if (kind === 'up' || kind === 'down') {
          const caret = lineEdgeCaret(this.box.value, this.box.selectionStart, this.box.selectionEnd, kind);
          if (caret !== null) {
            ev.preventDefault();
            this.box.setSelectionRange(caret, caret);
            return;
          }
        }
      }

      if (maybeProgramKey(ev)) {
        const decision = programKeyDecision({
          enabled: settings.forwardNavigation,
          box: this.box.value,
          menuOpen: !this.menu.hidden,
          applicationCursorKeys: this.term.modes.applicationCursorKeysMode,
          directShortcut: settings.directShortcut,
          rereadShortcut: settings.rereadShortcut,
        }, toProgramEvent(ev));
        if (decision.data) {
          ev.preventDefault();
          this.run(this.controller.injectKey(decision.data, this.takeScreen()));
          return;
        }
        if (decision.prevent) {
          ev.preventDefault();
          return;
        }
      }

      if (isCopyChord(this.hooks.villotty.platform, ev)) {
        const start = this.box.selectionStart;
        const end = this.box.selectionEnd;
        const boxHasSelection = start !== null && end !== null && start !== end;
        const action = ctrlCAction(this.term.hasSelection(), boxHasSelection);
        if (action === 'copy-view') {
          ev.preventDefault();
          this.copySelection(true);
        } else if (action === 'interrupt') {
          ev.preventDefault();
          this.run(this.controller.interrupted(this.takeScreen()));
        }
      }
    });
  }

  private wireMouse(): void {
    this.termHost.addEventListener('mousedown', (ev) => {
      // El punto de un comando es un botón: ni selección ni foco para xterm.js.
      if (ev.target instanceof Element && ev.target.closest('.cmd-dot')) {
        ev.preventDefault();
        ev.stopPropagation();
        return;
      }
      if (this.direct) return;
      if (onScrollbar(this.termHost, ev)) {
        ev.stopPropagation();
        return;
      }
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.button !== 0) return;
      const anchor = this.cellFromEvent(ev);
      if (!anchor) return;
      this.term.clearSelection();
      const move = (event: MouseEvent) => {
        const focus = this.cellFromEvent(event);
        if (!focus) return;
        const span = selectionSpan(this.term.cols, anchor, focus);
        if (!span) this.term.clearSelection();
        else this.term.select(span.col, span.row, span.length);
      };
      const up = () => {
        window.removeEventListener('mousemove', move, true);
        window.removeEventListener('mouseup', up, true);
      };
      window.addEventListener('mousemove', move, true);
      window.addEventListener('mouseup', up, true);
    }, true);

    // Clic derecho: Copiar, Copiar tal cual, Pegar y Seleccionar todo. Pegar y
    // Seleccionar todo van adonde va el teclado (el cuadro, o el programa en
    // modo directo), así que el foco queda ahí antes de abrir el menú.
    this.termHost.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (!viewMenuWanted(this.direct, this.term.modes.mouseTrackingMode !== 'none', ev.shiftKey)) return;
      this.focus();
      const inBox = !this.direct && !this.box.disabled;
      this.hooks.villotty.showViewMenu({
        hasSelection: this.term.hasSelection(),
        canPaste: this.shellReady && (this.direct || inBox),
        inBox,
        boxHasText: this.box.value !== '',
      });
    }, true);

    this.termHost.addEventListener('mousemove', (ev) => {
      if (this.direct || onScrollbar(this.termHost, ev)) return;
      ev.stopPropagation();
    }, true);

    this.termHost.addEventListener('wheel', (ev) => {
      if (this.direct || this.term.modes.mouseTrackingMode === 'none') return;
      ev.preventDefault();
      ev.stopPropagation();
      const step = ev.deltaMode === WheelEvent.DOM_DELTA_LINE ? ev.deltaY : Math.sign(ev.deltaY) * 3;
      if (step !== 0) {
        this.term.scrollLines(step > 0 ? Math.max(1, Math.round(step)) : Math.min(-1, Math.round(step)));
      }
    }, { capture: true, passive: false });
  }

  private wirePaste(): void {
    this.box.addEventListener('paste', (ev) => {
      if (!this.direct) this.pasteWithoutText(ev);
    });
    // En captura: antes que xterm.js, que sólo sabe pegar texto.
    this.termHost.addEventListener('paste', (ev) => {
      if (this.direct) this.pasteWithoutText(ev);
    }, true);
  }

  /**
   * Pegar cuando el portapapeles no tiene texto: archivos copiados (van sus
   * rutas) o una imagen, como una captura (se guarda en un archivo temporal y
   * va esa ruta). Con texto, el pegado de siempre.
   */
  private pasteWithoutText(ev: ClipboardEvent): void {
    const data = ev.clipboardData;
    if (!data || !this.shellReady || data.getData('text/plain') !== '') return;
    ev.preventDefault();
    ev.stopPropagation();
    const paths = Array.from(data.files, (file) => this.hooks.villotty.pathForFile(file)).filter((file) => file !== '');
    if (paths.length > 0) {
      this.insertPaths(paths);
      return;
    }
    void this.pasteImage();
  }

  private async pasteImage(): Promise<void> {
    const epoch = this.epoch;
    const direct = this.direct;
    let file: string | null;
    try {
      file = await this.hooks.villotty.savePastedImage();
    } catch {
      if (!this.disposed) this.showMessage('notice.imageFailed');
      return;
    }
    // Si mientras tanto cambió la consola o el modo, la ruta iría a otro lado.
    if (!file || this.disposed || epoch !== this.epoch || direct !== this.direct || !this.shellReady) return;
    this.insertPaths([file]);
  }

  /** Rutas escritas como las lee la shell de la pestaña. */
  private insertPaths(paths: readonly string[]): void {
    const text = pathsText(paths, pathStyleFor(this.hooks.villotty.platform, this.shellFile));
    if (this.direct) {
      // Como un pegado: entre marcas si el programa las pidió (modo 2004).
      this.term.paste(text);
      return;
    }
    if (this.box.disabled) return;
    if (document.activeElement !== this.box) this.box.focus();
    const start = this.box.selectionStart;
    const end = this.box.selectionEnd;
    // Al final del cuadro, si el programa acepta pegados, le llega como uno:
    // hay programas que tratan distinto una ruta pegada (Claude Code adjunta
    // la imagen). La relectura deja el cuadro como lo muestra el programa.
    const atEnd = start === end && end === this.box.value.length;
    if (atEnd && this.controller.canPasteToProgram(this.term.modes.bracketedPasteMode)) {
      const left = this.box.value !== '' && !/\s$/.test(this.box.value) ? ' ' : '';
      this.run(this.controller.pasteToProgram(left, text, ' ', this.takeScreen()));
      return;
    }
    const padded = padInsertion(text, this.box.value.slice(0, start), this.box.value.slice(end));
    // Como una edición común: dispara `input` (el espejo manda la diferencia)
    // y Ctrl+Z la deshace en un paso.
    this.nextEditKind = 'other';
    if (!document.execCommand('insertText', false, padded)) {
      this.box.setRangeText(padded, start, end, 'end');
      this.noteEdit('other');
      this.syncFromBox();
    }
    this.nextEditKind = null;
  }

  private wireShells(): void {
    this.shellSelect.addEventListener('change', () => {
      const id = this.shellSelect.value;
      if (id === CUSTOM) {
        void this.pickCustom();
        return;
      }
      if (!id) return;
      void this.openShell(id);
    });
  }

  private async pickCustom(): Promise<void> {
    const previous = this.currentShellId;
    try {
      const shell = await this.hooks.villotty.pickCustomShell();
      if (this.disposed) return;
      if (!shell) {
        this.shellSelect.value = previous;
        return;
      }
      this.hooks.adoptShell(shell);
      this.shellSelect.value = shell.id;
      await this.openShell(shell.id);
    } catch (error) {
      if (this.disposed) return;
      this.shellSelect.value = previous;
      this.showNotice(error instanceof Error ? error.message : t('shell.pickFailed'));
    }
  }

  private async openShell(id: string): Promise<void> {
    if (this.disposed || !id) return;
    const known = this.hooks.knownShells().find((shell) => shell.id === id);
    if (known) {
      this.shellId = known.id;
      this.shellRawLabel = known.label;
      this.shellFile = known.file;
      this.shellLabel = shellDisplayLabel(known, currentLanguage());
    }
    this.direct = false;
    this.sawAltScreen = false;
    this.historyPlace = historyIdle();
    this.paintDirect();
    this.run(this.controller.shellRestarted());
    this.paintDraft();
    this.shellReady = false;
    this.box.disabled = true;
    this.term.reset();
    this.win32Input.reset();
    this.marks.reset();
    this.commands.reset();
    this.commandView.closePopup(false);
    this.term.clearSelection();
    this.programTitle = '';
    this.hooks.onTitle();
    this.epoch += 1;
    const token = this.epoch;
    this.fitNow();
    try {
      await this.hooks.villotty.startShell(
        this.id,
        id,
        Math.max(this.term.cols, 2),
        Math.max(this.term.rows, 1),
        token,
        this.folder,
      );
      if (this.disposed) {
        this.hooks.villotty.closeShell(this.id);
        return;
      }
      if (token !== this.epoch) return;
      this.shellReady = true;
      this.currentShellId = id;
      if (known) this.hooks.rememberLastShell(known);
      this.hooks.villotty.resize(this.id, this.term.cols, this.term.rows);
      if (!this.direct) {
        this.box.disabled = false;
        if (this.hooks.isActive()) this.box.focus();
      }
    } catch (error) {
      if (this.disposed || token !== this.epoch) return;
      this.shellReady = false;
      this.showNotice(error instanceof Error ? error.message : t('shell.openFailed'));
    }
  }

  /** `origin`: quién lo decide, la persona (atajo, botón) o la app (pantalla del programa). */
  private setDirect(next: boolean, origin: DirectOrigin = 'manual'): void {
    if (this.direct === next) return;
    this.direct = next;
    this.paintDirect();
    if (this.direct) {
      this.run(this.controller.enterDirect(this.takeScreen(), origin));
      this.paintDraft();
      // Una pestaña de fondo que entra sola no se lleva el foco.
      if (this.hooks.isActive()) this.term.focus();
      return;
    }
    this.run(this.controller.exitDirect(this.takeScreen(), origin));
    this.paintDraft();
    if (this.shellReady && this.hooks.isActive()) this.box.focus();
  }

  private paintDirect(): void {
    this.root.classList.toggle('direct', this.direct);
    this.directButton.setAttribute('aria-pressed', this.direct ? 'true' : 'false');
    this.directLabel.textContent = this.direct ? t('direct.back') : t('direct.mode');
    this.box.disabled = this.direct || !this.shellReady;
    this.paintDraft();
  }

  /** El borrador se ve en el texto de ayuda del cuadro vacío y en una clase del panel. */
  private paintDraft(): void {
    const drafting = this.controller.drafting();
    this.root.classList.toggle('draft', drafting);
    this.box.placeholder = drafting ? t('draft.placeholder') : t('box.placeholder');
  }

  /**
   * Enter en el borrador: el texto va al programa como un pegado, sin un
   * Enter atrás, y la app vuelve al modo directo como si hubiera entrado sola.
   * Sin el modo 2004 llegaría letra por letra, como órdenes: no se manda.
   */
  private submitDraft(): void {
    const text = this.box.value;
    if (text === '') {
      this.showMessage('draft.notice');
      return;
    }
    if (!this.term.modes.bracketedPasteMode) {
      this.showMessage('draft.noPaste');
      return;
    }
    this.run(this.controller.draftSent());
    this.setDirect(true, 'auto');
    // Ya en modo directo, el pegado de xterm.js llega al programa (onData),
    // entre marcas y con los saltos como retornos.
    this.term.paste(text);
    this.showMessage('draft.sent');
  }

  /** Volver a ejecutar un comando marcado: sólo con la shell esperando y el cuadro a mano. */
  private canRerun(): boolean {
    return !this.direct && this.shellReady && !this.box.disabled && this.commands.atPrompt;
  }

  /** «Volver a ejecutar»: va por el cuadro, como si se hubiera escrito (queda en el historial). */
  private rerunCommand(command: string): void {
    if (!this.canRerun()) return;
    this.box.focus();
    this.putInBox(command);
    this.submitBox();
  }

  private syncFromBox(): void {
    if (!this.recalling) this.historyPlace = historyEdited(this.historyPlace);
    if (!this.shellReady || this.direct || this.applying) return;
    const caret = this.box.selectionStart === this.box.selectionEnd ? this.box.selectionStart : -1;
    const screen = this.controller.needsPreSendScreen(this.box.value) ? this.takeScreen() : null;
    this.run(this.controller.boxChanged(this.box.value, caret, screen, this.term.modes.bracketedPasteMode));
    this.syncGhostTyped();
  }

  private submitBox(): void {
    if (this.controller.drafting()) {
      this.submitDraft();
      return;
    }
    const text = this.box.value;
    const actions = this.controller.submitted(this.term.modes.bracketedPasteMode);
    const blocked = actions.some((action) => action.type === 'notice');
    this.run(actions);
    if (!blocked) this.commitHistory(text);
  }

  private commitHistory(line: string): void {
    this.historyPlace = historyIdle();
    if (!this.currentShellId) return;
    this.hooks.commitHistory(this.currentShellId, line, () => {
      this.showMessage('notice.history');
    });
  }

  private recallHistory(ev: KeyboardEvent): boolean {
    const start = this.box.selectionStart;
    const end = this.box.selectionEnd;
    if (start === null || end === null || start !== end) return false;
    const value = this.box.value;
    if (!recallAllowed(this.historyPlace, value)) return false;
    const onFirst = !value.slice(0, start).includes('\n');
    const onLast = !value.slice(start).includes('\n');
    const entries = this.hooks.historyEntries(this.currentShellId);
    if (ev.key === 'ArrowUp' && onFirst) {
      const step = historyOlder(entries, this.historyPlace, value);
      if (!step) return false;
      ev.preventDefault();
      this.historyPlace = step.place;
      this.putInBox(step.text);
      return true;
    }
    if (ev.key === 'ArrowDown' && onLast) {
      const step = historyNewer(entries, this.historyPlace);
      if (!step) return false;
      ev.preventDefault();
      this.historyPlace = step.place;
      this.putInBox(step.text);
      return true;
    }
    return false;
  }

  private putInBox(text: string): void {
    this.recalling = true;
    try {
      this.box.value = text;
      this.box.selectionStart = text.length;
      this.box.selectionEnd = text.length;
      this.noteEdit('other');
      this.syncFromBox();
    } finally {
      this.recalling = false;
    }
  }

  private boxState(): BoxState {
    const text = this.box.value;
    return { text, start: this.box.selectionStart, end: this.box.selectionEnd };
  }

  private noteEdit(kind: EditKind): void {
    this.undo = recordEdit(this.undo, this.boxState(), kind);
  }

  /** Deshace o rehace en el cuadro; el espejo le manda la diferencia al programa. */
  private stepUndo(redo: boolean): void {
    if (this.direct || !this.shellReady || this.box.disabled) return;
    const step = redo ? redoEdit(this.undo) : undoEdit(this.undo);
    if (!step) return;
    this.undo = step.history;
    if (document.activeElement !== this.box) this.box.focus();
    this.box.value = step.state.text;
    this.box.setSelectionRange(step.state.start, step.state.end);
    this.syncFromBox();
  }

  private noteAltScreen(): void {
    const alt = this.term.buffer.active.type === 'alternate';
    const leave = shouldExitDirect(this.direct, this.sawAltScreen, alt);
    this.sawAltScreen = alt;
    if (leave) this.setDirect(false, 'auto');
  }

  /** Las filas donde la shell marcó un prompt, un comando o su salida, contadas desde `first`. */
  private copyBreaks(first: number): Set<number> {
    // Las marcas son del buffer normal: en la pantalla alternativa no dicen nada.
    if (this.term.buffer.active.type !== 'normal') return new Set();
    return new Set(this.commands.breaks().map((line) => line - first).filter((row) => row > 0));
  }

  private copySelection(clean: boolean): void {
    const pos = this.term.getSelectionPosition();
    if (!pos) return;
    const rows = rowsFromBuffer(this.term.buffer.active as unknown as BufferLike, this.term.cols, pos.start.y, pos.end.y + 1);
    const range = {
      start: { row: 0, col: pos.start.x },
      end: { row: Math.max(0, pos.end.y - pos.start.y), col: pos.end.x },
    };
    const text = clean ? copyClean(rows, range, this.term.cols, this.copyBreaks(pos.start.y)) : copyLiteral(rows, range);
    if (!text) return;
    this.hooks.villotty.copy(text);
    this.showMessage(clean ? 'notice.copied' : 'notice.copiedRaw');
  }

  private run(actions: readonly Action[]): void {
    this.logDecision();
    this.applying = true;
    try {
      for (const action of actions) this.applyAction(action);
    } finally {
      this.applying = false;
    }
    if (!this.direct && this.shellReady && this.controller.awaitingReread()) {
      this.scheduleSettle(this.controller.rereadDelay());
    }
  }

  private applyAction(action: Action): void {
    if (action.type === 'write') {
      this.send(action.data);
      return;
    }
    if (action.type === 'setBox') {
      if (!this.recalling) this.historyPlace = historyEdited(this.historyPlace);
      this.box.value = action.text;
      const caret = action.caret ?? action.text.length;
      this.box.selectionStart = caret;
      this.box.selectionEnd = caret;
      // La app vacía el cuadro al mandar, al cancelar, con consola nueva o si
      // no puede leer la línea: no queda nada para deshacer. Si lo llena (la
      // relectura de la línea del programa), es un paso más.
      if (action.text === '') this.undo = freshUndo(this.boxState());
      else this.noteEdit('other');
      this.syncGhostTyped();
      return;
    }
    if (action.type === 'showMenu') {
      this.renderMenu(action.list);
      return;
    }
    if (action.type === 'hideMenu') {
      this.menu.hidden = true;
      this.menu.replaceChildren();
      this.menu.classList.remove('grid');
      return;
    }
    if (action.type === 'showGhost') {
      this.ghostRest.textContent = action.text;
      this.syncGhostTyped();
      this.ghost.hidden = false;
      return;
    }
    if (action.type === 'hideGhost') {
      this.ghost.hidden = true;
      this.ghostRest.textContent = '';
      this.ghostTyped.textContent = '';
      return;
    }
    if (action.type === 'syncBanner') {
      this.syncBanner.hidden = !action.visible;
      return;
    }
    this.showMessage(action.key);
  }

  private renderMenu(list: SuggestionList): void {
    this.menu.replaceChildren();
    this.menu.classList.toggle('grid', list.layout === 'grid');
    this.menu.style.setProperty('--cols', String(Math.max(1, list.columns)));
    this.menu.hidden = false;
    list.items.forEach((item, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.tabIndex = -1;
      button.setAttribute('role', 'option');
      button.replaceChildren(document.createTextNode(item.text));
      if (item.detail) {
        const detail = document.createElement('span');
        detail.className = 'detail';
        detail.textContent = item.detail;
        button.append(detail);
      }
      // En la grilla, cada opción en su lugar: si el programa la llena por
      // columnas, la última puede tener huecos en el medio.
      if (list.layout === 'grid' && item.cell) {
        button.style.gridRow = String(item.cell.row + 1);
        button.style.gridColumn = String(item.cell.col + 1);
      }
      const selected = index === list.selected;
      button.setAttribute('aria-selected', selected ? 'true' : 'false');
      button.addEventListener('mousedown', (ev) => {
        ev.preventDefault();
      });
      button.addEventListener('click', () => {
        if (this.direct || !this.shellReady) return;
        this.run(this.controller.optionChosen(index, this.takeScreen()));
      });
      this.menu.append(button);
      if (selected && this.hooks.isActive()) button.scrollIntoView({ block: 'nearest' });
    });
  }

  private syncGhostTyped(): void {
    this.ghostTyped.textContent = this.box.value;
  }

  private logDecision(): void {
    if (!this.hooks.villotty.debug) return;
    const decision = this.controller.lastDecision;
    // `marked`: dónde empieza la línea según la shell (OSC 133), si lo dice.
    console.info(`[villotty ${this.id}] ${JSON.stringify({
      event: decision.event,
      anchor: decision.anchor,
      marked: this.marks.inputStart(),
      reading: decision.reading,
      menu: decision.menu
        ? {
            selected: decision.menu.selected,
            layout: decision.menu.layout,
            items: decision.menu.items.map((item) => item.text),
          }
        : null,
      actions: decision.actions.map((action) =>
        action.type === 'write' ? { type: action.type, data: JSON.stringify(action.data) } : action,
      ),
    })}`);
  }

  private takeScreen() {
    return snapshotFromTerminal(this.term, this.cursorTracker.visible, this.marks.inputStart());
  }

  /**
   * Todo lo que va al programa pasa por acá: un salto de línea ejecuta la
   * línea y la marca de la shell deja de valer hasta el próximo prompt.
   */
  private send(data: string): void {
    this.marks.noteSent(data);
    this.commands.noteSent(data);
    this.hooks.villotty.write(this.id, data);
  }

  private noteBurst(bytes: number): void {
    const now = Date.now();
    this.burst.push({ at: now, bytes });
    while (this.burst[0] && now - this.burst[0].at > 500) this.burst.shift();
  }

  private recentBytes(): number {
    const now = Date.now();
    let total = 0;
    for (const item of this.burst) {
      if (now - item.at <= 500) total += item.bytes;
    }
    return total;
  }

  private scheduleSettle(delay = 40): void {
    const token = this.epoch;
    window.clearTimeout(this.settleTimer);
    this.settleTimer = window.setTimeout(() => {
      this.trySettle(token);
    }, delay);
  }

  /**
   * La salida se calmó: foto asentada. Primero se decide el modo directo
   * automático (también en modo directo y con el cuadro vacío); después, si
   * hace falta, lo del cuadro.
   */
  private trySettle(token: number): void {
    if (this.disposed || token !== this.epoch || !this.shellReady) return;
    if (burstBlocksSettle(this.recentBytes())) {
      this.settleTimer = window.setTimeout(() => {
        this.trySettle(token);
      }, 40);
      return;
    }
    const screen = this.takeScreen();
    const verdict = this.controller.observeDirect(screen);
    if (verdict === 'enter') {
      this.setDirect(true, 'auto');
      return;
    }
    if (verdict === 'exit') {
      this.setDirect(false, 'auto');
      return;
    }
    if (verdict === 'live') {
      // Terminó el borrador: el cuadro vuelve al espejo y manda lo que tiene,
      // para que la línea del programa quede igual al cuadro.
      this.paintDraft();
      this.syncFromBox();
    }
    // La confirmación es otra foto asentada: si llega salida antes, el
    // temporizador se reinicia y la foto se toma cuando vuelva a calmarse.
    // Una relectura en vuelo puede adelantarla; igual es una foto asentada.
    if (verdict === 'recheck') this.scheduleSettle(AUTO_DIRECT_RECHECK_MS);
    if (this.direct || !this.controller.needsSettle()) return;
    this.run(this.controller.screenSettled(screen));
  }

  private publishSize(): void {
    if (this.disposed || !this.hooks.isActive() || this.root.hidden) return;
    const cols = this.term.cols;
    const rows = this.term.rows;
    if (cols < 2 || rows < 1) return;
    this.sizeLabel.textContent = `${cols} × ${rows}`;
    if (this.shellReady) this.hooks.villotty.resize(this.id, cols, rows);
  }

  private fitNow(): void {
    if (this.disposed || this.root.hidden || !this.hooks.isActive()) return;
    const rect = this.view.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return;
    window.clearTimeout(this.fitTimer);
    this.fit.fit();
  }

  private fitSoon(): void {
    const attempt = () => {
      if (this.disposed || !this.hooks.isActive()) return;
      this.fitNow();
    };
    attempt();
    requestAnimationFrame(() => {
      attempt();
      requestAnimationFrame(attempt);
    });
    window.setTimeout(attempt, 80);
  }

  private scheduleFit(): void {
    if (this.disposed || !this.hooks.isActive() || this.root.hidden) return;
    window.clearTimeout(this.fitTimer);
    this.fitTimer = window.setTimeout(() => {
      this.fitNow();
    }, 50);
  }

  private cellFromEvent(ev: MouseEvent): CellPos | null {
    const canvas = this.termHost.querySelector('.xterm-screen canvas');
    const grid = canvas instanceof HTMLElement ? canvas : this.termHost.querySelector('.xterm-screen');
    if (!(grid instanceof HTMLElement)) return null;
    const rect = grid.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0 || this.term.cols < 1 || this.term.rows < 1) return null;
    const cellW = rect.width / this.term.cols;
    const cellH = rect.height / this.term.rows;
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;
    let col = Math.ceil((x + cellW / 2) / cellW) - 1;
    let row = Math.floor(y / cellH);
    col = Math.max(0, Math.min(this.term.cols, col));
    row = Math.max(0, Math.min(this.term.rows - 1, row));
    return { col, row: row + this.term.buffer.active.viewportY };
  }
}

function must<T extends HTMLElement>(root: ParentNode, selector: string, kind: new () => T): T {
  const found = root.querySelector(selector);
  if (!(found instanceof kind)) throw new Error(`Falta ${selector}.`);
  return found;
}

function keyKind(ev: KeyboardEvent): KeyKind | null {
  switch (ev.key) {
    case 'ArrowUp': return 'up';
    case 'ArrowDown': return 'down';
    case 'ArrowLeft': return 'left';
    case 'ArrowRight': return 'right';
    case 'Tab': return 'tab';
    case 'Escape': return 'escape';
    case 'Enter': return 'enter';
    default: return null;
  }
}

function jumpChord(platform: string, ev: KeyboardEvent): boolean {
  if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return false;
  if (ev.shiftKey || ev.altKey) return false;
  return platform === 'darwin' ? ev.metaKey && !ev.ctrlKey : ev.ctrlKey && !ev.metaKey;
}

function plainKey(ev: KeyboardEvent): boolean {
  return !ev.shiftKey && !ev.altKey && !ev.ctrlKey && !ev.metaKey;
}

function maybeProgramKey(ev: KeyboardEvent): boolean {
  if (ev.metaKey || ev.altKey || ev.ctrlKey || ev.getModifierState('AltGraph')) return true;
  if (ev.code === 'Tab' && ev.shiftKey) return true;
  if (ev.code === 'Escape' || ev.code === 'Delete' || ev.code === 'Home' || ev.code === 'End') return true;
  if (ev.code === 'PageUp' || ev.code === 'PageDown') return true;
  return /^F([1-9]|1[0-2])$/.test(ev.code);
}

function toProgramEvent(ev: KeyboardEvent): ProgramKeyEvent {
  return {
    code: ev.code,
    ctrlKey: ev.ctrlKey,
    altKey: ev.altKey,
    shiftKey: ev.shiftKey,
    metaKey: ev.metaKey,
    altGraph: ev.getModifierState('AltGraph'),
  };
}

function onScrollbar(termHost: HTMLElement, ev: MouseEvent): boolean {
  const viewport = termHost.querySelector('.xterm-viewport');
  if (!(viewport instanceof HTMLElement)) return false;
  const bar = viewport.offsetWidth - viewport.clientWidth;
  if (bar <= 0) return false;
  const rect = viewport.getBoundingClientRect();
  return ev.clientX >= rect.right - bar - 2;
}
