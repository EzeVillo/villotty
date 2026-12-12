# Medición del menú de sugerencias con programas de Linux. Uso:
#
#   docker build -f docker/measure/Dockerfile -t villotty-measure .
#   docker run --rm --init villotty-measure
#
# Corre scripts/measure/suggestions.ts con zsh (menu select), fish, fzf, bash,
# less, nano, Python y programas mínimos hechos con bibliotecas de prompts que
# usan muchas herramientas de consola (Inquirer, Clack, Enquirer, prompts).
# No hace falta Electron: sólo node-pty, que se compila acá.

FROM node:24-bookworm

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    build-essential python3 zsh fish fzf less nano \
  && rm -rf /var/lib/apt/lists/*

# Las bibliotecas de prompts, aparte del proyecto: los programas de
# scripts/measure/programs/ se copian a /opt/prompts/programs y las encuentran
# en /opt/prompts/node_modules.
RUN mkdir -p /opt/prompts && cd /opt/prompts \
  && npm init -y >/dev/null \
  && npm install --no-audit --no-fund @inquirer/prompts@7 @clack/prompts@1 enquirer@2 prompts@2 \
  && chown -R node:node /opt/prompts

WORKDIR /app
RUN chown node:node /app
USER node

COPY --chown=node:node package.json package-lock.json ./
# Sin scripts: no hace falta bajar Electron. node-pty se compila aparte.
RUN npm ci --ignore-scripts --no-audit --no-fund && npm rebuild node-pty

COPY --chown=node:node . .
RUN cp -r scripts/measure/programs /opt/prompts/programs

ENV SHELL=/bin/bash LANG=C.UTF-8
CMD ["node", "scripts/measure/suggestions.ts"]
