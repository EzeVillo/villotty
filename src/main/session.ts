// Una consola real. El proceso principal guarda una por pestaña.
// En Windows se pide ConPTY a propósito (es el default de node-pty en builds
// actuales; acá no queda implícito).

import fs from 'node:fs';
import os from 'node:os';
import { spawn, type IPty } from 'node-pty';
import type { ShellSpec } from '../core/shells.ts';
import { integrationKind, withShellIntegration } from '../core/shell-integration.ts';
import { zshIntegrationDir } from './shell-integration.ts';

export interface PtyEvents {
  data(epoch: number, data: string): void;
  exit(epoch: number, exitCode: number): void;
}

export class PtySession {
  private pty: IPty | null = null;
  /** Identifica la consola viva. La salida de una anterior llega con otro número. */
  private epoch = 0;
  private readonly events: PtyEvents;

  constructor(events: PtyEvents) {
    this.events = events;
  }

  /**
   * `cwd`: la carpeta de la ventana; si no existe (o no vino), la carpeta personal.
   * `integration`: abrir la shell con las marcas OSC 133 (ver shell-integration.ts).
   */
  start(shell: ShellSpec, cols: number, rows: number, epoch: number, cwd: string | null, integration: boolean): void {
    this.stop();
    this.epoch = epoch;
    const launch = integration
      ? withShellIntegration(shell, shellEnv(), process.platform, integrationKind(shell) === 'zsh' ? zshIntegrationDir() : null)
      : { args: shell.args, env: shellEnv() };
    const term = spawn(shell.file, [...launch.args], {
      name: 'xterm-256color',
      cols: Math.max(2, Math.floor(cols)),
      rows: Math.max(1, Math.floor(rows)),
      cwd: cwd && isFolder(cwd) ? cwd : os.homedir(),
      env: { ...launch.env },
      ...(process.platform === 'win32' ? { useConpty: true } : {}),
    });
    this.pty = term;
    term.onData((data) => {
      if (epoch !== this.epoch) return;
      this.events.data(epoch, data);
    });
    term.onExit(({ exitCode }) => {
      if (epoch !== this.epoch) return;
      if (this.pty === term) this.pty = null;
      this.events.exit(epoch, exitCode);
    });
  }

  write(data: string): void {
    this.pty?.write(data);
  }

  resize(cols: number, rows: number): void {
    if (!this.pty) return;
    if (cols < 2 || rows < 1) return;
    try {
      this.pty.resize(Math.floor(cols), Math.floor(rows));
    } catch {
      // La consola pudo cerrarse entre el chequeo y el resize.
    }
  }

  stop(): void {
    const current = this.pty;
    this.pty = null;
    this.epoch += 1;
    if (!current) return;
    try {
      current.kill();
    } catch {
      // Ya estaba cerrada.
    }
  }
}

function isFolder(file: string): boolean {
  try {
    return fs.statSync(file).isDirectory();
  } catch {
    return false;
  }
}

function shellEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === 'string') env[key] = value;
  }
  env.TERM = 'xterm-256color';
  env.COLORTERM = 'truecolor';
  return env;
}
