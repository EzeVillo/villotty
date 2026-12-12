// Idioma de esta ventana. El renderer traduce; el núcleo sólo devuelve claves.

import {
  resolveLanguage,
  translate,
  type Language,
  type LanguageSetting,
  type MessageKey,
} from '../../core/i18n/index.ts';

function systemLocale(): string {
  const fromMain = window.villotty?.systemLocale;
  return fromMain || navigator.language;
}

function initialLanguage(): Language {
  const hinted = window.villotty?.startupLanguage;
  if (hinted === 'es' || hinted === 'en') return hinted;
  return resolveLanguage('auto', systemLocale());
}

let language: Language = initialLanguage();

export function currentLanguage(): Language {
  return language;
}

/** El idioma que daría «Automático» en esta máquina, elija lo que elija el usuario. */
export function automaticLanguage(): Language {
  return resolveLanguage('auto', systemLocale());
}

export function useLanguage(setting: LanguageSetting): Language {
  language = resolveLanguage(setting, systemLocale());
  return language;
}

export function t(key: MessageKey, params?: Readonly<Record<string, string | number>>): string {
  return translate(language, key, params);
}
