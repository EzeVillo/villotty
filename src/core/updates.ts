// Actualizaciones: qué versión hay, si es obligatoria y qué se muestra.
//
// Cada release publica un `update.json` con la versión y la mínima que se
// puede seguir usando (`minimumVersion`). Si la de esta app es más vieja que
// la mínima, la actualización es obligatoria: un diálogo que no se cierra,
// con «Actualizar» o «Salir». Si no, es opcional: una barra con «Más tarde».
//
// Dónde se instala sola: el instalador de Windows (NSIS) y el AppImage. En
// Mac (sin firma, Squirrel.Mac no la acepta), el .zip portable y el .deb, la
// app avisa y abre la página de descarga.

import type { MessageKey } from './i18n/index.ts';

/** Lo que dice el `update.json` del último release. */
export interface UpdatePolicy {
  /** La versión del release. */
  readonly version: string;
  /** La más vieja que se puede seguir usando. Más vieja que esta, hay que actualizar. */
  readonly minimumVersion: string;
}

/** Cómo se instala la versión nueva en esta copia de la app. */
export type InstallMode = 'auto' | 'manual';

/**
 * - `pending`: todavía no empezó a bajarse (o se instala a mano).
 * - `downloading`, `ready`, `failed`: la descarga de una instalación `auto`.
 */
export type DownloadPhase = 'pending' | 'downloading' | 'ready' | 'failed';

/** Lo que el proceso principal le cuenta a la ventana. */
export interface UpdateState {
  /** La versión nueva. */
  readonly version: string;
  /** La de esta app. */
  readonly current: string;
  readonly required: boolean;
  readonly install: InstallMode;
  readonly download: DownloadPhase;
  /** Porcentaje bajado, de 0 a 100. */
  readonly percent: number;
}

/** Lo que la ventana le pide al proceso principal. */
export type UpdateCommand = 'restart' | 'download' | 'retry' | 'quit';

export const updateCommands: readonly UpdateCommand[] = ['restart', 'download', 'retry', 'quit'];

export function isUpdateCommand(value: unknown): value is UpdateCommand {
  return typeof value === 'string' && (updateCommands as readonly string[]).includes(value);
}

/** Dónde se bajan los instaladores a mano: la landing elige el del sistema. */
export const downloadPage = 'https://villotty.ezevillo.com/';

/** De dónde se leen `update.json` y los `latest*.yml` de electron-updater. */
export const updateFeed = 'https://github.com/EzeVillo/villotty/releases/latest/download/';

/** Primera búsqueda unos segundos después de abrir; después, cada seis horas. */
export const firstCheckDelay = 5_000;
export const checkInterval = 6 * 60 * 60 * 1000;

interface Version {
  readonly core: readonly [number, number, number];
  /** `null` en una versión final; las previas (`1.0.0-beta.1`) van antes. */
  readonly pre: readonly string[] | null;
}

const versionPattern = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/;

function parseVersion(text: string): Version | null {
  const match = versionPattern.exec(text.trim());
  if (!match) return null;
  const core = [Number(match[1]), Number(match[2]), Number(match[3])] as const;
  if (!core.every(Number.isSafeInteger)) return null;
  return { core, pre: match[4] ? match[4].split('.') : null };
}

/** Si `text` es una versión x.y.z (con o sin `v`, con o sin parte previa). */
export function isVersion(text: unknown): text is string {
  return typeof text === 'string' && parseVersion(text) !== null;
}

/**
 * Orden de versiones semver: negativo si `a` va antes, 0 si son la misma,
 * positivo si va después. `null` si alguna no es una versión.
 */
export function compareVersions(a: string, b: string): number | null {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) return null;
  for (let i = 0; i < 3; i++) {
    const diff = left.core[i]! - right.core[i]!;
    if (diff !== 0) return Math.sign(diff);
  }
  if (!left.pre || !right.pre) {
    if (left.pre === right.pre) return 0;
    return left.pre ? -1 : 1;
  }
  const length = Math.max(left.pre.length, right.pre.length);
  for (let i = 0; i < length; i++) {
    const x = left.pre[i];
    const y = right.pre[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    const xNumber = /^\d+$/.test(x);
    const yNumber = /^\d+$/.test(y);
    if (xNumber && yNumber) return Math.sign(Number(x) - Number(y));
    if (xNumber !== yNumber) return xNumber ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

/**
 * El `update.json` ya parseado. Sin `minimumVersion`, nada es obligatorio.
 * `null` si no tiene una versión válida.
 */
export function readUpdatePolicy(raw: unknown): UpdatePolicy | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const record = raw as Record<string, unknown>;
  if (!isVersion(record.version)) return null;
  const minimum = record.minimumVersion;
  if (minimum !== undefined && !isVersion(minimum)) return null;
  return { version: record.version, minimumVersion: minimum ?? '0.0.0' };
}

export type UpdateNeed =
  | { readonly kind: 'none' }
  | { readonly kind: 'optional' | 'required'; readonly version: string };

/**
 * Qué hacer con esta versión. Obligatoria sólo si la mínima ya está
 * publicada: un `minimumVersion` más nuevo que el release no deja a nadie
 * esperando una versión que no existe.
 */
export function updateNeed(current: string, policy: UpdatePolicy): UpdateNeed {
  const newer = compareVersions(policy.version, current);
  if (newer === null || newer <= 0) return { kind: 'none' };
  const belowMinimum = compareVersions(current, policy.minimumVersion);
  const minimumPublished = compareVersions(policy.minimumVersion, policy.version);
  const required = belowMinimum !== null && belowMinimum < 0 && minimumPublished !== null && minimumPublished <= 0;
  return { kind: required ? 'required' : 'optional', version: policy.version };
}

export interface InstallContext {
  readonly platform: string;
  /** La app empaquetada (no `electron .`). */
  readonly packaged: boolean;
  /** Windows: junto al .exe está el desinstalador de NSIS (no es el .zip portable). */
  readonly installed: boolean;
  /** Linux: corre desde un AppImage (`$APPIMAGE`). */
  readonly appImage: boolean;
}

/**
 * El desinstalador que el instalador NSIS deja junto al .exe
 * (`Uninstall <productName>.exe`). El .zip portable no lo trae.
 */
export function isNsisUninstaller(fileName: string): boolean {
  return /^Uninstall .+\.exe$/i.test(fileName);
}

export function installMode(context: InstallContext): InstallMode {
  if (!context.packaged) return 'manual';
  if (context.platform === 'win32' && context.installed) return 'auto';
  if (context.platform === 'linux' && context.appImage) return 'auto';
  return 'manual';
}

/** El estado que llega por IPC, revisado. `null` si no hay nada que mostrar o no es un estado. */
export function readUpdateState(raw: unknown): UpdateState | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const record = raw as Record<string, unknown>;
  if (!isVersion(record.version) || !isVersion(record.current)) return null;
  if (typeof record.required !== 'boolean') return null;
  if (record.install !== 'auto' && record.install !== 'manual') return null;
  const download = record.download;
  if (download !== 'pending' && download !== 'downloading' && download !== 'ready' && download !== 'failed') return null;
  const percent = typeof record.percent === 'number' && Number.isFinite(record.percent) ? record.percent : 0;
  return {
    version: record.version,
    current: record.current,
    required: record.required,
    install: record.install,
    download,
    percent: Math.max(0, Math.min(100, Math.floor(percent))),
  };
}

/** Un botón del aviso. «Más tarde» (`later`) lo resuelve la ventana sola. */
export interface UpdateButton {
  readonly action: UpdateCommand | 'later';
  readonly label: MessageKey;
  readonly enabled: boolean;
}

export interface UpdatePrompt {
  /** `true`: diálogo que no se cierra (obligatoria). `false`: barra arriba. */
  readonly modal: boolean;
  readonly title: MessageKey | null;
  readonly message: MessageKey;
  readonly detail: MessageKey | null;
  readonly params: Readonly<Record<string, string | number>>;
  readonly buttons: readonly UpdateButton[];
}

const restart: UpdateButton = { action: 'restart', label: 'update.restart', enabled: true };
const download: UpdateButton = { action: 'download', label: 'update.download', enabled: true };
const later: UpdateButton = { action: 'later', label: 'update.later', enabled: true };
const quit: UpdateButton = { action: 'quit', label: 'update.quit', enabled: true };
const retry: UpdateButton = { action: 'retry', label: 'update.retry', enabled: true };

/**
 * Qué se muestra. `null`: nada (no hay versión nueva o la opcional todavía
 * se está bajando). La opcional que se instala sola recién se anuncia cuando
 * está lista; si no se pudo bajar, se ofrece la página de descarga.
 */
export function updatePrompt(state: UpdateState | null): UpdatePrompt | null {
  if (!state) return null;
  const params = { version: state.version, current: state.current, percent: state.percent };
  const auto = state.install === 'auto';
  if (!state.required) {
    if (auto && (state.download === 'pending' || state.download === 'downloading')) return null;
    if (auto && state.download === 'ready') {
      return { modal: false, title: null, message: 'update.ready', detail: 'update.readyLater', params, buttons: [restart, later] };
    }
    return { modal: false, title: null, message: 'update.available', detail: null, params, buttons: [download, later] };
  }
  const base = { modal: true, title: 'update.required.title', message: 'update.required.text', params } as const;
  if (!auto) return { ...base, detail: 'update.required.manual', buttons: [download, quit] };
  if (state.download === 'ready') return { ...base, detail: 'update.required.restart', buttons: [restart, quit] };
  if (state.download === 'failed') return { ...base, detail: 'update.failed', buttons: [retry, download, quit] };
  return {
    ...base,
    detail: 'update.downloading',
    buttons: [{ ...restart, enabled: false }, quit],
  };
}
