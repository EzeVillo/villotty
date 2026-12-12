// Clack (`@clack/prompts`, el de create-vite y otros): autocompletado.
import { autocomplete, isCancel } from '@clack/prompts';
import { BRANCHES } from './options.mjs';

const answer = await autocomplete({
  message: 'Rama',
  options: BRANCHES.map((value) => ({ value, label: value })),
});
console.log(isCancel(answer) ? 'cancelado' : `elegida: ${answer}`);
