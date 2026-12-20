import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  screen,
  shell,
  type MenuItemConstructorOptions,
  type MessageBoxOptions,
  type WebContents,
} from 'electron';
import { isStalePastedImage, pastedImageName } from '../core/attach.ts';
import {
  boxMenu,
  editMenu,
  readBoxContext,
  readViewContext,
  viewMenu,
  type MenuCommand,
  type MenuEntry,
} from '../core/context-menu.ts';
import { rememberCommand } from '../core/history.ts';
import { folderArgument } from '../core/launch.ts';
import { resolveLanguage, translate, type MessageKey } from '../core/i18n/index.ts';
import { normalizeSavedTabs, type SavedTabs } from '../core/saved-tabs.ts';
import { normalizeSettings, sameWindow, windowFits, type WindowPlacement } from '../core/settings.ts';
import { customShellsToRestore, type ShellSpec } from '../core/shells.ts';
import { supportUrl } from '../core/support.ts';
import { isUpdateCommand } from '../core/updates.ts';
import { channels } from '../shared/channels.ts';
import { installCommand } from './command-line.ts';
import { loadHistory, storeHistory } from './history-store.ts';
import { PtySession } from './session.ts';
import { loadSettings, storeSettings } from './settings-store.ts';
import { loadTabs, storeTabs } from './tabs-store.ts';
import { customShell, detectShells, shellFileExists } from './shells.ts';
import { runUpdateCommand, startUpdateChecks, updateState } from './updates.ts';

const here = path.dirname(fileURLToPath(import.meta.url));

function preloadPath(): string {
  // CommonJS: el sandbox de Electron no evalúa `import` en el preload.
  const cjs = path.join(here, '../preload/index.js');
  if (fs.existsSync(cjs)) return cjs;
  return path.join(here, '../preload/index.mjs');
}

/**
 * Ícono de la ventana. Empaquetada, Windows toma el del .exe; en desarrollo
 * Electron pondría el suyo (el átomo), así que se usa build/icon.png.
 */
function windowIcon(): string | undefined {
  if (app.isPackaged) return undefined;
  const file = path.join(app.getAppPath(), 'build', 'icon.png');
  return fs.existsSync(file) ? file : undefined;
}

const catalog = new Map<string, ShellSpec>();
/**
 * Carpeta con la que se abrió cada ventana («Abrir con Villotty»), por id de
 * webContents. El renderer la pide al arrancar y abre ahí una pestaña.
 */
const windowFolders = new Map<number, string>();
/** Consolas de una ventana, por id de pestaña. */
const sessions = new Map<number, Map<string, PtySession>>();
/**
 * Las pestañas de cada ventana, como las informó su renderer. Al cerrarse una
 * ventana, las suyas quedan en tabs.json: vale la última que se cerró.
 */
const windowTabs = new Map<number, SavedTabs>();
/** Mientras tanto, el último cambio se escribe un rato después (por si la app no cierra bien). */
let tabsWriteTimer: ReturnType<typeof setTimeout> | null = null;
let pendingTabs: SavedTabs | null = null;

function writeTabsSoon(tabs: SavedTabs): void {
  pendingTabs = tabs;
  if (tabsWriteTimer) clearTimeout(tabsWriteTimer);
  tabsWriteTimer = setTimeout(() => {
    tabsWriteTimer = null;
    const pending = pendingTabs;
    pendingTabs = null;
    if (pending) storeTabs(pending);
  }, 500);
}

/** Al cerrar una ventana: sus pestañas, ya, y sin un cambio de otra pendiente que las pise. */
function writeTabsOf(contentsId: number): void {
  const tabs = windowTabs.get(contentsId);
  if (!tabs) return;
  if (tabsWriteTimer) clearTimeout(tabsWriteTimer);
  tabsWriteTimer = null;
  pendingTabs = null;
  storeTabs(tabs);
}

function remember(shells: readonly ShellSpec[]): void {
  for (const shell of shells) catalog.set(shell.id, shell);
}

function tabIdOf(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) return null;
  return value;
}

function sessionFor(contents: WebContents, tabId: string): PtySession {
  let group = sessions.get(contents.id);
  if (!group) {
    group = new Map();
    sessions.set(contents.id, group);
  }
  const existing = group.get(tabId);
  if (existing) return existing;
  const session = new PtySession({
    data: (epoch, data) => {
      if (!contents.isDestroyed()) contents.send(channels.data, tabId, epoch, data);
    },
    exit: (epoch, exitCode) => {
      if (!contents.isDestroyed()) contents.send(channels.exit, tabId, epoch, exitCode);
    },
  });
  group.set(tabId, session);
  return session;
}

function stopTab(contentsId: number, tabId: string): void {
  const group = sessions.get(contentsId);
  if (!group) return;
  const session = group.get(tabId);
  if (!session) return;
  session.stop();
  group.delete(tabId);
  if (group.size === 0) sessions.delete(contentsId);
}

function stopContents(contentsId: number): void {
  const group = sessions.get(contentsId);
  if (!group) return;
  for (const session of group.values()) session.stop();
  sessions.delete(contentsId);
}

function stopAll(): void {
  for (const group of sessions.values()) {
    for (const session of group.values()) session.stop();
  }
  sessions.clear();
}

/** Textos del proceso principal, con el idioma guardado en la configuración. */
function ui(key: MessageKey, params?: Readonly<Record<string, string | number>>): string {
  return translate(currentLanguage(), key, params);
}

function currentLanguage(): 'es' | 'en' {
  return resolveLanguage(loadSettings().language, app.getLocale());
}

function windowArguments(): string[] {
  const args = [`--villotty-locale=${app.getLocale()}`, `--villotty-language=${currentLanguage()}`];
  if (process.env.VILLOTTY_DEBUG === '1') args.push('--villotty-debug');
  return args;
}

/**
 * La carpeta pedida en la línea de comandos («Abrir con Villotty» o
 * `villotty <carpeta>`), ya comprobada. Sin el ejecutable ni, en desarrollo,
 * la carpeta de la app (`electron .`).
 */
function startupFolder(argv: readonly string[], cwd: string): string | null {
  const appPath = path.resolve(app.getAppPath());
  const args = argv.slice(1).filter((arg) => arg.startsWith('-') || path.resolve(cwd, arg) !== appPath);
  const raw = folderArgument(args, process.platform);
  if (!raw) return null;
  try {
    const folder = raw.startsWith('file:') ? fileURLToPath(raw) : path.resolve(cwd, raw);
    return fs.statSync(folder).isDirectory() ? folder : null;
  } catch {
    return null;
  }
}

/** Una ruta absoluta. Si existe lo mira la consola al arrancar (si no, la carpeta personal). */
function folderOf(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 4096) return null;
  return path.isAbsolute(value) ? value : null;
}

function sizeOf(cols: unknown, rows: unknown): { cols: number; rows: number } {
  const width = typeof cols === 'number' && Number.isFinite(cols) ? Math.floor(cols) : 80;
  const height = typeof rows === 'number' && Number.isFinite(rows) ? Math.floor(rows) : 24;
  return { cols: Math.max(2, width), rows: Math.max(1, height) };
}

function createWindow(folder: string | null = null): void {
  const saved = loadSettings().window;
  const displays = screen.getAllDisplays().map((display) => display.bounds);
  const placement = saved && windowFits(saved, displays) ? saved : null;
  const win = new BrowserWindow({
    width: placement?.width ?? 1100,
    height: placement?.height ?? 720,
    ...(placement ? { x: placement.x, y: placement.y } : {}),
    minWidth: 640,
    minHeight: 420,
    backgroundColor: '#121418',
    title: ui('app.name'),
    icon: windowIcon(),
    show: false,
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      additionalArguments: windowArguments(),
    },
  });

  let trackWindow = false;
  let windowSaveTimer: ReturnType<typeof setTimeout> | null = null;
  const saveSoon = () => {
    if (!trackWindow || win.isDestroyed()) return;
    if (windowSaveTimer) clearTimeout(windowSaveTimer);
    windowSaveTimer = setTimeout(() => {
      windowSaveTimer = null;
      writeWindowPlacement(win);
    }, 400);
  };
  win.on('move', saveSoon);
  win.on('resize', saveSoon);
  win.on('maximize', () => {
    if (trackWindow) writeWindowPlacement(win);
  });
  win.on('unmaximize', () => {
    if (trackWindow) writeWindowPlacement(win);
  });
  const contentsId = win.webContents.id;
  win.on('close', () => {
    if (windowSaveTimer) clearTimeout(windowSaveTimer);
    writeWindowPlacement(win);
    writeTabsOf(contentsId);
  });

  win.once('ready-to-show', () => {
    trackWindow = true;
    if (placement?.maximized) win.maximize();
    win.show();
  });

  // Clic derecho en un campo de texto o sobre texto elegido de la interfaz. La
  // vista de la consola y la tira de pestañas tienen su propio menú (cancelan
  // el evento en el renderer y este no llega).
  win.webContents.on('context-menu', async (_event, params) => {
    const flags = params.editFlags;
    const hasText = await clipboardHasText();
    const entries = editMenu({
      editable: params.isEditable,
      canUndo: flags.canUndo,
      canRedo: flags.canRedo,
      canCut: flags.canCut,
      canCopy: flags.canCopy,
      canPaste: flags.canPaste,
      canSelectAll: flags.canSelectAll,
      hasSelection: params.selectionText.trim() !== '',
    }, hasText, process.platform);
    popupMenu(win, entries);
  });

  // La ventana nunca deja la app: soltar un archivo fuera del cuadro haría que
  // Chromium lo abra en su lugar y tape las consolas. Los enlaces tampoco
  // abren ventanas (los de «Apoyo» van por `openSupport`).
  win.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  if (folder) windowFolders.set(contentsId, folder);
  win.on('closed', () => {
    stopContents(contentsId);
    windowFolders.delete(contentsId);
    windowTabs.delete(contentsId);
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void win.loadFile(path.join(here, '../renderer/index.html'));
  }
}

ipcMain.handle(channels.listShells, async () => {
  const shells = await detectShells();
  const custom = [...catalog.values()].filter((shell) => shell.id.startsWith('custom:'));
  // La consola por defecto y la última usada: si son personalizadas, vuelven a la lista.
  const saved = loadSettings();
  const restored = customShellsToRestore(
    [saved.defaultShell, saved.lastShell, ...loadTabs().tabs.map((tab) => tab.shell)],
    [...shells, ...custom],
    shellFileExists,
  );
  const extras = [...custom, ...restored];
  catalog.clear();
  remember(shells);
  remember(extras);
  const listed = [...shells];
  for (const shell of extras) {
    if (!listed.some((item) => item.id === shell.id)) listed.push(shell);
  }
  console.log(
    'shells:',
    listed.map((shell) => shell.label).join(', '),
  );
  return listed;
});

ipcMain.handle(channels.pickShell, async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const options = { title: ui('main.dialog.executable'), properties: ['openFile' as const] };
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
  const file = result.filePaths[0];
  if (result.canceled || !file) return null;
  const shell = customShell(file);
  catalog.set(shell.id, shell);
  return shell;
});

ipcMain.handle(
  channels.start,
  (event, tabId: unknown, id: unknown, cols: unknown, rows: unknown, epoch: unknown, folder: unknown) => {
    const tab = tabIdOf(tabId);
    if (!tab) throw new Error(ui('main.error.badTab'));
    if (typeof id !== 'string' || !catalog.has(id)) {
      throw new Error(ui('main.error.shellMissing'));
    }
    if (typeof epoch !== 'number' || !Number.isInteger(epoch)) {
      throw new Error(ui('main.error.badSession'));
    }
    const shell = catalog.get(id);
    if (!shell) throw new Error(ui('main.error.shellMissing'));
    const size = sizeOf(cols, rows);
    console.log(`consola ${tab}: ${shell.label} (${shell.file}) ${size.cols}×${size.rows}`);
    // Cada pestaña dice dónde arranca. Sin carpeta, la personal.
    const cwd = folderOf(folder);
    sessionFor(event.sender, tab).start(shell, size.cols, size.rows, epoch, cwd, loadSettings().shellIntegration);
  },
);

ipcMain.on(channels.write, (event, tabId: unknown, data: unknown) => {
  const tab = tabIdOf(tabId);
  if (!tab || typeof data !== 'string') return;
  sessions.get(event.sender.id)?.get(tab)?.write(data);
});

ipcMain.on(channels.close, (event, tabId: unknown) => {
  const tab = tabIdOf(tabId);
  if (!tab) return;
  stopTab(event.sender.id, tab);
});

ipcMain.on(channels.copy, (_event, text: unknown) => {
  if (typeof text === 'string' && text) clipboard.writeText(text);
});

// La imagen la lee este proceso del portapapeles: el renderer no manda bytes
// ni elige la ruta.
ipcMain.handle(channels.saveImage, async () => {
  // Chromium entrega cualquier imagen del sistema (captura, «Copiar imagen»)
  // como `image/png`.
  const items = await clipboard.read();
  const item = items.find((entry) => entry.types.includes('image/png'));
  if (!item) return null;
  const blob = await item.getType('image/png');
  const png = Buffer.from(await blob.arrayBuffer());
  if (png.length === 0) return null;
  await fs.promises.mkdir(pastedImagesFolder(), { recursive: true });
  // En Windows la carpeta temporal puede venir con nombres cortos
  // (`USUARI~1`): la ruta larga se lee mejor y no necesita comillas.
  const folder = await fs.promises.realpath(pastedImagesFolder());
  const now = new Date();
  for (let attempt = 0; attempt < 100; attempt++) {
    const file = path.join(folder, pastedImageName(now, attempt));
    try {
      await fs.promises.writeFile(file, png, { flag: 'wx' });
      return file;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  throw new Error(ui('main.error.imageSave'));
});

ipcMain.on(channels.viewMenu, async (event, raw: unknown) => {
  const context = readViewContext(raw);
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!context || !win) return;
  const contents = event.sender;
  const hasText = await clipboardHasText();
  popupMenu(win, viewMenu(context, hasText), (command) => {
    if (!contents.isDestroyed()) contents.send(channels.menuCommand, command);
  });
});

ipcMain.on(channels.boxMenu, async (event, raw: unknown) => {
  const context = readBoxContext(raw);
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!context || !win) return;
  const contents = event.sender;
  const hasText = await clipboardHasText();
  popupMenu(win, boxMenu(context, hasText, process.platform), (command) => {
    if (!contents.isDestroyed()) contents.send(channels.menuCommand, command);
  });
});

ipcMain.on(channels.resize, (event, tabId: unknown, cols: unknown, rows: unknown) => {
  const tab = tabIdOf(tabId);
  if (!tab || typeof cols !== 'number' || typeof rows !== 'number') return;
  sessions.get(event.sender.id)?.get(tab)?.resize(cols, rows);
});

ipcMain.handle(channels.settingsGet, () => loadSettings());

ipcMain.handle(channels.settingsSet, (_event, raw: unknown) => {
  const incoming = normalizeSettings(raw, process.platform);
  // La ventana la escribe este proceso al mover o cerrar. El renderer no la pisa.
  const settings = { ...incoming, window: loadSettings().window };
  const language = currentLanguage();
  storeSettings(settings);
  // El menú de Mac tiene un texto propio: sigue al idioma.
  if (currentLanguage() !== language) installMenu();
  return settings;
});

ipcMain.handle(channels.historyGet, () => loadHistory());

ipcMain.handle(channels.historyAdd, (_event, shellId: unknown, line: unknown) => {
  if (typeof shellId !== 'string' || typeof line !== 'string') return [];
  const loaded = loadHistory();
  if (shellId.length > 2048 || line.length > 100_000) return loaded.byShell[shellId] ?? [];
  const history = rememberCommand(loaded, shellId, line);
  if (history !== loaded) storeHistory(history);
  return history.byShell[shellId] ?? [];
});

// Al arrancar, el renderer pregunta con qué carpeta se abrió la ventana y qué
// pestañas reabrir. Con «Abrir con Villotty» vienen las dos cosas: las de la
// última vez y, además, una consola en esa carpeta.
ipcMain.handle(channels.tabsStart, (event) => {
  const folder = windowFolders.get(event.sender.id) ?? null;
  const saved = loadTabs();
  return { folder, restore: saved.tabs.length > 0 ? saved : null };
});

ipcMain.on(channels.tabsSave, (event, raw: unknown) => {
  const tabs = normalizeSavedTabs(raw);
  windowTabs.set(event.sender.id, tabs);
  writeTabsSoon(tabs);
});

// Sólo las URLs de la lista: el renderer manda un id, nunca una URL.
ipcMain.on(channels.openSupport, (_event, link: unknown) => {
  const url = supportUrl(link);
  if (url) void shell.openExternal(url);
});

ipcMain.handle(channels.updateState, () => updateState());

// Lo que se elige en el aviso de actualización. «Más tarde» no llega: lo
// resuelve la ventana.
ipcMain.on(channels.updateCommand, (_event, command: unknown) => {
  if (isUpdateCommand(command)) runUpdateCommand(command);
});

/** Texto o una imagen: Pegar tiene algo para pegar. */
async function clipboardHasText(): Promise<boolean> {
  try {
    if ((await clipboard.readText()) !== '') return true;
    return await clipboard.has('image/png');
  } catch {
    // Sin poder leerlo, Pegar queda habilitado: si no hay nada, no pega nada.
    return true;
  }
}

function pastedImagesFolder(): string {
  return path.join(app.getPath('temp'), 'villotty');
}

/** Borra las imágenes pegadas de hace más de una semana. Si falla, no importa. */
async function cleanPastedImages(): Promise<void> {
  const folder = pastedImagesFolder();
  let names: string[];
  try {
    names = await fs.promises.readdir(folder);
  } catch {
    return;
  }
  const now = Date.now();
  for (const name of names) {
    const file = path.join(folder, name);
    try {
      const stat = await fs.promises.stat(file);
      if (stat.isFile() && isStalePastedImage(name, stat.mtimeMs, now)) await fs.promises.unlink(file);
    } catch {
      // Otro proceso lo está usando o ya no está: queda para la próxima.
    }
  }
}

/** Muestra el menú en el mouse. Los roles los resuelve Chromium sobre el elemento con foco. */
function popupMenu(win: BrowserWindow, entries: readonly MenuEntry[], onCommand?: (command: MenuCommand) => void): void {
  if (entries.length === 0 || win.isDestroyed()) return;
  const language = currentLanguage();
  const template = entries.map((entry): MenuItemConstructorOptions => {
    if (entry.type === 'separator') return { type: 'separator' };
    const item: MenuItemConstructorOptions = {
      label: translate(language, entry.label),
      enabled: entry.enabled,
      registerAccelerator: false,
    };
    if (entry.accelerator) item.accelerator = entry.accelerator;
    if (entry.role) {
      item.role = entry.role;
    } else if (entry.command) {
      const command = entry.command;
      item.click = () => onCommand?.(command);
    }
    return item;
  });
  Menu.buildFromTemplate(template).popup({ window: win });
}

function writeWindowPlacement(win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  const bounds = win.isMaximized() ? win.getNormalBounds() : win.getBounds();
  const placement: WindowPlacement = {
    x: Math.round(bounds.x),
    y: Math.round(bounds.y),
    width: Math.round(bounds.width),
    height: Math.round(bounds.height),
    maximized: win.isMaximized(),
  };
  const displays = screen.getAllDisplays().map((display) => display.bounds);
  if (!windowFits(placement, displays)) return;
  const current = loadSettings();
  if (sameWindow(current.window, placement)) return;
  storeSettings({ ...current, window: placement });
}

// El acceso directo del instalador usa el appId de electron-builder: con el
// mismo id, la ventana se agrupa con ese ícono en la barra de tareas.
if (process.platform === 'win32') app.setAppUserModelId('com.villotty.app');

/**
 * Sin el menú por defecto de Electron: sus aceleradores se comen Ctrl+W (cierra
 * la ventana entera), Ctrl+R (recarga y mata las consolas), Ctrl+Shift+I, el
 * zoom, F11… Las pestañas y el resto de los atajos los maneja el renderer.
 * En Windows y Linux copiar y pegar en el cuadro no dependen del menú. En Mac
 * sí: sin el menú de edición Cmd+C/V no andan. Ahí va uno mínimo, sin el menú
 * de ventana (trae Cmd+W). El de la app suma «Instalar el comando villotty»
 * (src/main/command-line.ts); en desarrollo no hay script que enlazar.
 */
function installMenu(): void {
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null);
    return;
  }
  const appMenu: MenuItemConstructorOptions = app.isPackaged
    ? {
        label: app.name,
        submenu: [
          { role: 'about' },
          { type: 'separator' },
          { label: ui('main.command.menu'), click: () => void offerCommand() },
          { type: 'separator' },
          { role: 'services' },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          { role: 'quit' },
        ],
      }
    : { role: 'appMenu' };
  Menu.setApplicationMenu(Menu.buildFromTemplate([appMenu, { role: 'editMenu' }]));
}

/** Instala el comando `villotty` en Mac y avisa cómo quedó. Si el usuario cancela la contraseña, nada. */
async function offerCommand(): Promise<void> {
  let options: MessageBoxOptions;
  try {
    const result = await installCommand(ui('main.command.prompt'));
    if (result === 'cancelled') return;
    const message = ui(result === 'already' ? 'main.command.already' : 'main.command.installed');
    options = { type: 'info', message, detail: ui('main.command.usage') };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    options = { type: 'error', message: ui('main.command.failed'), detail };
  }
  const win = BrowserWindow.getFocusedWindow();
  if (win) await dialog.showMessageBox(win, options);
  else await dialog.showMessageBox(options);
}

/**
 * Una sola instancia por carpeta de datos. Si la app ya está abierta, abrirla
 * otra vez («Abrir con Villotty», el acceso directo, `villotty <carpeta>`) no
 * crea otra ventana: la ventana que está suma una pestaña, en esa carpeta o
 * en la personal, y pasa al frente. Así hay una sola lista de pestañas para
 * reabrir.
 */
const firstInstance = app.requestSingleInstanceLock();
if (!firstInstance) app.quit();

app.on('second-instance', (_event, argv, workingDirectory) => {
  if (!app.isReady()) return;
  const folder = startupFolder(argv, workingDirectory);
  const win = BrowserWindow.getAllWindows().find((item) => !item.isDestroyed());
  if (!win) {
    createWindow(folder);
    return;
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  win.webContents.send(channels.openTab, folder);
});

app.whenReady().then(() => {
  if (!firstInstance) return;
  installMenu();
  createWindow(startupFolder(process.argv, process.cwd()));
  void cleanPastedImages();
  startUpdateChecks();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  stopAll();
  if (process.platform !== 'darwin') app.quit();
});
