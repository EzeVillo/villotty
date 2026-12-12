// Archivos que entran a la consola: soltados sobre la ventana o pegados. A una
// consola sólo llega texto, así que de un archivo llega su ruta, como en
// cualquier terminal (Windows Terminal, iTerm…). El programa decide qué hacer
// con ella: Claude Code, por ejemplo, adjunta la imagen. Una imagen pegada que
// no es un archivo (una captura) se guarda antes en uno temporal.

/**
 * Cómo escribir una ruta para la shell de la pestaña. Depende de la shell, no
 * del programa que corra adentro.
 * - `windows`: PowerShell y CMD. Comillas dobles si hacen falta.
 * - `posix`: sh, bash, zsh… en Mac y Linux. Comillas simples si hacen falta.
 * - `msys`: bash de Windows (Git Bash, MSYS2, Cygwin). Barras normales
 *   (`C:/Users/…`): la barra invertida sin comillas es un escape.
 * - `wsl`: Linux dentro de Windows. `C:\…` pasa a `/mnt/c/…`.
 */
export type PathStyle = 'windows' | 'posix' | 'msys' | 'wsl';

const POSIX_SHELLS = new Set(['sh', 'bash', 'zsh', 'fish', 'dash', 'ksh', 'mksh', 'tcsh', 'csh', 'nu']);

export function pathStyleFor(platform: string, shellFile: string): PathStyle {
  if (platform !== 'win32') return 'posix';
  // Sin `node:path`: este módulo también corre en el renderer.
  const name = (shellFile.split(/[\\/]/).pop() ?? '').toLowerCase().replace(/\.exe$/, '');
  if (name === 'wsl') return 'wsl';
  return POSIX_SHELLS.has(name) ? 'msys' : 'windows';
}

/** La ruta tal como la tiene que leer la shell, ya citada si hace falta. */
export function shellPath(file: string, style: PathStyle): string {
  if (style === 'windows') return quoteWindows(file);
  if (style === 'msys') return quotePosix(file.replace(/\\/g, '/'));
  if (style === 'wsl') return quotePosix(wslPath(file));
  return quotePosix(file);
}

/** Varias rutas, separadas por un espacio. */
export function pathsText(files: readonly string[], style: PathStyle): string {
  return files.map((file) => shellPath(file, style)).join(' ');
}

/**
 * Espacios alrededor de lo que se inserta en el cuadro, para que no quede
 * pegado a la palabra de al lado. `before` y `after` son el texto del cuadro a
 * cada lado del cursor. Al final del texto queda un espacio para seguir.
 */
export function padInsertion(text: string, before: string, after: string): string {
  const left = before !== '' && !/\s$/.test(before) ? ' ' : '';
  const right = after === '' || !/^\s/.test(after) ? ' ' : '';
  return `${left}${text}${right}`;
}

/** Los archivos de imágenes pegadas: `villotty-AAAAMMDD-HHMMSS-mmm.png`, en hora local. */
const PASTED_NAME = /^villotty-\d{8}-\d{6}-\d{3}(-\d+)?\.png$/;

/** Una semana: alcanza para una sesión larga y no se acumulan para siempre. */
export const PASTED_IMAGE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** `attempt` > 0 si ya existía uno con el mismo nombre (dos pegados en el mismo milisegundo). */
export function pastedImageName(now: Date, attempt = 0): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}`;
  const time = `${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
  const ms = String(now.getMilliseconds()).padStart(3, '0');
  return `villotty-${date}-${time}-${ms}${attempt > 0 ? `-${attempt}` : ''}.png`;
}

/** ¿Se puede borrar? Sólo imágenes pegadas por Villotty y más viejas que el límite. */
export function isStalePastedImage(name: string, modifiedMs: number, nowMs: number): boolean {
  return PASTED_NAME.test(name) && nowMs - modifiedMs > PASTED_IMAGE_MAX_AGE_MS;
}

// Una ruta de Windows no puede tener `"`. Con espacios o con caracteres que
// PowerShell o CMD interpretan, va entre comillas dobles (como en Windows Terminal).
function quoteWindows(file: string): string {
  return /[\s&()[\]{}^=;!'+,`~$@#%]/.test(file) ? `"${file}"` : file;
}

function quotePosix(file: string): string {
  if (/^[A-Za-z0-9_\-.,/:@%+=]+$/.test(file)) return file;
  return `'${file.replace(/'/g, `'\\''`)}'`;
}

/** `C:\Users\x` → `/mnt/c/Users/x`; `\\wsl$\Ubuntu\home\x` (o `\\wsl.localhost\…`) → `/home/x`. */
function wslPath(file: string): string {
  const inside = /^\\\\(?:wsl\$|wsl\.localhost)\\[^\\]+(\\.*)?$/i.exec(file);
  if (inside) return (inside[1] ?? '\\').replace(/\\/g, '/');
  const drive = /^([A-Za-z]):[\\/](.*)$/.exec(file);
  if (drive) return `/mnt/${drive[1]!.toLowerCase()}/${drive[2]!.replace(/\\/g, '/')}`;
  return file.replace(/\\/g, '/');
}
