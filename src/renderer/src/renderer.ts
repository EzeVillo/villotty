// Ventana: barra de pestañas, configuración e historial.
// Cada consola vive en ConsoleTab.

import { rememberCommand, normalizeHistory, type ShellHistory } from '../../core/history.ts';
import { ctrlWAction, isPlainCtrlW, releasesCtrlWGuard } from '../../core/keys.ts';
import {
  defaultSettings,
  sameSettings,
  sameShortcut,
  startupView,
  type Settings,
  type Shortcut,
} from '../../core/settings.ts';
import { formatShortcut, isModifierCode, matchesShortcut, shortcutError } from '../../core/shortcut.ts';
import type { ShellSpec } from '../../core/shells.ts';
import { chooseStartupShell, pickRestoredShell, pickStartupShell } from '../../core/shell-choice.ts';
import { restoredTabInFolder, sameSavedTabs, type SavedTab, type SavedTabs } from '../../core/saved-tabs.ts';
import { shellDisplayLabel } from '../../core/shell-label.ts';
import { isSupportLink } from '../../core/support.ts';
import { automaticLanguage, currentLanguage, t, useLanguage } from './i18n.ts';
import type { MessageKey } from '../../core/i18n/index.ts';
import {
  activateTab,
  addTab,
  appendTab,
  closeTab,
  dropIndex,
  emptyStrip,
  moveTab,
  nextTab,
  previousTab,
  tabChord,
  type TabStrip,
} from '../../core/tabs.ts';
import { ConsoleTab, type TabHooks } from './tab.ts';
import { paintUpdate, updateBlocks, wireUpdates } from './updates.ts';
import '@xterm/xterm/css/xterm.css';
import './styles.css';

const tablist = required<HTMLElement>('tablist');
const tabNew = required<HTMLButtonElement>('tab-new');
const tabMenu = required<HTMLElement>('tab-menu');
const tabRename = required<HTMLButtonElement>('tab-rename');
const panes = required<HTMLElement>('panes');
const template = required<HTMLTemplateElement>('pane-template');
const bootError = required<HTMLElement>('boot-error');
const settingsButton = required<HTMLButtonElement>('settings-open');
const settingsDialog = required<HTMLDialogElement>('settings-dialog');
const boxModeSelect = required<HTMLSelectElement>('box-mode');
const shortcutLabel = required<HTMLElement>('shortcut-label');
const shortcutStatus = required<HTMLElement>('shortcut-status');
const shortcutChange = required<HTMLButtonElement>('shortcut-change');
const shortcutReset = required<HTMLButtonElement>('shortcut-reset');
const rereadShortcutName = required<HTMLElement>('reread-shortcut-name');
const rereadShortcutLabel = required<HTMLElement>('reread-shortcut-label');
const rereadShortcutChange = required<HTMLButtonElement>('reread-shortcut-change');
const rereadShortcutReset = required<HTMLButtonElement>('reread-shortcut-reset');
const rereadShortcutHelp = required<HTMLElement>('reread-shortcut-help');
const settingsClose = required<HTMLButtonElement>('settings-close');
const settingsTitle = required<HTMLElement>('settings-title');
const supportTitle = required<HTMLElement>('support-title');
const supportHelp = required<HTMLElement>('support-help');
const supportButtons = Array.from(settingsDialog.querySelectorAll<HTMLButtonElement>('[data-support]'));
const boxModeLabel = required<HTMLElement>('box-mode-label');
const boxModeHelp = required<HTMLElement>('box-mode-help');
const shellIntegrationLabel = required<HTMLElement>('shell-integration-label');
const shellIntegrationSelect = required<HTMLSelectElement>('shell-integration');
const shellIntegrationHelp = required<HTMLElement>('shell-integration-help');
const shortcutName = required<HTMLElement>('shortcut-name');
const languageLabel = required<HTMLElement>('language-label');
const languageSelect = required<HTMLSelectElement>('language');
const defaultShellLabel = required<HTMLElement>('default-shell-label');
const defaultShellSelect = required<HTMLSelectElement>('default-shell');
const defaultShellHelp = required<HTMLElement>('default-shell-help');
const startupLabel = required<HTMLElement>('startup-label');
const startupSelect = required<HTMLSelectElement>('startup');
const home = required<HTMLElement>('home');
const homeTitle = required<HTMLElement>('home-title');
const homeTagline = required<HTMLElement>('home-tagline');
const homeLanguageLabel = required<HTMLElement>('home-language-label');
const homeLanguageSelect = required<HTMLSelectElement>('home-language');
const homeOpenTitle = required<HTMLElement>('home-open-title');
const homeShells = required<HTMLElement>('home-shells');
const homeNotice = required<HTMLElement>('home-notice');
const homeQuestion = required<HTMLElement>('home-question');
const homeConsole = required<HTMLButtonElement>('home-mode-console');
const homeEditor = required<HTMLButtonElement>('home-mode-editor');
const homeConsoleTitle = required<HTMLElement>('home-console-title');
const homeConsoleHelp = required<HTMLElement>('home-console-help');
const homeEditorTitle = required<HTMLElement>('home-editor-title');
const homeEditorHelp = required<HTMLElement>('home-editor-help');
const homeModeStatus = required<HTMLElement>('home-mode-status');
const homeHelpBox = required<HTMLElement>('home-help-box');
const homeHelpDirect = required<HTMLElement>('home-help-direct');
const homeHelpReread = required<HTMLElement>('home-help-reread');
const homeHelpTabs = required<HTMLElement>('home-help-tabs');

tabNew.textContent = '+';

const villotty = window.villotty;
const tabs = new Map<string, ConsoleTab>();
let strip: TabStrip = emptyStrip();
let shellList: ShellSpec[] = [];
let settings: Settings = defaultSettings();
let settingsReady = false;
/** Los dos atajos que se graban en Configuración, por su campo en `Settings`. */
type ShortcutSetting = 'directShortcut' | 'rereadShortcut';
/** El atajo que se está grabando; null si ninguno. */
let recording: ShortcutSetting | null = null;
let saveQueue: Promise<void> = Promise.resolve();
let historyQueue: Promise<void> = Promise.resolve();
let shellHistory: ShellHistory = { byShell: {} };
let booted = false;
let tabSerial = 0;
let renamingId: string | null = null;
let menuFor: string | null = null;
let queuedNotice: MessageKey | null = null;
let shortcutStatusKey: MessageKey | null = null;
let draggingId: string | null = null;
/** Un Ctrl+W vació el cuadro: hasta soltar Ctrl, Ctrl+W no cierra la pestaña. */
let ctrlWGuard = false;
/** Avisos de la pantalla de inicio: un texto ya armado (error de shells) y claves. */
let homeNoticeText = '';
let homeNoticeKeys: MessageKey[] = [];
/** Ya respondió la pregunta en esta pantalla de inicio: se muestra la aclaración. */
let homeAnswered = false;
/**
 * La última carpeta que pidieron abrir en esta ventana («Abrir con Villotty»).
 * Ahí arranca una pestaña nueva si no hay otra de la cual tomar la carpeta.
 */
let windowFolder: string | null = null;
/** Pedidos de otra apertura de la app que llegaron antes de terminar de arrancar. */
let pendingOpens: (string | null)[] = [];
/** Lo último que se mandó a guardar, para no repetirlo. */
let reportedTabs: SavedTabs | null = null;

/** Valor de «La última que usé» en el selector de la consola por defecto. */
const LAST_SHELL = '';

paintChrome();

if (!villotty) {
  bootError.hidden = false;
  bootError.textContent = t('app.missing');
} else {
  tabNew.disabled = true;
  villotty.onData((tabId, epoch, data) => {
    tabs.get(tabId)?.handleData(epoch, data);
  });
  villotty.onExit((tabId, epoch, exitCode) => {
    tabs.get(tabId)?.handleExit(epoch, exitCode);
  });
  // El menú de la vista sólo se abre sobre la pestaña visible.
  villotty.onMenuCommand((command) => {
    activeTab()?.runMenuCommand(command);
  });
  villotty.onOpenTab((folder) => {
    if (booted) void openFromOutside(folder);
    else pendingOpens.push(folder);
  });
  wireChrome();
  wireHome();
  wireSettings();
  wireKeys();
  wireFileDrop();
  wireUpdates({
    focus: () => {
      const tab = activeTab();
      if (tab) tab.focus();
      else focusHome();
    },
    // La actualización obligatoria tapa todo: sin otro diálogo ni menú abierto debajo.
    beforeModal: () => {
      recording = null;
      closeTabMenu();
      if (settingsDialog.open) settingsDialog.close();
    },
  });
  void boot();
}

function wireHome(): void {
  homeConsole.addEventListener('click', () => {
    answerHome(true);
  });
  homeEditor.addEventListener('click', () => {
    answerHome(false);
  });
  // Es el mismo ajuste que en Configuración. Elegir idioma no cuenta como
  // haber visto la pantalla de inicio: no toca `welcomeSeen`.
  homeLanguageSelect.addEventListener('change', () => {
    chooseLanguage(homeLanguageSelect.value);
  });
}

/**
 * «¿Cómo querés que funcione el cuadro?»: «Como una consola» enciende
 * `forwardNavigation` y «Como un editor de texto» la apaga. Guarda la opción y
 * que ya vio la pantalla de inicio.
 */
function answerHome(forward: boolean): void {
  if (!settingsReady) return;
  homeAnswered = true;
  persist({ ...settings, forwardNavigation: forward, welcomeSeen: true });
  paintHome();
}

/** Sin pestañas, la ventana queda en la pantalla de inicio. La app sigue abierta. */
function showHome(): void {
  homeAnswered = false;
  home.hidden = false;
  paintHome();
  syncWindowTitle();
  focusHome();
}

function hideHome(): void {
  if (home.hidden) return;
  home.hidden = true;
  homeNoticeText = '';
  homeNoticeKeys = [];
  homeAnswered = false;
}

function focusHome(): void {
  if (home.hidden) return;
  const target = homeShells.querySelector('.home-shell.default') ?? homeShells.querySelector('.home-shell');
  if (target instanceof HTMLElement) target.focus();
  else homeConsole.focus();
}

/** La explicación de cada forma del cuadro, con las teclas de esta plataforma. */
function boxModeText(forward: boolean): string {
  const platform = villotty?.platform ?? 'win32';
  const shortcut = formatShortcut(settings.directShortcut, platform, currentLanguage());
  if (forward) return t('boxMode.consoleHelp', { shortcut });
  const mod = platform === 'darwin' ? 'Cmd' : 'Ctrl';
  return t('boxMode.editorHelp', { close: `${mod}+W`, shortcut });
}

/** «El cuadro funciona» en Configuración: la opción y la explicación de la elegida. */
function paintBoxMode(): void {
  boxModeSelect.value = settings.forwardNavigation ? 'console' : 'editor';
  boxModeHelp.textContent = boxModeText(settings.forwardNavigation);
}

/** La shell que abren el «+» y Ctrl+Shift+T: la destacada en la pantalla de inicio. */
function defaultShellFor(): ShellSpec | null {
  return pickStartupShell(shellList, settings.defaultShell, settings.lastShell);
}

/** Lo que cambia con la configuración, el idioma o la lista de shells. */
function paintHome(): void {
  if (home.hidden) return;
  renderHomeShells();
  homeConsole.setAttribute('aria-pressed', settings.forwardNavigation ? 'true' : 'false');
  homeEditor.setAttribute('aria-pressed', settings.forwardNavigation ? 'false' : 'true');
  homeModeStatus.textContent = homeAnswered ? t('home.saved') : '';
  const platform = villotty?.platform ?? 'win32';
  const mod = platform === 'darwin' ? 'Cmd' : 'Ctrl';
  homeConsoleHelp.textContent = boxModeText(true);
  homeEditorHelp.textContent = boxModeText(false);
  homeHelpDirect.textContent = t('home.help.direct', {
    shortcut: formatShortcut(settings.directShortcut, platform, currentLanguage()),
  });
  homeHelpReread.textContent = t('home.help.reread', {
    shortcut: formatShortcut(settings.rereadShortcut, platform, currentLanguage()),
  });
  homeHelpTabs.textContent = t('home.help.tabs', { mod });
  const notices = [homeNoticeText, ...homeNoticeKeys.map((key) => t(key))];
  // Sin shells (y sin un error que lo explique) no hay botones: se avisa.
  if (shellList.length === 0 && homeNoticeText === '') notices.push(t('shell.none'));
  homeNotice.textContent = notices.filter((text) => text !== '').join(' ');
}

/** Un botón por shell, con la etiqueta del selector de la pestaña. La por defecto va destacada. */
function renderHomeShells(): void {
  const focused = document.activeElement;
  const focusedId = focused instanceof HTMLElement && homeShells.contains(focused) ? focused.dataset.shell : undefined;
  const lang = currentLanguage();
  const chosen = chooseStartupShell(shellList, settings.defaultShell, settings.lastShell);
  const preferred = chosen?.shell ?? null;
  const buttons = shellList.map((shell) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'home-shell';
    button.dataset.shell = shell.id;
    button.title = shell.file;
    const name = document.createElement('span');
    name.className = 'home-shell-name';
    name.textContent = shellDisplayLabel(shell, lang);
    button.append(name);
    if (preferred && shell.id === preferred.id) {
      button.classList.add('default');
      const badge = document.createElement('span');
      badge.className = 'home-shell-badge';
      // «la última» si se destaca por ser la última usada; «por defecto» si
      // es la elegida en Configuración (o la de siempre).
      badge.textContent = t(chosen?.reason === 'last' ? 'home.last' : 'home.default');
      button.append(badge);
    }
    button.addEventListener('click', () => {
      if (!booted) return;
      void createTab(shell.id);
    });
    return button;
  });
  homeShells.replaceChildren(...buttons);
  if (focusedId !== undefined) {
    const again = homeShells.querySelector(`[data-shell="${CSS.escape(focusedId)}"]`);
    if (again instanceof HTMLElement) again.focus();
  }
}

/**
 * Ctrl+W sin Shift en Windows y Linux, según la pestaña activa (`ctrlWAction`).
 * En la pantalla de inicio, en el diálogo de Configuración o al renombrar no hace nada.
 */
function onCtrlW(ev: KeyboardEvent): void {
  const tab = activeTab();
  if (!tab || settingsDialog.open) return;
  if (ev.target instanceof Element && ev.target.closest('.tab-rename')) return;
  const state = tab.ctrlWState();
  const action = ctrlWAction({
    direct: state.direct,
    forward: settings.forwardNavigation,
    boxEmpty: state.boxEmpty,
    guarded: ctrlWGuard,
    repeat: ev.repeat,
  });
  if (action === 'program') tab.sendCtrlW();
  else if (action === 'deleteWord') {
    if (tab.deleteWordBefore()) ctrlWGuard = true;
  } else if (action === 'closeTab') {
    closeOne(tab.id);
  }
}

function wireChrome(): void {
  tabNew.addEventListener('click', () => {
    if (!booted) return;
    void createTab();
  });
  tabRename.addEventListener('click', () => {
    const id = menuFor;
    closeTabMenu();
    if (id) beginRename(id);
  });
  window.addEventListener('pointerdown', (ev) => {
    if (tabMenu.hidden) return;
    if (ev.target instanceof Node && tabMenu.contains(ev.target)) return;
    closeTabMenu();
  }, true);
  window.addEventListener('keydown', (ev) => {
    if (tabMenu.hidden) return;
    if (ev.key !== 'Escape' || ev.ctrlKey || ev.altKey || ev.shiftKey || ev.metaKey) return;
    ev.preventDefault();
    ev.stopPropagation();
    closeTabMenu();
  }, true);
  tablist.addEventListener('dragover', (ev) => {
    if (!draggingId) return;
    ev.preventDefault();
  });
  // La ruedita vertical desplaza la tira de pestañas en horizontal. Los gestos
  // horizontales (touchpad, Shift+rueda) ya los resuelve el navegador.
  tablist.addEventListener('wheel', (ev) => {
    if (ev.ctrlKey || tablist.scrollWidth <= tablist.clientWidth) return;
    if (ev.shiftKey || Math.abs(ev.deltaX) >= Math.abs(ev.deltaY)) return;
    const unit = ev.deltaMode === WheelEvent.DOM_DELTA_LINE ? 40
      : ev.deltaMode === WheelEvent.DOM_DELTA_PAGE ? tablist.clientWidth
      : 1;
    ev.preventDefault();
    tablist.scrollLeft += ev.deltaY * unit;
  }, { passive: false });
}

function wireKeys(): void {
  // La protección de Ctrl+W se rearma al soltar Ctrl.
  window.addEventListener('keyup', (ev) => {
    if (releasesCtrlWGuard(ev)) ctrlWGuard = false;
  }, true);
  window.addEventListener('keydown', (ev) => {
    if (releasesCtrlWGuard(ev)) ctrlWGuard = false;
    // Con la actualización obligatoria en pantalla, las teclas son del diálogo.
    if (updateBlocks()) return;
    if (recording) {
      onRecordKey(ev, recording);
      return;
    }
    if (ev.ctrlKey && ev.shiftKey && !ev.altKey && !ev.metaKey && ev.code === 'KeyC') {
      ev.preventDefault();
      ev.stopPropagation();
      activeTab()?.copyView(false);
      return;
    }
    if (matchesShortcut(settings.directShortcut, ev)) {
      ev.preventDefault();
      ev.stopPropagation();
      activeTab()?.toggleDirect();
      return;
    }
    // En modo directo no hay cuadro que releer: la tecla es del programa.
    const current = activeTab();
    if (matchesShortcut(settings.rereadShortcut, ev) && current && !current.inDirect) {
      ev.preventDefault();
      ev.stopPropagation();
      current.rereadLine();
      return;
    }
    // Ctrl+W sin Shift (Windows y Linux) no cierra siempre: depende del modo.
    // Se resuelve acá, en captura, para que valga también con el foco fuera
    // del cuadro; el programa lo recibe por `sendCtrlW`.
    if (isPlainCtrlW(ev, villotty?.platform ?? 'win32')) {
      ev.preventDefault();
      ev.stopPropagation();
      if (booted) onCtrlW(ev);
      return;
    }
    const action = tabChord(ev, villotty?.platform ?? 'win32');
    if (!action) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (!booted) return;
    if (ev.repeat && (action === 'new' || action === 'close')) return;
    if (action === 'new') void createTab();
    else if (action === 'close') {
      if (strip.activeId) closeOne(strip.activeId);
    } else {
      moveActive(action === 'next' ? 1 : -1);
    }
  }, true);
}

function wireSettings(): void {
  settingsButton.addEventListener('click', () => {
    if (!settingsReady) return;
    recording = null;
    clearShortcutStatus();
    paintShortcutField();
    paintBoxMode();
    startupSelect.value = settings.startup;
    shellIntegrationSelect.value = settings.shellIntegration ? 'on' : 'off';
    fillDefaultShell();
    settingsDialog.showModal();
  });
  for (const button of supportButtons) {
    button.addEventListener('click', () => {
      const link = button.dataset.support;
      if (link && isSupportLink(link)) villotty.openSupport(link);
    });
  }
  settingsClose.addEventListener('click', () => {
    recording = null;
    settingsDialog.close();
  });
  settingsDialog.addEventListener('cancel', (ev) => {
    if (!recording) return;
    ev.preventDefault();
    cancelRecording();
  });
  settingsDialog.addEventListener('close', () => {
    recording = null;
    paintShortcutField();
    window.setTimeout(() => {
      const tab = activeTab();
      if (tab) tab.focus();
      else focusHome();
    }, 0);
  });
  startupSelect.addEventListener('change', () => {
    const value = startupSelect.value;
    if (value !== 'tabs' && value !== 'console' && value !== 'home') return;
    if (value === settings.startup) return;
    persist({ ...settings, startup: value });
  });
  shellIntegrationSelect.addEventListener('change', () => {
    const value = shellIntegrationSelect.value;
    if (value !== 'on' && value !== 'off') return;
    const enabled = value === 'on';
    if (enabled === settings.shellIntegration) return;
    persist({ ...settings, shellIntegration: enabled });
  });
  boxModeSelect.addEventListener('change', () => {
    const value = boxModeSelect.value;
    if (value !== 'console' && value !== 'editor') return;
    const forward = value === 'console';
    if (forward === settings.forwardNavigation) return;
    persist({ ...settings, forwardNavigation: forward });
  });
  wireShortcutRow('directShortcut', shortcutChange, shortcutReset);
  wireShortcutRow('rereadShortcut', rereadShortcutChange, rereadShortcutReset);
  languageSelect.addEventListener('change', () => {
    chooseLanguage(languageSelect.value);
  });
  defaultShellSelect.addEventListener('change', () => {
    const value = defaultShellSelect.value;
    if (value === LAST_SHELL) {
      if (settings.defaultShell) persist({ ...settings, defaultShell: null });
      return;
    }
    const shell = shellList.find((item) => item.id === value);
    // La opción «no encontrada» es la que ya está guardada: no cambia nada.
    if (!shell) return;
    const next = { id: shell.id, file: shell.file };
    if (settings.defaultShell?.id === next.id && settings.defaultShell.file === next.file) return;
    persist({ ...settings, defaultShell: next });
  });
}

async function boot(): Promise<void> {
  if (!villotty) return;
  await loadSettings();
  await loadHistory();
  let listed: ShellSpec[] = [];
  let listError = '';
  try {
    listed = await villotty.listShells();
  } catch (error) {
    listError = error instanceof Error ? error.message : t('app.shellsFailed');
  }
  shellList = listed;
  fillDefaultShell();
  let restore: SavedTabs | null = null;
  try {
    const start = await villotty.tabsAtStart();
    windowFolder = start.folder;
    restore = start.restore;
  } catch {
    // Sin ese dato la ventana arranca como «Una consola».
  }
  const view = startupView(settings);
  const reopen = view === 'tabs' ? restore : null;
  if (windowFolder) {
    // «Abrir con Villotty»: las de la última vez (si «Al abrir» lo pide) y,
    // además, una consola en esa carpeta, al final y activa. Si una de las
    // reabiertas ya arrancaba ahí, queda esa: es una consola nueva igual.
    const same = reopen ? restoredTabInFolder(reopen, windowFolder, villotty.platform) : -1;
    if (reopen) await restoreTabs(reopen, same >= 0 ? same : null);
    if (same < 0) await createTab(undefined, { folder: windowFolder, atEnd: true });
    if (listError) activeTab()?.showNotice(listError);
  } else if (view === 'home') {
    homeNoticeText = listError;
    showHome();
  } else if (reopen) {
    await restoreTabs(reopen, reopen.active);
    if (listError) activeTab()?.showNotice(listError);
  } else {
    const tab = await createTab();
    if (listError) tab.showNotice(listError);
  }
  flushNotice();
  booted = true;
  tabNew.disabled = false;
  reportTabs();
  const opens = pendingOpens;
  pendingOpens = [];
  for (const folder of opens) await openFromOutside(folder);
}

/**
 * Reabre las pestañas de la última vez, en el mismo orden, con su shell, su
 * nombre y su carpeta, y deja activa la de `active` (un índice de la lista).
 * Si una shell ya no está, esa pestaña abre la consola por defecto y lo avisa.
 */
async function restoreTabs(saved: SavedTabs, active: number | null): Promise<void> {
  const ids: string[] = [];
  for (const entry of saved.tabs) {
    const choice = pickRestoredShell(shellList, entry.shell, settings.defaultShell, settings.lastShell);
    const tab = await createTab(choice?.shell.id, { name: entry.name, folder: entry.folder });
    ids.push(tab.id);
    if (choice?.replaced) tab.showMessage('tabs.restoreMissing', { shell: entry.shell.file || entry.shell.id });
  }
  const id = active === null ? undefined : ids[active];
  if (id) activate(id);
}

/**
 * Abrieron la app otra vez con esta ya abierta: una pestaña al final, en la
 * carpeta pedida o, sin carpeta, en la personal (como una app recién abierta).
 */
async function openFromOutside(folder: string | null): Promise<void> {
  if (settingsDialog.open) settingsDialog.close();
  if (folder) windowFolder = folder;
  await createTab(undefined, { folder, atEnd: true });
}

/**
 * Dónde arranca una pestaña nueva («+», Ctrl+Shift+T, la pantalla de inicio):
 * en la carpeta donde arrancó la que se está viendo. Sin pestañas, en la
 * última que pidieron abrir en esta ventana; si no, en la personal.
 */
function newTabFolder(): string | null {
  const active = activeTab();
  if (active) return active.startFolder;
  return windowFolder;
}

/**
 * Manda al proceso principal las pestañas de esta ventana, si cambiaron. Las
 * de la última ventana que se cierre se reabren la próxima vez. Antes de
 * terminar de arrancar no manda nada: una ventana a medio abrir no pisa lo
 * guardado.
 */
function reportTabs(): void {
  if (!villotty || !booted) return;
  const list: SavedTab[] = [];
  let active = 0;
  for (const id of strip.ids) {
    const state = tabs.get(id)?.savedState();
    if (!state) continue;
    if (id === strip.activeId) active = list.length;
    list.push(state);
  }
  const next: SavedTabs = { tabs: list, active };
  if (reportedTabs && sameSavedTabs(reportedTabs, next)) return;
  reportedTabs = next;
  villotty.saveTabs(next);
}

interface NewTabOptions {
  /** Nombre propio (una reabierta). */
  readonly name?: string | null;
  /** Dónde arranca; sin el campo, `newTabFolder()`. `null` es la personal. */
  readonly folder?: string | null;
  /** Al final de la barra; si no, a la derecha de la activa. */
  readonly atEnd?: boolean;
}

/**
 * Abre una pestaña. Sin `shellId`, con la consola por defecto. Si se abre
 * desde la pantalla de inicio (sus botones, el «+» o Ctrl+Shift+T), ya la vio.
 */
async function createTab(shellId?: string, options: NewTabOptions = {}): Promise<ConsoleTab> {
  if (!villotty) throw new Error(t('app.missing'));
  if (!home.hidden) {
    if (!settings.welcomeSeen) persist({ ...settings, welcomeSeen: true });
    hideHome();
  }
  const id = `t${++tabSerial}`;
  const folder = options.folder !== undefined ? options.folder : newTabFolder();
  const tab = new ConsoleTab(id, template, hooksFor(id), folder);
  if (options.name) tab.setCustomName(options.name);
  tab.mount(panes);
  tabs.set(id, tab);
  strip = options.atEnd ? appendTab(strip, id) : addTab(strip, id);
  renderTabs();
  showActive();
  tab.paintShortcut();
  await tab.openInitial(shellId);
  return tab;
}

function hooksFor(id: string): TabHooks {
  if (!villotty) throw new Error(t('app.missing'));
  const api = villotty;
  return {
    villotty: api,
    getSettings: () => settings,
    historyEntries: (shellId) => shellHistory.byShell[shellId] ?? [],
    commitHistory: (shellId, line, onError) => {
      commitHistory(shellId, line, onError);
    },
    rememberLastShell,
    knownShells: () => shellList,
    adoptShell,
    isActive: () => strip.activeId === id,
    onTitle: () => {
      refreshTitle(id);
      // También cambia así la shell o el nombre propio.
      reportTabs();
    },
  };
}

function closeOne(id: string): void {
  const tab = tabs.get(id);
  if (!tab) return;
  if (renamingId === id) renamingId = null;
  if (menuFor === id) closeTabMenu();
  strip = closeTab(strip, id);
  tabs.delete(id);
  tab.dispose();
  renderTabs();
  showActive();
  // La última pestaña deja la ventana en la pantalla de inicio. La app se
  // cierra con la × de la ventana o con Alt+F4.
  if (strip.ids.length === 0) {
    showHome();
    return;
  }
  // Cerrar otra pestaña con su × deja el foco en un botón que ya no está: el
  // teclado vuelve a la pestaña visible, que no cambió y no lo pide sola.
  activeTab()?.focus();
}

function moveActive(delta: number): void {
  const next = delta > 0 ? nextTab(strip) : previousTab(strip);
  if (next === strip) return;
  strip = next;
  closeTabMenu();
  paintSelection();
  showActive();
}

function activate(id: string): void {
  if (!tabs.has(id)) return;
  const next = activateTab(strip, id);
  if (next === strip) return;
  strip = next;
  closeTabMenu();
  paintSelection();
  showActive();
}

function paintSelection(): void {
  for (const id of strip.ids) {
    const el = tabElement(id);
    if (!el) continue;
    el.setAttribute('aria-selected', id === strip.activeId ? 'true' : 'false');
  }
  reportTabs();
}

function showActive(): void {
  for (const [id, tab] of tabs) tab.setActive(id === strip.activeId);
  syncWindowTitle();
}

/**
 * Archivos soltados en cualquier parte de la ventana: van a la pestaña visible.
 * Sin esto Chromium abriría el archivo en lugar de la app (el proceso principal
 * también frena esa navegación). Arrastrar texto o pestañas sigue como siempre.
 */
function wireFileDrop(): void {
  const carriesFiles = (ev: DragEvent) => ev.dataTransfer?.types.includes('Files') === true;
  window.addEventListener('dragover', (ev) => {
    if (!carriesFiles(ev)) return;
    ev.preventDefault();
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = activeTab() ? 'copy' : 'none';
  });
  window.addEventListener('drop', (ev) => {
    if (!carriesFiles(ev)) return;
    ev.preventDefault();
    const files = Array.from(ev.dataTransfer?.files ?? []);
    if (files.length > 0) activeTab()?.dropFiles(files);
  });
}

function activeTab(): ConsoleTab | undefined {
  if (!strip.activeId) return undefined;
  return tabs.get(strip.activeId);
}

function renderTabs(): void {
  commitRenameIfOpen();
  closeTabMenu();
  tablist.replaceChildren();
  for (const id of strip.ids) {
    const tab = tabs.get(id);
    if (!tab) continue;
    tablist.append(tabButton(tab, id === strip.activeId));
  }
  syncWindowTitle();
  reportTabs();
}

function tabButton(tab: ConsoleTab, selected: boolean): HTMLElement {
  const el = document.createElement('div');
  el.className = 'tab';
  el.dataset.tab = tab.id;
  el.draggable = true;
  el.setAttribute('role', 'tab');
  el.tabIndex = -1;
  el.setAttribute('aria-selected', selected ? 'true' : 'false');
  el.setAttribute('aria-controls', tab.panelId);
  const title = document.createElement('span');
  title.className = 'tab-title';
  title.textContent = tab.title();
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'tab-close';
  close.textContent = '×';
  close.setAttribute('aria-label', t('tabs.close'));
  close.title = t('tabs.close');
  el.append(title, close);
  const source = tab.titleSource();
  if (source) el.title = source;
  wireTab(el, tab.id);
  return el;
}

function wireTab(el: HTMLElement, id: string): void {
  el.addEventListener('click', (ev) => {
    const target = ev.target;
    if (!(target instanceof Element)) return;
    if (target.closest('.tab-close')) {
      ev.preventDefault();
      closeOne(id);
      return;
    }
    if (target.closest('.tab-rename')) return;
    activate(id);
  });
  // Clic con la rueda: cierra la pestaña, como en Chrome. Sin activarla antes.
  // El `mousedown` evita el autodesplazamiento de Windows. Dentro del campo de
  // renombrar se deja: ahí el botón del medio es del campo.
  el.addEventListener('mousedown', (ev) => {
    if (ev.button !== 1) return;
    if (ev.target instanceof Element && ev.target.closest('.tab-rename')) return;
    ev.preventDefault();
  });
  el.addEventListener('auxclick', (ev) => {
    if (ev.button !== 1) return;
    if (ev.target instanceof Element && ev.target.closest('.tab-rename')) return;
    ev.preventDefault();
    ev.stopPropagation();
    closeOne(id);
  });
  el.addEventListener('dblclick', (ev) => {
    const target = ev.target;
    if (!(target instanceof Element) || target.closest('.tab-close')) return;
    ev.preventDefault();
    beginRename(id);
  });
  el.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    openTabMenu(id, ev.clientX, ev.clientY);
  });
  el.addEventListener('dragstart', (ev) => {
    const target = ev.target;
    if (target instanceof Element && target.closest('.tab-close, .tab-rename')) {
      ev.preventDefault();
      return;
    }
    draggingId = id;
    ev.dataTransfer?.setData('text/plain', id);
    if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'move';
    el.classList.add('dragging');
  });
  el.addEventListener('dragend', () => {
    draggingId = null;
    clearDropMarks();
  });
  el.addEventListener('dragover', (ev) => {
    if (!draggingId || draggingId === id) return;
    ev.preventDefault();
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
    const before = dropBefore(el, ev.clientX);
    el.classList.toggle('drop-before', before);
    el.classList.toggle('drop-after', !before);
  });
  el.addEventListener('dragleave', () => {
    el.classList.remove('drop-before', 'drop-after');
  });
  el.addEventListener('drop', (ev) => {
    ev.preventDefault();
    const fromId = draggingId;
    el.classList.remove('drop-before', 'drop-after');
    if (!fromId || fromId === id) return;
    const from = strip.ids.indexOf(fromId);
    const target = strip.ids.indexOf(id);
    if (from < 0 || target < 0) return;
    reorder(fromId, dropIndex(from, target, dropBefore(el, ev.clientX)));
  });
}

function dropBefore(el: HTMLElement, clientX: number): boolean {
  const rect = el.getBoundingClientRect();
  return clientX < rect.left + rect.width / 2;
}

function reorder(id: string, index: number): void {
  const next = moveTab(strip, id, index);
  if (next === strip) return;
  strip = next;
  renderTabs();
}

function clearDropMarks(): void {
  for (const el of Array.from(tablist.querySelectorAll('.tab'))) {
    el.classList.remove('drop-before', 'drop-after', 'dragging');
  }
}

function refreshTitle(id: string): void {
  if (renamingId === id) {
    if (id === strip.activeId) syncWindowTitle();
    return;
  }
  const el = tabElement(id);
  const tab = tabs.get(id);
  if (!el || !tab) {
    if (id === strip.activeId) syncWindowTitle();
    return;
  }
  const title = el.querySelector('.tab-title');
  if (title) title.textContent = tab.title();
  const source = tab.titleSource();
  if (source) el.title = source;
  else el.removeAttribute('title');
  if (id === strip.activeId) syncWindowTitle();
}

function tabElement(id: string): HTMLElement | null {
  const el = tablist.querySelector(`[data-tab="${CSS.escape(id)}"]`);
  return el instanceof HTMLElement ? el : null;
}

function syncWindowTitle(): void {
  const name = activeTab()?.title() ?? '';
  document.title = name ? t('app.windowTitle', { title: name }) : t('app.name');
}

function beginRename(id: string): void {
  commitRenameIfOpen();
  const tab = tabs.get(id);
  const el = tabElement(id);
  if (!tab || !el) return;
  const title = el.querySelector('.tab-title');
  if (!(title instanceof HTMLElement)) return;
  renamingId = id;
  el.draggable = false;
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'tab-rename';
  input.value = tab.titleSource();
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.setAttribute('aria-label', t('tabs.rename'));
  let done = false;
  const finish = (commit: boolean) => {
    if (done) return;
    done = true;
    if (renamingId === id) renamingId = null;
    el.draggable = true;
    if (commit) tab.setCustomName(input.value);
    if (input.isConnected) input.replaceWith(title);
    title.textContent = tab.title();
    const source = tab.titleSource();
    if (source) el.title = source;
    if (strip.activeId === id) syncWindowTitle();
  };
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      ev.stopPropagation();
      finish(true);
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      finish(false);
    }
  });
  input.addEventListener('blur', () => {
    finish(true);
  });
  title.replaceWith(input);
  input.focus();
  input.select();
}

function commitRenameIfOpen(): void {
  const input = tablist.querySelector('.tab-rename');
  if (input instanceof HTMLElement) input.blur();
}

function openTabMenu(id: string, x: number, y: number): void {
  menuFor = id;
  tabMenu.hidden = false;
  tabMenu.style.left = `${x}px`;
  tabMenu.style.top = `${y}px`;
  const rect = tabMenu.getBoundingClientRect();
  const left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8));
  const top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8));
  tabMenu.style.left = `${left}px`;
  tabMenu.style.top = `${top}px`;
}

function closeTabMenu(): void {
  menuFor = null;
  tabMenu.hidden = true;
}

function adoptShell(shell: ShellSpec): void {
  const index = shellList.findIndex((item) => item.id === shell.id);
  if (index >= 0) shellList[index] = shell;
  else shellList.push(shell);
  for (const tab of tabs.values()) tab.fillShells(shellList);
  fillDefaultShell();
  paintHome();
}

/**
 * Opciones de «Consola por defecto»: «La última que usé» y las mismas shells
 * que el selector de la pestaña, con la misma etiqueta. Si la guardada ya no
 * está en la lista, se muestra igual, marcada, para no cambiarla sin querer.
 */
function fillDefaultShell(): void {
  const lang = currentLanguage();
  const options: HTMLOptionElement[] = [];
  const last = document.createElement('option');
  last.value = LAST_SHELL;
  last.textContent = t('settings.defaultShell.last');
  options.push(last);
  for (const shell of shellList) {
    const option = document.createElement('option');
    option.value = shell.id;
    option.textContent = shellDisplayLabel(shell, lang);
    option.title = shell.file;
    options.push(option);
  }
  const saved = settings.defaultShell;
  let value = LAST_SHELL;
  if (saved) {
    const listed = shellList.find((shell) => shell.id === saved.id)
      ?? (saved.file ? shellList.find((shell) => shell.file === saved.file) : undefined);
    if (listed) {
      value = listed.id;
    } else {
      const missing = document.createElement('option');
      missing.value = saved.id;
      const name = shellDisplayLabel({ id: saved.id, label: saved.file || saved.id, file: saved.file }, lang);
      missing.textContent = t('settings.defaultShell.missing', { name });
      missing.title = saved.file;
      options.push(missing);
      value = saved.id;
    }
  }
  defaultShellSelect.replaceChildren(...options);
  defaultShellSelect.value = value;
}

function notify(key: MessageKey): void {
  const tab = activeTab();
  if (tab) tab.showMessage(key);
  else if (!home.hidden) showHomeNotice(key);
  else queuedNotice = key;
}

function flushNotice(): void {
  if (!queuedNotice) return;
  const tab = activeTab();
  if (tab) tab.showMessage(queuedNotice);
  else if (!home.hidden) showHomeNotice(queuedNotice);
  else return;
  queuedNotice = null;
}

function showHomeNotice(key: MessageKey): void {
  if (!homeNoticeKeys.includes(key)) homeNoticeKeys = [...homeNoticeKeys, key];
  paintHome();
}

async function loadSettings(): Promise<void> {
  if (!villotty) return;
  try {
    applySettings(await villotty.getSettings());
  } catch {
    applySettings(defaultSettings());
    notify('app.settingsUnreadable');
  } finally {
    settingsReady = true;
    settingsButton.disabled = false;
  }
}

function applySettings(next: Settings): void {
  const turnedOn = next.forwardNavigation && !settings.forwardNavigation;
  settings = next;
  languageSelect.value = next.language;
  homeLanguageSelect.value = next.language;
  startupSelect.value = next.startup;
  shellIntegrationSelect.value = next.shellIntegration ? 'on' : 'off';
  useLanguage(next.language);
  document.documentElement.lang = currentLanguage();
  paintChrome();
  paintBoxMode();
  fillDefaultShell();
  for (const tab of tabs.values()) {
    tab.applyForward(turnedOn);
    tab.applyLanguage();
  }
  paintShortcutField();
  paintShortcutStatus();
  paintHome();
  syncWindowTitle();
}

/** «Idioma», desde Configuración o desde la pantalla de inicio. */
function chooseLanguage(value: string): void {
  if (value !== 'auto' && value !== 'es' && value !== 'en') return;
  if (value === settings.language) return;
  persist({ ...settings, language: value });
}

function persist(next: Settings): void {
  if (!settingsReady || !villotty) return;
  const previous = settings;
  applySettings(next);
  saveQueue = saveQueue.then(async () => {
    if (!villotty) return;
    try {
      const saved = await villotty.setSettings(next);
      if (sameSettings(settings, next)) applySettings(saved);
    } catch {
      if (sameSettings(settings, next)) {
        applySettings(previous);
        notify('app.settingsUnsaved');
      }
    }
  }).catch(() => {
    // La cola sigue aunque esta escritura haya fallado.
  });
}

function paintChrome(): void {
  const modifier = (villotty?.platform ?? 'win32') === 'darwin' ? 'Cmd' : 'Ctrl';
  document.documentElement.lang = currentLanguage();
  tablist.setAttribute('aria-label', t('tabs.label'));
  tabNew.setAttribute('aria-label', t('tabs.new'));
  tabNew.title = `${t('tabs.new')} (${modifier}+Shift+T)`;
  tabRename.textContent = t('tabs.rename');
  settingsButton.textContent = t('settings.title');
  settingsTitle.textContent = t('settings.title');
  languageLabel.textContent = t('settings.language');
  defaultShellLabel.textContent = t('settings.defaultShell');
  defaultShellHelp.textContent = t('settings.defaultShellHelp');
  paintLanguageOptions(languageSelect);
  startupLabel.textContent = t('settings.startup');
  optionText(startupSelect, 'tabs', 'settings.startup.tabs');
  optionText(startupSelect, 'console', 'settings.startup.console');
  optionText(startupSelect, 'home', 'settings.startup.home');
  home.setAttribute('aria-label', t('home.label'));
  homeTitle.textContent = t('app.name');
  homeTagline.textContent = t('home.tagline');
  homeLanguageLabel.textContent = t('settings.language');
  paintLanguageOptions(homeLanguageSelect);
  homeOpenTitle.textContent = t('home.open');
  homeQuestion.textContent = t('home.question');
  homeConsoleTitle.textContent = t('boxMode.console');
  homeEditorTitle.textContent = t('boxMode.editor');
  homeHelpBox.textContent = t('home.help.box');
  boxModeLabel.textContent = t('settings.boxMode');
  optionText(boxModeSelect, 'console', 'boxMode.console');
  optionText(boxModeSelect, 'editor', 'boxMode.editor');
  shellIntegrationLabel.textContent = t('settings.shellIntegration');
  optionText(shellIntegrationSelect, 'on', 'settings.shellIntegration.on');
  optionText(shellIntegrationSelect, 'off', 'settings.shellIntegration.off');
  shellIntegrationHelp.textContent = t('settings.shellIntegrationHelp');
  shortcutName.textContent = t('settings.shortcut');
  shortcutChange.textContent = t('settings.change');
  shortcutReset.textContent = t('settings.reset');
  rereadShortcutName.textContent = t('settings.rereadShortcut');
  rereadShortcutChange.textContent = t('settings.change');
  rereadShortcutReset.textContent = t('settings.reset');
  rereadShortcutHelp.textContent = t('settings.rereadHelp');
  settingsClose.textContent = t('settings.close');
  supportTitle.textContent = t('support.title');
  supportHelp.textContent = t('support.help');
  for (const button of supportButtons) {
    const link = button.dataset.support;
    if (link && isSupportLink(link)) button.textContent = t(`support.${link}`);
  }
  for (const button of Array.from(tablist.querySelectorAll('.tab-close'))) {
    button.setAttribute('aria-label', t('tabs.close'));
    if (button instanceof HTMLElement) button.title = t('tabs.close');
  }
  const renameInput = tablist.querySelector('.tab-rename');
  if (renameInput instanceof HTMLElement) renameInput.setAttribute('aria-label', t('tabs.rename'));
  paintUpdate();
}

function optionText(select: HTMLSelectElement, value: string, key: MessageKey): void {
  const option = select.querySelector(`option[value="${value}"]`);
  if (option) option.textContent = t(key);
}

/** Las opciones de idioma: las mismas en el inicio y en Configuración. */
function paintLanguageOptions(select: HTMLSelectElement): void {
  // «Automático» dice a qué idioma da, para que se entienda aunque no sea el suyo.
  const automatic = automaticLanguage() === 'es' ? 'settings.language.es' : 'settings.language.en';
  const autoOption = select.querySelector('option[value="auto"]');
  if (autoOption) autoOption.textContent = t('settings.language.auto', { language: t(automatic) });
  optionText(select, 'es', 'settings.language.es');
  optionText(select, 'en', 'settings.language.en');
}

function paintShortcutField(): void {
  const platform = villotty?.platform ?? 'win32';
  const paint = (kind: ShortcutSetting, el: HTMLElement) => {
    el.textContent = recording === kind ? t('settings.recording') : formatShortcut(settings[kind], platform, currentLanguage());
  };
  paint('directShortcut', shortcutLabel);
  paint('rereadShortcut', rereadShortcutLabel);
}

/** «Cambiar» graba ese atajo (otro clic cancela) y «Restablecer» vuelve al de fábrica. */
function wireShortcutRow(kind: ShortcutSetting, change: HTMLButtonElement, reset: HTMLButtonElement): void {
  change.addEventListener('click', () => {
    if (recording === kind) {
      cancelRecording();
      return;
    }
    recording = kind;
    clearShortcutStatus();
    paintShortcutField();
  });
  reset.addEventListener('click', () => {
    recording = null;
    clearShortcutStatus();
    const fresh = { ...defaultSettings()[kind] };
    const other = kind === 'directShortcut' ? settings.rereadShortcut : settings.directShortcut;
    if (sameShortcut(fresh, other)) {
      shortcutStatusKey = 'shortcut.error.taken';
      paintShortcutStatus();
      paintShortcutField();
      return;
    }
    persist({ ...settings, [kind]: fresh });
  });
}

function paintShortcutStatus(): void {
  shortcutStatus.textContent = shortcutStatusKey ? t(shortcutStatusKey) : '';
  shortcutStatus.classList.toggle('error', shortcutStatusKey !== null);
}

function clearShortcutStatus(): void {
  shortcutStatusKey = null;
  paintShortcutStatus();
}

function cancelRecording(): void {
  if (!recording) return;
  recording = null;
  paintShortcutField();
}

function onRecordKey(ev: KeyboardEvent, kind: ShortcutSetting): void {
  if (ev.isComposing || isModifierCode(ev.code)) return;
  ev.preventDefault();
  ev.stopPropagation();
  if (ev.repeat) return;
  if (ev.code === 'Escape' && !ev.ctrlKey && !ev.altKey && !ev.shiftKey && !ev.metaKey) {
    cancelRecording();
    return;
  }
  const candidate: Shortcut = {
    ctrl: ev.ctrlKey,
    alt: ev.altKey,
    shift: ev.shiftKey,
    meta: ev.metaKey,
    code: ev.code,
  };
  const other = kind === 'directShortcut' ? settings.rereadShortcut : settings.directShortcut;
  const reason = shortcutError(candidate, villotty?.platform ?? 'win32')
    ?? (sameShortcut(candidate, other) ? 'shortcut.error.taken' : null);
  recording = null;
  if (reason) {
    paintShortcutField();
    shortcutStatusKey = reason;
    paintShortcutStatus();
    return;
  }
  clearShortcutStatus();
  persist({ ...settings, [kind]: candidate });
}

async function loadHistory(): Promise<void> {
  if (!villotty) return;
  try {
    const loaded = await villotty.getHistory();
    shellHistory = normalizeHistory(loaded.byShell);
  } catch {
    shellHistory = { byShell: {} };
    notify('app.historyUnreadable');
  }
}

function rememberLastShell(shell: ShellSpec): void {
  const last = { id: shell.id, file: shell.file };
  if (settings.lastShell?.id === last.id && settings.lastShell.file === last.file) return;
  persist({ ...settings, lastShell: last });
}

function commitHistory(shellId: string, line: string, onError: () => void): void {
  if (!villotty) return;
  const next = rememberCommand(shellHistory, shellId, line);
  if (next === shellHistory) return;
  shellHistory = next;
  historyQueue = historyQueue.then(async () => {
    if (!villotty) return;
    try {
      const saved = await villotty.addHistory(shellId, line);
      const local = shellHistory.byShell[shellId] ?? [];
      if (saved.length >= local.length) {
        shellHistory = { byShell: { ...shellHistory.byShell, [shellId]: saved } };
      }
    } catch {
      onError();
    }
  }).catch(() => {
    // La cola sigue aunque esta escritura haya fallado.
  });
}

function required<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLElement)) throw new Error(`Falta #${id}`);
  return element as T;
}
