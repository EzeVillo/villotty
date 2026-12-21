// Textos de la landing. El español es la fuente; el inglés tiene que tener
// las mismas claves (scripts/site/check.mjs lo comprueba).
//
// Las claves que terminan en «Html» se insertan tal cual (llevan <mark>,
// <kbd>, <strong> o enlaces). El resto se escapa.

export const copy = {
  es: {
    'meta.title': 'Villotty: la consola, con un cuadro de texto de verdad',
    'meta.description':
      'Villotty abre tu consola de siempre y le pone abajo un cuadro de texto normal: seleccionás y escribís encima, Ctrl+Z deshace, Ctrl+V pega. Gratis para Windows, Mac y Linux.',
    'meta.ogTitle': 'Escribí en la consola como escribís en cualquier lado',
    'meta.ogDescription':
      'Tu consola real, con un cuadro de texto que se comporta como uno: seleccionar y escribir encima, Ctrl+Z, Ctrl+V. Gratis para Windows, Mac y Linux.',
    'meta.ogAlt': 'Villotty: arriba, una consola con bash; abajo, un cuadro de texto con una frase seleccionada.',

    skip: 'Ir al contenido',
    'nav.label': 'Principal',
    'nav.download': 'Descargar',
    'nav.language': 'English',

    'hero.titleHtml': 'Escribí en la consola como escribís en <mark>cualquier lado</mark>.',
    'hero.leadHtml':
      'Villotty abre tu consola de siempre (PowerShell, bash, zsh) y le pone abajo un cuadro de texto como el de cualquier chat. Seleccionás con el mouse y escribís encima, <kbd>Ctrl</kbd>+<kbd>Z</kbd> deshace, <kbd>Ctrl</kbd>+<kbd>V</kbd> pega. <kbd>Ctrl</kbd>+<kbd>C</kbd> copia lo que seleccionaste; si no hay nada, corta el programa como siempre. Lo que escribís llega a la consola al instante.',
    'hero.cta': 'Descargar gratis',
    'hero.ctaWindows': 'Descargar para Windows',
    'hero.ctaMac': 'Descargar para Mac',
    'hero.ctaLinux': 'Descargar para Linux',
    'hero.note': 'Gratis. Windows, Mac y Linux. Sin cuenta.',

    'demo.label': 'Demo de Villotty',
    'demo.screenLabel': 'Salida de la consola de la demo',
    'demo.boxLabel': 'Cuadro de texto de la demo',
    'demo.placeholder': 'Escribí acá. Enter envía, Shift+Enter agrega una línea.',
    'demo.captionHtml':
      'Este cuadro es de verdad: seleccioná una palabra y escribí encima, o probá <kbd>Ctrl</kbd>+<kbd>Z</kbd>. La consola de esta página es una imitación; la de Villotty es la tuya.',
    'demo.noscript': 'La demo necesita JavaScript. El resto de la página no.',

    'compare.title': 'Lo de siempre, también en la consola',
    'compare.intro':
      'La consola nació antes que el mouse y se nota. Estas son cosas que hacés sin pensar en cualquier programa y que en una consola no andan como esperás.',
    'compare.colTask': 'Querés',
    'compare.colTerminal': 'En una consola común',
    'compare.colVillotty': 'En Villotty',
    'compare.r1.task': 'Seleccionar una palabra y escribir encima',
    'compare.r1.terminal': 'La selección es de la pantalla: lo que escribís va adonde estaba el cursor.',
    'compare.r1.villotty': 'Se reemplaza, como en cualquier campo de texto.',
    'compare.r2.task': 'Hacer clic donde querés corregir',
    'compare.r2.terminal': 'El clic no mueve el cursor. Hay que ir con las flechas.',
    'compare.r2.villotty': 'El cursor va adonde hacés clic.',
    'compare.r3.task': 'Deshacer',
    'compare.r3.terminalHtml': 'Depende de la shell: en bash es <kbd>Ctrl</kbd>+<kbd>_</kbd>, y <kbd>Ctrl</kbd>+<kbd>Z</kbd> suspende el programa.',
    'compare.r3.villottyHtml': '<kbd>Ctrl</kbd>+<kbd>Z</kbd>, de a una palabra.',
    'compare.r4.task': 'Copiar',
    'compare.r4.terminalHtml': 'En muchas, <kbd>Ctrl</kbd>+<kbd>C</kbd> corta el programa y copiar es <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>C</kbd>.',
    'compare.r4.villottyHtml': '<kbd>Ctrl</kbd>+<kbd>C</kbd> copia si hay algo seleccionado; si no, corta el programa.',
    'compare.r5.task': 'Pegar',
    'compare.r5.terminalHtml': '<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> o clic derecho, según la consola.',
    'compare.r5.villottyHtml': '<kbd>Ctrl</kbd>+<kbd>V</kbd>.',
    'compare.r6.task': 'Escribir en varias líneas',
    'compare.r6.terminal': 'Enter manda lo que llevás escrito.',
    'compare.r6.villottyHtml': '<kbd>Shift</kbd>+<kbd>Enter</kbd> agrega una línea; <kbd>Enter</kbd> envía.',

    'menu.title': 'Las sugerencias, en un menú que se toca',
    'menu.body':
      'Cuando el programa muestra opciones (el completado de PowerShell, los comandos con / de Claude Code, los archivos con @), Villotty las muestra también junto al cuadro. Elegís con las flechas o con un clic.',
    'menu.alt':
      'Villotty con PowerShell 7: escrito Get-C, la consola muestra la grilla de comandos y el mismo menú aparece arriba del cuadro, con Get-ChildItem elegido.',
    'menu.caption': 'PowerShell 7: Tab muestra los comandos que empiezan con Get-C.',

    'direct.title': 'vim, htop, Claude Code: tal cual',
    'direct.bodyHtml':
      'Los programas que ocupan la pantalla entera se ven como son. Con <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>D</kbd>, el modo directo manda cada tecla al programa. Con los menús que se manejan con flechas, Villotty entra solo y te avisa.',
    'direct.alt':
      'Villotty con vim abierto en un archivo de JavaScript. El borde de la consola es naranja y abajo dice «Modo directo: escribís directo en la consola».',
    'direct.caption': 'vim en modo directo: las teclas van a vim, no al cuadro.',

    'copy.title': 'Copiá respuestas sin bordes',
    'copy.bodyHtml':
      'Los programas que dibujan cajas, como los asistentes de IA de la consola, cortan el texto a mano. Al copiar con <kbd>Ctrl</kbd>+<kbd>C</kbd>, Villotty saca los bordes y vuelve a unir los párrafos. <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>C</kbd> copia tal cual.',
    'copy.seen': 'Lo que ves en la consola',
    'copy.pasted': 'Lo que pegás',
    'copy.lines': [
      'Para levantar el proyecto, instalá las',
      'dependencias y arrancá el servidor de',
      'desarrollo:',
      '',
      '  npm install',
      '  npm run dev',
      '',
      'La app queda en http://localhost:5173.',
    ],

    'shells.title': 'Tu consola, no una imitación',
    'shells.body':
      'Villotty no reemplaza tu shell: la abre en una consola real del sistema. Por eso funcionan tus alias, tu historial, tu prompt y cualquier programa.',
    'shells.listLabel': 'Consolas que Villotty encuentra solo',
    'shells.custom': 'o cualquier ejecutable que elijas',
    'shells.factsLabel': 'Además',
    'shells.fact1': 'Pestañas, cada una con su consola.',
    'shells.factFolder': 'En Windows, clic derecho en una carpeta y «Abrir con Villotty».',
    'shells.fact2': 'En español y en inglés.',
    'shells.fact3': 'Sin IA en el medio y sin cuenta. A internet, Villotty sólo va a ver si hay una versión nueva.',

    'download.title': 'Descargá Villotty',
    'download.intro': 'Gratis. Elegí tu sistema.',
    'download.windows': 'Windows',
    'download.windowsMain': 'Instalador',
    'download.windowsAlt': 'Portable (.zip)',
    'download.windowsNote': 'Windows 10 u 11, 64 bits.',
    'download.windowsFirstHtml':
      'Puede aparecer «Windows protegió tu PC» porque la app no está firmada. Tocá <strong>Más información</strong> y después <strong>Ejecutar de todas formas</strong>.',
    'download.mac': 'Mac',
    'download.macMain': 'Apple Silicon',
    'download.macAlt': 'Intel',
    'download.macNote': 'Apple Silicon es chip M1 o posterior.',
    'download.macFirstHtml':
      'macOS la bloquea porque no está firmada. Abrila desde <strong>Ajustes del Sistema → Privacidad y seguridad → Abrir igualmente</strong>. Si dice que está dañada, corré <code>xattr -cr /Applications/Villotty.app</code> en la Terminal.',
    'download.linux': 'Linux',
    'download.linuxMain': 'AppImage',
    'download.linuxAlt': '.deb (Debian, Ubuntu)',
    'download.linuxNote': 'x86-64.',
    'download.linuxFirstHtml': 'Al AppImage dale permiso de ejecución (<code>chmod +x</code>) y abrilo.',
    'download.firstTitle': 'La primera vez que la abras',
    'download.allHtml': 'Todas las versiones y el código están en <a href="https://github.com/EzeVillo/villotty">GitHub</a>.',
    'download.yours': 'Tu sistema',

    'faq.title': 'Preguntas',
    'faq.q1': '¿Cuesta algo?',
    'faq.a1Html':
      'No. Villotty es gratis, de código abierto (licencia MIT) y no pide cuenta. Si te sirve, podés apoyarlo como <a href="https://github.com/sponsors/EzeVillo" data-umami-event="sponsor_click" data-umami-event-place="faq">sponsor en GitHub</a>.',
    'faq.q2': '¿Reemplaza a mi consola?',
    'faq.a2':
      'Villotty es la ventana; la consola de adentro es la de tu sistema. Tus comandos, tus alias y tus programas funcionan igual que siempre.',
    'faq.q3': '¿Usa inteligencia artificial o manda datos?',
    'faq.a3':
      'No. Lo que escribís va directo a tu consola y no sale de tu computadora. Lo único que Villotty consulta en internet es si hay una versión nueva, en GitHub, sin mandar nada tuyo.',
    'faq.q4': '¿Funciona con Claude Code y otros programas de consola?',
    'faq.a4':
      'Está probado con Claude Code, incluidos los comandos con / y los archivos con @. Villotty no tiene nada armado para un programa en particular: lee lo que el programa muestra en pantalla.',
    'faq.q5': '¿Qué pasa si una sugerencia no aparece en el menú?',
    'faq.a5':
      'La seguís viendo en la consola, dibujada por el programa, y podés elegirla en modo directo. Villotty nunca borra lo que no pudo leer: te avisa.',
    'faq.q6': '¿Por qué Windows o macOS avisan al instalarla?',
    'faq.a6':
      'Porque la app no tiene firma digital. Los pasos para abrirla igual están en cada sistema, arriba en «Descargá Villotty».',
    'faq.q7': '¿Se actualiza sola?',
    'faq.a7':
      'Con el instalador de Windows y con el AppImage, sí: baja la versión nueva y te avisa para reiniciar; si lo dejás para más tarde, se instala cuando la cerrás. En Mac, con el .zip y con el .deb te avisa y te trae a esta página. Cuando una actualización es importante, la app pide instalarla antes de seguir.',

    'footer.madeHtml': 'Hecho por <a href="https://ezevillo.com/">EzeVillo</a>.',
    'footer.code': 'Código en GitHub',
    'footer.sponsor': 'Sponsor',
    'footer.license': 'Código abierto, licencia MIT.',
    'footer.privacy': 'Esta página cuenta visitas con Umami, sin cookies. La app no mide nada: sólo busca versiones nuevas.',


    // La demo del principio. Es una imitación: sólo entiende estos comandos.
    demo: {
      user: 'ana',
      host: 'villotty',
      path: '~/proyecto',
      home: '/home/ana/proyecto',
      files: ['LEEME.md', 'estilos.css', 'index.html', 'menu.js'],
      commits: [
        ['5785cee', 'Agrega el menú de inicio'],
        ['3edb504', 'Corrige los acentos del título'],
        ['0893a60', 'Primera versión de la página'],
      ],
      commitStats: ' 1 archivo cambiado, 3 inserciones(+), 1 eliminación(-)',
      play: {
        before: 'git log --oneline',
        type: 'git commit -m "Corrige el menú de inicio"',
        select: 'menú de inicio',
        replace: 'botón de descarga',
      },
      help: 'Esta demo entiende ls, pwd, echo, date, clear y git log/commit. En Villotty, todo lo responde tu consola real.',
      notFound: 'comando no encontrado. Esta demo entiende pocos comandos (probá «help»); en Villotty contesta tu consola real.',
      locale: 'es-AR',
    },
  },

  en: {
    'meta.title': 'Villotty: your terminal, with a real text box',
    'meta.description':
      'Villotty opens your usual shell and puts a normal text box under it: select and type over, Ctrl+Z undoes, Ctrl+V pastes. Free for Windows, Mac and Linux.',
    'meta.ogTitle': 'Type in your terminal like you type everywhere else',
    'meta.ogDescription':
      'Your real shell, with a text box that behaves like one: select and type over, Ctrl+Z, Ctrl+V. Free for Windows, Mac and Linux.',
    'meta.ogAlt': 'Villotty: a bash terminal on top, and below it a text box with a phrase selected.',

    skip: 'Skip to content',
    'nav.label': 'Main',
    'nav.download': 'Download',
    'nav.language': 'Español',

    'hero.titleHtml': 'Type in your terminal like you type <mark>everywhere else</mark>.',
    'hero.leadHtml':
      'Villotty opens your usual shell (PowerShell, bash, zsh) and puts a text box under it, like the one in any chat app. Select with the mouse and type over it, <kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes, <kbd>Ctrl</kbd>+<kbd>V</kbd> pastes. <kbd>Ctrl</kbd>+<kbd>C</kbd> copies your selection; with nothing selected, it stops the program as usual. What you type reaches the shell as you type it.',
    'hero.cta': 'Download for free',
    'hero.ctaWindows': 'Download for Windows',
    'hero.ctaMac': 'Download for Mac',
    'hero.ctaLinux': 'Download for Linux',
    'hero.note': 'Free. Windows, Mac and Linux. No account.',

    'demo.label': 'Villotty demo',
    'demo.screenLabel': 'Demo terminal output',
    'demo.boxLabel': 'Demo text box',
    'demo.placeholder': 'Type here. Enter sends, Shift+Enter adds a line.',
    'demo.captionHtml':
      'This box is real: select a word and type over it, or try <kbd>Ctrl</kbd>+<kbd>Z</kbd>. The terminal on this page is a mock-up; the one in Villotty is yours.',
    'demo.noscript': 'The demo needs JavaScript. The rest of the page does not.',

    'compare.title': 'The usual things, in the terminal too',
    'compare.intro':
      'The terminal is older than the mouse, and it shows. These are things you do without thinking in any other app, and they don’t work the way you expect in a terminal.',
    'compare.colTask': 'You want to',
    'compare.colTerminal': 'In a regular terminal',
    'compare.colVillotty': 'In Villotty',
    'compare.r1.task': 'Select a word and type over it',
    'compare.r1.terminal': 'The selection belongs to the screen: what you type goes where the cursor was.',
    'compare.r1.villotty': 'It gets replaced, like in any text field.',
    'compare.r2.task': 'Click where you want to fix something',
    'compare.r2.terminal': 'Clicking doesn’t move the cursor. You use the arrow keys.',
    'compare.r2.villotty': 'The cursor goes where you click.',
    'compare.r3.task': 'Undo',
    'compare.r3.terminalHtml': 'Depends on the shell: in bash it’s <kbd>Ctrl</kbd>+<kbd>_</kbd>, and <kbd>Ctrl</kbd>+<kbd>Z</kbd> suspends the program.',
    'compare.r3.villottyHtml': '<kbd>Ctrl</kbd>+<kbd>Z</kbd>, one word at a time.',
    'compare.r4.task': 'Copy',
    'compare.r4.terminalHtml': 'In many, <kbd>Ctrl</kbd>+<kbd>C</kbd> stops the program and copy is <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>C</kbd>.',
    'compare.r4.villottyHtml': '<kbd>Ctrl</kbd>+<kbd>C</kbd> copies if something is selected; otherwise it stops the program.',
    'compare.r5.task': 'Paste',
    'compare.r5.terminalHtml': '<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> or right-click, depending on the terminal.',
    'compare.r5.villottyHtml': '<kbd>Ctrl</kbd>+<kbd>V</kbd>.',
    'compare.r6.task': 'Write several lines',
    'compare.r6.terminal': 'Enter sends what you have so far.',
    'compare.r6.villottyHtml': '<kbd>Shift</kbd>+<kbd>Enter</kbd> adds a line; <kbd>Enter</kbd> sends.',

    'menu.title': 'Suggestions, in a menu you can click',
    'menu.body':
      'When the program shows options (PowerShell completion, Claude Code’s / commands and @ files), Villotty also shows them next to the box. Pick one with the arrow keys or a click.',
    'menu.alt':
      'Villotty with PowerShell 7: after typing Get-C, the terminal shows the grid of commands and the same menu appears above the box, with Get-ChildItem selected.',
    'menu.caption': 'PowerShell 7: Tab lists the commands that start with Get-C.',

    'direct.title': 'vim, htop, Claude Code: as they are',
    'direct.bodyHtml':
      'Full-screen programs look the way they should. With <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>D</kbd>, direct mode sends every key to the program. For menus you drive with the arrow keys, Villotty switches on its own and tells you.',
    'direct.alt':
      'Villotty with vim open on a JavaScript file. The terminal has an orange border, and below it says “Direct mode: you type straight into the terminal”.',
    'direct.caption': 'vim in direct mode: keys go to vim, not to the box.',

    'copy.title': 'Copy answers without the borders',
    'copy.bodyHtml':
      'Programs that draw boxes, like AI assistants in the terminal, break their text by hand. When you copy with <kbd>Ctrl</kbd>+<kbd>C</kbd>, Villotty removes the borders and joins the paragraphs back. <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>C</kbd> copies it as is.',
    'copy.seen': 'What you see in the terminal',
    'copy.pasted': 'What you paste',
    'copy.lines': [
      'To run the project, install the',
      'dependencies and start the',
      'development server:',
      '',
      '  npm install',
      '  npm run dev',
      '',
      'The app runs at http://localhost:5173.',
    ],

    'shells.title': 'Your shell, not an imitation',
    'shells.body':
      'Villotty doesn’t replace your shell: it opens it in a real system terminal. That’s why your aliases, your history, your prompt and every program keep working.',
    'shells.listLabel': 'Shells Villotty finds on its own',
    'shells.custom': 'or any executable you pick',
    'shells.factsLabel': 'Also',
    'shells.fact1': 'Tabs, each with its own shell.',
    'shells.factFolder': 'On Windows, right-click a folder and choose “Open with Villotty”.',
    'shells.fact2': 'In English and Spanish.',
    'shells.fact3': 'No AI in between and no account. Villotty only goes online to check for a new version.',

    'download.title': 'Download Villotty',
    'download.intro': 'Free. Pick your system.',
    'download.windows': 'Windows',
    'download.windowsMain': 'Installer',
    'download.windowsAlt': 'Portable (.zip)',
    'download.windowsNote': 'Windows 10 or 11, 64-bit.',
    'download.windowsFirstHtml':
      'You may see “Windows protected your PC” because the app isn’t signed. Click <strong>More info</strong>, then <strong>Run anyway</strong>.',
    'download.mac': 'Mac',
    'download.macMain': 'Apple Silicon',
    'download.macAlt': 'Intel',
    'download.macNote': 'Apple Silicon means an M1 chip or later.',
    'download.macFirstHtml':
      'macOS blocks it because it isn’t signed. Open it from <strong>System Settings → Privacy &amp; Security → Open Anyway</strong>. If it says the app is damaged, run <code>xattr -cr /Applications/Villotty.app</code> in Terminal.',
    'download.linux': 'Linux',
    'download.linuxMain': 'AppImage',
    'download.linuxAlt': '.deb (Debian, Ubuntu)',
    'download.linuxNote': 'x86-64.',
    'download.linuxFirstHtml': 'Make the AppImage executable (<code>chmod +x</code>) and open it.',
    'download.firstTitle': 'The first time you open it',
    'download.allHtml': 'Every version and the source code are on <a href="https://github.com/EzeVillo/villotty">GitHub</a>.',
    'download.yours': 'Your system',

    'faq.title': 'Questions',
    'faq.q1': 'Does it cost anything?',
    'faq.a1Html':
      'No. Villotty is free, open source (MIT license) and doesn’t ask for an account. If it helps you, you can support it as a <a href="https://github.com/sponsors/EzeVillo" data-umami-event="sponsor_click" data-umami-event-place="faq">GitHub sponsor</a>.',
    'faq.q2': 'Does it replace my terminal?',
    'faq.a2':
      'Villotty is the window; the shell inside is your system’s. Your commands, aliases and programs work the same as always.',
    'faq.q3': 'Does it use AI or send data?',
    'faq.a3':
      'No. What you type goes straight to your shell and never leaves your computer. The only thing Villotty checks online is whether there’s a new version, on GitHub, without sending anything of yours.',
    'faq.q4': 'Does it work with Claude Code and other terminal programs?',
    'faq.a4':
      'It’s tested with Claude Code, including / commands and @ files. Villotty has nothing built for any particular program: it reads what the program shows on screen.',
    'faq.q5': 'What if a suggestion doesn’t show up in the menu?',
    'faq.a5':
      'You still see it in the terminal, drawn by the program, and you can pick it in direct mode. Villotty never deletes what it couldn’t read: it tells you.',
    'faq.q6': 'Why do Windows or macOS warn me when I install it?',
    'faq.a6':
      'Because the app isn’t digitally signed. The steps to open it anyway are under each system, in “Download Villotty” above.',
    'faq.q7': 'Does it update itself?',
    'faq.a7':
      'With the Windows installer and the AppImage, yes: it downloads the new version and asks you to restart; if you leave it for later, it installs when you close it. On a Mac, with the .zip and with the .deb, it tells you and brings you to this page. When an update is important, the app asks you to install it before going on.',

    'footer.madeHtml': 'Made by <a href="https://ezevillo.com/">EzeVillo</a>.',
    'footer.code': 'Source on GitHub',
    'footer.sponsor': 'Sponsor',
    'footer.license': 'Open source, MIT license.',
    'footer.privacy': 'This page counts visits with Umami, without cookies. The app measures nothing: it only checks for new versions.',


    demo: {
      user: 'ana',
      host: 'villotty',
      path: '~/project',
      home: '/home/ana/project',
      files: ['README.md', 'index.html', 'menu.js', 'styles.css'],
      commits: [
        ['5785cee', 'Add the start menu'],
        ['3edb504', 'Fix the title accents'],
        ['0893a60', 'First version of the page'],
      ],
      commitStats: ' 1 file changed, 3 insertions(+), 1 deletion(-)',
      play: {
        before: 'git log --oneline',
        type: 'git commit -m "Fix the start menu"',
        select: 'start menu',
        replace: 'download button',
      },
      help: 'This demo understands ls, pwd, echo, date, clear and git log/commit. In Villotty, your real shell answers everything.',
      notFound: 'command not found. This demo knows a few commands (try “help”); in Villotty your real shell answers.',
      locale: 'en-US',
    },
  },
};
