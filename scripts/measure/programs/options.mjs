// Las opciones de todos los programas de prueba: ramas de un repositorio
// inventado, para elegir escribiendo parte del nombre.
export const BRANCHES = ['main', 'develop', 'feature/login', 'feature/menu', 'fix/typo', 'release/1.0'];

/** Las que contienen lo escrito, como filtra la mayoría de estos prompts. */
export function filter(term) {
  const needle = (term ?? '').toLowerCase();
  return BRANCHES.filter((name) => name.toLowerCase().includes(needle));
}
