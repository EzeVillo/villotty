// Saca las capturas de la landing en Docker y las copia a site/public/img/.
//
//   npm run site:capture              todas las escenas
//   npm run site:capture -- menu,box  sólo esas
//
// Arma villotty-linux (docker/linux/Dockerfile) y encima villotty-capture
// (docker/capture/Dockerfile). Funciona igual desde PowerShell, cmd o bash.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const target = path.join(root, 'site', 'public', 'img');
const name = `villotty-capture-${process.pid}`;
const only = process.argv[2];

const docker = (args) => execFileSync('docker', args, { cwd: root, stdio: 'inherit' });

docker(['build', '-q', '-f', 'docker/linux/Dockerfile', '-t', 'villotty-linux', '.']);
docker(['build', '-q', '-f', 'docker/capture/Dockerfile', '-t', 'villotty-capture', '.']);
const command = ['xvfb-run', '-a', '--server-args=-screen 0 2400x1600x24', 'node', 'scripts/site/capture.mjs', '/app/site-capture'];
if (only) command.push(only);
try {
  docker(['run', '--name', name, '--init', '--hostname', 'villotty', 'villotty-capture', ...command]);
  fs.mkdirSync(target, { recursive: true });
  docker(['cp', `${name}:/app/site-capture/.`, target]);
} finally {
  execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
}
console.log(`Capturas en ${path.relative(root, target)}`);
