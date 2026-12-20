# Villotty — reglas para agentes

Producto y diseño: [docs/spec.md](docs/spec.md). Etapas: [docs/plan.md](docs/plan.md).

## Estructura

- `src/core/` — TypeScript puro: sin Electron, sin DOM, sin `node-pty`. Acá viven el modelo de pantalla (`screen.ts`), la foto desde xterm.js (`snapshot.ts`) y toda la lógica que se pueda probar sin abrir la app (espejo, heurísticas, copia, los comandos marcados por la shell en `commands/`). Sólo `testing.ts` y los `*.test.ts` importan `@xterm/headless`.
- `src/core/i18n/` — textos de la interfaz. El español (`es.ts`) es la fuente; `en.ts` tiene que cubrir las mismas claves (si falta una, `tsc` no compila). Todo texto nuevo va en los dos idiomas.
- `src/main/` — proceso principal de Electron: ventanas, `node-pty`, detección de shells.
- `src/preload/` — puente IPC tipado entre main y renderer (`contextIsolation` activo, sin `nodeIntegration`).
- `src/renderer/` — UI: vista xterm.js, cuadro de texto, modo directo, menú de sugerencias.
- `site/` — landing (villotty.ezevillo.com). Textos en `site/src/copy.mjs` (español fuente, inglés con las mismas claves), plantilla `site/src/page.html` y estáticos en `site/public/`. `npm run site:build` arma `dist/site`, `npm run site:check` lo verifica y `npm run site:preview` lo sirve en localhost:4173. Las capturas de la app (`site/public/img/`) salen de `npm run site:capture` (Docker) y las tarjetas para redes de `npm run site:og`. La copia de ejemplo usa las funciones reales de `src/core/heuristics/copy.ts`. Se publica con un tag `landing-vX.Y.Z`.

## Convenciones

- TypeScript estricto. En `src/core/` sólo sintaxis borrable (sin `enum`, `namespace` ni parameter properties) e imports relativos con extensión `.ts`: las pruebas corren con `node --test` directo sobre los `.ts`.
- Pruebas: `npm test` (núcleo, `node:test` + `node:assert/strict`). Chequeo de tipos: `npx tsc -p .`.
- Pruebas de la app real (`e2e/`, Playwright sobre Electron): `npm run build` y después `npm run test:e2e`. `smoke.test.ts` es la prueba de humo (arranque, cuadro, carpeta, pegar una imagen). `ui.test.ts` cubre lo que `src/renderer/` conecta con el núcleo (menú de sugerencias, modo directo, historial, pestañas, foco), con programas de prueba genéricos (`e2e/fixtures/`, `scripts/tui/menu.mjs`) que corre la shell: hace falta `node` en el PATH. `commands.test.ts` cubre las marcas de los comandos (menú del punto, Ctrl+↑/↓). `restore.test.ts` cierra y reabre la app con la misma carpeta de datos (reabrir las pestañas). El arranque compartido está en `e2e/harness.ts`. Con `VILLOTTY_E2E_EXECUTABLE` abre la app empaquetada (por ejemplo `release/win-unpacked/Villotty.exe`).
- Un cambio en `src/renderer/` que toque teclas, foco, modo directo o pestañas va con su prueba en `e2e/ui.test.ts`: esa parte no tiene pruebas del núcleo.
- Actualizaciones (spec, punto 10): para que un release sea obligatorio, `"villotty": {"minimumVersion": "X.Y.Z"}` en `package.json` antes del tag. `e2e/updates.test.ts` sirve su propio `update.json`; las demás pruebas e2e abren la app con `VILLOTTY_UPDATE_URL=off`.
- Linux: `npm run test:linux` corre tipos, núcleo, build y la prueba de humo en Docker (`docker/linux/`). El contenedor instala sus propias dependencias; no usa el `node_modules` de Windows. Windows, Linux y Mac corren en GitHub Actions (`.github/workflows/ci.yml`), con empaquetado y prueba de humo de la app empaquetada.
- Las heurísticas se prueban con pantallas reales armadas por `screenFromAnsi`/`createVirtualTerminal` (`src/core/testing.ts`), no con objetos `Screen` escritos a mano.
- Menú de sugerencias: `npm run measure:suggestions` mide cuántas veces acierta con programas reales (`scripts/measure/`, casos en `suggestion-cases.ts`); `npm run measure:suggestions:linux`, lo mismo en Docker con zsh, fish, fzf y bibliotecas de prompts. Lo esperado sale de mirar la pantalla, no de lo que detecta la app. Un cambio en `src/core/heuristics/suggestions.ts` se mide en los dos antes y después: no puede sumar menús falsos. Con `--save`, el caso queda como captura en `src/core/heuristics/fixtures/` para su prueba.
- Comentarios en español. Los textos de la UI viven en `src/core/i18n/`: español como fuente, y el mismo texto en inglés. Una función del núcleo que antes devolvía una frase ahora devuelve la clave; quien la muestra llama a `translate`.
- No agregar soporte específico por programa (detectar «es Claude Code» o «es vim»): todo tiene que ser genérico. La excepción es *shell integration* (`src/core/shell-integration.ts`), que es por shell y no por programa. La app sabe qué shell abrió (no lo adivina mirando la pantalla) y sólo envuelve su prompt para que mande las marcas OSC 133. Leer las marcas (`src/core/prompt-marks.ts`) es genérico: vale para cualquier programa que las mande.
