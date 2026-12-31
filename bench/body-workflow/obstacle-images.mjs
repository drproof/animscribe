import { writeFileSync, mkdirSync } from 'node:fs';
import { picture } from '../../src/any/tools.js';
import { moveBody } from '../../src/any/move.js';
import { cases, obstacle, sample } from './obstacles.mjs';

const dir = 'out/workflow/obstacles';
mkdirSync(dir, { recursive: true });
for (const [i, row] of cases.entries()) {
  const { B, S, spec } = sample(row, [obstacle(i)]);
  const original = moveBody(B, spec, spec.clips[0], false);
  const k = [4, 6, 9].includes(i) ? 45 : 60;
  const pair = {
    ...S,
    frames: [original.frames[k], S.frames[k]],
    times: [S.times[k], S.times[k]],
  };
  writeFileSync(
    dir + '/' + row[0] + '-' + row[1] + '.png',
    picture(B, pair, ['3/4', 'top'], 2, [0, S.dur], [row[1], 'Block']),
  );
}
