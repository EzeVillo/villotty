// Configuración persistente. Puro: no toca el disco. Los campos que falten,
// vengan con otro tipo o traigan un atajo inválido vuelven al valor de siempre.
// Un campo desconocido se ignora.
//
// `forwardNavigation` es «El cuadro funciona»: `true` es «Como una consola» y
// `false`, «Como un editor de texto» (antes, la casilla «Mandar teclas al
// programa»). El nombre del campo no
// cambia: un settings.json de la etapa 6 sigue valiendo. Sin `language`, el
// archivo viejo queda en automático. Sin `defaultShell`, en «la última que usé».
// Sin `startup`, la app arranca con las pestañas de la última vez (antes, una
// consola: un archivo que ya decía `console` lo sigue diciendo); sin `welcomeSeen`, la próxima
// vez muestra la pantalla de inicio una vez (también a quien venía de antes).
// Sin `shellIntegration`, la integración con la shell queda encendida.

import type { LanguageSetting } from './i18n/index.ts';
import { shortcutError, type Shortcut } from './shortcut.ts';

export type { Shortcut } from './shortcut.ts';

export interface LastShell {
  readonly id: string;
  readonly file: string;
}

export interface WindowPlacement {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly maximized: boolean;
}

export interface DisplayRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Settings {
  readonly forwardNavigation: boolean;
  readonly directShortcut: Shortcut;
  /** Vuelve a leer la línea del programa y la pone en el cuadro. */
  readonly rereadShortcut: Shortcut;
  /** null hasta que se abre una shell. */
  readonly lastShell: LastShell | null;
  /** «Consola por defecto». null es «la última que usé» (`lastShell`). */
  readonly defaultShell: LastShell | null;
  /** null si no hay una posición guardada. */
  readonly window: WindowPlacement | null;
  /** `auto` mira el idioma del sistema. Un archivo viejo, sin el campo, vale esto. */
  readonly language: LanguageSetting;
  /**
   * «Al abrir»: con las pestañas de la última vez, con una consola nueva o con
   * la pantalla de inicio.
   */
  readonly startup: StartupSetting;
  /** Ya abrió una consola desde la pantalla de inicio o respondió su pregunta. */
  readonly welcomeSeen: boolean;
  /**
   * Abrir las shells con las marcas OSC 133 (shell-integration.ts). Vale para
   * las consolas que se abren después de cambiarlo.
   */
  readonly shellIntegration: boolean;
}

export type StartupSetting = 'tabs' | 'console' | 'home';

/**
 * `tabs`: reabrir las de la última vez. Si no hay ninguna guardada (o la
 * ventana se abrió con una carpeta), la ventana abre una consola, como `console`.
 */
export type StartupView = 'tabs' | 'console' | 'home';

export const DEFAULT_DIRECT_SHORTCUT: Shortcut = {
  ctrl: true,
  alt: false,
  shift: true,
  meta: false,
  code: 'KeyD',
};

export const DEFAULT_REREAD_SHORTCUT: Shortcut = {
  ctrl: true,
  alt: false,
  shift: true,
  meta: false,
  code: 'KeyR',
};

const MIN_WIDTH = 640;
const MIN_HEIGHT = 420;

export function defaultSettings(): Settings {
  return {
    forwardNavigation: true,
    directShortcut: { ...DEFAULT_DIRECT_SHORTCUT },
    rereadShortcut: { ...DEFAULT_REREAD_SHORTCUT },
    lastShell: null,
    defaultShell: null,
    window: null,
    language: 'auto',
    startup: 'tabs',
    welcomeSeen: false,
    shellIntegration: true,
  };
}

export function normalizeSettings(raw: unknown, platform = 'win32'): Settings {
  const base = defaultSettings();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const obj = raw as Record<string, unknown>;
  const directShortcut = normalizeShortcut(obj.directShortcut, platform) ?? base.directShortcut;
  // Un archivo editado a mano con los dos atajos iguales: gana el del modo directo.
  let rereadShortcut = normalizeShortcut(obj.rereadShortcut, platform) ?? base.rereadShortcut;
  if (sameShortcut(rereadShortcut, directShortcut)) {
    rereadShortcut = sameShortcut(base.rereadShortcut, directShortcut) ? { ...DEFAULT_DIRECT_SHORTCUT } : base.rereadShortcut;
  }
  return {
    forwardNavigation: typeof obj.forwardNavigation === 'boolean' ? obj.forwardNavigation : base.forwardNavigation,
    directShortcut,
    rereadShortcut,
    lastShell: normalizeLastShell(obj.lastShell),
    defaultShell: normalizeLastShell(obj.defaultShell),
    window: normalizeWindow(obj.window),
    language: normalizeLanguage(obj.language),
    startup: normalizeStartup(obj.startup),
    welcomeSeen: obj.welcomeSeen === true,
    shellIntegration: typeof obj.shellIntegration === 'boolean' ? obj.shellIntegration : base.shellIntegration,
  };
}

/** `null` es un archivo que no está. JSON roto cae en los valores de siempre. */
export function settingsFromJson(text: string | null, platform = 'win32'): Settings {
  if (text === null || text === '') return defaultSettings();
  try {
    return normalizeSettings(JSON.parse(text) as unknown, platform);
  } catch {
    return defaultSettings();
  }
}

export function sameSettings(a: Settings, b: Settings): boolean {
  return a.forwardNavigation === b.forwardNavigation
    && sameShortcut(a.directShortcut, b.directShortcut)
    && sameShortcut(a.rereadShortcut, b.rereadShortcut)
    && sameLastShell(a.lastShell, b.lastShell)
    && sameLastShell(a.defaultShell, b.defaultShell)
    && sameWindow(a.window, b.window)
    && a.language === b.language
    && a.startup === b.startup
    && a.welcomeSeen === b.welcomeSeen
    && a.shellIntegration === b.shellIntegration;
}

/**
 * Qué muestra la ventana al arrancar. La primera vez (sin `welcomeSeen`), la
 * pantalla de inicio. Después, lo que diga «Al abrir».
 */
export function startupView(settings: Pick<Settings, 'startup' | 'welcomeSeen'>): StartupView {
  if (!settings.welcomeSeen) return 'home';
  return settings.startup;
}

export function sameLastShell(a: LastShell | null, b: LastShell | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.id === b.id && a.file === b.file;
}

export function sameWindow(a: WindowPlacement | null, b: WindowPlacement | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height && a.maximized === b.maximized;
}

/** El rectángulo entra entero en alguna pantalla. Si no, no se restaura. */
export function windowFits(placement: WindowPlacement, displays: readonly DisplayRect[]): boolean {
  return displays.some((display) =>
    placement.width > 0
    && placement.height > 0
    && placement.x >= display.x
    && placement.y >= display.y
    && placement.x + placement.width <= display.x + display.width
    && placement.y + placement.height <= display.y + display.height
  );
}

function normalizeStartup(raw: unknown): StartupSetting {
  if (raw === 'tabs' || raw === 'console' || raw === 'home') return raw;
  return 'tabs';
}

function normalizeLanguage(raw: unknown): LanguageSetting {
  if (raw === 'auto' || raw === 'es' || raw === 'en') return raw;
  return 'auto';
}

function normalizeShortcut(raw: unknown, platform: string): Shortcut | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.code !== 'string') return null;
  const shortcut: Shortcut = {
    ctrl: obj.ctrl === true,
    alt: obj.alt === true,
    shift: obj.shift === true,
    meta: obj.meta === true,
    code: obj.code,
  };
  if (shortcutError(shortcut, platform)) return null;
  return shortcut;
}

export function normalizeLastShell(raw: unknown): LastShell | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || obj.id.trim() === '' || obj.id.length > 2048) return null;
  if (typeof obj.file !== 'string' || obj.file.length > 2048) return null;
  if (obj.id.startsWith('custom:') && obj.file.trim() === '') return null;
  return { id: obj.id, file: obj.file };
}

function normalizeWindow(raw: unknown): WindowPlacement | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const x = finiteInt(obj.x);
  const y = finiteInt(obj.y);
  const width = finiteInt(obj.width);
  const height = finiteInt(obj.height);
  if (x === null || y === null || width === null || height === null) return null;
  if (width < MIN_WIDTH || height < MIN_HEIGHT || width > 10000 || height > 10000) return null;
  return { x, y, width, height, maximized: obj.maximized === true };
}

function finiteInt(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.round(value);
}

export function sameShortcut(a: Shortcut, b: Shortcut): boolean {
  return a.ctrl === b.ctrl && a.alt === b.alt && a.shift === b.shift && a.meta === b.meta && a.code === b.code;
}
