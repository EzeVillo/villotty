// Traducción pura. Quien muestra el texto elige el idioma y llama a `translate`.

import { en } from './en.ts';
import { es, type MessageKey } from './es.ts';

export type { MessageKey, Messages } from './es.ts';
export { en } from './en.ts';
export { es } from './es.ts';

export type Language = 'es' | 'en';
export type LanguageSetting = 'auto' | Language;

const HOLE = /\{([A-Za-z0-9_]+)\}/g;

export function translate(
  lang: Language,
  key: string,
  params?: Readonly<Record<string, string | number>>,
): string {
  const table: Readonly<Record<string, string>> = lang === 'en' ? en : es;
  const template = table[key];
  if (template === undefined) return key;
  if (!params) return template;
  return template.replace(HOLE, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

/** Automático: español si el locale empieza con `es`; si no, inglés. */
export function resolveLanguage(setting: LanguageSetting, systemLocale: string): Language {
  if (setting === 'es' || setting === 'en') return setting;
  return systemLocale.toLowerCase().startsWith('es') ? 'es' : 'en';
}

export function isMessageKey(key: string): key is MessageKey {
  return Object.hasOwn(es, key);
}
