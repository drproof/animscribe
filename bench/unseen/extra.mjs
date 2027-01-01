import { mkdirSync, writeFileSync } from 'node:fs';
import { body } from '../../test/creatures.js';
import { pathToFileURL } from 'node:url';
export const extra = [];
const generate = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;

const out = new URL('../../out/u/', import.meta.url);
const prompts = [];
function make(task, bones, things = [], rigid = false) {
  const dir = new URL(13 + prompts.length + '/', out);
  if (generate) mkdirSync(dir, { recursive: true });
  const data = body(bones, { things, rigid, rings: 8 });
  if (new DataView(new Uint8Array(data).buffer).getUint32(0, true) !== 0x46546c67) throw Error('GLB');
  extra.push(data);
  if (generate) writeFileSync(new URL('model.glb', dir), new Uint8Array(data));
  prompts.push(task);
}

make('Die Luftqualle soll sanft einen Meter aufsteigen und wieder auf ihre Ausgangshöhe sinken.', [
  ['bell', null, [0, 1.3, 0], 0.32, [0, 1.58, 0], 0.11],
  ...Array.from({ length: 5 }, (_, i) => {
    const a = i * Math.PI * 0.4;
    const p = (r, y) => [r * Math.cos(a), y, r * Math.sin(a)];
    return [
      ['rim' + i, 'bell', p(0.22, 1.31), 0.042],
      ['strand' + i, 'rim' + i, p(0.29, 1.1), 0.033],
      ['thread' + i, 'strand' + i, p(0.24, 0.89), 0.026, p(0.31, 0.65), 0.008],
    ];
  }).flat(),
]);

make(
  'Der Trommler soll die Spitzen seiner beiden Schlägel vor der Brust zweimal zusammenschlagen.',
  [
    ['torso', null, [0, 0, 0], 0.28, [0, 0.86, 0], 0.17],
    ['head', 'torso', [0, 0.83, 0], 0.14, [0, 1.09, 0.05], 0.09],
    ...[-1, 1].flatMap(s => [
      ['arm' + s, 'torso', [0.16 * s, 0.72, 0], 0.065],
      ['elbow' + s, 'arm' + s, [0.41 * s, 0.54, 0.11], 0.052],
      ['stick' + s, 'elbow' + s, [0.39 * s, 0.68, 0.33], 0.025],
      ['mallet' + s, 'stick' + s, [0.32 * s, 0.89, 0.45], 0.047, [0.29 * s, 0.95, 0.49], 0.052],
    ]),
  ],
  [],
  true,
);

make(
  'Der Schnabel soll zuerst die kleine Kugel und dann die große Kugel antippen.',
  [
    ['breast', null, [0, 0, 0], 0.23, [0, 0.39, 0], 0.14],
    ['neck', 'breast', [0, 0.38, 0], 0.088],
    ['throat', 'neck', [0, 0.63, -0.11], 0.067],
    ['chin', 'throat', [0, 0.83, 0.06], 0.08],
    ['beak', 'chin', [0, 0.84, 0.22], 0.062, [0, 0.77, 0.48], 0.008],
  ],
  [
    ['small', [-0.27, 0.57, 0.53], 0.064],
    ['large', [0.31, 0.45, 0.48], 0.13],
  ],
);

// Five links of length .2, sphere surface .99 from the first joint.
make(
  'Der fest verwurzelte Polyp soll mit der Tentakelspitze die Kugel berühren.',
  [
    ['foot', null, [0, 0, 0], 0.19, [0, 0.24, 0], 0.085],
    ['stem', 'foot', [0, 0.24, 0], 0.075],
    ['bend', 'stem', [0, 0.44, 0], 0.062],
    ['curl', 'bend', [0, 0.6, 0.12], 0.052],
    ['lash', 'curl', [0, 0.72, 0.28], 0.038],
    ['tip', 'lash', [0, 0.72, 0.48], 0.028, [0, 0.6, 0.64], 0.009],
  ],
  [['orb', [0, 0.24 + 0.6 * 1.07, 0.8 * 1.07], 0.08]],
);
if (generate) writeFileSync(new URL('extra.json', out), JSON.stringify(prompts, null, 2) + '\n');
