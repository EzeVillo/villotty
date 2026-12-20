# Villotty — spec

App de escritorio que corre una **consola real por detrás** y la muestra dentro de una interfaz cómoda, con un **cuadro de texto normal abajo**, como el de las apps de chat. Todo lo que se escribe termina en la consola real, así que cualquier shell o programa de terminal funciona sin reimplementar nada.

## Problema

Las terminales cambian los atajos de siempre, y seleccionar, copiar y pegar es incómodo. Villotty se usa como una app común, también para usuarios no técnicos: un cuadro para escribir y el texto que sale.

## Requisitos

- **Linux, Mac y Windows.** Producto público.
- **Genérico:** funciona con cualquier shell y cualquier programa de terminal, **TUIs incluidas** (Claude Code, vim, htop…). No hay soporte específico por programa.
- **Elegir la shell:** PowerShell, Git Bash, CMD, bash, zsh, etc.
- **Sugerencias dentro del cuadro de la app**, no sólo dibujadas por el programa.
- El cuadro se comporta como un editor de texto real: seleccionar y escribir encima reemplaza la selección; Ctrl+Z, Ctrl+A y pegar funcionan normal.
  - **Deshacer propio del cuadro** (`src/core/undo.ts`), no el de Chromium: Chromium deja de agrupar lo escrito si el DOM cambia entre tecla y tecla, y en Villotty cambia con cada letra (el eco en la vista), así que deshacía letra por letra. Lo escrito se deshace por palabras; los Backspace seguidos, juntos; pegar, cortar, Ctrl+W o un comando del historial son un paso cada uno. Cuando la app vacía el cuadro (Enter, Ctrl+C, consola nueva, línea ilegible) el historial empieza de cero; cuando lo llena con la línea del programa (por ejemplo un completado), es un paso más. Deshacer cambia el cuadro y el espejo manda la diferencia, como cualquier edición.
  - Ctrl+Z, Ctrl+Y y Ctrl+Shift+Z (Cmd+Z y Cmd+Shift+Z en Mac) son del cuadro si hay algo para deshacer o rehacer, o si el cuadro tiene texto. Con el cuadro vacío y nada que deshacer siguen como cualquier Ctrl+letra (con el cuadro «Como una consola», al programa).
- **Clic derecho**, como en Chrome: en el cuadro y los demás campos, Deshacer, Rehacer, Cortar, Copiar, Pegar y Seleccionar todo, habilitados sólo cuando hacen algo. Sobre la vista: Copiar (limpio), Copiar tal cual, Pegar y Seleccionar todo; Pegar y Seleccionar todo van adonde va el teclado (el cuadro, o el programa en modo directo), y desde el cuadro hay además «Seleccionar toda la consola». En modo directo, si el programa usa el mouse, el clic derecho es suyo; con Shift se abre el menú.

## Decisiones

- **Siempre se ve la app.** No hay ventana de terminal aparte. La consola corre invisible y la app dibuja su pantalla en tiempo real.
- **Las TUIs se muestran tal cual, dentro de la app.** Convertir la pantalla de una TUI en burbujas de chat no es posible de forma genérica.
- **Sin ruteo automático de teclas:** hay un **botón de modo directo**. La app sólo entra sola cuando el programa no espera texto (pantalla alternativa con el cursor oculto; ver el punto 3).
- **Sin soporte por programa.**
- **El cuadro es un campo de texto nativo** (`<textarea>`); la edición la resuelve el sistema. No se imita un editor.
- **Stack:** Electron + TypeScript + `xterm.js` (vista y emulador) + `node-pty` (consola real). El núcleo (`src/core/`) es TypeScript puro, sin Electron ni DOM, para poder probarlo en Node y, si hiciera falta, reutilizarlo con otro contenedor (Tauri).
- **Pestañas en la misma ventana.** Cada una es una consola aparte (shell, vista, cuadro y controlador). La configuración, el atajo del modo directo y el historial por shell son de la ventana.
- **Idioma de la interfaz:** español e inglés. En Configuración (y en un selector chico de la pantalla de inicio, punto 8) se elige Automático, Español o English. Automático es el valor de siempre: español si el idioma del sistema empieza con `es` (`app.getLocale()` en el proceso principal, o `navigator.language`); si no, inglés. Los textos viven en `src/core/i18n/` y el español es la fuente. Los nombres que devuelve la detección (Windows PowerShell, Git Bash…) no se traducen.

## Arquitectura

```
┌──────────────── ventana de la app ────────────────┐
│  Vista: dibuja la pantalla de la consola (grilla) │
│  + menú de sugerencias de la app (si se detectan) │
│───────────────────────────────────────────────────│
│  [ cuadro de texto nativo ]        [modo directo] │
└───────────────────────────────────────────────────┘
          ▲ pantalla                 │ texto / teclas
          │                          ▼
   Emulador (xterm.js)  ◄──── Consola real (PTY) ── shell / TUI
```

- **Consola real:** pseudoterminal del sistema (ConPTY en Windows, pty en Mac y Linux) vía `node-pty`, en el proceso principal de Electron.
- **Modo de entrada de Windows:** ConPTY pide `CSI ? 9001 h` para recibir las teclas como eventos de consola. xterm.js no lo implementa; la app sigue el pedido y, mientras está activo, manda así sólo las teclas que VT confunde (Enter con Ctrl o Shift, que en VT son `\r`). El resto va como VT, que ConPTY también acepta (`src/core/win32-input.ts`).
- **Emulador y vista:** `xterm.js` en el renderer. Interpreta la salida y dibuja la grilla. Las heurísticas trabajan sobre una foto inmutable de esa grilla (`Screen`, en `src/core/screen.ts`), armada con `snapshotFromTerminal`.
- **Tamaño sincronizado:** la consola tiene siempre las mismas columnas y filas que el área de la vista.

## Funcionalidades

### 1. Selector de shells

- Detección automática:
  - **Windows:** Windows PowerShell, PowerShell 7 (`pwsh`), CMD, Git Bash (rutas habituales de Git for Windows) y WSL (con sus distros).
  - **Mac y Linux:** lo que liste `/etc/shells`, con `$SHELL` como predeterminada.
- Ruta personalizada.
- **Consola por defecto** (en Configuración): un selector con «La última que usé» (el valor de siempre) y las mismas shells que el selector de la pestaña, con la misma etiqueta. Decide con qué shell arranca la app (si «Al abrir» es una consola nueva o no hay pestañas para reabrir) y abren las pestañas nuevas y el «+» de la pantalla de inicio; las abiertas siguen con la suya. Si la elegida ya no está en la lista (se busca por id y, si no, por ruta), vale la última usada y, si tampoco está, la predeterminada. Se guarda como `defaultShell` (`null` es «la última»); un `settings.json` viejo sin el campo queda en «la última». Si la por defecto es una ruta personalizada y el ejecutable sigue, vuelve a aparecer en la lista al reabrir la app, igual que la última usada. Si ya no está, el selector la muestra marcada como «no encontrada» en vez de cambiarla sola.

### 2. Cuadro de texto en espejo

- El cuadro es la fuente de verdad. Ante cada cambio, la app calcula la diferencia con lo último enviado y la manda como **borrados + texto nuevo**. Así la línea del programa queda igual al cuadro, y el programa muestra en vivo lo que se escribe.
- **Enter** manda el Enter real y vacía el cuadro. **Shift+Enter** agrega una línea.
- Varias líneas: si el programa activó el modo 2004, cada salto se manda en vivo como pegado entre corchetes (un salto literal, no un Enter), así la línea del programa coincide con el cuadro mientras se escribe. Si no, los saltos no se mandan en vivo: se avisa apenas aparece el primer salto en el cuadro, y Enter vuelve a avisar en vez de mandar Enters sueltos.
- Acentos e IME funcionan solos porque los maneja el campo nativo. Durante la composición (IME) no se envía nada.

### 3. Modo directo

- Un botón y un atajo hacen que el teclado vaya entero al programa: flechas, Esc, Tab, Ctrl+C, números de un menú. El atajo se elige en Configuración (por defecto Ctrl+Shift+D) y se muestra en el botón. Indicador del modo bien visible. En Windows y Linux no puede ser Ctrl+Alt (con o sin Shift): en muchos teclados eso es AltGr y escribe caracteres. Tampoco Ctrl+Shift+T ni Ctrl+Shift+W (ni Cmd+Shift+T, Cmd+W ni Cmd+Shift+W): abren y cierran pestañas. Ctrl+W, como toda Ctrl+letra suelta, queda para el programa. Si el atajo grabado coincide con otro de pestañas, por ejemplo Ctrl+Tab, gana el modo directo.
- En modo directo, los clics del mouse van al programa.
- Al salir, la app relee la línea del programa (punto 5) para que el cuadro quede igual.
- Si el modo directo está activo y el programa deja la pantalla alternativa (terminó vim, htop, less…), la app vuelve sola al cuadro, con la misma relectura, se haya entrado como se haya entrado.
- **Entrada automática.** Si el programa está en la pantalla alternativa y escondió el cursor (DECTCEM, `CSI ? 25 l`), no espera una línea de texto: cada tecla es una orden (un menú que se maneja con `j`/`k` y Enter, como los de Bubble Tea). La pestaña pasa sola al modo directo y avisa: «Modo directo: lo que corre en la consola usa la pantalla entera, así que escribís directo en ella.»
  - Se decide sobre fotos asentadas (la salida quieta 40 ms), no sobre fotos intermedias, y hacen falta dos seguidas que coincidan (la segunda, unos 150 ms después si no llega más salida). Los programas esconden el cursor un instante mientras redibujan: Claude Code lo hace en cada cuadro y lo vuelve a mostrar en su cuadro de entrada, así que no entra. vim y less dejan el cursor visible: siguen con el cuadro, el aviso de línea ilegible y «Corregir en modo directo».
  - El cuadro no se toca: si tenía texto sin mandar, queda ahí. Al volver, la relectura de siempre decide qué muestra.
  - Vale también con el cuadro «Como un editor de texto»: un programa así no se usa desde el cuadro.
  - Una pestaña de fondo que entra sola no se lleva el foco.
- **Salida automática por el cursor.** Si la entrada fue automática, la app también vuelve al cuadro cuando el programa muestra otra vez el cursor estando en la pantalla alternativa (por ejemplo, un TUI que abre un campo de texto), con la misma confirmación de dos fotos. Si vuelve a esconderlo, entra de nuevo. Si la persona entró a mano (atajo, botón o «Corregir en modo directo»), el cursor no la saca: sólo la regla de la pantalla alternativa.
- Si la persona vuelve al cuadro a mano mientras el programa sigue en la pantalla alternativa con el cursor oculto, la app no la vuelve a meter: espera a que el programa muestre el cursor o deje la pantalla alternativa.
- **Borrador** (decisión de Ezequiel, 2026-12-20). En ese mismo caso el cuadro no manda nada en vivo: para el programa cada tecla es una orden (en un TUI de revisión, `n` pasa a la entrada siguiente, `q` sale), y el cuadro mostraría como pendiente algo que ya se ejecutó. Se decide con la misma regla de la entrada automática, así que vim, less y Claude Code, que dejan el cursor visible, siguen con el espejo.
  - Al entrar al borrador, un aviso: «El programa toma cada tecla como una orden: lo que escribas queda acá y Enter lo pega en el programa.» El texto de ayuda del cuadro vacío dice lo mismo mientras dure. Lo que ya había en el cuadro se queda ahí, como parte del borrador; no se relee la línea ni aparece el aviso de línea ilegible.
  - Mientras dura, nada va al programa: ni letras ni Tab, flechas, Esc, Ctrl+letra o F1–F12, ni una ruta soltada o pegada. Tampoco hay menú, texto fantasma ni historial. El cuadro es un campo de texto común (Shift+Enter agrega una línea, Ctrl+Z deshace). Ctrl+C sin selección sí llega (^C) y vacía el cuadro, como siempre.
  - **Enter** manda el texto como un pegado (entre marcas del modo 2004), sin un Enter atrás, y la app vuelve al modo directo, como si hubiera entrado sola. Ahí la persona aprieta la tecla con la que ese programa acepta. Así el texto entra entero en un campo del programa (un comentario) y una letra pegada no se toma como orden.
  - Si el programa no activó el modo 2004, el texto llegaría tecla por tecla, como órdenes: no se manda nada y se avisa que para escribirle hay que usar el modo directo. Con el cuadro vacío, Enter no hace nada y repite el aviso del borrador.
  - El borrador termina cuando dos fotos asentadas seguidas muestran que la condición se cortó (el programa mostró el cursor o dejó la pantalla alternativa): una sola no alcanza, porque los programas muestran el cursor un instante al redibujar. Desde ahí el cuadro vuelve al espejo y, si tiene texto, lo manda en ese momento, para que la línea del programa quede igual al cuadro.
- **Enter no saca del modo directo** (decisión de Ezequiel, 2026-12-11). En modo directo Enter es una tecla más del programa: elige una opción de un menú, confirma un `y/n` o manda una línea, y después suele seguir otra pregunta o el mismo programa. Para volver al cuadro están el atajo, el botón y las salidas automáticas de arriba.
- La decisión es `shouldEnterDirect`, `shouldExitAutoDirect` y `observeDirect` (`src/core/controller.ts`); el controlador recuerda si la entrada fue automática o manual (`directEntry`) y si el cuadro es un borrador (`drafting`).
- Otra opción, **«El cuadro funciona»**, elige entre **«Como una consola»** (por defecto) y **«Como un editor de texto»**. Se guarda en `forwardNavigation` (`true` es consola). Como una consola, las teclas que el cuadro no usa y las de navegación llegan al programa: historial, completado y menús. Con texto en el cuadro, ← →, Inicio, Fin, Supr, Ctrl+letra y Ctrl+W editan ese texto en las dos formas; lo que cambia son Tab y las teclas con el cuadro vacío.
- **↑ ↓, la misma regla en las dos formas:** recorren el historial (el de la shell como consola, el propio como editor) con el cuadro vacío, y siguen recorriéndolo mientras la línea sea la que trajeron; escribir o borrar corta el recorrido. Con texto escrito son del texto: en el primer renglón ↑ lleva el caret al principio, en el último ↓ lo lleva al final y, si hay varios renglones, se mueven entre ellos (`lineEdgeCaret`, `src/core/keys.ts`; la regla del historial es `handlesKey` en el controlador y `recallAllowed` en `src/core/history.ts`). La excepción es un menú de sugerencias abierto: ahí ↑ ↓ lo recorren, con texto o sin él. Un completado con Tab o una opción elegida del menú no cuentan como recorrer el historial.
  - Navegación: ↑ ↓ según la regla de arriba; Tab con una línea o con un menú; ← → según el menú en grilla o el texto fantasma.
  - Shift+Tab se trata igual que Tab y manda la secuencia de tabulador inverso. Con varias líneas no hace nada y no saca el foco del cuadro.
  - Con el cuadro vacío: Esc, Ctrl+letra (incluida Ctrl+W; no Ctrl+C, ni Ctrl+V, ni un atajo de la app), F1–F12, Supr, Inicio, Fin, RePág y AvPág. Inicio y Fin respetan el modo de cursor de aplicación. Nada con AltGr ni con Meta. Después se relee la línea, sin aceptar una sugerencia.
- Como un editor de texto, ninguna de esas teclas se reenvía. Nada cambia la línea salvo lo que se escribe; Retroceso con el cuadro vacío y Ctrl+C siguen, y Ctrl+W con el cuadro vacío cierra la pestaña (ver «Ctrl+W» en el punto 7). No se muestran menús ni texto fantasma. El cuadro tiene historial propio (por shell, hasta 500 entradas, sin vacíos, sin las que empiezan con espacio y sin repetir la última): ↑ y ↓ lo recorren según la regla de arriba, y la línea del programa se actualiza por el espejo. Para lo demás está el modo directo.
- Se recuerda la última shell abierta y el tamaño, la posición y si la ventana estaba maximizada. La ventana sólo se restaura si entra en alguna pantalla actual.

### 4. Sugerencias en el cuadro de la app

No hay forma genérica de pedirle sugerencias a un programa; se **infieren de la pantalla**:

1. Gracias al espejo, el programa recibe lo que se escribe (por ejemplo `@pep` en Claude Code) y dibuja sus sugerencias.
2. La app compara la pantalla con la anterior y busca un bloque de filas nuevas pegado a la línea donde se escribe, con forma de lista y una fila resaltada (fondo, video inverso o marcador como `❯`, `>`, `›`), que es la seleccionada.
3. Si lo encuentra, muestra esas opciones en un **menú desplegable propio, junto al cuadro**.
4. Las flechas en el cuadro con el menú abierto se reenvían al programa y la app vuelve a detectar. La selección la manda el programa y el menú la refleja.
5. Elegir una opción manda las flechas necesarias hasta esa fila más la tecla de aceptar. Después, relectura de la línea.

**Si la detección falla, no se rompe nada:** las sugerencias se siguen viendo en la vista, dibujadas por el programa.

Casos difíciles: sugerencias en varias columnas (PowerShell), sugerencias «fantasma» (texto gris después del cursor), listas que no son sugerencias pero tienen la misma forma, la tecla de aceptar que varía (Tab o Enter).

Lo que la detección contempla (`src/core/heuristics/suggestions.ts`), todo genérico:

- **Grillas** llenadas por filas o por columnas (PSReadLine, fish y zsh llenan por columnas): las celdas vacías tienen que estar al final en uno de los dos órdenes. Cada opción guarda su fila y columna en la grilla (`cell`), que usan las flechas y el menú de la app.
- **Una grilla de una sola fila** (pocas opciones en fish o zsh) sólo cuenta si la elegida está resaltada entera y ya está escrita en la línea. Sin eso se confunde con una lista con colores: `ls` pinta con fondo algunas carpetas.
- **La línea partida:** si lo escrito ocupa varias filas, el menú de abajo empieza después de la última. Un programa que rellena la última fila hasta el borde hace que la primera del menú también figure como continuación, así que se prueba desde cada una.
- **Filas que no son opciones:** una regla con un dato corto (el contador «2/6 ───» de fzf) separa el menú de la línea; los títulos de grupo enteros en negrita (zsh con `format`) se saltean; en una lista tipo radio (● la elegida, ○ las otras), las filas de los bordes sin marcador (la ayuda de las teclas) no son opciones y el ○ no es parte del texto.
- **El fondo de la selección** es el distinto del que tiene la mayoría de las filas (no de las letras): en una lista de dos, la elegida puede tener más letras pintadas. Empatados, el fondo por defecto es el normal.
- **Esc cierra el menú en la app** aunque el programa tarde en borrarlo o lo ignore: el mismo menú no vuelve hasta que cambie.

Lo que no detecta, a propósito o por ahora (medido, ver «Validación»):

- **Una lista sin opción elegida** (el `@` de Claude Code hasta la primera flecha; el primer Tab de zsh y fish). Tiene la misma forma que el Tab Tab de bash. Con texto en el cuadro, ↓ es del cuadro, así que la persona no puede llegar a elegir sin el modo directo.
- **La elegida marcada sólo con el color de letra** (Enquirer): `ls --color` también pinta y no es una selección.
- **Programas que esconden el cursor en la pantalla normal** (las bibliotecas `prompts` e Inquirer `select`): sin cursor ni marca de la shell no hay dónde anclar la línea, y sin ancla no se busca menú.

### 5. Relectura de la línea

Cuando el programa cambia su propia línea (al aceptar una sugerencia o tras el modo directo), el cuadro tiene que enterarse.

- Se ancla la posición donde empieza el texto del usuario (fila y columna), buscando el texto conocido en pantalla. Se prefiere la fila del cursor, pero algunos programas esconden el cursor real y dibujan el suyo (TUIs hechas con Ink, como Claude Code), así que no alcanza con el cursor.
- Se lee desde el ancla hasta el fin de la línea lógica (uniendo cortes visuales) y se quitan bordes y espacios sobrantes.
- Es una heurística: **es el mayor riesgo de experiencia del proyecto**.
- **Shell integration (marcas OSC 133):** si la shell marca dónde termina su prompt (`ESC ] 133 ; B`), esa marca es el ancla y no hace falta buscarla (`src/core/prompt-marks.ts`). Lo demás se decide igual: el fin de la línea, el texto fantasma, el menú y si el cursor sigue en la línea. La marca vale mientras la shell no avance (`A`, `C` o `D`) y la app no le mande un salto de línea. También deja de valer en la pantalla alternativa, fuera de lo visible o si en esa posición ya no está el mismo prompt. Eso pasa, por ejemplo, después de un cambio de ancho que nadie redibujó: xterm.js no reacomoda la línea del cursor y espera que lo haga ConPTY o la shell. Sin marca válida, se usan las heurísticas de siempre. Lo que se gana: el texto que ya estaba en la línea se lee aunque el cuadro no conozca el prompt; lo escrito antes de que aparezca el prompt queda anclado después de él; y la relectura sigue sirviendo después de cambiar el ancho de la ventana (la heurística no puede comparar el prompt con otro ancho y daba línea ilegible). Las TUIs (Claude Code, vim) no marcan su entrada: para ellas siguen las heurísticas.
  - **Cómo la mandan las shells**, sin tocar los archivos de configuración de la persona (`src/core/shell-integration.ts`). Es por shell, no por programa: la app sabe qué shell abrió. PowerShell 5.1 y 7 se abren con `-NoExit -Command` y un script en una línea que envuelve la función `prompt` después de cargar el perfil; como no es un archivo .ps1, la política de ejecución no lo frena. Conserva `$LASTEXITCODE` y deja de mostrar el cartel de inicio. CMD recibe la variable `PROMPT` con las marcas alrededor del prompt de siempre. bash (Git Bash, Linux, Mac) recibe `PROMPT_COMMAND`, que antes de cada prompt agrega las marcas a `PS1` y la `C` a `PS0`, y deja `$?` como estaba. zsh se abre con `ZDOTDIR` apuntando a una carpeta de la app (`userData/shell-integration/zsh`). Sus archivos cargan los de la persona y, al final de `.zshrc`, agregan los hooks `precmd` y `preexec`, que corren después de los del tema. fish 4 y nushell ya las mandan solos. WSL, sh y las demás no se tocan.
  - Configuración, «Integración con la shell» (`shellIntegration`, activada de fábrica), con su explicación. Vale para las consolas que se abren después.
  - Probado en Windows con ConPTY (PowerShell 5.1, CMD y Git Bash): las marcas pasan, la posición es exacta y sigue a la línea al redimensionar (ConPTY redibuja la línea con el ancho nuevo). En Linux, con bash y con zsh. En zsh se probó además un ZDOTDIR propio y un tema que rearma el prompt en cada `precmd`. Un bash que cambia `PROMPT_COMMAND` en vez de agregarle, o un tema que rearma `PS1` después del hook, se queda sin marcas: vuelven las heurísticas.
- **Fila llena:** si la línea llena la fila justo hasta el borde, el cursor puede quedar al principio de la fila siguiente, vacía. ConPTY lo deja así al redibujar. Eso cuenta como el final de la línea, no como un cursor que se fue.
- **Comprobación tras cada tecla (automática):** con el cuadro «Como una consola», después de cada edición que escribe texto (no después de borrar solo, ni de un salto) se lee la línea en las fotos asentadas siguientes, en silencio. El cuadro toma la línea del programa sólo si es más larga que lo mandado y además (a) contiene todo lo mandado, en orden (paréntesis o comillas que se cierran solos, un completado, texto que ya estaba en la línea), o (b) la edición agregó al final y lo tecleado quedó justo antes del cursor del programa (una abreviatura o `magic-space` que reemplazan lo anterior). Hacen falta dos fotos seguidas iguales. Si la línea es más corta o distinta (el programa todavía no dibujó, oculta lo que se escribe), el cuadro no se toca; se mira hasta 6 fotos. Lo que está después del cursor separado por dos espacios o más (un prompt a la derecha) no cuenta. Después de borrar no se comprueba porque un programa atrasado muestra el texto viejo, más largo.
  - El cursor del cuadro va donde quedó el del programa (`echo(|)`, o al final tras un completado). Si la edición fue en el medio, el espejo reescribió la cola y el cursor se queda junto a lo que se escribió. El cursor del programa se lleva al final con flechas antes de la próxima escritura, como siempre.
  - **Pisar cierres:** los cierres que agregó el programa (paréntesis, corchetes, llaves, comillas y acento grave) y quedaron justo después del cursor del cuadro se pisan al escribirlos, como en un editor: el cuadro avanza el cursor y no se manda nada. Mover el cursor o editar en otro lado lo olvida.
  - Vale con las dos formas del cuadro. «Como un editor de texto» deja en el cuadro las teclas de navegación, pero lo escrito igual llega en vivo al programa y Enter ejecuta la línea del programa: el cuadro tiene que mostrarla.
  - Probado en la app con PowerShell y atajos de PSReadLine que cierran paréntesis (pisando el `)`) y expanden `ec ` a `Write-Output `: `echo(` deja el cuadro en `echo()` con el cursor adentro, `6*7)` termina en `echo(6*7)` y da 42, `ec hola` queda `Write-Output hola`, y `echo((1+2)*3` tecleado sin pausa queda igual en el cuadro y en la línea y da 9.
- **Releer a pedido:** un atajo propio (por defecto Ctrl+Shift+R; Configuración, «Atajo para releer la línea», con su explicación) lee la línea ya y la pone en el cuadro. Es para cuando el programa cambia la línea y ninguna relectura lo nota (por ejemplo, un cambio que acorta la línea). Avisa si el cuadro cambió o si ya coincidía; si no puede leer, el aviso de línea ilegible. En modo directo la app no lo toma y la tecla va al programa como cualquier otra (probado con F9: le llega `ESC [20~`). Con el de fábrica no le llega nada: una terminal no tiene código para Ctrl+Shift+letra y xterm.js no manda nada, igual que Windows Terminal. No puede ser igual al atajo del modo directo: Configuración lo rechaza y, si el archivo los trae iguales, gana el del modo directo. La pantalla de inicio lo explica junto al modo directo.

### 6. Selección y copia

- **La selección la hace la app.** En modo cuadro, arrastrar siempre selecciona, aunque el programa capture el mouse. En modo directo se fuerza con Shift.
- **Ctrl+C** (Cmd+C en Mac) copia si hay selección; si no, interrumpe el programa. También hay copia literal, sin limpiar.
  - Al interrumpir, el cuadro se vacía y después se relee la línea: si el programa devuelve el texto (Claude Code lo hace al cancelar un pedido recién mandado), vuelve al cuadro. Si no se puede leer, no hay aviso: el cuadro queda vacío.
- **Shell común:** la consola sabe qué cortes son visuales (soft wrap) y los une al copiar. Con *shell integration* cada comando tiene su marca (ver «Marcas de los comandos», abajo), con «Copiar comando» y «Copiar salida».
- **TUIs:** **copia que limpia** (heurística): quita bordes (`│ ╭ ╰ ─`…), espacios finales y sangría común; vuelve a unir dos líneas si la primera palabra de la siguiente no habría entrado en el ancho de la anterior, salvo que la siguiente empiece como ítem de lista, título o bloque de código.

Por qué el tamaño de la consola no arregla la copia: una TUI corta sus párrafos ella misma y manda «ir a fila 5 → texto», «ir a fila 6 → texto». El párrafo entero nunca llega a la consola. Una shell común, en cambio, manda la línea entera y la consola la corta y lo recuerda (`Row.wrapped`).

### Marcas de los comandos

Decisión de Ezequiel (2026-12-11): la shell sigue siendo una sola terminal, con marcas encima, como en VS Code o iTerm2. Se probó primero una vista en bloques tipo Warp (cada comando como una tarjeta aparte, con su salida copiada del buffer) y se descartó: rompía con los programas de pantalla completa que no usan la pantalla alternativa (en Git Bash, MSYS se la come), las barras de progreso, `ssh` o `wsl` sin marcas, y obligaba a mantener dos vistas de lo mismo. Las marcas funcionan con todo desde el principio porque la terminal no cambia.

- **Qué se ve:** una línea fina arriba del prompt de cada comando y, en el margen izquierdo, un punto con cómo terminó: verde si el código fue 0, rojo si no, gris si la shell no lo dice (CMD) y azul titilando mientras corre. Al pasar el mouse, el comando, el estado y la duración («✗ Código 3 · 2,1 s»). Un Enter sin comando no deja marca.
- **El punto abre un menú chico:** «Copiar comando», «Copiar salida» y «Volver a ejecutar». Volver a ejecutar escribe el comando en el cuadro y lo manda, así que queda en el historial; sólo se ofrece con la shell esperando un comando y fuera del modo directo. Escape o un clic afuera lo cierran y el teclado vuelve al cuadro.
- **Ctrl+↑ y Ctrl+↓** (⌘ en Mac), con el cuadro, saltan al comando anterior o al siguiente: su prompt queda arriba de la vista. Ctrl+↓ después del último vuelve al final. Sólo cuando la shell manda las marcas; si no, las teclas siguen como antes.
- **De dónde sale cada comando** (`src/core/commands/tracker.ts`): de las marcas OSC 133. Cada uno queda anclado con marcadores de xterm.js en la fila de su prompt (A), donde empieza lo que se escribe (B), donde empieza la salida (C) y donde terminó (D). La salida no se guarda: se lee del buffer entre la C y la D al copiar. En Windows, ConPTY no manda el texto crudo sino «escribí esto en la fila 5», y una barra de progreso se redibuja sobre sí misma: el buffer tiene lo que se ve. Sin C (CMD), la salida empieza después de la línea del comando, y el comando se relee al terminar, porque al mandar Enter la consola quizás no terminó de mostrarlo.
- **Cuándo deja de valer una marca:** cuando su fila ya no muestra su prompt (se borró la pantalla con Ctrl+L, o un programa dibujó encima); cuando un prompt nuevo aparece en su fila o más arriba (después de borrar la pantalla, el prompt vuelve arriba); cuando la fila sale del historial (5000 filas); y con `CSI 3 J` (`clear`, `cls`, `Clear-Host`), que borra el historial: se van todas, también la del comando que lo pidió. Un comando que borra la pantalla entera mientras corre (`CSI 2 J`) la tomó para dibujar: lo que deja no es salida para copiar. En la pantalla alternativa (vim, htop) xterm.js esconde las marcas.
- **Códigos de salida por shell** (`src/core/shell-integration.ts`): PowerShell manda `D;0` si el último comando salió bien y `D;1` si no; si fue un programa externo que falló, su `$LASTEXITCODE`. Para no repetir un código viejo, sólo lo usa si ese comando no dejó otro error de PowerShell. PowerShell con PSReadLine manda además la C: se envuelve `PSConsoleHostReadLine`. bash manda `D;$?` y zsh `D;%?`. CMD no tiene cómo saberlo: manda `D` sin código.
- Probado en la app con PowerShell 5.1, Git Bash y CMD por ConPTY. Pruebas: `src/core/commands/*.test.ts` con pantallas reales y `e2e/commands.test.ts`.

### 7. Pestañas

Varias consolas en la misma ventana, como en Windows Terminal. Cada pestaña tiene su shell, su vista, su cuadro, su controlador y su estado (modo directo, aviso de línea ilegible, menú, texto fantasma y el recorrido del historial). La configuración, el atajo del modo directo y el historial por shell se comparten.

- La barra muestra el título, un botón para cerrar y un «+» que abre otra con la consola por defecto de Configuración (de fábrica, la última usada; si no, la predeterminada). Con una sola pestaña la barra sigue visible. La activa se distingue. Se pueden reordenar arrastrándolas.
- El título visible es el nombre propio, si hay; si no, el que manda el programa (OSC 0/2); si no, la etiqueta de la shell. Se recortan los espacios y, para mostrar, no pasa de 60 caracteres.
- Doble clic en el título, o «Renombrar» con clic derecho, edita el nombre. Enter confirma, Esc cancela y vacío vuelve al título automático.
- El título de la ventana es el de la pestaña activa seguido de « — Villotty». En la pantalla de inicio, «Villotty».
- Clic con la rueda (botón del medio) sobre una pestaña la cierra, como en Chrome, sin activarla antes. Dentro del campo de renombrar no la cierra.
- Cerrar la última pestaña (con el teclado, la × o la rueda) deja la ventana en la **pantalla de inicio**. La app se cierra sólo con la × de la ventana o con Alt+F4. Si la shell termina, el aviso y el selector para abrir otra quedan en esa pestaña.
- Atajos, también en modo directo (no llegan al programa). En Mac, Cmd en lugar de Ctrl:
  - Ctrl+Shift+T abre una pestaña.
  - Ctrl+Shift+W cierra la activa, siempre. En Mac, Cmd+W y Cmd+Shift+W también: Cmd no choca con los programas de consola.
  - Ctrl+Tab y Ctrl+AvPág pasan a la siguiente.
  - Ctrl+Shift+Tab y Ctrl+RePág pasan a la anterior.
- **Ctrl+W** sin Shift (Windows y Linux) depende de la pestaña activa. En la consola borra la palabra anterior (bash, Git Bash, Claude Code), en nano busca y en vim es el prefijo de ventanas; en un editor común cierra la pestaña. «El cuadro funciona» elige entre las dos costumbres:

  | Estado | Ctrl+W |
  | --- | --- |
  | Modo directo | Va al programa (`^W`), como cualquier Ctrl+letra |
  | Cuadro vacío, «Como una consola» | Va al programa («todo o nada», como el resto de las Ctrl+letra) |
  | Cuadro con texto, en las dos formas | Borra la palabra anterior dentro del cuadro |
  | Cuadro vacío, «Como un editor de texto» | Cierra la pestaña, salvo la protección |

  - Borrar la palabra anterior: si hay selección, se borra la selección; si no, hacia atrás desde el caret, primero los espacios y después lo que no sea espacio (como `unix-word-rubout` de bash). Pasa por `execCommand`, como una edición común: el espejo manda la diferencia y Ctrl+Z la deshace.
  - Protección: si un Ctrl+W vació el cuadro al borrar la última palabra, los Ctrl+W siguientes no cierran la pestaña hasta soltar Ctrl. La repetición de la tecla sostenida nunca cierra.
  - En la pantalla de inicio, en Configuración o al renombrar una pestaña, Ctrl+W no hace nada. En Mac, Ctrl+W es una Ctrl+letra más.
  - La decisión es `ctrlWAction` y el borrado `wordRubout` (`src/core/keys.ts`).
- La app no usa el menú por defecto de Electron: en Windows y Linux no hay menú, así que sus aceleradores (Ctrl+W cerraba la ventana entera, Ctrl+R recargaba y mataba las consolas, Ctrl+Shift+I, zoom, F11) ya no se quedan con esas teclas. En Mac hay un menú mínimo (el de la app y Edición, para que Cmd+C/V anden), sin el de Ventana, que trae Cmd+W. El de la app suma **Instalar el comando «villotty»…** (ver abajo).
- **Al reabrir la app vuelven las pestañas** (si «Al abrir» es «Las pestañas de la última vez», el valor por defecto; ver el punto 8): en el mismo orden, cada una con su shell, su nombre propio y la carpeta donde arrancó, y con la misma activa. Cada pestaña arranca una consola nueva: no vuelve lo que había en pantalla ni lo que corría.
  - Se guardan en `tabs.json` (userData), que escribe el proceso principal. El renderer le avisa cada vez que cambian (abrir, cerrar, mover, activar, renombrar, cambiar de shell); el proceso principal lo escribe medio segundo después y, al cerrarse la ventana, escribe ya las suyas. Si hubiera varias ventanas (en Mac, al reabrir una sin cerrar la app), vale **la última que se cerró**, como en Chrome. Una ventana que se cerró en la pantalla de inicio deja la lista vacía y la próxima vez abre una consola.
  - **Con una carpeta** («Abrir con Villotty», `villotty <carpeta>`): vuelven las de la última vez (si «Al abrir» lo pide) y, además, una consola en esa carpeta, al final y activa. Si una de las reabiertas ya arrancaba en esa carpeta, queda activa esa y no se suma otra (son consolas nuevas igual); así las pestañas no se acumulan de una apertura a otra. Con «Una consola nueva» o «La pantalla de inicio», sólo la consola en la carpeta (también la primera vez, sin `welcomeSeen`). La comparación de carpetas no mira mayúsculas en Windows y Mac ni la barra final (`sameFolder`, `restoredTabInFolder`).
  - **El comando `villotty`** desde cualquier consola: `villotty` abre la app con una consola en la carpeta actual, y `villotty <carpeta>`, en esa (una ruta relativa se resuelve contra la carpeta actual). Con la app abierta suma la pestaña, como cualquier otra apertura. La consola queda libre: no espera a que la app se cierre. Es un script que viaja en `resources/bin` (`build/bin/`): sin argumentos le pasa `.` a la app, así la app no tiene que adivinar si la abrió una consola o el menú Inicio (que arranca en otra carpeta). Quién lo pone en el PATH:
    - **Windows:** el instalador agrega `resources\bin` al PATH del usuario (HKCU, sin administrador) y el desinstalador la saca (`build/installer.nsh`). Hay un `villotty.cmd` para CMD y PowerShell, y un script `villotty` para Git Bash. Las consolas abiertas antes de instalar no lo ven hasta abrir otra. El `.zip` portable no lo agrega.
    - **Linux:** el `.deb` enlaza `/usr/bin/villotty` al script (`build/linux/after-install.tpl`, la plantilla de electron-builder con ese único cambio). El AppImage no instala nada: `./Villotty-linux-x64.AppImage .` hace lo mismo.
    - **Mac:** el `.dmg` no puede instalar nada. En el menú de la app, **Instalar el comando «villotty»…** crea el enlace `/usr/local/bin/villotty`, como el comando `code` de VS Code. Si esa carpeta no deja escribir, macOS pide la contraseña de administrador (`src/main/command-line.ts`). Sólo en la app empaquetada.
  - **Una sola instancia** (por carpeta de datos, `requestSingleInstanceLock`). Si la app ya está abierta, abrirla otra vez (con una carpeta o sin ella) no abre otra ventana: la que está suma una pestaña al final, activa, en esa carpeta o en la personal, y pasa al frente. Por eso hay una sola lista de pestañas; en Mac, sin ventanas, la app abre una.
  - **El «+»**, Ctrl+Shift+T y la pantalla de inicio abren en la carpeta donde arrancó la pestaña que se está viendo (en la personal si esa no tenía). Sin pestañas, en la última carpeta que pidieron abrir en la ventana.
  - Si la shell de una pestaña ya no está (se busca por id y, si no, por ruta), esa pestaña abre la consola por defecto y avisa: «No encontré la consola de esta pestaña (…): abrí la consola por defecto.» Si la carpeta ya no existe, arranca en la personal. Las shells personalizadas de las pestañas guardadas vuelven a la lista, como la por defecto y la última usada.
  - Se reabren hasta 50. Una entrada rota de `tabs.json` se descarta sola, sin perder las demás (`normalizeSavedTabs`, `src/core/saved-tabs.ts`); la shell se elige con `pickRestoredShell` (`src/core/shell-choice.ts`).

### 8. Pantalla de inicio

Se ve donde van los paneles, con la barra de pestañas y el «+» visibles, cuando no hay pestañas.

- **Cuándo:** al cerrar la última pestaña y al arrancar. La primera vez (`settings.json` sin `welcomeSeen: true`; un archivo de antes también cuenta) la app abre la pantalla de inicio. Después arranca según **«Al abrir»** en Configuración: «Las pestañas de la última vez» (el valor por defecto; ver el punto 7), «Una consola nueva» (la consola por defecto) o «La pantalla de inicio». Se guarda como `startup: 'tabs' | 'console' | 'home'`; un `settings.json` sin el campo queda en `tabs` y uno que ya decía `console` lo sigue diciendo. Sin pestañas guardadas, o en una ventana abierta con una carpeta, `tabs` abre una consola, como `console`. la decisión es `startupView` (`src/core/settings.ts`). `welcomeSeen` pasa a `true` al abrir una consola desde la pantalla (sus botones, el «+» o Ctrl+Shift+T) o al responder la pregunta.
- **Qué muestra:**
  1. El nombre de la app y una frase: «Una consola de verdad, con un cuadro de texto para escribir cómodo». A la derecha, chico, «Idioma» con el mismo selector que en Configuración (el mismo ajuste `language`). Los idiomas van con su propio nombre (Español, English) y Automático dice a cuál da, «Automático (Español)», para que se encuentre aunque la pantalla esté en el idioma equivocado. Está siempre, no sólo la primera vez. Elegir idioma no marca `welcomeSeen`.
  2. Un botón por shell conocida, con la etiqueta del selector de la pestaña. La consola por defecto va destacada (marcada «por defecto») y tiene el foco, así que Enter la abre. Cada botón abre una pestaña con esa shell, que queda como la última usada.
  3. «¿Cómo querés que funcione el cuadro?» con «Como una consola» y «Como un editor de texto» (la opción «El cuadro funciona» del punto 3), cada uno con su explicación: que con el cuadro vacío ↑ ↓ recorren el historial y con texto se mueven por el texto (↑ al principio, ↓ al final o entre renglones), que para buscar en el historial a partir de lo ya escrito (como hacen zsh, fish o PSReadLine configurados así) está el modo directo, qué hace Tab, qué teclas van al programa con el cuadro vacío, y en el editor que Ctrl+W con el cuadro vacío cierra la pestaña y que para lo demás está el modo directo (con el atajo configurado). El que corresponde al valor actual se ve marcado. Al elegir, se guarda la opción y `welcomeSeen`, y se aclara que se puede cambiar en Configuración.
  4. Ayuda corta: el cuadro (Enter manda), el atajo configurado del modo directo y para qué sirve, y que Ctrl+Shift+W y la rueda cierran pestañas y Ctrl+Shift+T abre una (en Mac, Cmd).
- **Atajos:** Ctrl+Shift+T y el «+» abren una pestaña con la consola por defecto. Ctrl+Tab, Ctrl+W y Ctrl+Shift+W no hacen nada.

### 9. Archivos e imágenes

A una consola sólo llega texto: de un archivo llega su **ruta**, como en Windows Terminal o iTerm. Qué hace con ella lo decide el programa (Claude Code adjunta la imagen; una shell la usa como argumento). Nada es específico de un programa (`src/core/attach.ts`).

- **Soltar archivos** en cualquier parte de la ventana: sus rutas van a la pestaña visible. En modo cuadro se insertan donde está el cursor, con un espacio que las separa de las palabras de al lado (Ctrl+Z lo deshace en un paso); en modo directo van al programa como un pegado (entre marcas si activó el modo 2004). Un archivo sin ruta en el disco (una imagen arrastrada desde el navegador) muestra un aviso.
- **Pegar sin texto:** si el portapapeles tiene archivos copiados con ruta, van sus rutas. Si tiene una imagen (una captura, «Copiar imagen»), el proceso principal la guarda como PNG en `<temp>/villotty/villotty-AAAAMMDD-HHMMSS-mmm.png` y va esa ruta. Con texto, el pegado de siempre. Vale para Ctrl+V en el cuadro y para «Pegar» del clic derecho (también en modo directo). En modo directo, Ctrl+V es del programa, como cualquier Ctrl+letra: programas como Claude Code leen la imagen del portapapeles por su cuenta (en Windows, con Alt+V).
- **Al final del cuadro, como pegado:** si el programa activó el modo 2004 y el cursor del cuadro está al final, la ruta le llega como un pegado de verdad (entre marcas), seguida de un espacio, y después se relee la línea. Hay programas que tratan distinto lo pegado: Claude Code convierte la ruta de una imagen en «[Image #1]», y el cuadro muestra eso. La edición siguiente también relee la línea (una sola vez), porque el programa puede volver a cambiarla cuando llega más texto (Claude Code agrega un espacio después de la marca). Con el cursor en el medio, sin modo 2004 o con el cuadro «Como un editor de texto», la ruta se escribe letra por letra. Probado con Claude Code v2.1.341: pegar, escribir después, una segunda imagen, borrar hasta la marca y vaciar dejan el cuadro igual a la línea del programa.
- **Las rutas van como las lee la shell de la pestaña:** PowerShell y CMD, entre comillas dobles si hace falta; sh, bash y zsh, entre comillas simples; el bash de Windows (Git Bash, MSYS2) con barras normales (`C:/…`); WSL con `/mnt/c/…`.
- **Las imágenes pegadas se borran** al arrancar la app si tienen más de una semana. Sólo las que siguen ese nombre.
- **La ventana no navega:** el proceso principal frena `will-navigate` y la apertura de ventanas. Sin eso, soltar un archivo donde nadie lo atiende hacía que Chromium lo abriera en lugar de la app.

### 10. Actualizaciones

- La app busca una versión nueva a los 5 segundos de abrir y después cada seis horas. Lee `update.json` del último release publicado (`github.com/EzeVillo/villotty/releases/latest/download/`; los borradores no cuentan): `{"version": "0.0.3", "minimumVersion": "0.0.2"}`. Es el único pedido de red de la app y no manda nada propio: ni identificador ni datos de uso.
- **Opcional** (la versión de la app llega a `minimumVersion`): no interrumpe. Donde se instala sola, se baja sin avisar y recién ahí aparece una franja bajo las pestañas: «La versión X de Villotty está lista para instalarse», con **Reiniciar y actualizar** y **Más tarde**. «Más tarde» la oculta hasta la próxima vez que se abra la app, y la versión se instala sola al cerrar Villotty. Donde se instala a mano, la franja dice que hay una versión nueva, con **Descargar** (abre la landing) y **Más tarde**. Si la descarga falla, ofrece la landing.
- **Obligatoria** (la versión de la app es más vieja que `minimumVersion`): un diálogo que tapa la ventana y no se cierra (Esc no hace nada, los atajos no corren, el cuadro no recibe teclas). Muestra el avance de la descarga y después **Reiniciar y actualizar**; si se instala a mano, **Descargar**. Siempre está **Salir**. Si la descarga falla: **Reintentar**, **Descargar** y **Salir**. Una `minimumVersion` más nueva que la versión publicada no obliga a nada, para no dejar a nadie esperando una versión que no existe.
- **Sin conexión** la app se usa igual: la búsqueda falla en silencio (queda en el registro) y se reintenta en la vuelta siguiente; no demora el arranque. Una obligatoria sólo se puede detectar con conexión: si la conexión se corta mientras se baja, el diálogo ofrece **Reintentar**, **Descargar** y **Salir**, y al abrir la app de nuevo sin conexión no aparece (no se guarda en el disco). Lo prueba `e2e/updates.test.ts` con un puerto cerrado.
- **Dónde se instala sola:** con el instalador de Windows (NSIS, se detecta por su desinstalador junto al .exe) y con el AppImage. La baja electron-updater (`latest.yml`, `latest-linux.yml`) entera, sin descarga diferencial: los instaladores tienen siempre el mismo nombre y el `.blockmap` anterior no se puede pedir. Reiniciar instala en silencio y vuelve a abrir la app; las consolas abiertas se cierran y las pestañas se guardan como al cerrar con la ×. **A mano:** Mac (sin firma, Squirrel.Mac no acepta la actualización), el `.zip` portable y el `.deb`.
- **Obligar a actualizar:** antes del tag `vX.Y.Z`, poner `"villotty": {"minimumVersion": "X.Y.Z"}` en `package.json`; el job `release` de la CI escribe `update.json` con eso (`scripts/release/update-json.ts`). Para cambiarlo en un release ya publicado: `gh release upload vX.Y.Z update.json --clobber`.
- La decisión y los textos están en `src/core/updates.ts`; la búsqueda y la descarga, en `src/main/updates.ts`; el aviso, en `src/renderer/src/updates.ts`. `VILLOTTY_UPDATE_URL` cambia de dónde se lee (para probar; `off` la apaga). Sin la variable, sólo busca la app empaquetada.

## Riesgos

1. Espejo + relectura: desincronizar el cuadro y la línea del programa (texto previo en la línea, autocompletado, pares de paréntesis).
2. Detección de sugerencias: medida con 40 menús reales y 35 pantallas sin menú (ver «Validación»). Lo que queda afuera son las listas sin opción elegida, la selección por color de letra y los programas que esconden el cursor en la pantalla normal.
3. Copia limpia: a veces une líneas que iban separadas.
4. Distribución: instaladores sin firmar (Windows y Mac avisan al abrirlos), actualizaciones que en Mac, el `.zip` y el `.deb` se instalan a mano (punto 10), diferencias de ConPTY.
5. Al reabrir, cada pestaña arranca una consola nueva: no vuelve lo que había en pantalla ni lo que corría.

## Validación

Prototipo probado con PowerShell y Git Bash en Windows; bash o zsh en Mac o Linux; Claude Code (`@` archivos y `/` comandos); vim, `htop`/`top` y una pregunta `y/n`. Medir si el espejo se mantiene sin desfasajes, qué porcentaje de sugerencias se detecta bien y qué tan limpia sale la copia.

**Menú de sugerencias (medido el 2026-12-11).** `scripts/measure/suggestions.ts` abre programas reales en una pseudoterminal y escribe por el mismo controlador que la app, con las fotos asentadas a los 40 ms. En cada punto compara el menú que mostraría la app con lo que se ve en pantalla. Cuenta un acierto si la opción elegida y las opciones son las correctas, y sin menú donde no hay uno.

| | Menús reales bien detectados | Pantallas sin menú, sin menú falso |
| --- | --- | --- |
| Windows (PowerShell 5.1, Git Bash, CMD, Claude Code, node, Python, less, nano) | 15/16 | 22/22 |
| Linux en Docker (zsh, fish, bash, fzf, Inquirer, Clack, Enquirer, prompts, node, Python, less, nano) | 18/24 | 13/13 |

La primera medición, con la heurística de antes, daba 12/16 en Windows y 2/20 en Linux. En Windows fallaba la línea partida de PSReadLine, y el menú volvía un instante después de Esc. En Linux no detectaba ni zsh ni fish ni fzf ni Clack. Los siete que faltan son los casos de «Lo que no detecta». Las listas con opciones dependen de cada instalación (los comandos `/` de Claude Code); los casos lo contemplan. `npm run measure:suggestions` mide en la máquina; `npm run measure:suggestions:linux`, en Docker. Con `--save`, cada caso queda como captura en `src/core/heuristics/fixtures/` para las pruebas.

## Preguntas abiertas

- Ninguna por ahora.

