import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_DIRECT_SHORTCUT,
  DEFAULT_REREAD_SHORTCUT,
  defaultSettings,
  normalizeSettings,
  sameSettings,
  settingsFromJson,
  startupView,
  windowFits,
} from './settings.ts';

test('lo vacío, lo roto y un archivo inexistente usan los valores de siempre', () => {
  const expected = defaultSettings();
  assert.deepEqual(normalizeSettings(undefined), expected);
  assert.deepEqual(normalizeSettings(null), expected);
  assert.deepEqual(normalizeSettings(0), expected);
  assert.deepEqual(normalizeSettings('no'), expected);
  assert.deepEqual(normalizeSettings([]), expected);
  assert.deepEqual(normalizeSettings({}), expected);
  assert.deepEqual(settingsFromJson(null), expected);
  assert.deepEqual(settingsFromJson(''), expected);
  assert.deepEqual(settingsFromJson('{'), expected);
  assert.deepEqual(settingsFromJson('no es json'), expected);
  assert.deepEqual(settingsFromJson('[]'), expected);
  assert.deepEqual(DEFAULT_DIRECT_SHORTCUT, { ctrl: true, alt: false, shift: true, meta: false, code: 'KeyD' });
});

test('un campo de tipo incorrecto no pisa a los que sí sirven', () => {
  const shortcut = { ctrl: true, alt: false, shift: true, meta: false, code: 'KeyM' };
  const result = normalizeSettings({
    forwardNavigation: 'sí',
    directShortcut: shortcut,
  });
  assert.equal(result.forwardNavigation, true);
  assert.deepEqual(result.directShortcut, shortcut);
});

test('Ctrl+Alt guardado en Windows o Linux vuelve al atajo de siempre', () => {
  const raw = {
    forwardNavigation: false,
    directShortcut: { ctrl: true, alt: true, shift: true, meta: false, code: 'KeyM' },
  };
  assert.deepEqual(normalizeSettings(raw, 'win32').directShortcut, DEFAULT_DIRECT_SHORTCUT);
  assert.deepEqual(normalizeSettings(raw, 'linux').directShortcut, DEFAULT_DIRECT_SHORTCUT);
  assert.equal(normalizeSettings(raw, 'win32').forwardNavigation, false);
  assert.deepEqual(normalizeSettings(raw, 'darwin').directShortcut, raw.directShortcut);
});

test('un atajo inválido vuelve al de siempre y se conserva el booleano', () => {
  const result = normalizeSettings({
    forwardNavigation: false,
    directShortcut: { ctrl: true, alt: false, shift: false, meta: false, code: 'KeyR' },
  });
  assert.equal(result.forwardNavigation, false);
  assert.deepEqual(result.directShortcut, DEFAULT_DIRECT_SHORTCUT);
});

test('un atajo a medias o con tipos raros no se acepta', () => {
  assert.deepEqual(
    normalizeSettings({ directShortcut: { ctrl: 'true', code: 'KeyD' } }).directShortcut,
    DEFAULT_DIRECT_SHORTCUT,
  );
  assert.deepEqual(
    normalizeSettings({ directShortcut: null }).directShortcut,
    DEFAULT_DIRECT_SHORTCUT,
  );
  assert.deepEqual(
    normalizeSettings({ directShortcut: { alt: true, code: 2 } }).directShortcut,
    DEFAULT_DIRECT_SHORTCUT,
  );
});

test('los campos desconocidos se ignoran y uno nuevo no rompe el archivo viejo', () => {
  const shortcut = { ctrl: false, alt: true, shift: false, meta: false, code: 'F2' };
  const result = normalizeSettings({
    forwardNavigation: false,
    directShortcut: { ...shortcut, nota: 'viejo' },
    idioma: 'es',
  });
  assert.deepEqual(result, {
    forwardNavigation: false,
    directShortcut: shortcut,
    rereadShortcut: DEFAULT_REREAD_SHORTCUT,
    lastShell: null,
    defaultShell: null,
    window: null,
    language: 'auto',
    startup: 'tabs',
    welcomeSeen: false,
    shellIntegration: true,
  });
  assert.equal('idioma' in result, false);
  assert.equal('nota' in result.directShortcut, false);
});

test('la última shell y la ventana sobreviven; lo inválido se descarta', () => {
  const lastShell = { id: 'git-bash', file: 'C:\\Git\\bash.exe' };
  const window = { x: 1.2, y: 2.8, width: 900, height: 600, maximized: true };
  const result = normalizeSettings({ lastShell, window: { ...window, extra: 1 }, idioma: 'es' });
  assert.deepEqual(result.lastShell, lastShell);
  assert.deepEqual(result.window, { x: 1, y: 3, width: 900, height: 600, maximized: true });
  assert.equal('idioma' in result, false);
  assert.equal(normalizeSettings({ window: { x: 0, y: 0, width: 100, height: 100 } }).window, null);
  assert.equal(normalizeSettings({ lastShell: { id: '', file: 'a' } }).lastShell, null);
  assert.equal(normalizeSettings({ lastShell: { id: 'custom:C:\\a.exe', file: '  ' } }).lastShell, null);
  assert.equal(normalizeSettings({ lastShell: { id: 'custom:C:\\a.exe', file: '' } }).lastShell, null);
});

test('la consola por defecto sigue las reglas de la última; sin el campo es «la última»', () => {
  const defaultShell = { id: 'custom:D:\\tools\\nu.exe', file: 'D:\\tools\\nu.exe' };
  assert.deepEqual(normalizeSettings({ defaultShell: { ...defaultShell, extra: 1 } }).defaultShell, defaultShell);
  assert.deepEqual(settingsFromJson(JSON.stringify({ defaultShell })).defaultShell, defaultShell);
  assert.equal(settingsFromJson('{"forwardNavigation":false,"lastShell":{"id":"cmd","file":"cmd.exe"}}').defaultShell, null);
  assert.equal(normalizeSettings({ defaultShell: null }).defaultShell, null);
  assert.equal(normalizeSettings({ defaultShell: 'cmd' }).defaultShell, null);
  assert.equal(normalizeSettings({ defaultShell: { id: '', file: 'a' } }).defaultShell, null);
  assert.equal(normalizeSettings({ defaultShell: { id: 'custom:C:\\a.exe', file: ' ' } }).defaultShell, null);
  assert.equal(normalizeSettings({ defaultShell: { id: 'cmd', file: 3 } }).defaultShell, null);
  assert.equal(normalizeSettings({ defaultShell: { id: 'x'.repeat(2049), file: '' } }).defaultShell, null);
  assert.equal(normalizeSettings({ lastShell: defaultShell }).defaultShell, null);
});

test('la ventana se restaura sólo si entra en alguna pantalla', () => {
  const placement = { x: 10, y: 20, width: 800, height: 500, maximized: false };
  const main = [{ x: 0, y: 0, width: 1920, height: 1080 }];
  assert.equal(windowFits(placement, main), true);
  assert.equal(windowFits({ ...placement, x: 1700 }, main), false);
  assert.equal(windowFits({ ...placement, x: -1000 }, main), false);
  assert.equal(windowFits({ ...placement, x: -1500 }, [{ x: -1920, y: 0, width: 1920, height: 1080 }]), true);
  assert.equal(windowFits(placement, []), false);
});

test('sameSettings mira la shell y la ventana además del atajo', () => {
  const base = defaultSettings();
  assert.equal(sameSettings(base, defaultSettings()), true);
  assert.equal(sameSettings(base, { ...base, forwardNavigation: false }), false);
  assert.equal(sameSettings(base, { ...base, lastShell: { id: 'cmd', file: 'cmd.exe' } }), false);
  assert.equal(sameSettings(base, { ...base, defaultShell: { id: 'cmd', file: 'cmd.exe' } }), false);
  assert.equal(sameSettings(
    { ...base, defaultShell: { id: 'cmd', file: 'cmd.exe' } },
    { ...base, defaultShell: { id: 'cmd', file: 'cmd.exe' } },
  ), true);
  assert.equal(sameSettings(base, {
    ...base,
    window: { x: 0, y: 0, width: 800, height: 600, maximized: false },
  }), false);
});

test('sin idioma el archivo viejo queda en automático y uno inválido también', () => {
  assert.equal(normalizeSettings({}).language, 'auto');
  assert.equal(settingsFromJson('{"forwardNavigation":false}').language, 'auto');
  assert.equal(normalizeSettings({ language: 'es' }).language, 'es');
  assert.equal(normalizeSettings({ language: 'en' }).language, 'en');
  assert.equal(normalizeSettings({ language: 'auto' }).language, 'auto');
  assert.equal(normalizeSettings({ language: 'fr' }).language, 'auto');
  assert.equal(normalizeSettings({ language: 'ES' }).language, 'auto');
  const spanish = normalizeSettings({ language: 'es' });
  const english = normalizeSettings({ language: 'en' });
  assert.equal(sameSettings(spanish, english), false);
  assert.equal(sameSettings(spanish, normalizeSettings({ language: 'es' })), true);
});

test('F5 sin modificadores sobrevive en un archivo viejo', () => {
  const parsed = settingsFromJson('{"directShortcut":{"code":"F5"},"tema":1}');
  assert.equal(parsed.forwardNavigation, true);
  assert.deepEqual(parsed.directShortcut, { ctrl: false, alt: false, shift: false, meta: false, code: 'F5' });
});

test('«Al abrir» y la pantalla de inicio: lo que falta o no sirve vuelve al valor de siempre', () => {
  const base = defaultSettings();
  assert.equal(base.startup, 'tabs');
  assert.equal(base.welcomeSeen, false);
  assert.equal(normalizeSettings({ startup: 'home' }).startup, 'home');
  assert.equal(normalizeSettings({ startup: 'console' }).startup, 'console');
  assert.equal(normalizeSettings({ startup: 'tabs' }).startup, 'tabs');
  assert.equal(normalizeSettings({ startup: 'Home' }).startup, 'tabs');
  assert.equal(normalizeSettings({ startup: true }).startup, 'tabs');
  assert.equal(normalizeSettings({ welcomeSeen: true }).welcomeSeen, true);
  assert.equal(normalizeSettings({ welcomeSeen: 'true' }).welcomeSeen, false);
  assert.equal(normalizeSettings({ welcomeSeen: 1 }).welcomeSeen, false);
  // Un archivo de antes de esta etapa cuenta como primera vez.
  const old = settingsFromJson('{"forwardNavigation":false,"lastShell":{"id":"cmd","file":"cmd.exe"}}');
  assert.equal(old.startup, 'tabs');
  assert.equal(old.welcomeSeen, false);
  assert.equal(sameSettings(base, { ...base, startup: 'home' }), false);
  assert.equal(sameSettings(base, { ...base, welcomeSeen: true }), false);
  assert.equal(sameSettings({ ...base, startup: 'home', welcomeSeen: true }, { ...base, startup: 'home', welcomeSeen: true }), true);
});

test('al arrancar: la primera vez la pantalla de inicio y después lo que diga «Al abrir»', () => {
  assert.equal(startupView({ startup: 'console', welcomeSeen: false }), 'home');
  assert.equal(startupView({ startup: 'home', welcomeSeen: false }), 'home');
  assert.equal(startupView({ startup: 'console', welcomeSeen: true }), 'console');
  assert.equal(startupView({ startup: 'home', welcomeSeen: true }), 'home');
  assert.equal(startupView({ startup: 'tabs', welcomeSeen: false }), 'home');
  assert.equal(startupView({ startup: 'tabs', welcomeSeen: true }), 'tabs');
  assert.equal(startupView(defaultSettings()), 'home');
  assert.equal(startupView(settingsFromJson('{"welcomeSeen":true}')), 'tabs');
  assert.equal(startupView(settingsFromJson('{"welcomeSeen":true,"startup":"console"}')), 'console');
  assert.equal(startupView(settingsFromJson('{"welcomeSeen":true,"startup":"home"}')), 'home');
});

test('el atajo de releer: Ctrl+Shift+R por defecto, se guarda y nunca queda igual al del modo directo', () => {
  assert.deepEqual(defaultSettings().rereadShortcut, DEFAULT_REREAD_SHORTCUT);
  const f9 = { ctrl: false, alt: false, shift: false, meta: false, code: 'F9' };
  assert.deepEqual(normalizeSettings({ rereadShortcut: f9 }).rereadShortcut, f9);
  // Un archivo viejo, sin el campo, queda con el de fábrica.
  assert.deepEqual(normalizeSettings({ forwardNavigation: false }).rereadShortcut, DEFAULT_REREAD_SHORTCUT);
  // Iguales a mano: gana el del modo directo y el de releer vuelve al de fábrica.
  assert.deepEqual(normalizeSettings({ directShortcut: f9, rereadShortcut: f9 }).rereadShortcut, DEFAULT_REREAD_SHORTCUT);
  // Si el de fábrica es justo el del modo directo, el de releer toma el otro.
  const taken = normalizeSettings({ directShortcut: DEFAULT_REREAD_SHORTCUT });
  assert.deepEqual(taken.directShortcut, DEFAULT_REREAD_SHORTCUT);
  assert.deepEqual(taken.rereadShortcut, DEFAULT_DIRECT_SHORTCUT);
  assert.equal(sameSettings(defaultSettings(), { ...defaultSettings(), rereadShortcut: f9 }), false);
});

test('la integración con la shell: encendida por defecto y también en un archivo viejo', () => {
  const base = defaultSettings();
  assert.equal(base.shellIntegration, true);
  assert.equal(settingsFromJson('{"forwardNavigation":false}').shellIntegration, true);
  assert.equal(normalizeSettings({ shellIntegration: false }).shellIntegration, false);
  assert.equal(normalizeSettings({ shellIntegration: 'no' }).shellIntegration, true);
  assert.equal(sameSettings(base, { ...base, shellIntegration: false }), false);
});
