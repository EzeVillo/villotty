// Enquirer: autocompletado.
import enquirer from 'enquirer';
import { BRANCHES } from './options.mjs';

const { AutoComplete } = enquirer;
const answer = await new AutoComplete({ name: 'rama', message: 'Rama', limit: 10, choices: BRANCHES }).run();
console.log(`elegida: ${answer}`);
