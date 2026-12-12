import assert from 'node:assert/strict';
import { test } from 'node:test';
import { supportLinkIds, supportUrl } from './support.ts';

test('cada id conocido tiene su URL', () => {
  assert.deepEqual(supportLinkIds, ['star', 'bug', 'sponsor', 'contact']);
  assert.equal(supportUrl('sponsor'), 'https://github.com/sponsors/EzeVillo');
  assert.equal(supportUrl('contact'), 'mailto:ezevillodev@gmail.com');
});

test('lo que no es un id conocido no abre nada', () => {
  assert.equal(supportUrl('https://example.com'), null);
  assert.equal(supportUrl('toString'), null);
  assert.equal(supportUrl('__proto__'), null);
  assert.equal(supportUrl(42), null);
});
