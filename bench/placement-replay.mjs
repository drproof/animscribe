import { scene } from './placement-cases.mjs';
import { score } from './placement-score.mjs';

const [id, seed = 56001] = process.argv.slice(2).map(Number);
if (!Number.isSafeInteger(id) || id < 0 || !Number.isSafeInteger(seed))
  throw Error('node bench/placement-replay.mjs ID [SEED]');
const input = scene(id, seed);
console.log(input.src);
console.log(JSON.stringify(score(input), null, 2));
