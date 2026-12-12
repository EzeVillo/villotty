# Capturas de la app para la landing. Parte de la imagen de las pruebas de
# Linux (docker/linux/Dockerfile, etiquetada villotty-linux) y suma lo que
# aparece en las fotos: git, vim, PowerShell 7 y tipografías.
# Uso: `npm run site:capture` (scripts/site/capture-docker.mjs).

FROM villotty-linux

USER root
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    git vim webp curl ca-certificates unzip libicu72 fonts-inter \
  && rm -rf /var/lib/apt/lists/*

# PowerShell 7 para Linux. El perfil de demo pone Tab en MenuComplete (la grilla).
ARG PWSH_VERSION=7.7.1
RUN curl -fsSL "https://github.com/PowerShell/PowerShell/releases/download/v${PWSH_VERSION}/powershell-${PWSH_VERSION}-linux-x64.tar.gz" -o /tmp/pwsh.tgz \
  && mkdir -p /opt/pwsh && tar -xzf /tmp/pwsh.tgz -C /opt/pwsh && rm /tmp/pwsh.tgz \
  && chmod +x /opt/pwsh/pwsh && ln -s /opt/pwsh/pwsh /usr/bin/pwsh \
  && echo /usr/bin/pwsh >> /etc/shells

# Cascadia Mono, la de la consola en Windows (Debian bookworm no la trae).
ARG CASCADIA_VERSION=2407.24
RUN curl -fsSL "https://github.com/microsoft/cascadia-code/releases/download/v${CASCADIA_VERSION}/CascadiaCode-${CASCADIA_VERSION}.zip" -o /tmp/cascadia.zip \
  && unzip -q -j /tmp/cascadia.zip 'ttf/CascadiaMono.ttf' -d /usr/share/fonts/truetype/cascadia \
  && rm /tmp/cascadia.zip && fc-cache -f

# Inter para la interfaz (system-ui) y Cascadia Mono para la consola, como en Windows.
COPY docker/capture/fonts.conf /etc/fonts/local.conf

USER node
RUN npm run build

CMD ["xvfb-run", "-a", "--server-args=-screen 0 2400x1600x24", "node", "scripts/site/capture.mjs", "/app/site-capture"]
