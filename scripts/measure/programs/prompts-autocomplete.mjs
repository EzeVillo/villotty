// prompts: autocompletado.
import prompts from 'prompts';
import { BRANCHES } from './options.mjs';

const { rama } = await prompts({
  type: 'autocomplete',
  name: 'rama',
  message: 'Rama',
  choices: BRANCHES.map((title) => ({ title })),
});
console.log(`elegida: ${rama}`);
