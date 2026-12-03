import { soma } from './calc.js';

const [a, b] = process.argv.slice(2).map(Number);
console.log(`resultado: ${soma(a, b) + 1}`);
