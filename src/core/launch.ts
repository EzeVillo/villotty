// Carpeta pedida al abrir la app: «Abrir con Villotty» en el menú de una
// carpeta (Windows), `villotty <carpeta>` desde una consola o un gestor de
// archivos que pasa una URL file://. Las consolas de esa ventana arrancan ahí.

/**
 * El último argumento que no es una opción (`--algo`). Los argumentos ya
 * vienen sin el ejecutable ni la carpeta de la app. Devuelve el texto tal
 * cual (también una URL file://); comprobar que es una carpeta le toca al
 * proceso principal.
 *
 * En Windows, el menú de la raíz de un disco manda `"C:\"`: la barra antes
 * de la comilla la escapa y el argumento llega como `C:"`. Se repara.
 */
export function folderArgument(args: readonly string[], platform: string): string | null {
  let found: string | null = null;
  for (const arg of args) {
    if (arg === '' || arg.startsWith('-')) continue;
    found = arg;
  }
  if (found === null) return null;
  if (platform === 'win32' && found.endsWith('"')) found = `${found.slice(0, -1)}\\`;
  return found;
}
