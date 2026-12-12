// Menú del clic derecho, como el de Chrome: qué opciones van y cuáles están
// habilitadas. El proceso principal lo arma con `Menu` de Electron; acá sólo
// se decide el contenido, sin Electron.

import type { MessageKey } from './i18n/index.ts';

/** Ediciones que resuelve Chromium sobre el elemento con foco (roles de Electron). */
export type EditRole = 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'selectAll';

/**
 * Órdenes que ejecuta el renderer: las de la vista de la consola y el
 * deshacer propio del cuadro (`undo.ts`).
 */
export type MenuCommand = 'copy' | 'copyRaw' | 'selectAll' | 'undo' | 'redo';

const COMMANDS: readonly MenuCommand[] = ['copy', 'copyRaw', 'selectAll', 'undo', 'redo'];

export function isMenuCommand(value: unknown): value is MenuCommand {
  return typeof value === 'string' && (COMMANDS as readonly string[]).includes(value);
}

export type MenuEntry =
  | { readonly type: 'separator' }
  | {
    readonly type: 'item';
    readonly label: MessageKey;
    readonly enabled: boolean;
    /** Sólo se muestra al lado del texto: el atajo real lo maneja quien tiene el foco. */
    readonly accelerator?: string;
    /** Con rol, la acción la hace Chromium. */
    readonly role?: EditRole;
    /** Sin rol, el renderer recibe esta orden. */
    readonly command?: MenuCommand;
  };

/** Clic derecho sobre un campo de texto o sobre texto seleccionado de la interfaz. */
export interface EditContext {
  readonly editable: boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly canCut: boolean;
  readonly canCopy: boolean;
  readonly canPaste: boolean;
  readonly canSelectAll: boolean;
  /** Texto seleccionado fuera de un campo (avisos, pantalla de inicio). */
  readonly hasSelection: boolean;
}

/**
 * Clic derecho sobre el cuadro. Deshacer y rehacer son los del historial
 * propio del cuadro, no los de Chromium.
 */
export interface BoxContext {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly hasSelection: boolean;
  readonly hasText: boolean;
}

/** Clic derecho sobre la vista de la consola. */
export interface ViewContext {
  readonly hasSelection: boolean;
  /** Hay adónde pegar: el cuadro (habilitado) o el programa en modo directo. */
  readonly canPaste: boolean;
  /** El teclado va al cuadro (no es modo directo y hay consola abierta). */
  readonly inBox: boolean;
  readonly boxHasText: boolean;
}

const SEPARATOR: MenuEntry = { type: 'separator' };

/** Vacío: no hay nada para ofrecer y no se abre el menú. */
export function editMenu(context: EditContext, clipboardHasText: boolean, platform: string): MenuEntry[] {
  return fieldMenu(context, clipboardHasText, platform, false);
}

/** El del cuadro: igual que el de un campo, con deshacer y rehacer como órdenes al renderer. */
export function boxMenu(context: BoxContext, clipboardHasText: boolean, platform: string): MenuEntry[] {
  return fieldMenu({
    editable: true,
    canUndo: context.canUndo,
    canRedo: context.canRedo,
    canCut: context.hasSelection,
    canCopy: context.hasSelection,
    canPaste: true,
    canSelectAll: context.hasText,
    hasSelection: context.hasSelection,
  }, clipboardHasText, platform, true);
}

function fieldMenu(context: EditContext, clipboardHasText: boolean, platform: string, ownUndo: boolean): MenuEntry[] {
  if (!context.editable) {
    if (!context.hasSelection) return [];
    return [{ type: 'item', label: 'context.copy', enabled: true, role: 'copy', accelerator: 'CmdOrCtrl+C' }];
  }
  const redo = platform === 'win32' ? 'Ctrl+Y' : 'CmdOrCtrl+Shift+Z';
  return [
    {
      type: 'item',
      label: 'context.undo',
      enabled: context.canUndo,
      ...(ownUndo ? { command: 'undo' as const } : { role: 'undo' as const }),
      accelerator: 'CmdOrCtrl+Z',
    },
    {
      type: 'item',
      label: 'context.redo',
      enabled: context.canRedo,
      ...(ownUndo ? { command: 'redo' as const } : { role: 'redo' as const }),
      accelerator: redo,
    },
    SEPARATOR,
    { type: 'item', label: 'context.cut', enabled: context.canCut, role: 'cut', accelerator: 'CmdOrCtrl+X' },
    { type: 'item', label: 'context.copy', enabled: context.canCopy, role: 'copy', accelerator: 'CmdOrCtrl+C' },
    {
      type: 'item',
      label: 'context.paste',
      enabled: context.canPaste && clipboardHasText,
      role: 'paste',
      accelerator: 'CmdOrCtrl+V',
    },
    SEPARATOR,
    {
      type: 'item',
      label: 'context.selectAll',
      enabled: context.canSelectAll,
      role: 'selectAll',
      accelerator: 'CmdOrCtrl+A',
    },
  ];
}

/**
 * La vista copia con la limpieza de Villotty (o tal cual). Pegar y Seleccionar
 * todo van adonde va el teclado, como Ctrl+V y Ctrl+A: el renderer deja el
 * foco en el cuadro o en el programa antes de pedir el menú, y Chromium actúa
 * sobre ese elemento. Desde el cuadro, la consola entera se elige aparte.
 */
export function viewMenu(context: ViewContext, clipboardHasText: boolean): MenuEntry[] {
  const selectAll: MenuEntry[] = context.inBox
    ? [
      {
        type: 'item',
        label: 'context.selectAll',
        enabled: context.boxHasText,
        role: 'selectAll',
        accelerator: 'CmdOrCtrl+A',
      },
      { type: 'item', label: 'context.selectConsole', enabled: true, command: 'selectAll' },
    ]
    : [{ type: 'item', label: 'context.selectAll', enabled: true, command: 'selectAll' }];
  return [
    { type: 'item', label: 'context.copy', enabled: context.hasSelection, command: 'copy', accelerator: 'CmdOrCtrl+C' },
    {
      type: 'item',
      label: 'context.copyRaw',
      enabled: context.hasSelection,
      command: 'copyRaw',
      accelerator: 'Ctrl+Shift+C',
    },
    {
      type: 'item',
      label: 'context.paste',
      enabled: context.canPaste && clipboardHasText,
      role: 'paste',
      accelerator: 'CmdOrCtrl+V',
    },
    SEPARATOR,
    ...selectAll,
  ];
}

/** Lo que manda el renderer, validado: el proceso principal no confía en la forma. */
export function readBoxContext(raw: unknown): BoxContext | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { canUndo, canRedo, hasSelection, hasText } = raw as Record<string, unknown>;
  if (
    typeof canUndo !== 'boolean'
    || typeof canRedo !== 'boolean'
    || typeof hasSelection !== 'boolean'
    || typeof hasText !== 'boolean'
  ) {
    return null;
  }
  return { canUndo, canRedo, hasSelection, hasText };
}

/** Lo que manda el renderer, validado: el proceso principal no confía en la forma. */
export function readViewContext(raw: unknown): ViewContext | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const record = raw as Record<string, unknown>;
  const { hasSelection, canPaste, inBox, boxHasText } = record;
  if (
    typeof hasSelection !== 'boolean'
    || typeof canPaste !== 'boolean'
    || typeof inBox !== 'boolean'
    || typeof boxHasText !== 'boolean'
  ) {
    return null;
  }
  return { hasSelection, canPaste, inBox, boxHasText };
}

/**
 * En modo directo, si el programa pidió el mouse, el clic derecho es suyo.
 * Con Shift se abre el menú igual, como en otras terminales.
 */
export function viewMenuWanted(direct: boolean, mouseTracking: boolean, shiftKey: boolean): boolean {
  return !(direct && mouseTracking && !shiftKey);
}
