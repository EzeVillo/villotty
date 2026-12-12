#!/usr/bin/env bash
# Lo que corre el contenedor de docker/linux/Dockerfile: tipos, pruebas del
# núcleo, build y las pruebas de la app real (e2e/: humo e interfaz) bajo una
# pantalla virtual. Con VILLOTTY_DIST=1 además empaqueta (AppImage y .deb) en
# release/ y repite esas pruebas con la app empaquetada.
set -euo pipefail

echo '== tsc'
npx tsc -p .

echo '== pruebas del núcleo'
npm test

echo '== build'
npm run build

echo '== prueba de humo (xvfb)'
xvfb-run -a --server-args='-screen 0 1280x800x24' npm run test:e2e

if [ "${VILLOTTY_DIST:-0}" = 1 ]; then
  echo '== empaquetado'
  npx electron-builder --linux --publish never
  dpkg-deb --info release/villotty_amd64.deb | grep -E 'Package|Version|Maintainer|Homepage'
  echo '== prueba de humo (app empaquetada)'
  VILLOTTY_E2E_EXECUTABLE=release/linux-unpacked/villotty \
    xvfb-run -a --server-args='-screen 0 1280x800x24' npm run test:e2e
fi
