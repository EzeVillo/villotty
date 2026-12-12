import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  HISTORY_LIMIT,
  emptyShellHistory,
  historyEdited,
  historyFromJson,
  historyIdle,
  historyNewer,
  historyOlder,
  normalizeHistory,
  recallAllowed,
  rememberCommand,
} from './history.ts';

test('no guarda vacíos, lo que empieza con espacio ni una repetición de la última', () => {
  let history = emptyShellHistory();
  history = rememberCommand(history, 'bash', '');
  history = rememberCommand(history, 'bash', ' echo');
  history = rememberCommand(history, 'bash', 'ls');
  history = rememberCommand(history, 'bash', 'ls');
  history = rememberCommand(history, 'bash', 'pwd');
  history = rememberCommand(history, 'bash', 'ls');
  assert.deepEqual(history.byShell.bash, ['ls', 'pwd', 'ls']);
  assert.equal(rememberCommand(history, 'bash', 'ls'), history);
  assert.equal(rememberCommand(history, '', 'ls'), history);
});

test('cada shell tiene su lista y se quedan las últimas 500', () => {
  let history = emptyShellHistory();
  history = rememberCommand(history, 'powershell', 'Get-Date');
  history = rememberCommand(history, 'bash', 'ls');
  assert.deepEqual(history.byShell.powershell, ['Get-Date']);
  assert.deepEqual(history.byShell.bash, ['ls']);

  const lines = Array.from({ length: HISTORY_LIMIT + 3 }, (_item, index) => `c${index}`);
  let entries: readonly string[] = [];
  let full = emptyShellHistory();
  for (const line of lines) {
    full = rememberCommand(full, 'bash', line);
    entries = full.byShell.bash ?? [];
  }
  assert.equal(entries.length, HISTORY_LIMIT);
  assert.equal(entries[0], 'c3');
  assert.equal(entries[entries.length - 1], `c${HISTORY_LIMIT + 2}`);
});

test('↑ recorre hacia atrás y ↓ devuelve el borrador', () => {
  const entries = ['uno', 'dos', 'tres'];
  const first = historyOlder(entries, historyIdle(), 'borrador');
  assert.equal(first?.text, 'tres');
  assert.equal(first?.place.index, 2);
  assert.equal(first?.place.draft, 'borrador');

  const second = historyOlder(entries, first!.place, 'tres');
  assert.equal(second?.text, 'dos');
  const third = historyOlder(entries, second!.place, 'dos');
  assert.equal(third?.text, 'uno');
  assert.equal(third?.place.index, 0);
  const stuck = historyOlder(entries, third!.place, 'uno');
  assert.equal(stuck?.text, 'uno');
  assert.equal(stuck?.place.index, 0);

  const back = historyNewer(entries, stuck!.place);
  assert.equal(back?.text, 'dos');
  const next = historyNewer(entries, back!.place);
  assert.equal(next?.text, 'tres');
  const draft = historyNewer(entries, next!.place);
  assert.equal(draft?.text, 'borrador');
  assert.equal(draft?.place.index, null);
  assert.equal(historyNewer(entries, historyIdle()), null);
  assert.equal(historyOlder([], historyIdle(), 'x'), null);
});

test('editar el cuadro termina el recorrido', () => {
  const place = historyOlder(['ls'], historyIdle(), '')!.place;
  const edited = historyEdited(place);
  assert.equal(edited.index, null);
  assert.equal(edited.draft, '');
  const idle = historyIdle();
  assert.equal(historyEdited(idle), idle);
});

test('un archivo roto o con basura queda en entradas útiles', () => {
  assert.deepEqual(historyFromJson(null), emptyShellHistory());
  assert.deepEqual(historyFromJson('{'), emptyShellHistory());
  assert.deepEqual(historyFromJson('[]'), emptyShellHistory());
  const parsed = normalizeHistory({
    bash: ['ls', 'ls', ' echo', '', 'pwd', 3, 'pwd'],
    '': ['no'],
    __proto__: ['no'],
    powershell: 'Get-Date',
  });
  assert.deepEqual(parsed.byShell.bash, ['ls', 'pwd']);
  assert.equal(parsed.byShell.powershell, undefined);
  assert.equal('' in parsed.byShell, false);
});

test('el historial se recorre con el cuadro vacío o si ya se lo está recorriendo', () => {
  const entries = ['ls', 'pwd'];
  assert.equal(recallAllowed(historyIdle(), ''), true);
  assert.equal(recallAllowed(historyIdle(), 'git st'), false);
  const step = historyOlder(entries, historyIdle(), '');
  assert.ok(step);
  assert.equal(recallAllowed(step.place, step.text), true);
  assert.equal(recallAllowed(historyEdited(step.place), 'pwd!'), false);
});
