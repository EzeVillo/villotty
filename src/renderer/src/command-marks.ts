// Marcas de los comandos sobre la terminal (src/core/commands/): una línea
// fina arriba de cada prompt y, en el margen izquierdo, un punto con cómo
// terminó (verde, rojo, gris si la shell no lo dice, azul mientras corre). El
// punto abre un menú chico: copiar el comando, copiar la salida y volver a
// ejecutarlo. Ctrl+↑ y Ctrl+↓ saltan de un comando al otro.
//
// Se dibujan como decoraciones de xterm.js, ancladas a la fila del prompt:
// siguen a la fila al desplazarse y xterm.js las esconde en la pantalla
// alternativa (vim, htop).

import type { IDecoration, IMarker, Terminal } from '@xterm/xterm';
import type { CommandMark, CommandMarks } from '../../core/commands/tracker.ts';
import { formatDuration } from '../../core/commands/text.ts';
import { currentLanguage, t } from './i18n.ts';

export interface CommandMarkHooks {
  copy(text: string): void;
  /** Volver a ejecutar; sólo se ofrece si `canRerun()`. */
  rerun(command: string): void;
  canRerun(): boolean;
  /** Al cerrar el menú, el teclado vuelve adonde estaba (el cuadro). */
  restoreFocus(): void;
}

type Status = 'ok' | 'failed' | 'unknown' | 'running';

interface Drawn {
  readonly decoration: IDecoration;
  mark: CommandMark;
  element: HTMLElement | null;
}

export class CommandMarkView {
  private readonly term: Terminal;
  private readonly tracker: CommandMarks;
  private readonly view: HTMLElement;
  private readonly hooks: CommandMarkHooks;
  private readonly drawn = new Map<number, Drawn>();
  private readonly popup: HTMLElement;
  private readonly popupCommand: HTMLElement;
  private readonly popupStatus: HTMLElement;
  private readonly copyCommandButton: HTMLButtonElement;
  private readonly copyOutputButton: HTMLButtonElement;
  private readonly rerunButton: HTMLButtonElement;
  private popupFor: number | null = null;
  private frame = 0;
  private timer = 0;
  private disposed = false;

  constructor(term: Terminal, tracker: CommandMarks, view: HTMLElement, hooks: CommandMarkHooks) {
    this.term = term;
    this.tracker = tracker;
    this.view = view;
    this.hooks = hooks;

    this.popup = document.createElement('div');
    this.popup.className = 'cmd-popup';
    this.popup.setAttribute('role', 'dialog');
    this.popup.hidden = true;
    this.popupCommand = document.createElement('code');
    this.popupCommand.className = 'cmd-popup-command';
    this.popupStatus = document.createElement('p');
    this.popupStatus.className = 'cmd-popup-status';
    const actions = document.createElement('div');
    actions.className = 'cmd-popup-actions';
    this.copyCommandButton = this.action(actions, 'copy-command', () => {
      const mark = this.popupMark();
      if (mark) this.hooks.copy(mark.command);
    });
    this.copyOutputButton = this.action(actions, 'copy-output', () => {
      const mark = this.popupMark();
      const output = mark ? this.tracker.output(mark.id) : null;
      if (output !== null) this.hooks.copy(output);
    });
    this.rerunButton = this.action(actions, 'rerun', () => {
      const mark = this.popupMark();
      if (mark && this.hooks.canRerun()) this.hooks.rerun(mark.command);
    });
    this.popup.append(this.popupCommand, this.popupStatus, actions);
    this.view.append(this.popup);
    this.popup.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        this.closePopup(true);
        return;
      }
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        ev.preventDefault();
        this.moveFocus(ev.key === 'ArrowDown' ? 1 : -1);
      }
    });
    this.popup.addEventListener('focusout', (ev) => {
      const next = ev.relatedTarget;
      if (next instanceof Node && this.popup.contains(next)) return;
      // Un clic en otro lado (la terminal, el cuadro) lo cierra sin mover el foco.
      window.setTimeout(() => {
        if (!this.popup.contains(document.activeElement)) this.closePopup(false);
      }, 0);
    });
    // Mientras corre un comando, el punto dice cuánto lleva.
    this.timer = window.setInterval(() => {
      if (this.popupFor !== null) this.paintPopup();
      for (const drawn of this.drawn.values()) if (drawn.mark.running) this.paintMark(drawn);
    }, 1000);
  }

  /** Después de cada escritura: las marcas que aparecieron, cambiaron o ya no valen. Una vez por cuadro. */
  refresh(): void {
    if (this.disposed || this.frame) return;
    this.frame = window.requestAnimationFrame(() => {
      this.frame = 0;
      this.sync();
    });
  }

  /** Cambió el idioma. */
  repaint(): void {
    this.copyCommandButton.textContent = t('commands.copyCommand');
    this.copyOutputButton.textContent = t('commands.copyOutput');
    this.rerunButton.textContent = t('commands.rerun');
    this.popup.setAttribute('aria-label', t('commands.menu'));
    for (const drawn of this.drawn.values()) this.paintMark(drawn);
    if (this.popupFor !== null) this.paintPopup();
  }

  /** Ctrl+↑ (-1) y Ctrl+↓ (1): lleva al comando anterior o siguiente arriba de la vista. */
  jump(direction: -1 | 1): boolean {
    const buffer = this.term.buffer.active;
    if (buffer.type !== 'normal') return false;
    const lines = this.tracker.list().map((mark) => mark.marker.line);
    if (lines.length === 0) return false;
    const top = buffer.viewportY;
    let target: number | undefined;
    if (direction < 0) {
      // El primero que empieza arriba de la vista: los que ya se ven no necesitan salto.
      target = [...lines].reverse().find((line) => line < top);
      if (target === undefined) return false;
    } else {
      target = lines.find((line) => line > top);
      // Más abajo ya no se puede subir la vista: se vuelve al final.
      if (target === undefined || target >= buffer.baseY) {
        this.term.scrollToBottom();
        return true;
      }
    }
    this.term.scrollToLine(target);
    const mark = this.tracker.list().find((candidate) => candidate.marker.line === target);
    const element = mark ? this.drawn.get(mark.id)?.element : null;
    if (element) {
      element.classList.remove('cmd-flash');
      void element.offsetWidth;
      element.classList.add('cmd-flash');
    }
    return true;
  }

  closePopup(restoreFocus: boolean): void {
    if (this.popupFor === null) return;
    this.popupFor = null;
    this.popup.hidden = true;
    if (restoreFocus) this.hooks.restoreFocus();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.cancelAnimationFrame(this.frame);
    window.clearInterval(this.timer);
    for (const drawn of this.drawn.values()) drawn.decoration.dispose();
    this.drawn.clear();
    this.popup.remove();
  }

  private sync(): void {
    if (this.disposed) return;
    const marks = this.tracker.list();
    const ids = new Set(marks.map((mark) => mark.id));
    for (const [id, drawn] of this.drawn) {
      if (ids.has(id)) continue;
      drawn.decoration.dispose();
      this.drawn.delete(id);
      if (this.popupFor === id) this.closePopup(false);
    }
    for (const mark of marks) {
      const drawn = this.drawn.get(mark.id);
      if (drawn) {
        const changed = drawn.mark.running !== mark.running || drawn.mark.exitCode !== mark.exitCode
          || drawn.mark.command !== mark.command;
        drawn.mark = mark;
        if (changed) this.paintMark(drawn);
        continue;
      }
      this.draw(mark);
    }
    if (this.popupFor !== null) this.paintPopup();
  }

  private draw(mark: CommandMark): void {
    // En la pantalla alternativa xterm.js no registra decoraciones: se intenta en la próxima.
    const decoration = this.term.registerDecoration({ marker: mark.marker as IMarker, x: 0, width: 1, height: 1 });
    if (!decoration) return;
    const drawn: Drawn = { decoration, mark, element: null };
    this.drawn.set(mark.id, drawn);
    decoration.onRender((element) => {
      if (drawn.element !== element) {
        drawn.element = element;
        this.build(drawn, element);
      }
      // La línea va de punta a punta de la terminal.
      const line = element.firstElementChild;
      const screen = element.closest('.xterm-screen');
      if (line instanceof HTMLElement && screen instanceof HTMLElement) line.style.width = `${screen.clientWidth}px`;
    });
  }

  private build(drawn: Drawn, element: HTMLElement): void {
    element.classList.add('cmd-mark');
    const line = document.createElement('span');
    line.className = 'cmd-line';
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'cmd-dot';
    dot.tabIndex = -1;
    dot.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (this.popupFor === drawn.mark.id) this.closePopup(true);
      else this.openPopup(drawn, dot);
    });
    element.replaceChildren(line, dot);
    this.paintMark(drawn);
  }

  private paintMark(drawn: Drawn): void {
    const element = drawn.element;
    if (!element) return;
    const status = statusOf(drawn.mark);
    element.dataset.status = status;
    // La primera fila no necesita separador.
    element.classList.toggle('cmd-first', drawn.mark.marker.line === 0);
    const dot = element.querySelector('.cmd-dot');
    if (dot instanceof HTMLElement) {
      const label = `${drawn.mark.command} — ${this.statusText(drawn.mark)}`;
      dot.title = label;
      dot.setAttribute('aria-label', label);
    }
  }

  private openPopup(drawn: Drawn, dot: HTMLElement): void {
    this.popupFor = drawn.mark.id;
    this.repaint();
    this.popup.hidden = false;
    const viewBox = this.view.getBoundingClientRect();
    const dotBox = dot.getBoundingClientRect();
    const width = this.popup.offsetWidth;
    const height = this.popup.offsetHeight;
    let top = dotBox.bottom - viewBox.top + 2;
    if (top + height > viewBox.height) top = Math.max(0, dotBox.top - viewBox.top - height - 2);
    const left = Math.min(Math.max(0, dotBox.left - viewBox.left), Math.max(0, viewBox.width - width - 4));
    this.popup.style.top = `${top}px`;
    this.popup.style.left = `${left}px`;
    const first = this.enabledButtons()[0];
    first?.focus();
  }

  private paintPopup(): void {
    const mark = this.popupMark();
    if (!mark) {
      this.closePopup(false);
      return;
    }
    this.popupCommand.textContent = mark.command;
    this.popupStatus.textContent = this.statusText(mark);
    this.popup.dataset.status = statusOf(mark);
    const output = this.tracker.output(mark.id);
    this.copyCommandButton.disabled = mark.command === '';
    this.copyOutputButton.disabled = output === null || output === '';
    this.rerunButton.disabled = mark.command === '' || !this.hooks.canRerun();
  }

  private popupMark(): CommandMark | null {
    if (this.popupFor === null) return null;
    return this.drawn.get(this.popupFor)?.mark ?? null;
  }

  private statusText(mark: CommandMark): string {
    const language = currentLanguage();
    const end = mark.endedAt ?? Date.now();
    const duration = formatDuration(end - mark.startedAt, language);
    if (mark.running) return t('commands.running', { duration });
    if (mark.exitCode === null) return t('commands.done', { duration });
    if (mark.exitCode === 0) return t('commands.ok', { duration });
    return t('commands.failed', { code: mark.exitCode, duration });
  }

  private action(parent: HTMLElement, name: string, run: () => void): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cmd-popup-action';
    button.dataset.action = name;
    button.addEventListener('click', () => {
      if (button.disabled) return;
      run();
      this.closePopup(true);
    });
    parent.append(button);
    return button;
  }

  private enabledButtons(): HTMLButtonElement[] {
    return [this.copyCommandButton, this.copyOutputButton, this.rerunButton].filter((button) => !button.disabled);
  }

  private moveFocus(step: 1 | -1): void {
    const buttons = this.enabledButtons();
    if (buttons.length === 0) return;
    const index = buttons.findIndex((button) => button === document.activeElement);
    const next = buttons[(index + step + buttons.length) % buttons.length];
    next?.focus();
  }
}

function statusOf(mark: CommandMark): Status {
  if (mark.running) return 'running';
  if (mark.exitCode === null) return 'unknown';
  return mark.exitCode === 0 ? 'ok' : 'failed';
}
