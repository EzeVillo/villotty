// Landing de Villotty: botón de descarga según el sistema y la demo de la portada.
//
// La demo imita lo esencial de la app: lo que se escribe en el cuadro aparece
// en vivo en la línea de la consola, Enter lo envía y Ctrl+C sin selección
// corta. El cuadro es un <textarea> de verdad, así que seleccionar y escribir
// encima, Ctrl+Z y pegar funcionan solos. La consola es una imitación que
// entiende pocos comandos (los textos están en site/src/copy.mjs).
(function () {
  "use strict";

  /* Medición (Umami, ver page.html). Los clics en enlaces van por atributos
     data-umami-event; acá sólo lo que no es un clic. Si Umami no cargó
     (bloqueador, localhost), no pasa nada. */

  var tracked = {};
  function trackOnce(name, properties) {
    if (tracked[name]) return;
    tracked[name] = true;
    try {
      if (window.umami && typeof window.umami.track === "function") {
        var result = window.umami.track(name, properties);
        if (result && typeof result.catch === "function") result.catch(function () {});
      }
    } catch (error) { /* La medición nunca corta la página. */ }
  }

  /* Sistema: la tarjeta de descarga que corresponde y el texto del botón. */

  function detectOs() {
    var data = navigator.userAgentData;
    var text = ((data && data.platform) || navigator.platform || "") + " " + (navigator.userAgent || "");
    text = text.toLowerCase();
    if (/android|iphone|ipad|ipod/.test(text)) return null;
    if (text.indexOf("mac") !== -1) return "mac";
    if (text.indexOf("win") !== -1) return "windows";
    if (text.indexOf("linux") !== -1 || text.indexOf("x11") !== -1) return "linux";
    return null;
  }

  var os = detectOs();
  var cta = document.getElementById("cta");
  if (os && cta) {
    var label = cta.getAttribute("data-" + os);
    if (label) cta.textContent = label;
    // Windows tiene un solo instalador: el botón lo baja directo. En Mac
    // (Apple Silicon o Intel) y Linux (AppImage o .deb) hay que elegir.
    if (os === "windows") cta.href = cta.getAttribute("data-windows-href") || cta.href;
    cta.setAttribute("data-umami-event-os", os);
    var card = document.querySelector('.platform[data-os="' + os + '"]');
    if (card) card.classList.add("is-yours");
  }

  /* Demo */

  var screen = document.getElementById("demo-screen");
  var box = document.getElementById("demo-box");
  var hilite = document.getElementById("demo-hilite");
  var source = document.getElementById("demo-copy");
  if (!screen || !box || !hilite || !source) return;

  var copy = JSON.parse(source.textContent || "{}");
  var field = box.parentElement;
  var lines = [];
  var commits = copy.commits.slice();
  var MAX_LINES = 200;

  function span(className, text) {
    var node = document.createElement("span");
    if (className) node.className = className;
    node.textContent = text;
    return node;
  }

  function prompt() {
    return [span("user", copy.user + "@" + copy.host), span("", ":"), span("path", copy.path), span("", "$ ")];
  }

  /** La entrada como la muestra bash: la primera línea tras el prompt, las demás tras «> ». */
  function inputNodes(text) {
    var parts = text.split("\n");
    var nodes = [];
    parts.forEach(function (part, index) {
      if (index > 0) nodes.push(span("", "\n"), span("dim", "> "));
      nodes.push(span("", part));
    });
    return nodes;
  }

  function pushLine(nodes) {
    var line = document.createElement("span");
    line.className = "line";
    nodes.forEach(function (node) {
      line.appendChild(node);
    });
    lines.push(line);
    if (lines.length > MAX_LINES) lines.shift();
  }

  function pushText(text, className) {
    text.split("\n").forEach(function (part) {
      pushLine([span(className || "", part)]);
    });
  }

  function render() {
    var current = document.createElement("span");
    current.className = "line";
    prompt().concat(inputNodes(box.value)).forEach(function (node) {
      current.appendChild(node);
    });
    current.appendChild(span("cursor", ""));
    screen.replaceChildren.apply(screen, lines.concat([current]));
    screen.scrollTop = screen.scrollHeight;
  }

  function randomHash() {
    var hex = "";
    for (var i = 0; i < 7; i++) hex += Math.floor(Math.random() * 16).toString(16);
    return hex;
  }

  function stripQuotes(text) {
    return text.replace(/^(["'])([\s\S]*)\1$/, "$2");
  }

  function run(input) {
    pushLine(prompt().concat(inputNodes(input)));
    var command = input.trim();
    if (command === "") return;
    var match;
    if (command === "help" || command === "ayuda") {
      pushText(copy.help, "dim");
    } else if (command === "clear" || command === "cls") {
      lines = [];
    } else if (command === "ls") {
      pushText(copy.files.join("  "));
    } else if (command === "pwd") {
      pushText(copy.home);
    } else if (command === "date") {
      pushText(new Date().toLocaleString(copy.locale));
    } else if ((match = /^echo(?:\s+([\s\S]*))?$/.exec(command))) {
      pushText(stripQuotes((match[1] || "").trim()));
    } else if (/^git\s+log\b/.test(command)) {
      commits.forEach(function (commit) {
        pushLine([span("hash", commit[0]), span("", " " + commit[1])]);
      });
    } else if ((match = /^git\s+commit\s+(?:-a\s+)?-m\s+(["'])([\s\S]+)\1$/.exec(command))) {
      var hash = randomHash();
      commits.unshift([hash, match[2]]);
      pushText("[main " + hash + "] " + match[2]);
      pushText(copy.commitStats);
    } else {
      pushText(command.split(/\s+/)[0] + ": " + copy.notFound, "dim");
    }
  }

  // fromPerson: false cuando envía la reproducción automática.
  function send(fromPerson) {
    if (fromPerson) {
      // Sólo el nombre del comando si la demo lo conoce: lo escrito no sale de la página.
      var name = box.value.trim().split(/\s+/)[0];
      var known = ["help", "ayuda", "clear", "cls", "ls", "pwd", "date", "echo", "git"];
      trackOnce("demo_command", { command: known.indexOf(name) !== -1 ? name : "otro" });
    }
    run(box.value);
    box.value = "";
    render();
  }

  box.addEventListener("input", function () {
    stopAutoplay();
    render();
  });

  box.addEventListener("keydown", function (event) {
    stopAutoplay();
    if (event.isComposing) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      send(true);
      return;
    }
    // Ctrl+C (Cmd+C en Mac) sin selección corta, como en la app; con selección copia.
    var copyChord = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "c";
    if (copyChord && box.selectionStart === box.selectionEnd) {
      event.preventDefault();
      pushLine(prompt().concat(inputNodes(box.value), [span("dim", "^C")]));
      box.value = "";
      render();
    }
  });

  /* Reproducción automática: escribe, «selecciona» una frase, la reemplaza y
     envía. Se corta apenas la persona toca el cuadro. */

  var playing = false;
  var cancelled = false;

  function stopAutoplay() {
    if (!playing) return;
    cancelled = true;
    playing = false;
    unmark();
  }

  ["pointerdown", "focus"].forEach(function (type) {
    box.addEventListener(type, stopAutoplay);
  });

  function sleep(ms) {
    return new Promise(function (resolve) {
      window.setTimeout(resolve, ms);
    });
  }

  function mark(start, end) {
    var value = box.value;
    hilite.replaceChildren(
      document.createTextNode(value.slice(0, start)),
      Object.assign(document.createElement("mark"), { textContent: value.slice(start, end) }),
      document.createTextNode(value.slice(end)),
    );
    hilite.scrollTop = box.scrollTop;
    field.classList.add("is-marked");
  }

  function unmark() {
    field.classList.remove("is-marked");
    hilite.replaceChildren();
  }

  /** Escribe `text` en la posición `at`, de a una letra. false si se cortó. */
  async function typeAt(text, at, delay) {
    for (var i = 0; i < text.length; i++) {
      if (cancelled) return false;
      box.value = box.value.slice(0, at + i) + text[i] + box.value.slice(at + i);
      render();
      await sleep(delay + Math.random() * delay * 0.6);
    }
    return !cancelled;
  }

  async function autoplay(play) {
    playing = true;
    if (!(await typeAt(play.before, 0, 34))) return;
    await sleep(380);
    if (cancelled) return;
    send();
    await sleep(900);
    if (!(await typeAt(play.type, 0, 36))) return;
    await sleep(700);
    if (cancelled) return;
    var start = box.value.indexOf(play.select);
    var end = start + play.select.length;
    mark(start, end);
    await sleep(1300);
    if (cancelled) return;
    unmark();
    box.value = box.value.slice(0, start) + box.value.slice(end);
    render();
    if (!(await typeAt(play.replace, start, 50))) return;
    await sleep(900);
    if (cancelled) return;
    send(false);
    playing = false;
  }

  var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced || !copy.play) {
    // Sin animación: el historial ya muestra un comando y el cuadro espera.
    if (copy.play) run(copy.play.before);
    render();
  } else {
    render();
    window.setTimeout(function () {
      if (!cancelled) autoplay(copy.play);
    }, 900);
  }
})();
