import assert from 'node:assert/strict';
import { test } from 'node:test';
import { en } from './en.ts';
import { es } from './es.ts';
import { resolveLanguage, translate } from './index.ts';

test('inglés tiene exactamente las mismas claves que el español', () => {
  const spanish = Object.keys(es).sort();
  const english = Object.keys(en).sort();
  assert.deepEqual(english, spanish);
  for (const key of spanish) {
    assert.notEqual(es[key as keyof typeof es], '');
    assert.notEqual(en[key as keyof typeof en], '');
  }
});

test('los dos idiomas usan los mismos huecos {nombre}', () => {
  const holes = (text: string) => [...text.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map((match) => match[1]).sort();
  for (const key of Object.keys(es) as (keyof typeof es)[]) {
    assert.deepEqual(holes(en[key]), holes(es[key]));
  }
});

test('translate reemplaza {nombre} y deja quieto un hueco sin dato', () => {
  assert.equal(
    translate('es', 'shell.ended', { code: 0 }),
    'La consola terminó (código 0). Elegí una shell para abrir otra.',
  );
  assert.equal(
    translate('en', 'shell.ended', { code: 3 }),
    'The shell exited (code 3). Pick a shell to open another.',
  );
  assert.equal(
    translate('en', 'shell.customNamed', { name: 'nu.exe' }),
    'Custom (nu.exe)',
  );
  assert.equal(translate('es', 'shell.ended'), 'La consola terminó (código {code}). Elegí una shell para abrir otra.');
  assert.equal(translate('es', 'app.windowTitle', { title: 'Git Bash' }), 'Git Bash — Villotty');
});

test('una clave desconocida se devuelve tal cual', () => {
  assert.equal(translate('es', 'no.existe'), 'no.existe');
  assert.equal(translate('en', 'no.existe', { nombre: 'a' }), 'no.existe');
});

test('automático sigue el idioma del sistema y una elección fija no', () => {
  assert.equal(resolveLanguage('auto', 'es'), 'es');
  assert.equal(resolveLanguage('auto', 'es-AR'), 'es');
  assert.equal(resolveLanguage('auto', 'ES-mx'), 'es');
  assert.equal(resolveLanguage('auto', 'en-US'), 'en');
  assert.equal(resolveLanguage('auto', 'fr'), 'en');
  assert.equal(resolveLanguage('auto', ''), 'en');
  assert.equal(resolveLanguage('en', 'es-AR'), 'en');
  assert.equal(resolveLanguage('es', 'en-US'), 'es');
});
