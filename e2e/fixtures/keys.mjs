// Programa de prueba de e2e/ui.test.ts: muestra en hexadecimal lo que le
// llega por la entrada, un renglón por lectura. No imita a ningún programa.
//
//   node keys.mjs
//
// En Windows Node lee eventos de consola (ReadConsoleInput) y los pasa a
// bytes: Ctrl+Enter llega como 0a y Enter como 0d. q termina.

process.stdin.setRawMode(true);
process.stdin.resume();
process.stdout.write('teclas listas\r\n');
process.stdin.on('data', (chunk) => {
  const text = chunk.toString('utf8');
  process.stdout.write(`recibido: ${Buffer.from(text, 'utf8').toString('hex')}\r\n`);
  if (text === 'q') process.exit(0);
});
