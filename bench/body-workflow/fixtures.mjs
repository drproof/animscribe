import { body, octopus } from '../../test/creatures.js';
import { writeFileSync, mkdirSync } from 'node:fs';

import { pathToFileURL } from 'node:url';
export const tripod = body(
  [
    ['core', undefined, [0, 0.62, 0], 0.14, [0, 0.62, 0.26]],
    ...[
      [0.26, 0.15],
      [-0.26, 0.15],
      [0, -0.32],
    ].flatMap(([x, z], i) => [
      ['hip' + i, 'core', [x * 0.45, 0.57, z * 0.45], 0.055],
      ['knee' + i, 'hip' + i, [x * 1.25, 0.33, z * 1.25], 0.045],
      ['foot' + i, 'knee' + i, [x, 0.04, z], 0.04, [x, 0.04, z + 0.09]],
    ]),
    ['sail', 'core', [0, 0.72, -0.06], 0.05, [0, 1.08, -0.24]],
    ...Array.from({ length: 6 }, (_, i) => [
      'nose' + i,
      i ? 'nose' + (i - 1) : 'core',
      [0, 0.68 - i * 0.06, 0.24 + 0.09 * i],
      0.04,
      i === 5 ? [0, 0.32, 0.78] : undefined,
    ]),
  ],
  { things: [['Fruit', [0, 0.13, 1.42], 0.105]] },
);
export const octo = octopus({ things: [['Pearl', [0.33, 0.16, 0.85], 0.09]] });
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  mkdirSync('out/workflow', { recursive: true });
  writeFileSync('out/workflow/tripod.glb', tripod);
  writeFileSync('out/workflow/octo.glb', octo);
}
