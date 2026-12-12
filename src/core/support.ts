// Enlaces de la sección «Apoyo» de Configuración, como en Git Review.
// El renderer pide un id; el proceso principal abre sólo estas URLs.

export const supportLinks = {
  star: 'https://github.com/EzeVillo/villotty',
  bug: 'https://github.com/EzeVillo/villotty/issues/new?template=bug_report.yml',
  sponsor: 'https://github.com/sponsors/EzeVillo',
  contact: 'mailto:ezevillodev@gmail.com',
} as const;

export type SupportLink = keyof typeof supportLinks;

export const supportLinkIds = Object.keys(supportLinks) as SupportLink[];

export function isSupportLink(id: string): id is SupportLink {
  return Object.hasOwn(supportLinks, id);
}

/** La URL de un id conocido; `null` para cualquier otra cosa. */
export function supportUrl(id: unknown): string | null {
  if (typeof id !== 'string' || !Object.hasOwn(supportLinks, id)) return null;
  return supportLinks[id as SupportLink];
}
