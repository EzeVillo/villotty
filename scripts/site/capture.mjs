// Capturas de la app real para la landing (site/public/img/<idioma>/*.webp).
// Corre dentro del contenedor de docker/capture/Dockerfile, bajo xvfb-run:
// lo arma y lo lanza `npm run site:capture` (scripts/site/capture-docker.mjs).
//
// Cada escena abre la app con una carpeta de usuario nueva y un HOME de demo
// (usuaria «ana», máquina «villotty», un proyecto con historial de git), así
// las fotos no muestran nada de la máquina donde se sacan.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = path.resolve(process.argv[2] ?? path.join(root, 'site-capture'));

/** Lo que cambia por idioma: archivos del proyecto, commits y el texto del cuadro. */
const demo = {
  es: {
    folder: 'proyecto',
    files: {
      'index.html': '<!doctype html>\n',
      'estilos.css': 'body {}\n',
      'menu.js': [
        '// Menú de inicio: se abre con el botón y se cierra con Esc.',
        "const boton = document.querySelector('#menu-boton');",
        "const menu = document.querySelector('#menu');",
        '',
        'function abrir() {',
        '  menu.hidden = false;',
        "  boton.setAttribute('aria-expanded', 'true');",
        '}',
        '',
        'function cerrar() {',
        '  menu.hidden = true;',
        "  boton.setAttribute('aria-expanded', 'false');",
        '}',
        '',
        "boton.addEventListener('click', () => (menu.hidden ? abrir() : cerrar()));",
        "document.addEventListener('keydown', (evento) => {",
        "  if (evento.key === 'Escape') cerrar();",
        '});',
        '',
      ].join('\n'),
      'LEEME.md': '# Proyecto\n',
    },
    commits: ['Primera versión de la página', 'Corrige los acentos del título', 'Agrega el menú de inicio'],
    message: 'git commit -m "Arregla el menú de inicio en el celular"',
    selected: 'menú de inicio',
  },
  en: {
    folder: 'project',
    files: {
      'index.html': '<!doctype html>\n',
      'styles.css': 'body {}\n',
      'menu.js': [
        '// Start menu: the button opens it and Esc closes it.',
        "const button = document.querySelector('#menu-button');",
        "const menu = document.querySelector('#menu');",
        '',
        'function open() {',
        '  menu.hidden = false;',
        "  button.setAttribute('aria-expanded', 'true');",
        '}',
        '',
        'function close() {',
        '  menu.hidden = true;',
        "  button.setAttribute('aria-expanded', 'false');",
        '}',
        '',
        "button.addEventListener('click', () => (menu.hidden ? open() : close()));",
        "document.addEventListener('keydown', (event) => {",
        "  if (event.key === 'Escape') close();",
        '});',
        '',
      ].join('\n'),
      'README.md': '# Project\n',
    },
    commits: ['First version of the page', 'Fix the title accents', 'Add the start menu'],
    message: 'git commit -m "Fix the start menu on mobile"',
    selected: 'start menu',
  },
};

const WIDTH = 1040;
const HEIGHT = 640;

function sh(cwd, file, args, env = {}) {
  execFileSync(file, args, { cwd, stdio: 'ignore', env: { ...process.env, ...env } });
}

/** HOME de demo: prompt fijo, sin historial guardado y un repo con tres commits. */
function makeHome(lang) {
  const spec = demo[lang];
  const home = fs.mkdtempSync(path.join(os.tmpdir(), `villotty-demo-${lang}-`));
  const project = path.join(home, spec.folder);
  fs.mkdirSync(project);
  fs.writeFileSync(
    path.join(home, '.bashrc'),
    [
      'HISTFILE=/dev/null',
      'export GIT_PAGER=cat',
      "alias ls='ls --color=auto'",
      `cd ~/${spec.folder}`,
      `PS1='\\[\\e[1;32m\\]ana@villotty\\[\\e[0m\\]:\\[\\e[1;34m\\]\\w\\[\\e[0m\\]\\$ '`,
      '',
    ].join('\n'),
  );
  fs.writeFileSync(path.join(home, '.vimrc'), 'syntax on\nset number\nset background=dark\nset noswapfile\nset viminfo=\n');
  const profileDir = path.join(home, '.config', 'powershell');
  fs.mkdirSync(profileDir, { recursive: true });
  fs.writeFileSync(
    path.join(profileDir, 'Microsoft.PowerShell_profile.ps1'),
    [
      'Set-PSReadLineOption -HistorySaveStyle SaveNothing',
      'Set-PSReadLineKeyHandler -Key Tab -Function MenuComplete',
      `Set-Location ~/${spec.folder}`,
      `function prompt { "PS ~/${spec.folder}> " }`,
      'Clear-Host',
      '',
    ].join('\n'),
  );
  const git = {
    GIT_AUTHOR_NAME: 'Ana',
    GIT_AUTHOR_EMAIL: 'ana@example.com',
    GIT_COMMITTER_NAME: 'Ana',
    GIT_COMMITTER_EMAIL: 'ana@example.com',
  };
  sh(project, 'git', ['init', '-q', '-b', 'main']);
  const names = Object.keys(spec.files);
  spec.commits.forEach((message, index) => {
    const name = names[index] ?? names[0];
    fs.writeFileSync(path.join(project, name), spec.files[name]);
    sh(project, 'git', ['add', '-A'], git);
    sh(project, 'git', ['commit', '-q', '-m', message], git);
  });
  for (const name of names) fs.writeFileSync(path.join(project, name), spec.files[name]);
  return home;
}

async function launch(lang, home, shellFile) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'villotty-capture-'));
  const settings = {
    welcomeSeen: true,
    startup: 'console',
    language: lang,
    defaultShell: { id: `unix:${shellFile}`, file: shellFile },
    window: { x: 0, y: 0, width: WIDTH, height: HEIGHT, maximized: false },
  };
  fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify(settings));
  const app = await electron.launch({
    args: [root, `--user-data-dir=${userData}`, '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--force-device-scale-factor=2'],
    cwd: root,
    env: {
      ...process.env,
      HOME: home,
      SHELL: shellFile,
      LANG: 'C.UTF-8',
      POWERSHELL_UPDATECHECK: 'Off',
      POWERSHELL_TELEMETRY_OPTOUT: '1',
    },
    timeout: 60_000,
  });
  const page = await app.firstWindow();
  const box = page.locator('.pane:not([hidden]) .box');
  await box.waitFor({ state: 'visible', timeout: 30_000 });
  return { app, page, box, userData };
}

async function screenText(page) {
  return page.locator('.pane:not([hidden]) .xterm-rows').innerText().catch(() => '');
}

async function waitText(page, predicate, what, timeout = 20_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (predicate(await screenText(page))) return;
    await page.waitForTimeout(150);
  }
  throw new Error(`${what}\n${await screenText(page)}`);
}

async function waitVisible(page, selector, what, timeout = 15_000) {
  try {
    await page.locator(selector).waitFor({ timeout });
  } catch {
    throw new Error(`${what}\n${await screenText(page)}`);
  }
}

async function run(page, box, command, until) {
  await box.pressSequentially(command, { delay: 15 });
  await box.press('Enter');
  await waitText(page, until, `no terminó: ${command}`);
}

async function shoot(page, file) {
  // Que el cursor parpadeante y las animaciones queden quietas en la foto.
  await page.waitForTimeout(600);
  const png = `${file}.png`;
  await page.screenshot({ path: png });
  execFileSync('cwebp', ['-quiet', '-q', '86', '-m', '6', png, '-o', `${file}.webp`]);
  fs.rmSync(png);
  console.log(`  ${path.relative(outDir, file)}.webp`);
}

const scenes = {
  /** bash con un par de comandos y el cuadro con una frase elegida. */
  async box(lang, home, dir) {
    const spec = demo[lang];
    const { app, page, box } = await launch(lang, home, '/bin/bash');
    try {
      await waitText(page, (text) => text.includes('ana@villotty'), 'bash no mostró el prompt');
      await run(page, box, 'git log --oneline', (text) => text.includes(spec.commits[0]));
      await run(page, box, 'ls', (text) => text.includes('menu.js'));
      await box.pressSequentially(spec.message, { delay: 10 });
      await waitText(page, (text) => text.includes(spec.selected), 'el cuadro no llegó a la consola');
      await box.evaluate((el, phrase) => {
        const area = /** @type {HTMLTextAreaElement} */ (el);
        const start = area.value.indexOf(phrase);
        area.focus();
        area.setSelectionRange(start, start + phrase.length);
      }, spec.selected);
      await shoot(page, path.join(dir, 'box'));
    } finally {
      await app.close();
    }
  },

  /** PowerShell 7 con Tab en MenuComplete: la grilla de PSReadLine se ve como menú de la app. */
  async menu(lang, home, dir) {
    const { app, page, box } = await launch(lang, home, '/usr/bin/pwsh');
    try {
      await waitText(page, (text) => text.includes('PS ~/'), 'pwsh no mostró el prompt', 40_000);
      await box.pressSequentially('Get-C', { delay: 20 });
      await box.press('Tab');
      await waitVisible(page, '.pane:not([hidden]) .menu:not([hidden])', 'la app no mostró el menú');
      await shoot(page, path.join(dir, 'menu'));
    } finally {
      await app.close();
    }
  },

  /** vim con un archivo del proyecto, en modo directo (Ctrl+Shift+D). */
  async direct(lang, home, dir) {
    const { app, page, box } = await launch(lang, home, '/bin/bash');
    try {
      await waitText(page, (text) => text.includes('ana@villotty'), 'bash no mostró el prompt');
      await box.pressSequentially('vim menu.js', { delay: 20 });
      await box.press('Enter');
      await waitText(page, (text) => text.includes('Escape'), 'vim no abrió el archivo');
      await box.press('Control+Shift+D');
      await waitVisible(page, '.pane:not([hidden]) .direct-toggle[aria-pressed="true"]', 'no entró al modo directo');
      // Unas teclas que van a vim, no al cuadro: a la línea 6 y al final de la palabra.
      await page.keyboard.type('6Ge');
      await shoot(page, path.join(dir, 'direct'));
    } finally {
      await app.close();
    }
  },
};

const only = process.argv[3]?.split(',');
for (const lang of /** @type {const} */ (['es', 'en'])) {
  const dir = path.join(outDir, lang);
  fs.mkdirSync(dir, { recursive: true });
  const home = makeHome(lang);
  console.log(`== ${lang}`);
  for (const [name, scene] of Object.entries(scenes)) {
    if (only && !only.includes(name)) continue;
    await scene(lang, home, dir);
  }
}
