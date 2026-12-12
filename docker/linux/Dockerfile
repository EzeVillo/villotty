# Villotty en Linux, dentro de Docker. Uso: `npm run test:linux`.
#
# La imagen instala las dependencias con `npm ci` en Linux: node-pty no trae
# binarios para Linux y se compila acá, y Electron baja su binario de Linux.
# Por eso el contenedor no puede usar el node_modules de Windows.
# Esa capa queda en caché mientras no cambien package.json ni package-lock.json.

FROM node:24-bookworm

# build-essential y python3: node-gyp compila node-pty.
# xvfb y xauth: pantalla virtual para abrir Electron sin monitor.
# El resto son las bibliotecas que Electron (Chromium) carga al arrancar.
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    build-essential python3 \
    xvfb xauth \
    libgtk-3-0 libnss3 libasound2 libgbm1 libxss1 libxtst6 libatk-bridge2.0-0 \
    libdrm2 libxkbcommon0 libxshmfence1 libsecret-1-0 \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
RUN chown node:node /app
USER node

# La consola por defecto de la app es $SHELL (ver src/core/shells.ts).
ENV SHELL=/bin/bash

COPY --chown=node:node package.json package-lock.json ./
# `npm ci` corre el postinstall del proyecto.
COPY --chown=node:node scripts/postinstall.mjs scripts/
# Electron 45 no baja su binario al instalar sino al primer uso: se baja
# ahora para que quede en la imagen y no en cada corrida.
RUN npm ci && node node_modules/electron/install.js

COPY --chown=node:node . .

CMD ["bash", "docker/linux/run.sh"]
