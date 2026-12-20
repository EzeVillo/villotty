import type { BoxContext, MenuCommand, ViewContext } from '../core/context-menu.ts';
import type { ShellHistory } from '../core/history.ts';
import type { SavedTabs } from '../core/saved-tabs.ts';
import type { Settings } from '../core/settings.ts';
import type { ShellSpec } from '../core/shells.ts';
import type { SupportLink } from '../core/support.ts';
import type { UpdateCommand, UpdateState } from '../core/updates.ts';

/** Lo que la ventana necesita al arrancar para sus pestañas. */
export interface TabsAtStart {
  /** Carpeta con la que se abrió la ventana («Abrir con Villotty»); `null` si ninguna. */
  readonly folder: string | null;
  /** Las pestañas de la última vez. `null` si no hay ninguna guardada. */
  readonly restore: SavedTabs | null;
}

/** Lo que el preload expone en `window.villotty`. Sin Node en el renderer. */
export interface VillottyApi {
  listShells(): Promise<ShellSpec[]>;
  /**
   * Abre una consola en esa pestaña. `epoch` identifica esta consola: la salida
   * de una anterior, en la misma pestaña, se ignora. `folder`: dónde arranca;
   * `null` es la carpeta de la ventana o, si no tiene, la personal.
   */
  startShell(tabId: string, id: string, cols: number, rows: number, epoch: number, folder: string | null): Promise<void>;
  /** Diálogo del sistema. `null` si se cancela. */
  pickCustomShell(): Promise<ShellSpec | null>;
  write(tabId: string, data: string): void;
  resize(tabId: string, cols: number, rows: number): void;
  /** Mata la consola de esa pestaña. */
  closeShell(tabId: string): void;
  copy(text: string): void;
  /** Ruta real de un archivo soltado o pegado. Vacía si no viene del disco (una captura). */
  pathForFile(file: File): string;
  /**
   * Guarda en un archivo temporal la imagen del portapapeles y devuelve su
   * ruta. `null` si el portapapeles no tiene una imagen.
   */
  savePastedImage(): Promise<string | null>;
  /**
   * Menú del clic derecho sobre la vista. Pegar lo hace Chromium sobre el
   * elemento con foco; lo demás llega por `onMenuCommand`.
   */
  showViewMenu(context: ViewContext): void;
  /** Menú del clic derecho sobre el cuadro. Deshacer y rehacer llegan por `onMenuCommand`. */
  showBoxMenu(context: BoxContext): void;
  onMenuCommand(listener: (command: MenuCommand) => void): () => void;
  getSettings(): Promise<Settings>;
  /** Guarda la configuración completa y devuelve lo que quedó escrito. */
  setSettings(settings: Settings): Promise<Settings>;
  getHistory(): Promise<ShellHistory>;
  /** Agrega una línea a la shell y devuelve la lista que quedó guardada. */
  addHistory(shellId: string, line: string): Promise<readonly string[]>;
  tabsAtStart(): Promise<TabsAtStart>;
  /** Las pestañas de esta ventana, cada vez que cambian. Quedan para reabrirlas. */
  saveTabs(tabs: SavedTabs): void;
  /**
   * Abrieron la app otra vez estando abierta: una pestaña nueva en esa carpeta
   * (`null`: sin carpeta, la de siempre).
   */
  onOpenTab(listener: (folder: string | null) => void): () => void;
  /** Abre en el navegador (o el correo) un enlace de la sección «Apoyo». */
  openSupport(link: SupportLink): void;
  /** La versión nueva que hay, si hay. `null` si no se encontró ninguna (todavía). */
  updateState(): Promise<UpdateState | null>;
  /** Cada vez que cambia: se encontró una versión, avanza la descarga, quedó lista. */
  onUpdateState(listener: (state: UpdateState | null) => void): () => void;
  /** Reiniciar e instalar, abrir la página de descarga, reintentar o salir. */
  updateCommand(command: UpdateCommand): void;
  onData(listener: (tabId: string, epoch: number, data: string) => void): () => void;
  onExit(listener: (tabId: string, epoch: number, exitCode: number) => void): () => void;
  readonly platform: string;
  /** True si el proceso se lanzó con VILLOTTY_DEBUG=1. */
  readonly debug: boolean;
  /** `app.getLocale()`, para resolver «Automático» igual que el proceso principal. */
  readonly systemLocale: string;
  /** Idioma ya resuelto al abrir la ventana (`es` o `en`). Vacío si no vino. */
  readonly startupLanguage: string;
}
