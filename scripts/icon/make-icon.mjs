// Genera build/icon.png (512×512) con un BrowserWindow oculto de Electron.
// Sin dependencias nuevas: el SVG se dibuja en la página y se captura.
//
//   npx electron scripts/icon/make-icon.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow } from 'electron';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outFile = path.join(root, 'build', 'icon.png');
const size = 512;

if (!process.versions.electron) {
  console.error('Este script tiene que correr con Electron: npx electron scripts/icon/make-icon.mjs');
  process.exit(1);
}

// Sin esto, capturePage sale al tamaño físico del monitor (150 %, 200 %…).
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.disableHardwareAcceleration();

// La app en miniatura: cuadrado redondeado azul #4a6aa5 (esquinas
// transparentes) y una consola #121418 con el prompt › en #eef1f6 y dos
// líneas de salida grises; abajo, el cuadro de texto #eef1f6 con el cursor
// de texto en azul. Sólo formas, sin fuentes. site/public/icon.svg es el
// mismo dibujo: si cambia uno, cambia el otro.
const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="112" fill="#4a6aa5"/>
  <rect x="64" y="88" width="384" height="336" rx="48" fill="#121418"/>
  <path d="M116 150 L156 180 L116 210" fill="none" stroke="#eef1f6" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="184" y="170" width="150" height="20" rx="10" fill="#7f8ba0"/>
  <rect x="116" y="234" width="210" height="20" rx="10" fill="#7f8ba0"/>
  <rect x="96" y="300" width="320" height="88" rx="26" fill="#eef1f6"/>
  <rect x="132" y="322" width="14" height="44" rx="7" fill="#4a6aa5"/>
</svg>`.trim();

const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      html, body { margin: 0; width: ${size}px; height: ${size}px; overflow: hidden; background: transparent; }
      svg { display: block; width: ${size}px; height: ${size}px; }
    </style>
  </head>
  <body>${svg}</body>
</html>`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: size,
    height: size,
    show: false,
    frame: false,
    resizable: false,
    useContentSize: true,
    paintWhenInitiallyHidden: true,
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: {
      offscreen: true,
      backgroundThrottling: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  win.webContents.setFrameRate(30);
  const painted = new Promise((resolve) => {
    win.webContents.once('paint', () => resolve());
  });

  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  await painted;

  const image = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
  const captured = image.getSize();
  if (captured.width !== size || captured.height !== size) {
    console.error(`La captura salió ${captured.width}×${captured.height}, se esperaba ${size}×${size}.`);
    app.exit(1);
    return;
  }

  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, image.toPNG());
  console.log(`Ícono escrito en ${outFile} (${captured.width}×${captured.height}).`);
  app.exit(0);
}).catch((error) => {
  console.error(error);
  app.exit(1);
});
