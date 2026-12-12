// Detección de shells, en la parte que no toca el disco ni ejecuta nada.
// El proceso principal (src/main/shells.ts) mira qué archivos existen y
// le pasa el resultado a estas funciones.

import path from 'node:path';
import { translate } from './i18n/index.ts';
import { shellDisplayLabel } from './shell-label.ts';

export { shellDisplayLabel };

export interface ShellSpec {
  readonly id: string;
  readonly label: string;
  readonly file: string;
  readonly args: readonly string[];
  /** La que se abre sola al arrancar. */
  readonly preferred: boolean;
}

export interface WindowsProbe {
  readonly windowsPowerShell: string | null;
  readonly pwsh: string | null;
  readonly cmd: string | null;
  /** Rutas de bash.exe que ya se comprobaron. Puede haber repetidas. */
  readonly gitBash: readonly string[];
  readonly wslExe: string;
  readonly wslDistros: readonly string[];
}

/** `git.exe` del PATH → `../bin/bash.exe` (vale para `cmd\\git.exe` y para `bin\\git.exe`). */
export function bashPathBesideGit(gitExe: string): string {
  return path.win32.resolve(path.win32.dirname(gitExe), '..', 'bin', 'bash.exe');
}

export function windowsShells(probe: WindowsProbe): ShellSpec[] {
  const shells: ShellSpec[] = [];
  if (probe.windowsPowerShell) {
    shells.push({
      id: 'powershell',
      label: 'Windows PowerShell',
      file: probe.windowsPowerShell,
      args: [],
      preferred: true,
    });
  }
  if (probe.pwsh) {
    shells.push({
      id: 'pwsh',
      label: 'PowerShell 7',
      file: probe.pwsh,
      args: [],
      preferred: false,
    });
  }
  if (probe.cmd) {
    shells.push({
      id: 'cmd',
      label: 'CMD',
      file: probe.cmd,
      args: [],
      preferred: false,
    });
  }
  const bash = firstUniqueWindowsPath(probe.gitBash);
  if (bash) {
    shells.push({
      id: 'git-bash',
      label: 'Git Bash',
      file: bash,
      args: ['--login', '-i'],
      preferred: false,
    });
  }
  for (const distro of probe.wslDistros) {
    shells.push({
      id: `wsl:${distro}`,
      label: `WSL: ${distro}`,
      file: probe.wslExe,
      args: ['-d', distro],
      preferred: false,
    });
  }
  return shells;
}

/** `wsl.exe -l -q` escribe UTF-16LE, a veces con BOM. Si ya viene en UTF-8, se deja. */
export function decodeWslOutput(data: Uint8Array): string {
  const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.toString('utf16le');
  }
  const pairs = Math.floor(buf.length / 2);
  let zeroOdd = 0;
  for (let index = 1; index < buf.length; index += 2) {
    if (buf[index] === 0) zeroOdd += 1;
  }
  if (pairs >= 2 && zeroOdd / pairs > 0.6) return buf.toString('utf16le');
  return buf.toString('utf8');
}

/** Nombres de distro, uno por línea. Ignora vacíos, BOM y el cartel de «(Default)». */
export function parseWslQuietList(text: string): string[] {
  const cleaned = text.replace(/^\uFEFF/, '').replace(/\u0000/g, '');
  const names: string[] = [];
  for (const line of cleaned.split(/\r?\n/)) {
    const name = line.trim().replace(/\s+\(Default\)$/i, '').trim();
    if (!name) continue;
    if (/\s/u.test(name)) continue;
    if (names.includes(name)) continue;
    names.push(name);
  }
  return names;
}

/** `/etc/shells` más `$SHELL`. La predeterminada va primera. */
export function unixShells(etcShells: string, envShell: string | undefined): ShellSpec[] {
  const found: string[] = [];
  for (const line of etcShells.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (!found.includes(trimmed)) found.push(trimmed);
  }
  const preferredPath = envShell?.trim();
  if (preferredPath && !found.includes(preferredPath)) found.unshift(preferredPath);
  const preferred = preferredPath && found.includes(preferredPath) ? preferredPath : found[0];
  const ordered = preferred ? [preferred, ...found.filter((file) => file !== preferred)] : found;
  const counts = new Map<string, number>();
  for (const file of ordered) {
    const name = fileName(file);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return ordered.map((file) => {
    const name = fileName(file);
    const duplicated = (counts.get(name) ?? 0) > 1;
    return {
      id: `unix:${file}`,
      label: duplicated ? file : name,
      file,
      args: [],
      preferred: file === preferred,
    };
  });
}

export function customShell(file: string): ShellSpec {
  return {
    id: `custom:${file}`,
    label: translate('es', 'shell.customNamed', { name: fileName(file) }),
    file,
    args: [],
    preferred: false,
  };
}

/**
 * Una shell personalizada que ya no está en la lista, si el ejecutable sigue.
 * `null` si no hace falta agregarla.
 */
export function customShellToRestore(
  last: { readonly id: string; readonly file: string } | null,
  shells: readonly ShellSpec[],
  fileExists: (file: string) => boolean,
): ShellSpec | null {
  if (!last || !last.id.startsWith('custom:')) return null;
  if (!last.file || !fileExists(last.file)) return null;
  const shell = customShell(last.file);
  if (shells.some((item) => item.id === shell.id)) return null;
  return shell;
}

/**
 * Las shells personalizadas a restaurar para varias referencias guardadas (la
 * consola por defecto y la última usada). Una misma ruta no se repite.
 */
export function customShellsToRestore(
  refs: readonly ({ readonly id: string; readonly file: string } | null)[],
  shells: readonly ShellSpec[],
  fileExists: (file: string) => boolean,
): ShellSpec[] {
  const restored: ShellSpec[] = [];
  for (const ref of refs) {
    const shell = customShellToRestore(ref, [...shells, ...restored], fileExists);
    if (shell) restored.push(shell);
  }
  return restored;
}

function fileName(file: string): string {
  const parts = file.split(/[/\\]/);
  return parts[parts.length - 1] ?? file;
}

function firstUniqueWindowsPath(paths: readonly string[]): string | null {
  const seen = new Set<string>();
  for (const file of paths) {
    const key = path.win32.normalize(file).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    return file;
  }
  return null;
}
