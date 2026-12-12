// Genera las tarjetas para compartir la landing (site/public/og-<idioma>.png,
// 2400×1260). Usa el navegador del sistema con Playwright (Edge en Windows,
// Chrome en Mac y Linux; otro con PW_CHANNEL=…) a escala 2.
//
//   npm run site:og
//
// Usa las tipografías del sitio y la captura real del cuadro (img/<idioma>/box.webp).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import os from 'node:os';
import { chromium } from 'playwright-core';
import { copy } from '../../site/src/copy.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pub = path.join(root, 'site', 'public');
const asset = (file) => pathToFileURL(path.join(pub, file)).href;

function card(lang) {
  const dict = copy[lang];
  return `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><style>
  @font-face { font-family: "Familjen Grotesk"; src: url("${asset('fonts/familjen-grotesk.woff2')}"); font-weight: 400 700; }
  @font-face { font-family: "Atkinson Hyperlegible Next"; src: url("${asset('fonts/atkinson-hyperlegible-next.woff2')}"); font-weight: 200 800; }
  html, body { margin: 0; width: 1200px; height: 630px; overflow: hidden; }
  body { background: #eef1f6; color: #121418; font-family: "Atkinson Hyperlegible Next", sans-serif; position: relative; }
  .brand { position: absolute; left: 72px; top: 60px; display: flex; align-items: center; gap: 14px;
    font: 700 34px "Familjen Grotesk", sans-serif; letter-spacing: -0.01em; }
  .brand img { width: 46px; height: 46px; }
  h1 { position: absolute; left: 72px; top: 150px; width: 560px; margin: 0;
    font: 700 66px/1.04 "Familjen Grotesk", sans-serif; letter-spacing: -0.025em; }
  mark { color: #121418; padding: 0 0.06em; margin: 0 -0.02em;
    background: linear-gradient(#eaa851, #eaa851) 0 100% / 100% 86% no-repeat;
    -webkit-box-decoration-break: clone; box-decoration-break: clone; }
  p { position: absolute; left: 72px; bottom: 58px; margin: 0; font-size: 24px; color: #535d6f; }
  .shot { position: absolute; left: 660px; top: 92px; width: 760px; border-radius: 16px;
    border: 1px solid #2a3548; box-shadow: 0 30px 60px -24px rgb(18 20 24 / 0.55); }
</style></head><body>
  <div class="brand"><img src="${asset('icon.svg')}" alt=""><span>Villotty</span></div>
  <h1>${dict['hero.titleHtml']}</h1>
  <p>${dict['hero.note']}</p>
  <img class="shot" src="${asset(`img/${lang}/box.webp`)}" alt="">
</body></html>`;
}

const channel = process.env.PW_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome');
const browser = await chromium.launch({ channel });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 2 });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'villotty-og-'));
try {
  for (const lang of ['es', 'en']) {
    const file = path.join(dir, `${lang}.html`);
    fs.writeFileSync(file, card(lang));
    await page.goto(pathToFileURL(file).href);
    await page.evaluate(() => document.fonts.ready.then(() => Promise.all([...document.images].map((image) => image.decode()))));
    const out = path.join(pub, `og-${lang}.png`);
    await page.screenshot({ path: out });
    console.log(path.relative(root, out));
  }
} finally {
  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
