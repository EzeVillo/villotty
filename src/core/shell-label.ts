// Etiqueta visible de una shell. Aparte de shells.ts para no arrastrar `node:path`
// al renderer. Los nombres detectados se dejan; la personalizada se traduce.

import { translate, type Language } from './i18n/index.ts';

export function shellDisplayLabel(
  shell: { readonly id: string; readonly label: string; readonly file: string },
  lang: Language,
): string {
  if (!shell.id.startsWith('custom:')) return shell.label;
  const parts = shell.file.split(/[/\\]/);
  const name = parts[parts.length - 1] || shell.file;
  return translate(lang, 'shell.customNamed', { name });
}
