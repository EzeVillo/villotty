// Inquirer (`@inquirer/prompts`): búsqueda con la lista debajo de lo escrito.
import { search } from '@inquirer/prompts';
import { filter } from './options.mjs';

const answer = await search({
  message: 'Rama',
  source: async (term) => filter(term).map((value) => ({ value })),
});
console.log(`elegida: ${answer}`);
