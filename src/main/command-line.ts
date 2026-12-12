import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * El comando `villotty` en Mac. El script viaja dentro de la app
 * (Contents/Resources/bin/villotty, ver build/bin/villotty), pero el .dmg no
 * puede instalar nada: lo pone en el PATH una opción del menú de la app, que
 * crea el enlace /usr/local/bin/villotty, como «Install 'code' command in
 * PATH» de VS Code. /usr/local/bin está en el PATH de fábrica de macOS.
 * En Windows lo hace el instalador y en Linux el .deb.
 */
export const commandLink = '/usr/local/bin/villotty';

/** El script dentro de la app empaquetada. */
export function commandScript(): string {
  return path.join(process.resourcesPath, 'bin', 'villotty');
}

export type CommandInstall = 'installed' | 'already' | 'cancelled';

/**
 * Crea el enlace. Si /usr/local/bin no deja escribir (lo normal, es de root),
 * macOS pide la contraseña de administrador con su propio cuadro; `prompt` es
 * el texto de ese cuadro. Si el usuario cancela, devuelve `cancelled`. Pisa un
 * /usr/local/bin/villotty anterior (por ejemplo, de la app en otra carpeta).
 */
export async function installCommand(prompt: string): Promise<CommandInstall> {
  const script = commandScript();
  // Técnico y sin idioma: va como detalle debajo del aviso traducido.
  if (!fs.existsSync(script)) throw new Error(`ENOENT: ${script}`);
  try {
    if (fs.readlinkSync(commandLink) === script) return 'already';
  } catch {
    // No hay enlace o no es un enlace: se crea.
  }
  try {
    fs.mkdirSync(path.dirname(commandLink), { recursive: true });
    fs.rmSync(commandLink, { force: true });
    fs.symlinkSync(script, commandLink);
    return 'installed';
  } catch {
    // Sin permiso: lo hace macOS como administrador.
  }
  return (await linkAsAdmin(script, prompt)) ? 'installed' : 'cancelled';
}

/**
 * `do shell script … with administrator privileges`. Las rutas y el texto van
 * como argumentos del script y AppleScript los cita (`quoted form of`), así que
 * no hay que escapar nada acá.
 */
function linkAsAdmin(script: string, prompt: string): Promise<boolean> {
  const source = [
    'on run argv',
    '  set targetPath to quoted form of item 1 of argv',
    '  set linkDir to quoted form of item 2 of argv',
    '  set linkPath to quoted form of item 3 of argv',
    '  do shell script "mkdir -p " & linkDir & " && ln -sf " & targetPath & " " & linkPath with prompt (item 4 of argv) with administrator privileges',
    'end run',
  ];
  const args = source.flatMap((line) => ['-e', line]);
  return new Promise((resolve, reject) => {
    execFile('/usr/bin/osascript', [...args, script, path.dirname(commandLink), commandLink, prompt], (error, _stdout, stderr) => {
      if (!error) {
        resolve(true);
        return;
      }
      // -128: el usuario cerró el cuadro de la contraseña.
      if (String(stderr).includes('-128')) {
        resolve(false);
        return;
      }
      reject(new Error(String(stderr).trim() || error.message));
    });
  });
}
