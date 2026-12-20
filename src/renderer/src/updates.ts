// Aviso de actualización: una barra arriba si es opcional, un diálogo que no
// se cierra si es obligatoria. Qué mostrar lo decide `updatePrompt`.

import { updatePrompt, type UpdateButton, type UpdateState } from '../../core/updates.ts';
import { t } from './i18n.ts';

const bar = required<HTMLElement>('update-bar');
const barText = required<HTMLElement>('update-text');
const barDetail = required<HTMLElement>('update-detail');
const barActions = required<HTMLElement>('update-actions');
const dialog = required<HTMLDialogElement>('update-dialog');
const dialogTitle = required<HTMLElement>('update-title');
const dialogText = required<HTMLElement>('update-dialog-text');
const dialogDetail = required<HTMLElement>('update-dialog-detail');
const dialogActions = required<HTMLElement>('update-dialog-actions');

let state: UpdateState | null = null;
/** «Más tarde» vale para esa versión mientras la app siga abierta. */
let dismissed: string | null = null;
let hooks: UpdateHooks = { focus: () => undefined, beforeModal: () => undefined };

export interface UpdateHooks {
  /** Devuelve el foco a la pestaña (o a la pantalla de inicio). */
  focus(): void;
  /** Antes de abrir el diálogo obligatorio: cerrar otros diálogos y menús. */
  beforeModal(): void;
}

/** El diálogo obligatorio está abierto: los atajos de la app no corren. */
export function updateBlocks(): boolean {
  return dialog.open;
}

export function wireUpdates(next: UpdateHooks): void {
  hooks = next;
  const villotty = window.villotty;
  if (!villotty) return;
  // Esc no cierra el diálogo obligatorio.
  dialog.addEventListener('cancel', (ev) => {
    ev.preventDefault();
  });
  villotty.onUpdateState((next) => {
    state = next;
    paintUpdate();
  });
  void villotty.updateState().then((initial) => {
    // Si ya llegó un cambio por el evento, ese es más nuevo.
    if (state === null) {
      state = initial;
      paintUpdate();
    }
  }).catch(() => undefined);
}

/** Repinta con el estado y el idioma actuales. */
export function paintUpdate(): void {
  const prompt = updatePrompt(state);
  const showBar = prompt !== null && !prompt.modal && dismissed !== state?.version;
  const showDialog = prompt !== null && prompt.modal;

  bar.setAttribute('aria-label', t('update.label'));
  if (showBar && prompt) {
    const hadFocus = bar.contains(document.activeElement);
    barText.textContent = t(prompt.message, prompt.params);
    barDetail.textContent = prompt.detail ? t(prompt.detail, prompt.params) : '';
    barActions.replaceChildren(...prompt.buttons.map(button));
    bar.hidden = false;
    if (hadFocus) focusFirst(barActions);
  } else if (!bar.hidden) {
    const hadFocus = bar.contains(document.activeElement);
    bar.hidden = true;
    barActions.replaceChildren();
    if (hadFocus) hooks.focus();
  }

  if (showDialog && prompt) {
    const hadFocus = dialog.contains(document.activeElement);
    dialogTitle.textContent = prompt.title ? t(prompt.title, prompt.params) : '';
    dialogText.textContent = t(prompt.message, prompt.params);
    dialogDetail.textContent = prompt.detail ? t(prompt.detail, prompt.params) : '';
    dialogActions.replaceChildren(...prompt.buttons.map(button));
    if (!dialog.open) {
      hooks.beforeModal();
      dialog.showModal();
      focusFirst(dialogActions);
    } else if (hadFocus && !dialog.contains(document.activeElement)) {
      focusFirst(dialogActions);
    }
  } else if (dialog.open) {
    dialog.close();
    hooks.focus();
  }
}

function button(spec: UpdateButton): HTMLButtonElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.dataset.update = spec.action;
  el.textContent = t(spec.label);
  el.disabled = !spec.enabled;
  el.addEventListener('click', () => {
    if (spec.action === 'later') {
      dismissed = state?.version ?? null;
      paintUpdate();
      return;
    }
    window.villotty?.updateCommand(spec.action);
  });
  return el;
}

function focusFirst(container: HTMLElement): void {
  const target = container.querySelector<HTMLButtonElement>('button:not(:disabled)');
  target?.focus();
}

function required<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLElement)) throw new Error(`Falta #${id}`);
  return element as T;
}
