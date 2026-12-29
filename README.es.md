# Villotty

> Escribí en la consola como escribís en cualquier lado.

[![Licencia: MIT](https://img.shields.io/badge/Licencia-MIT-blue.svg)](LICENSE)
[![Versión](https://img.shields.io/github/v/release/EzeVillo/villotty?label=versi%C3%B3n)](https://github.com/EzeVillo/villotty/releases/latest)

[English](README.md) · **Español** · [Sitio web](https://villotty.ezevillo.com/es/)

Villotty abre tu consola de siempre (PowerShell, bash, zsh) y le pone abajo un cuadro de texto como el de cualquier chat. Seleccionás con el mouse y escribís encima, <kbd>Ctrl</kbd>+<kbd>Z</kbd> deshace, <kbd>Ctrl</kbd>+<kbd>V</kbd> pega. Lo que escribís llega a la consola al instante.

Es gratis, de código abierto y no pide cuenta.

![Villotty: se escribe un comando de git en el cuadro de texto, se selecciona una parte con el mouse y se escribe encima, Ctrl+Z deshace y Enter lo ejecuta](docs/demo-es.gif)

## Por qué

En una consola común, el texto no se comporta como en el resto de la computadora: el clic no mueve el cursor, seleccionar y escribir no reemplaza nada, <kbd>Ctrl</kbd>+<kbd>C</kbd> corta el programa y pegar depende de cada consola. Si pasás horas escribiendo comandos, o charlando con un asistente de IA en la terminal, eso cansa.

Villotty no reemplaza tu consola: la muestra tal cual y te da un lugar cómodo para escribir.

## Qué podés hacer

- **Escribir como en cualquier campo de texto.** Clic para mover el cursor, seleccionar y escribir encima, <kbd>Ctrl</kbd>+<kbd>Z</kbd>, <kbd>Ctrl</kbd>+<kbd>V</kbd>, <kbd>Shift</kbd>+<kbd>Enter</kbd> para otra línea.
- **Elegir sugerencias con el mouse.** Cuando el programa muestra opciones (el completado de PowerShell, los comandos con `/` de Claude Code, los archivos con `@`), Villotty las muestra también en un menú junto al cuadro.
- **Usar vim, htop o Claude Code tal cual.** El modo directo (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>D</kbd>) manda cada tecla al programa. Con los menús que se manejan con flechas, entra solo.
- **Soltar archivos y pegar imágenes.** Arrastrá un archivo a la ventana y su ruta aparece en el cuadro. Pegá una captura con <kbd>Ctrl</kbd>+<kbd>V</kbd>: Villotty la guarda en un archivo temporal y escribe la ruta, que programas como Claude Code adjuntan.
- **Copiar respuestas sin bordes.** Al copiar texto de programas que dibujan cajas, Villotty saca los bordes y vuelve a unir los párrafos.
- **Abrir una carpeta con clic derecho.** En Windows, clic derecho en una carpeta y «Abrir con Villotty», como con Git Bash. En Windows 11 está en «Mostrar más opciones».
- **Pestañas**, cada una con su consola, y la interfaz en español o en inglés.

## Descargar

| Sistema | Descarga |
| --- | --- |
| Windows 10 u 11 | [Instalador](https://github.com/EzeVillo/villotty/releases/latest/download/Villotty-Setup-x64.exe) · [Portable (.zip)](https://github.com/EzeVillo/villotty/releases/latest/download/Villotty-win-x64.zip) |
| Mac con Apple Silicon (M1 o posterior) | [.dmg](https://github.com/EzeVillo/villotty/releases/latest/download/Villotty-mac-arm64.dmg) |
| Mac con Intel | [.dmg](https://github.com/EzeVillo/villotty/releases/latest/download/Villotty-mac-x64.dmg) |
| Linux x86-64 | [AppImage](https://github.com/EzeVillo/villotty/releases/latest/download/Villotty-linux-x86_64.AppImage) · [.deb](https://github.com/EzeVillo/villotty/releases/latest/download/villotty_amd64.deb) |

**La primera vez en Mac:** la app no está firmada para Mac y macOS la bloquea. Abrila desde *Ajustes del Sistema → Privacidad y seguridad → Abrir igualmente*. Si dice que está dañada, corré `xattr -cr /Applications/Villotty.app` en la Terminal.

**En Windows:** el instalador agrega «Abrir con Villotty» al clic derecho de las carpetas y el comando `villotty` al PATH de tu usuario. El desinstalador saca las dos cosas.

**En Linux:** al AppImage dale permiso de ejecución (`chmod +x`) y abrilo.

## Preguntas frecuentes

**¿Usa inteligencia artificial o manda datos?** No. Lo que escribís va directo a tu consola y no sale de tu computadora. Lo único que Villotty consulta en internet es si hay una versión nueva, en GitHub, sin mandar nada tuyo.

**¿Se actualiza sola?** Con el instalador de Windows y con el AppImage, sí: baja la versión nueva y te avisa para reiniciar; si lo dejás para más tarde, se instala cuando la cerrás. En Mac, con el .zip y con el .deb te avisa y abre la página de descarga. Cuando una actualización es importante, la app pide instalarla antes de seguir.

**¿Funciona con Claude Code y otros programas de consola?** Sí. Villotty no tiene nada armado para un programa en particular: lee lo que el programa muestra en pantalla, así que sirve con cualquiera.

**¿Qué pasa si una sugerencia no aparece en el menú?** La seguís viendo en la consola, dibujada por el programa, y podés elegirla en modo directo. Villotty nunca borra lo que no pudo leer: te avisa.

## Apoyá el proyecto

Villotty es gratis. Si te sirve:

- dale una [estrella en GitHub](https://github.com/EzeVillo/villotty);
- [reportá un error](https://github.com/EzeVillo/villotty/issues/new?template=bug_report.yml) cuando algo no ande;
- o apoyalo como [sponsor](https://github.com/sponsors/EzeVillo).

Los mismos enlaces están en la app, en *Configuración → Apoyo*.

## Licencia

[MIT](LICENSE).

## Para desarrollar

Villotty está hecha con Electron, xterm.js y node-pty. El diseño está en [docs/spec.md](docs/spec.md), las etapas en [docs/plan.md](docs/plan.md) y las reglas del código en [AGENTS.md](AGENTS.md).

```sh
npm install
npm run dev     # la app en modo desarrollo
npm test        # pruebas del núcleo
```
