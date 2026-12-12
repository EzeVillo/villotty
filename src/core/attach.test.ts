import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isStalePastedImage,
  padInsertion,
  PASTED_IMAGE_MAX_AGE_MS,
  pastedImageName,
  pathsText,
  pathStyleFor,
  shellPath,
} from './attach.ts';

test('el estilo de ruta sale de la shell, no del programa', () => {
  assert.equal(pathStyleFor('win32', 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'), 'windows');
  assert.equal(pathStyleFor('win32', 'C:\\Program Files\\PowerShell\\7\\pwsh.exe'), 'windows');
  assert.equal(pathStyleFor('win32', 'C:\\Windows\\System32\\cmd.exe'), 'windows');
  assert.equal(pathStyleFor('win32', 'C:\\Program Files\\Git\\bin\\bash.exe'), 'msys');
  assert.equal(pathStyleFor('win32', 'C:\\msys64\\usr\\bin\\ZSH.EXE'), 'msys');
  assert.equal(pathStyleFor('win32', 'C:\\Windows\\System32\\wsl.exe'), 'wsl');
  assert.equal(pathStyleFor('darwin', '/bin/zsh'), 'posix');
  assert.equal(pathStyleFor('linux', '/usr/bin/fish'), 'posix');
});

test('PowerShell y CMD: comillas dobles sólo si hacen falta', () => {
  assert.equal(shellPath('C:\\Users\\eze\\AppData\\Local\\Temp\\villotty\\a.png', 'windows'),
    'C:\\Users\\eze\\AppData\\Local\\Temp\\villotty\\a.png');
  assert.equal(shellPath('C:\\Users\\eze\\Mis fotos\\a.png', 'windows'), '"C:\\Users\\eze\\Mis fotos\\a.png"');
  assert.equal(shellPath('C:\\x\\a&b.png', 'windows'), '"C:\\x\\a&b.png"');
  assert.equal(shellPath('C:\\x\\(1).png', 'windows'), '"C:\\x\\(1).png"');
});

test('bash de Windows: barras normales', () => {
  assert.equal(shellPath('C:\\Users\\eze\\a.png', 'msys'), 'C:/Users/eze/a.png');
  assert.equal(shellPath('C:\\Users\\eze\\Mis fotos\\a.png', 'msys'), "'C:/Users/eze/Mis fotos/a.png'");
});

test('WSL: la unidad pasa a /mnt y las rutas de la distro quedan como son adentro', () => {
  assert.equal(shellPath('C:\\Users\\eze\\a.png', 'wsl'), '/mnt/c/Users/eze/a.png');
  assert.equal(shellPath('D:\\Datos\\b c.txt', 'wsl'), "'/mnt/d/Datos/b c.txt'");
  assert.equal(shellPath('\\\\wsl$\\Ubuntu\\home\\eze\\a.png', 'wsl'), '/home/eze/a.png');
  assert.equal(shellPath('\\\\wsl.localhost\\Debian\\tmp\\x', 'wsl'), '/tmp/x');
});

test('Mac y Linux: comillas simples, con la comilla simple escapada', () => {
  assert.equal(shellPath('/home/eze/a.png', 'posix'), '/home/eze/a.png');
  assert.equal(shellPath('/Users/eze/Captura de pantalla.png', 'posix'), "'/Users/eze/Captura de pantalla.png'");
  assert.equal(shellPath("/tmp/it's.png", 'posix'), "'/tmp/it'\\''s.png'");
  // Una barra invertida en un nombre de Linux es parte del nombre.
  assert.equal(shellPath('/tmp/a\\b', 'posix'), "'/tmp/a\\b'");
});

test('varias rutas van separadas por un espacio', () => {
  assert.equal(pathsText(['/a.png', '/b c.png'], 'posix'), "/a.png '/b c.png'");
});

test('lo insertado no queda pegado a las palabras de al lado', () => {
  assert.equal(padInsertion('/a.png', '', ''), '/a.png ');
  assert.equal(padInsertion('/a.png', 'mirá', ''), ' /a.png ');
  assert.equal(padInsertion('/a.png', 'mirá ', ''), '/a.png ');
  assert.equal(padInsertion('/a.png', 'mirá ', ' y decime'), '/a.png');
  assert.equal(padInsertion('/a.png', 'mirá ', 'y decime'), '/a.png ');
  assert.equal(padInsertion('/a.png', 'línea\n', ''), '/a.png ');
});

test('nombre de una imagen pegada', () => {
  const at = new Date(2026, 11, 10, 9, 5, 7, 42);
  assert.equal(pastedImageName(at), 'villotty-20261210-090507-042.png');
  assert.equal(pastedImageName(at, 2), 'villotty-20261210-090507-042-2.png');
});

test('sólo se borran imágenes pegadas por Villotty y viejas', () => {
  const now = Date.UTC(2026, 11, 10);
  const old = now - PASTED_IMAGE_MAX_AGE_MS - 1;
  assert.equal(isStalePastedImage('villotty-20261201-090507-042.png', old, now), true);
  assert.equal(isStalePastedImage('villotty-20261201-090507-042-1.png', old, now), true);
  assert.equal(isStalePastedImage('villotty-20261209-090507-042.png', now - 1000, now), false);
  assert.equal(isStalePastedImage('otra-cosa.png', old, now), false);
  assert.equal(isStalePastedImage('villotty-20261201-090507-042.txt', old, now), false);
});
