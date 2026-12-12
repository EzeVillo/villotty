// Qué shell abre la app al arrancar o en una pestaña nueva. Aparte de
// shells.ts para que la interfaz no arrastre `node:path`.

import type { ShellSpec } from './shells.ts';

type ShellRef = { readonly id: string; readonly file: string };

/**
 * La shell con la que se abre una pestaña. Si hay una consola por defecto
 * elegida en Configuración y sigue en la lista (por id o, si no, por la ruta),
 * esa. Si no, la última usada con la misma regla. Si tampoco, la
 * predeterminada de siempre.
 */
export function pickStartupShell(
  shells: readonly ShellSpec[],
  preferred: ShellRef | null,
  last: ShellRef | null,
): ShellSpec | null {
  return chooseStartupShell(shells, preferred, last)?.shell ?? null;
}

/**
 * Por qué se eligió: `default` si es la consola por defecto de Configuración
 * (o la predeterminada de siempre, a falta de otra) y `last` si es la última
 * usada. La pantalla de inicio lo muestra en la marca del botón.
 */
export type StartupShellReason = 'default' | 'last';

/** Lo mismo que `pickStartupShell`, con el motivo de la elección. */
export function chooseStartupShell(
  shells: readonly ShellSpec[],
  preferred: ShellRef | null,
  last: ShellRef | null,
): { readonly shell: ShellSpec; readonly reason: StartupShellReason } | null {
  const chosen = findListed(shells, preferred);
  if (chosen) return { shell: chosen, reason: 'default' };
  const lastListed = findListed(shells, last);
  if (lastListed) return { shell: lastListed, reason: 'last' };
  const fallback = shells.find((shell) => shell.preferred) ?? shells[0];
  return fallback ? { shell: fallback, reason: 'default' } : null;
}

function findListed(shells: readonly ShellSpec[], ref: ShellRef | null): ShellSpec | null {
  if (!ref) return null;
  const byId = shells.find((shell) => shell.id === ref.id);
  if (byId) return byId;
  if (!ref.file) return null;
  return shells.find((shell) => shell.file === ref.file) ?? null;
}

/**
 * La shell con la que se reabre una pestaña guardada: la misma, si sigue en la
 * lista (por id o, si no, por la ruta). Si ya no está, la que abriría una
 * pestaña nueva, con `replaced` para avisar del cambio.
 */
export function pickRestoredShell(
  shells: readonly ShellSpec[],
  saved: ShellRef,
  preferred: ShellRef | null,
  last: ShellRef | null,
): { readonly shell: ShellSpec; readonly replaced: boolean } | null {
  const same = findListed(shells, saved);
  if (same) return { shell: same, replaced: false };
  const other = pickStartupShell(shells, preferred, last);
  return other ? { shell: other, replaced: true } : null;
}
