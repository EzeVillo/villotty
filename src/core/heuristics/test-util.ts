// Ayudas de las pruebas. No importar desde el código de las heurísticas.

import type { Screen } from '../screen.ts';
import { createVirtualTerminal, screenFromAnsi } from '../testing.ts';
import type { GridPos } from './types.ts';

export function render(lines: readonly string[], rows: number, cursor?: GridPos): string {
  let data = '';
  for (let index = 0; index < rows; index++) {
    data += `\u001b[${index + 1};1H\u001b[0m\u001b[K${lines[index] ?? ''}`;
  }
  if (cursor) data += `\u001b[${cursor.row + 1};${cursor.col + 1}H`;
  return data;
}

export async function paint(cols: number, rows: number, lines: readonly string[], cursor?: GridPos, extra = ''): Promise<Screen> {
  return screenFromAnsi(cols, rows, `\u001b[2J${render(lines, rows, cursor)}${extra}`);
}

export async function paintPair(
  cols: number,
  rows: number,
  before: readonly string[],
  after: readonly string[],
  cursor?: GridPos,
  extra = '',
): Promise<{ prev: Screen; curr: Screen }> {
  const vt = createVirtualTerminal(cols, rows);
  await vt.write(`\u001b[2J${render(before, rows, cursor)}${extra}`);
  const prev = vt.snapshot();
  await vt.write(`${render(after, rows, cursor)}${extra}`);
  const curr = vt.snapshot();
  vt.dispose();
  return { prev, curr };
}
