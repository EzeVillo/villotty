// Escribe el update.json de un release (lo sube el job «release» de la CI
// junto con los instaladores). La app lo lee para saber si hay una versión
// nueva y si es obligatoria (src/core/updates.ts).
//
// `version` sale de package.json; `minimumVersion`, de "villotty.minimumVersion"
// en package.json: la versión más vieja que se puede seguir usando. Para que
// un release sea obligatorio, se pone ahí su misma versión antes del tag.
//
// Uso: node scripts/release/update-json.ts [archivo]   (por defecto release/update.json)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareVersions, isVersion, readUpdatePolicy } from '../../src/core/updates.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
  version?: unknown;
  villotty?: { minimumVersion?: unknown };
};

const version = pkg.version;
const minimumVersion = pkg.villotty?.minimumVersion ?? '0.0.0';
if (!isVersion(version)) throw new Error(`package.json: versión inválida (${String(version)})`);
if (!isVersion(minimumVersion)) throw new Error(`package.json: villotty.minimumVersion inválida (${String(minimumVersion)})`);
if ((compareVersions(minimumVersion, version) ?? 1) > 0) {
  throw new Error(`villotty.minimumVersion (${minimumVersion}) es más nueva que la versión (${version})`);
}

const policy = readUpdatePolicy({ version, minimumVersion });
if (!policy) throw new Error('update.json inválido');
const out = path.resolve(root, process.argv[2] ?? 'release/update.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, `${JSON.stringify(policy, null, 2)}\n`, 'utf8');
console.log(`${path.relative(root, out)}: ${JSON.stringify(policy)}`);
