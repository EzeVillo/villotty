// Arma la landing en dist/site: `/` en inglés y `/es/` en español, más los
// archivos de site/public. Uso: `npm run site:build`.
//
// La copia de ejemplo («Copiá respuestas sin bordes») sale de las funciones
// reales de la app (src/core/heuristics/copy.ts) sobre una pantalla armada con
// el mismo emulador: si la copia cambia, la landing cambia con ella.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { copy } from '../../site/src/copy.mjs';
import { copyClean, copyLiteral } from '../../src/core/heuristics/copy.ts';
import { screenFromAnsi } from '../../src/core/testing.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'dist', 'site');
const origin = 'https://villotty.ezevillo.com';
const releases = 'https://github.com/EzeVillo/villotty/releases/latest/download';

/** Nombres fijos de electron-builder.yml (artifactName), sin versión. */
const downloads = {
  dlWindows: `${releases}/Villotty-Setup-x64.exe`,
  dlWindowsZip: `${releases}/Villotty-win-x64.zip`,
  dlMacArm: `${releases}/Villotty-mac-arm64.dmg`,
  dlMacIntel: `${releases}/Villotty-mac-x64.dmg`,
  dlAppImage: `${releases}/Villotty-linux-x86_64.AppImage`,
  dlDeb: `${releases}/villotty_amd64.deb`,
};

const pages = {
  en: { dir: '', home: '/', url: `${origin}/`, ogLocale: 'en_US' },
  es: { dir: 'es', home: '/es/', url: `${origin}/es/`, ogLocale: 'es_AR' },
};

function escapeHtml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** JSON dentro de <script>: que «</script>» o «<!--» no corten el bloque. */
function scriptJson(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

/** Una respuesta en un recuadro, como la dibujaría un asistente de consola. */
async function copyExample(lines) {
  const inner = Math.max(...lines.map((line) => line.length)) + 2;
  const width = inner + 4;
  const framed = [
    `╭${'─'.repeat(width - 2)}╮`,
    ...lines.map((line) => `│ ${line.padEnd(inner)} │`),
    `╰${'─'.repeat(width - 2)}╯`,
  ];
  const cols = width + 4;
  const ansi = framed.map((line, index) => `\u001b[${index + 1};1H${line}`).join('');
  const screen = await screenFromAnsi(cols, framed.length + 1, ansi);
  const range = { start: { row: 0, col: 0 }, end: { row: framed.length - 1, col: width } };
  return { literal: copyLiteral(screen.lines, range), clean: copyClean(screen.lines, range, cols) };
}

/** Ctrl+Shift+C no se parte entre renglones: las teclas de un atajo van juntas. */
function groupKeys(html) {
  return html.replace(/<kbd>[^<]+<\/kbd>(?:\+<kbd>[^<]+<\/kbd>)+/g, (keys) => `<span class="keys">${keys}</span>`);
}

function render(template, lang, values) {
  const dict = copy[lang];
  return template.replace(/\{\{([thv]):([\w.]+)\}\}/g, (_match, kind, key) => {
    if (kind === 'v') {
      if (!(key in values)) throw new Error(`falta el valor ${key}`);
      return values[key];
    }
    if (!(key in dict)) throw new Error(`falta la clave ${key} en ${lang}`);
    const text = dict[key];
    if (kind === 'h') {
      if (!key.endsWith('Html')) throw new Error(`{{h:${key}}}: sólo claves que terminan en Html`);
      return groupKeys(text);
    }
    if (key.endsWith('Html')) throw new Error(`{{t:${key}}}: una clave Html va con {{h:}}`);
    return escapeHtml(text);
  });
}

function jsonLd(lang) {
  const dict = copy[lang];
  return scriptJson({
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Villotty',
    url: pages[lang].url,
    description: dict['meta.description'],
    inLanguage: lang,
    image: `${origin}/og-${lang}.png`,
    applicationCategory: 'DeveloperApplication',
    operatingSystem: 'Windows, macOS, Linux',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    author: { '@type': 'Person', name: 'EzeVillo', url: 'https://ezevillo.com/' },
    codeRepository: 'https://github.com/EzeVillo/villotty',
    downloadUrl: 'https://github.com/EzeVillo/villotty/releases/latest',
  });
}

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(source, target);
    else fs.copyFileSync(source, target);
  }
}

export async function build() {
  fs.rmSync(out, { recursive: true, force: true });
  copyDir(path.join(root, 'site', 'public'), out);

  const template = fs.readFileSync(path.join(root, 'site', 'src', 'page.html'), 'utf8');
  for (const lang of /** @type {const} */ (['en', 'es'])) {
    const page = pages[lang];
    const other = lang === 'en' ? 'es' : 'en';
    const example = await copyExample(copy[lang]['copy.lines']);
    const values = {
      lang,
      url: page.url,
      urlEn: pages.en.url,
      urlEs: pages.es.url,
      home: page.home,
      otherHome: pages[other].home,
      otherLang: other,
      ogLocale: page.ogLocale,
      ogImage: `${origin}/og-${lang}.png`,
      jsonLd: jsonLd(lang),
      demoJson: scriptJson(copy[lang].demo),
      copyLiteral: escapeHtml(example.literal),
      copyClean: escapeHtml(example.clean),
      ...downloads,
    };
    const html = render(template, lang, values);
    const dir = path.join(out, page.dir);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), html);
  }

  fs.writeFileSync(
    path.join(out, 'sitemap.xml'),
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
      ...Object.values(pages).map((page) =>
        [
          '  <url>',
          `    <loc>${page.url}</loc>`,
          ...Object.entries(pages).map(([lang, alt]) => `    <xhtml:link rel="alternate" hreflang="${lang}" href="${alt.url}"/>`),
          `    <xhtml:link rel="alternate" hreflang="x-default" href="${pages.en.url}"/>`,
          '  </url>',
        ].join('\n'),
      ),
      '</urlset>',
      '',
    ].join('\n'),
  );
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = await build();
  console.log(`Landing en ${path.relative(root, dir)}`);
}
