import { test } from 'node:test';
import assert from 'node:assert/strict';
import xtermHeadless from '@xterm/headless';
import type { ParserLike } from './snapshot.ts';
import { trackWin32InputMode, win32KeySequence, type Win32KeyEvent } from './win32-input.ts';

const { Terminal } = xtermHeadless;

function key(code: string, extra: Partial<Win32KeyEvent> = {}): Win32KeyEvent {
  return {
    code,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    altGraph: false,
    numLock: false,
    capsLock: false,
    ...extra,
  };
}

test('Ctrl+Enter: VK_RETURN con Ctrl y el carácter \\n, bajada y subida', () => {
  assert.equal(
    win32KeySequence(key('Enter', { ctrlKey: true })),
    '\x1b[13;28;10;1;8;1_\x1b[13;28;10;0;8;1_',
  );
});

test('Shift+Enter conserva \\r y marca Shift', () => {
  assert.equal(
    win32KeySequence(key('Enter', { shiftKey: true })),
    '\x1b[13;28;13;1;16;1_\x1b[13;28;13;0;16;1_',
  );
});

test('Ctrl+Shift+Enter no tiene carácter, como en Windows', () => {
  assert.equal(
    win32KeySequence(key('Enter', { ctrlKey: true, shiftKey: true })),
    '\x1b[13;28;0;1;24;1_\x1b[13;28;0;0;24;1_',
  );
});

test('el Enter del teclado numérico es tecla extendida; Bloq Num y Bloq Mayús van en el estado', () => {
  assert.equal(
    win32KeySequence(key('NumpadEnter', { ctrlKey: true, numLock: true, capsLock: true })),
    '\x1b[13;28;10;1;424;1_\x1b[13;28;10;0;424;1_',
  );
});

test('las teclas que VT ya distingue siguen como siempre', () => {
  assert.equal(win32KeySequence(key('Enter')), null);
  assert.equal(win32KeySequence(key('Enter', { altKey: true })), null);
  assert.equal(win32KeySequence(key('KeyA', { ctrlKey: true })), null);
  assert.equal(win32KeySequence(key('Tab', { shiftKey: true })), null);
});

test('AltGr (Ctrl+Alt) y Meta no se tocan', () => {
  assert.equal(win32KeySequence(key('Enter', { ctrlKey: true, altKey: true })), null);
  assert.equal(win32KeySequence(key('Enter', { ctrlKey: true, altGraph: true })), null);
  assert.equal(win32KeySequence(key('Enter', { ctrlKey: true, metaKey: true })), null);
});

function write(term: InstanceType<typeof Terminal>, data: string): Promise<void> {
  return new Promise((resolve) => term.write(data, resolve));
}

test('el modo se sigue con CSI ? 9001 h / l, también junto a otros modos', async () => {
  const term = new Terminal({ cols: 20, rows: 4, allowProposedApi: true });
  const mode = trackWin32InputMode(term as unknown as { parser: ParserLike });
  assert.equal(mode.enabled, false);
  // Lo que ConPTY manda al arrancar.
  await write(term, '\x1b[?9001h\x1b[?1004h');
  assert.equal(mode.enabled, true);
  await write(term, '\x1b[?9001l');
  assert.equal(mode.enabled, false);
  await write(term, '\x1b[?1004;9001h');
  assert.equal(mode.enabled, true);
  // Otros modos no lo tocan, y xterm.js sigue manejando los suyos.
  await write(term, '\x1b[?25l\x1b[?2004h');
  assert.equal(mode.enabled, true);
  assert.equal(term.modes.bracketedPasteMode, true);
  mode.reset();
  assert.equal(mode.enabled, false);
  mode.dispose();
  term.dispose();
});
