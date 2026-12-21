import { ensureModel, ensureRuntime } from './model.mjs';

await ensureModel((line) => console.log(line));
ensureRuntime();
console.log('The model and its runtime are in place.');
