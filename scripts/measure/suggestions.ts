// Mide la detección del menú de sugerencias con programas reales.
//
// Cada caso abre un programa en una pseudoterminal, escribe a través del mismo
// controlador que usa la app (`src/core/controller.ts`), con la salida pasando
// por el mismo emulador (xterm.js headless) y una foto asentada 40 ms después
// de cada salida, como `scheduleSettle` en el renderer. En cada punto marcado
// compara el menú que mostraría la app con lo que hay de verdad en pantalla.
//
// Uso: node scripts/measure/suggestions.ts [filtro...] [opciones]
//   Sin filtro corre todos los casos de esta plataforma cuyo programa exista.
//   --verbose  muestra la pantalla de cada punto de control (--styles, con colores)
//   --trace    cada tecla y cada foto asentada (--screens, con la pantalla)
//   --save     guarda la salida cruda de cada caso como captura de las pruebas
//   El informe completo (con las pantallas de los fallos) queda en
//   <tmp>/villotty-measure/suggestions-<plataforma>.txt.
//
// No manda Enter a programas que podrían hacer algo con él (Claude Code):
// se sale con Esc y Ctrl+C.

import { spawn, type IPty } from 'node-pty';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createController, type Action, type KeyKind } from '../../src/core/controller.ts';
import type { SuggestionList } from '../../src/core/heuristics/suggestions.ts';
import { isTerminalReport } from '../../src/core/reports.ts';
import { rowText, type Cell, type Screen } from '../../src/core/screen.ts';
import { integrationKind, withShellIntegration, ZSH_FILES } from '../../src/core/shell-integration.ts';
import { createVirtualTerminal, type VirtualTerminal } from '../../src/core/testing.ts';
import { cases, type Case, type Expect, type Step } from './suggestion-cases.ts';

const SETTLE_MS = 40;
const TRACE = process.argv.includes('--trace') || process.argv.includes('--screens');
const SCREENS = process.argv.includes('--screens');
const STYLES = process.argv.includes('--styles');
const SAVE = process.argv.includes('--save');

/** Tramos de estilo de una fila: columna inicial y colores, para ver qué resalta el programa. */
function styleRuns(cells: Screen['lines'][number]['cells']): string {
  const color = (c: Cell['fg']) => (c.kind === 'default' ? '-' : c.kind === 'palette' ? `p${c.index}` : `#${c.value.toString(16).padStart(6, '0')}`);
  const runs: string[] = [];
  let last = '';
  cells.forEach((cell, col) => {
    if (cell.width === 0) return;
    const key = `${color(cell.fg)}/${color(cell.bg)}${cell.inverse ? '/inv' : ''}${cell.bold ? '/b' : ''}${cell.dim ? '/dim' : ''}`;
    if (key !== last) runs.push(`${col}:${key}`);
    last = key;
  });
  return runs.join(' ');
}

interface Outcome {
  readonly caseId: string;
  readonly program: string;
  readonly label: string;
  readonly expected: Expect;
  readonly verdict: 'acierto' | 'no-detectado' | 'falso-positivo' | 'menu-incorrecto' | 'parpadeo';
  readonly detail: string;
  readonly screen: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function baseEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === 'string') env[key] = value;
  }
  env.TERM = 'xterm-256color';
  env.COLORTERM = 'truecolor';
  return env;
}

/** Pantalla legible para el informe: texto de cada fila, resaltado y cursor. */
function describe(screen: Screen): string {
  const out: string[] = [];
  for (let row = 0; row < screen.rows; row++) {
    const line = screen.lines[row];
    if (!line) continue;
    const text = rowText(line).replace(/\s+$/u, '');
    let marks = '';
    for (const cell of line.cells) {
      if (cell.width === 0) continue;
      marks += cell.inverse ? 'I' : cell.bg.kind !== 'default' ? 'B' : cell.dim ? 'd' : ' ';
    }
    marks = marks.replace(/\s+$/u, '');
    if (!text && !marks) continue;
    out.push(`${String(row).padStart(2)} |${text}`);
    if (marks) out.push(`   |${marks}`);
    if (STYLES) out.push(`   ${styleRuns(line.cells)}`);
  }
  const c = screen.cursor;
  out.push(`cursor ${c.row},${c.col} visible=${c.visible} alt=${screen.altScreen} inputStart=${JSON.stringify(screen.inputStart)}`);
  return out.join('\n');
}

function menuText(list: SuggestionList | null): string {
  if (!list) return 'sin menú';
  const items = list.items.map((item, index) => (index === list.selected ? `[${item.text}]` : item.text));
  const shown = items.length > 12 ? [...items.slice(0, 12), `… (${items.length})`] : items;
  return `${list.layout}${list.layout === 'grid' ? `×${list.columns}` : ''}: ${shown.join(' | ')}`;
}

function judge(expected: Expect, got: SuggestionList | null, flicker: SuggestionList | null): { verdict: Outcome['verdict']; detail: string } {
  if (expected === null) {
    if (got) return { verdict: 'falso-positivo', detail: menuText(got) };
    if (flicker) return { verdict: 'parpadeo', detail: `apareció y se fue: ${menuText(flicker)}` };
    return { verdict: 'acierto', detail: 'sin menú' };
  }
  if (!got) {
    const why = expected.selected === null ? 'lista sin opción elegida' : `esperaba [${String(expected.selected)}]`;
    return { verdict: 'no-detectado', detail: why };
  }
  const texts = got.items.map((item) => item.text);
  const problems: string[] = [];
  const selected = texts[got.selected] ?? '';
  const want = expected.selected;
  const matches = want === null ? false : typeof want === 'string' ? selected === want : want.test(selected);
  if (!matches) problems.push(`seleccionada «${selected}», esperaba «${String(want)}»`);
  for (const item of expected.includes ?? []) {
    if (!texts.includes(item)) problems.push(`falta «${item}»`);
  }
  for (const item of expected.excludes ?? []) {
    if (texts.includes(item)) problems.push(`sobra «${item}»`);
  }
  if (expected.count !== undefined && texts.length !== expected.count) problems.push(`${texts.length} opciones, esperaba ${expected.count}`);
  if (expected.layout && got.layout !== expected.layout) problems.push(`forma ${got.layout}, esperaba ${expected.layout}`);
  if (problems.length > 0) return { verdict: 'menu-incorrecto', detail: `${problems.join('; ')} — ${menuText(got)}` };
  return { verdict: 'acierto', detail: menuText(got) };
}

class Session {
  readonly vt: VirtualTerminal;
  readonly pty: IPty;
  readonly controller = createController();
  menu: SuggestionList | null = null;
  /** Menús que se mostraron desde el último punto de control. */
  shown: SuggestionList[] = [];
  box = '';
  /** Salida y envíos desde el último paso, para guardar la captura. */
  output = '';
  sent = '';
  private chain: Promise<void> = Promise.resolve();
  private lastData = Date.now();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private driving = false;

  constructor(file: string, args: readonly string[], env: Record<string, string>, cwd: string, cols: number, rows: number) {
    this.vt = createVirtualTerminal(cols, rows);
    this.pty = spawn(file, [...args], {
      name: 'xterm-256color',
      cols,
      rows,
      cwd,
      env,
      ...(process.platform === 'win32' ? { useConpty: true } : {}),
    });
    // Como la app: las respuestas de la terminal llegan al programa (fzf
    // --height pregunta dónde está el cursor antes de dibujar).
    this.vt.onReply((data) => {
      if (isTerminalReport(data)) this.pty.write(data);
    });
    this.pty.onData((data) => {
      this.output += data;
      this.lastData = Date.now();
      this.chain = this.chain.then(() => this.vt.write(data));
      if (this.driving) this.schedule();
    });
  }

  /** Desde acá, la salida dispara fotos asentadas como en la app. */
  startDriving(): void {
    this.driving = true;
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.chain.then(() => {
        if (!this.controller.needsSettle()) return;
        const shot = this.vt.snapshot();
        this.run(this.controller.screenSettled(shot));
        if (SCREENS) console.log(describe(shot));
        if (TRACE) console.log(`  · foto: ${this.controller.lastDecision.event} menú=${menuText(this.controller.lastDecision.menu).slice(0, 60)}`);
      });
    }, SETTLE_MS);
  }

  run(actions: readonly Action[]): void {
    for (const action of actions) {
      if (action.type === 'write') this.write(action.data);
      else if (action.type === 'setBox') this.box = action.text;
      else if (action.type === 'showMenu') {
        this.menu = action.list;
        this.shown.push(action.list);
      } else if (action.type === 'hideMenu') this.menu = null;
    }
    if (this.controller.awaitingReread()) this.schedule();
  }

  write(data: string): void {
    this.sent += data;
    this.pty.write(data);
  }

  /** Lo que salió y se mandó desde la última vez. */
  take(): { send: string; output: string } {
    const taken = { send: this.sent, output: this.output };
    this.sent = '';
    this.output = '';
    return taken;
  }

  /** Espera a que el programa se quede quieto `quietMs`, con tope `maxMs`. */
  async quiet(quietMs: number, maxMs: number): Promise<void> {
    // El silencio se cuenta desde la acción o desde la última salida, lo que
    // sea posterior: un programa lento (el completado de PowerShell) todavía
    // no respondió cuando se empieza a esperar.
    const start = Date.now();
    while (Date.now() - start < maxMs) {
      await sleep(25);
      if (Date.now() - Math.max(this.lastData, start) >= quietMs) break;
    }
    await this.chain;
    // Que corra la última foto asentada pendiente.
    await sleep(SETTLE_MS + 30);
    await this.chain;
  }

  async type(text: string, gapMs: number): Promise<void> {
    for (const ch of text) {
      const next = this.box + ch;
      const screen = this.controller.needsPreSendScreen(next) ? this.vt.snapshot() : null;
      this.box = next;
      this.run(this.controller.boxChanged(next, next.length, screen, false));
      await sleep(gapMs);
    }
  }

  async erase(count: number, gapMs: number): Promise<void> {
    for (let i = 0; i < count && this.box !== ''; i++) {
      const next = this.box.slice(0, -1);
      this.box = next;
      this.run(this.controller.boxChanged(next, next.length, null, false));
      await sleep(gapMs);
    }
  }

  key(kind: KeyKind): boolean {
    if (!this.controller.handlesKey(kind)) return false;
    this.run(this.controller.keyForwarded(kind, this.vt.snapshot()));
    return true;
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    try {
      this.pty.kill();
    } catch {
      // Ya pudo haber salido.
    }
    this.vt.dispose();
  }
}

async function runCase(spec: Case, verbose: boolean): Promise<Outcome[]> {
  const launch = spec.launch();
  let args = launch.args;
  let env = { ...baseEnv(), ...(launch.env ?? {}) };
  if (launch.integration) {
    const shell = { id: launch.integration, file: launch.file, args: launch.args };
    if (integrationKind(shell) !== 'none') {
      const wrapped = withShellIntegration(shell, env, process.platform, zshDir(shell));
      args = wrapped.args;
      env = { ...wrapped.env };
    }
  }
  const session = new Session(launch.file, args, env, launch.cwd ?? tmpdir(), spec.cols, spec.rows);
  const outcomes: Outcome[] = [];
  const recorded: { label: string; send: string; output: string }[] = [];
  try {
    await session.quiet(spec.startQuietMs ?? 800, spec.startMaxMs ?? 20000);
    recorded.push({ label: 'inicio', ...session.take() });
    session.startDriving();
    for (const step of spec.steps) {
      await doStep(session, spec, step, outcomes, verbose);
      if (step.type !== 'expect' && step.type !== 'reset') recorded.push({ label: stepLabel(step), ...session.take() });
    }
  } finally {
    session.dispose();
  }
  if (SAVE) saveFixture(spec, recorded);
  return outcomes;
}

function stepLabel(step: Step): string {
  if (step.type === 'type') return `escribe ${step.text}`;
  if (step.type === 'key') return `tecla ${step.kind}`;
  if (step.type === 'erase') return 'borra';
  if (step.type === 'raw') return 'manda';
  return step.type;
}

/** Guarda la salida cruda como captura de las pruebas (`src/core/heuristics/fixtures/`). */
function saveFixture(spec: Case, steps: readonly { label: string; send: string; output: string }[]): void {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'core', 'heuristics', 'fixtures');
  const path = join(dir, `${spec.id}.json`);
  const fixture = {
    name: spec.id,
    program: spec.program,
    cols: spec.cols,
    rows: spec.rows,
    note: `Grabada por scripts/measure/suggestions.ts (caso ${spec.id}).`,
    steps,
  };
  writeFileSync(path, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
  console.log(`captura: ${path}`);
}

async function doStep(session: Session, spec: Case, step: Step, outcomes: Outcome[], verbose: boolean): Promise<void> {
  const quietMs = spec.quietMs ?? 500;
  const maxMs = spec.maxMs ?? 8000;
  if (step.type === 'raw') {
    session.write(step.data);
    await session.quiet(step.quietMs ?? quietMs, step.maxMs ?? maxMs);
    return;
  }
  if (step.type === 'type') {
    if (TRACE) console.log(`  escribe ${JSON.stringify(step.text)}`);
    await session.type(step.text, step.gapMs ?? 60);
    await session.quiet(step.quietMs ?? quietMs, step.maxMs ?? maxMs);
    return;
  }
  if (step.type === 'erase') {
    await session.erase(step.count ?? Number.POSITIVE_INFINITY, step.gapMs ?? 40);
    await session.quiet(step.quietMs ?? quietMs, step.maxMs ?? maxMs);
    return;
  }
  if (step.type === 'key') {
    const handled = session.key(step.kind);
    if (TRACE) console.log(`  tecla ${step.kind}${handled ? '' : ' (la app no la toma)'}`);
    // Sin menú, la app no se queda con la tecla; acá se manda igual al programa
    // si el caso lo pide (por ejemplo, la flecha que mueve un menú no detectado).
    if (!handled && step.force) session.write(step.force);
    await session.quiet(step.quietMs ?? quietMs, step.maxMs ?? maxMs);
    return;
  }
  if (step.type === 'reset') {
    session.shown = [];
    return;
  }
  // expect
  const screen = session.vt.snapshot();
  const got = session.menu;
  const flicker = session.shown.find((list) => list !== got) ?? null;
  const { verdict, detail } = judge(step.menu, got, flicker);
  outcomes.push({
    caseId: spec.id,
    program: spec.program,
    label: step.label,
    expected: step.menu,
    verdict,
    detail,
    screen: describe(screen),
  });
  if (verbose) console.log(describe(screen));
  session.shown = [];
}

function available(spec: Case): boolean {
  if (spec.platform !== 'any' && spec.platform !== process.platform) return false;
  const launch = spec.launch();
  if (/[\\/]/u.test(launch.file) && !existsSync(launch.file)) return false;
  if (launch.cwd && !existsSync(launch.cwd)) return false;
  return (launch.requires ?? []).every((path) => existsSync(path));
}

/** Los archivos de la integración de zsh, como los escribe la app en userData. */
function zshDir(shell: { id: string; file: string }): string | null {
  if (integrationKind(shell) !== 'zsh') return null;
  const dir = join(tmpdir(), 'villotty-measure', 'shell-integration', 'zsh');
  mkdirSync(dir, { recursive: true });
  for (const [name, body] of Object.entries(ZSH_FILES)) writeFileSync(join(dir, name), body);
  return dir;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const verbose = argv.includes('--verbose');
  const filters = argv.filter((arg) => !arg.startsWith('--'));
  const selected = cases.filter((spec) => filters.length === 0 || filters.some((f) => spec.id.includes(f)));
  const all: Outcome[] = [];
  const skipped: string[] = [];
  for (const spec of selected) {
    if (!available(spec)) {
      skipped.push(spec.id);
      continue;
    }
    process.stdout.write(`${spec.id} … `);
    let outcomes: Outcome[] = [];
    let attempt = 0;
    // Una corrida puede fallar por tiempos del programa; se reintenta una vez y se informa.
    for (;;) {
      try {
        outcomes = await runCase(spec, verbose);
        break;
      } catch (error) {
        attempt++;
        if (attempt > 1) {
          console.log(`error: ${String(error)}`);
          break;
        }
      }
    }
    all.push(...outcomes);
    const bad = outcomes.filter((o) => o.verdict !== 'acierto');
    console.log(bad.length === 0 ? `${outcomes.length}/${outcomes.length}` : `${outcomes.length - bad.length}/${outcomes.length}`);
    for (const o of bad) console.log(`   ✗ ${o.label}: ${o.verdict} — ${o.detail}`);
  }
  report(all, skipped);
}

function report(all: readonly Outcome[], skipped: readonly string[]): void {
  const menus = all.filter((o) => o.expected !== null);
  const plain = all.filter((o) => o.expected === null);
  const ok = (list: readonly Outcome[]) => list.filter((o) => o.verdict === 'acierto').length;
  const pct = (n: number, d: number) => (d === 0 ? '—' : `${Math.round((n / d) * 100)}%`);
  const lines: string[] = [];
  lines.push(`Menús reales: ${ok(menus)}/${menus.length} bien detectados (${pct(ok(menus), menus.length)})`);
  lines.push(`  no detectados: ${menus.filter((o) => o.verdict === 'no-detectado').length}`);
  lines.push(`  detectados con error: ${menus.filter((o) => o.verdict === 'menu-incorrecto').length}`);
  lines.push(`Pantallas sin menú: ${ok(plain)}/${plain.length} sin menú falso (${pct(ok(plain), plain.length)})`);
  lines.push(`  falsos positivos: ${plain.filter((o) => o.verdict === 'falso-positivo').length}`);
  lines.push(`  parpadeos: ${plain.filter((o) => o.verdict === 'parpadeo').length}`);
  const programs = [...new Set(all.map((o) => o.program))];
  for (const program of programs) {
    const mine = all.filter((o) => o.program === program);
    lines.push(`  ${program}: ${ok(mine)}/${mine.length}`);
  }
  if (skipped.length > 0) lines.push(`Sin correr (programa no disponible): ${skipped.join(', ')}`);
  console.log(`\n${lines.join('\n')}`);
  const dir = join(tmpdir(), 'villotty-measure');
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `suggestions-${process.platform}.txt`);
  const body = all.map((o) => [
    `## ${o.caseId} — ${o.label}: ${o.verdict}`,
    o.detail,
    ...(o.verdict === 'acierto' ? [] : ['', o.screen]),
    '',
  ].join('\n'));
  writeFileSync(path, `${lines.join('\n')}\n\n${body.join('\n')}`, 'utf8');
  console.log(`informe: ${path}`);
}

await main();
process.exit(0);
