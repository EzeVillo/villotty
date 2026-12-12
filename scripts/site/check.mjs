// Verifica la landing: arma dist/site y revisa lo que se puede romper sin que
// se note a simple vista. Uso: `npm run site:check` (también en la CI).
//
// - Español e inglés tienen las mismas claves.
// - No quedan marcadores sin llenar.
// - Todo lo enlazado con ruta local existe en dist/site.
// - Sin estilos ni scripts en línea: la CSP de site/public/_headers los bloquea.
// - Cada imagen tiene alt, y el ancho y alto declarados son los del archivo.
// - Los enlaces de descarga son los nombres que arma electron-builder.yml.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { copy } from '../../site/src/copy.mjs';
import { build } from './build.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const problems = [];
const fail = (message) => problems.push(message);

// Claves
function keysOf(value, prefix = '') {
  if (Array.isArray(value) || typeof value !== 'object' || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, inner]) => keysOf(inner, prefix ? `${prefix}.${key}` : key));
}
const es = new Set(keysOf(copy.es));
const en = new Set(keysOf(copy.en));
for (const key of es) if (!en.has(key)) fail(`falta en inglés: ${key}`);
for (const key of en) if (!es.has(key)) fail(`sobra en inglés (no está en español): ${key}`);
if (copy.es['copy.lines'].length !== copy.en['copy.lines'].length) fail('copy.lines tiene otro largo en cada idioma');

// Nombres de los instaladores, según electron-builder.yml
function artifactNames() {
  const yml = fs.readFileSync(path.join(root, 'electron-builder.yml'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const productName = /^productName:\s*(.+)$/m.exec(yml)?.[1]?.trim() ?? pkg.name;
  const section = (name) => {
    const match = new RegExp(`^${name}:\\n((?:[ \\t]+.*\\n?)*)`, 'm').exec(yml);
    return /artifactName:\s*(.+)/.exec(match?.[1] ?? '')?.[1]?.trim();
  };
  const fill = (pattern, arch, ext) =>
    pattern.replace('${productName}', productName).replace('${name}', pkg.name).replace('${arch}', arch).replace('${ext}', ext);
  const names = [];
  const add = (pattern, arches, ext) => {
    if (!pattern) return fail(`electron-builder.yml no fija el nombre de los .${ext}`);
    for (const arch of arches) names.push(fill(pattern, arch, ext));
  };
  add(section('nsis'), ['x64'], 'exe');
  add(section('win'), ['x64'], 'zip');
  add(section('dmg'), ['arm64', 'x64'], 'dmg');
  // electron-builder nombra la arquitectura x64 como x86_64 en AppImage y amd64 en .deb.
  add(section('appImage'), ['x86_64'], 'AppImage');
  add(section('deb'), ['amd64'], 'deb');
  return new Set(names);
}

/** Ancho y alto de un .webp (VP8 o VP8L) o .png; null si no se reconoce. */
function imageSize(file) {
  const b = fs.readFileSync(file);
  if (b.toString('ascii', 12, 16) === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  if (b.toString('ascii', 12, 16) === 'VP8L') {
    const bits = b.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  }
  if (b.toString('ascii', 1, 4) === 'PNG') return [b.readUInt32BE(16), b.readUInt32BE(20)];
  return null;
}

const out = await build();
const expected = artifactNames();
const linked = new Set();

for (const [lang, file] of [['en', 'index.html'], ['es', path.join('es', 'index.html')], [null, '404.html']]) {
  const full = path.join(out, file);
  if (!fs.existsSync(full)) {
    fail(`no se generó ${file}`);
    continue;
  }
  const html = fs.readFileSync(full, 'utf8');
  const where = file.replace(/\\/g, '/');
  if (lang && !html.includes(`<html lang="${lang}">`)) fail(`${where}: lang no es ${lang}`);
  if (/\{\{[thv]:/.test(html)) fail(`${where}: quedó un marcador sin llenar`);
  if (/\sstyle="/.test(html)) fail(`${where}: estilo en línea (la CSP lo bloquea)`);
  for (const [, attrs, body] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
    const data = /type="application\/(?:ld\+)?json"/.test(attrs);
    if (!data && !/\ssrc="/.test(attrs)) fail(`${where}: script en línea (la CSP lo bloquea)`);
    if (data) {
      try {
        JSON.parse(body);
      } catch {
        fail(`${where}: un bloque JSON no se puede leer`);
      }
    }
  }
  for (const [img] of html.matchAll(/<img\b[^>]*>/g)) {
    if (!/\salt="/.test(img)) fail(`${where}: imagen sin alt: ${img}`);
    const src = /\ssrc="(\/[^"]+\.(?:webp|png))"/.exec(img)?.[1];
    const width = /\swidth="(\d+)"/.exec(img)?.[1];
    const height = /\sheight="(\d+)"/.exec(img)?.[1];
    if (src && width && height && fs.existsSync(path.join(out, src))) {
      const size = imageSize(path.join(out, src));
      if (size && (size[0] !== Number(width) || size[1] !== Number(height))) {
        fail(`${where}: ${src} mide ${size[0]}×${size[1]}, no ${width}×${height}`);
      }
    }
  }
  for (const [, url] of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
    if (url.startsWith('/')) {
      const clean = url.split(/[?#]/)[0];
      const target = path.join(out, clean);
      const ok = clean.endsWith('/') ? fs.existsSync(path.join(target, 'index.html')) : fs.existsSync(target);
      if (!ok) fail(`${where}: no existe ${url}`);
    }
    const download = /^https:\/\/github\.com\/EzeVillo\/villotty\/releases\/latest\/download\/(.+)$/.exec(url);
    if (download) {
      linked.add(download[1]);
      if (!expected.has(download[1])) fail(`${where}: ${download[1]} no es un nombre de electron-builder.yml`);
    }
  }
  for (const [, url] of html.matchAll(/content="(https:\/\/villotty\.ezevillo\.com\/[^"]+\.png)"/g)) {
    const file = path.join(out, new URL(url).pathname);
    if (!fs.existsSync(file)) fail(`${where}: no existe la imagen ${url}`);
    else if (imageSize(file)?.join('×') !== '2400×1260') fail(`${where}: ${url} no mide 2400×1260`);
  }
}
for (const name of expected) if (!linked.has(name)) fail(`la landing no enlaza ${name}`);

if (problems.length > 0) {
  console.error(problems.map((problem) => `✖ ${problem}`).join('\n'));
  process.exit(1);
}
console.log(`Landing verificada: ${path.relative(root, out)} (${linked.size} descargas)`);
