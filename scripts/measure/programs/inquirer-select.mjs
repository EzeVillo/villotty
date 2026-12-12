// Inquirer (`@inquirer/prompts`): lista para elegir con flechas (escribir salta a la opción).
import { select } from '@inquirer/prompts';
import { BRANCHES } from './options.mjs';

const answer = await select({ message: 'Rama', choices: BRANCHES.map((value) => ({ value })) });
console.log(`elegida: ${answer}`);
