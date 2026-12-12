// Descubre las shells de esta máquina y se las pasa a la lógica pura de
// src/core/shells.ts. Acá sí hay disco y procesos.

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  bashPathBesideGit,
  customShell,
  decodeWslOutput,
  parseWslQuietList,
  unixShells,
  windowsShells,
  type ShellSpec,
  type WindowsProbe,
} from '../core/shells.ts';

export async function detectShells(): Promise<ShellSpec[]> {
  if (process.platform === 'win32') return detectWindows();
  return detectUnix();
}

export { customShell };

export function shellFileExists(file: string): boolean {
  return isRealFile(file);
}

async function detectUnix(): Promise<ShellSpec[]> {
  let text = '';
  try {
    text = await fs.promises.readFile('/etc/shells', 'utf8');
  } catch {
    text = '';
  }
  return unixShells(text, process.env.SHELL);
}

async function detectWindows(): Promise<ShellSpec[]> {
  const root = process.env.SystemRoot ?? 'C:\\Windows';
  const powershell = path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const cmd = path.join(root, 'System32', 'cmd.exe');
  const wsl = path.join(root, 'System32', 'wsl.exe');
  const [pwshHits, gitHits, wslRaw] = await Promise.all([
    whereExe('pwsh.exe'),
    whereExe('git.exe'),
    isRealFile(wsl) ? execBuffer(wsl, ['-l', '-q'], 15_000) : Promise.resolve(null),
  ]);

  const gitBash = [
    'C:\\Program Files\\Git\\bin\\bash.exe',
    path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Git', 'bin', 'bash.exe'),
    ...gitHits.map((git) => bashPathBesideGit(git)),
  ].filter((file) => isRealFile(file));

  const pwsh = [...pwshHits, 'C:\\Program Files\\PowerShell\\7\\pwsh.exe'].find((file) => isRealPwsh(file)) ?? null;

  const probe: WindowsProbe = {
    windowsPowerShell: isRealFile(powershell) ? powershell : null,
    pwsh,
    cmd: isRealFile(cmd) ? cmd : null,
    gitBash,
    wslExe: wsl,
    wslDistros: wslRaw ? parseWslQuietList(decodeWslOutput(wslRaw)) : [],
  };
  return windowsShells(probe);
}

/** El alias de Microsoft Store apunta a WindowsApps y no es un pwsh de verdad. */
function isRealPwsh(file: string): boolean {
  if (file.toLowerCase().includes(`${path.win32.sep}windowsapps${path.win32.sep}`)) return false;
  return isRealFile(file);
}

function isRealFile(file: string): boolean {
  if (!file) return false;
  try {
    const stat = fs.statSync(file);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

function whereExe(name: string): Promise<string[]> {
  return new Promise((resolve) => {
    execFile('where.exe', [name], { windowsHide: true, timeout: 5000, encoding: 'utf8' }, (error, stdout) => {
      if (error || !stdout) {
        resolve([]);
        return;
      }
      resolve(
        stdout
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter((line) => line.length > 0),
      );
    });
  });
}

function execBuffer(file: string, args: readonly string[], timeout: number): Promise<Buffer | null> {
  return new Promise((resolve) => {
    execFile(file, args as string[], { windowsHide: true, timeout, encoding: 'buffer' }, (error, stdout) => {
      if (error || !stdout) {
        resolve(null);
        return;
      }
      resolve(Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout));
    });
  });
}
