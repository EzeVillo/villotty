// Busca texto visible en español que no pasó por el diccionario.
// Mira src/renderer y src/main: literales con tildes o ¿ ¡ ñ, fuera de comentarios.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const MARK = /[áéíóúüñÁÉÍÓÚÜÑ¿¡]/;

test('un comentario no cuenta y un literal sí', () => {
  const ts = stripComments("// configuración\nconst a = 'pestaña';\n/* ñ */\nconst b = `evalúa`;", 'ts');
  assert.match(ts, /pestaña/);
  assert.match(ts, /evalúa/);
  assert.doesNotMatch(ts, /configuración/);
  assert.equal(ts.includes('ñ */') || ts.includes('/* ñ'), false);
  const html = stripComments('<!-- configuración --><button>Configuración</button>', 'html');
  assert.match(html, /Configuración/);
  assert.doesNotMatch(html, /<!--/);
});

test('renderer y main no dejan español visible fuera del diccionario', () => {
  const hits: string[] = [];
  for (const dir of ['src/renderer', 'src/main']) {
    for (const file of walk(path.join(ROOT, dir))) {
      const kind = file.endsWith('.html') ? 'html' : file.endsWith('.css') ? 'css' : 'ts';
      const source = stripComments(fs.readFileSync(file, 'utf8'), kind);
      const lines = source.split(/\r?\n/);
      lines.forEach((line, index) => {
        if (!MARK.test(line)) return;
        const rel = path.relative(ROOT, file);
        hits.push(`${rel}:${index + 1}: ${line.trim()}`);
      });
    }
  }
  assert.deepEqual(hits, []);
});

function walk(dir: string): string[] {
  const found: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...walk(full));
    else if (/\.(ts|html|css)$/.test(entry.name)) found.push(full);
  }
  return found;
}

/** Deja el código y los literales; los comentarios quedan en blanco, con los saltos de línea. */
export function stripComments(source: string, kind: 'ts' | 'html' | 'css'): string {
  if (kind === 'html') return stripHtmlComments(source);
  if (kind === 'css') return stripBlockComments(source);
  return stripTsComments(source);
}

function stripHtmlComments(source: string): string {
  let out = '';
  for (let i = 0; i < source.length; i += 1) {
    if (source.startsWith('<!--', i)) {
      const end = source.indexOf('-->', i + 4);
      const stop = end === -1 ? source.length : end + 3;
      out += blank(source.slice(i, stop));
      i = stop - 1;
      continue;
    }
    out += source[i];
  }
  return out;
}

function stripBlockComments(source: string): string {
  let out = '';
  for (let i = 0; i < source.length; i += 1) {
    if (source.startsWith('/*', i)) {
      const end = source.indexOf('*/', i + 2);
      const stop = end === -1 ? source.length : end + 2;
      out += blank(source.slice(i, stop));
      i = stop - 1;
      continue;
    }
    out += source[i];
  }
  return out;
}

function stripTsComments(source: string): string {
  let out = '';
  let i = 0;
  while (i < source.length) {
    const ch = source[i] ?? '';
    if (ch === '/' && source[i + 1] === '/') {
      const end = lineEnd(source, i);
      out += blank(source.slice(i, end));
      i = end;
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      const stop = end === -1 ? source.length : end + 2;
      out += blank(source.slice(i, stop));
      i = stop;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const end = stringEnd(source, i);
      out += source.slice(i, end);
      i = end;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function stringEnd(source: string, start: number): number {
  const quote = source[start];
  let i = start + 1;
  while (i < source.length) {
    const ch = source[i] ?? '';
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === quote) return i + 1;
    if (quote === '`' && ch === '$' && source[i + 1] === '{') {
      i = templateExprEnd(source, i + 2);
      continue;
    }
    i += 1;
  }
  return source.length;
}

/** Código dentro de `${ ... }` de una plantilla, con anidación de llaves. */
function templateExprEnd(source: string, start: number): number {
  let depth = 1;
  let i = start;
  while (i < source.length && depth > 0) {
    const ch = source[i] ?? '';
    if (ch === '/' && (source[i + 1] === '/' || source[i + 1] === '*')) {
      const skipped = stripOneComment(source, i);
      i = skipped;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      i = stringEnd(source, i);
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') depth -= 1;
    i += 1;
  }
  return i;
}

function stripOneComment(source: string, start: number): number {
  if (source[start + 1] === '/') return lineEnd(source, start);
  const end = source.indexOf('*/', start + 2);
  return end === -1 ? source.length : end + 2;
}

function lineEnd(source: string, start: number): number {
  const end = source.indexOf('\n', start);
  return end === -1 ? source.length : end;
}

function blank(text: string): string {
  return text.replace(/[^\n]/g, ' ');
}
