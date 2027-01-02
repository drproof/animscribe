import { body } from '../../test/creatures.js';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
export const models = [];
const generate = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
const tasks = [],
  out = new URL('../../out/a/', import.meta.url);
function make(task, bones, things = []) {
  const dir = new URL(tasks.push(task) + '/', out);
  models.push(body(bones, { things, rings: 8 }));
  if (!generate) return;
  mkdirSync(dir, { recursive: true });
  const file = new URL('model.glb', dir);
  writeFileSync(file, models.at(-1));
  const b = readFileSync(file);
  if (b.toString('ascii', 0, 4) !== 'glTF' || b.readUInt32LE(8) !== b.length) throw Error(task);
  console.log(tasks.length, b.length);
}
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i)).flat();
const pair = f => [-1, 1].flatMap(f);
const limb = (name, parent, r, ...pts) =>
  pts
    .slice(1)
    .map((end, i) => [
      name + i,
      i ? name + (i - 1) : parent,
      pts[i],
      r * (1 - i * 0.12),
      end,
      r * (1 - (i + 1) * 0.12),
    ]);
make(
  'Tippe mit dem langen Rüssel die Kugel an, ohne den Würfel zu berühren.',
  [
    ['Sockel', null, [0, 0, 0], 0.25, [0, 0.52, 0], 0.12],
    ...limb(
      'Ruessel',
      'Sockel',
      0.07,
      [0, 0.5, 0],
      [0, 0.8, 0.2],
      [0, 0.88, 0.55],
      [0, 0.75, 0.9],
      [0, 0.59, 1.12],
    ),
    ...pair(s =>
      limb('Ohr' + s, 'Sockel', 0.06, [s * 0.09, 0.45, 0], [s * 0.38, 0.59, -0.1], [s * 0.31, 0.8, -0.2]),
    ),
  ],
  [
    ['Kugel', [0, 0.48, 1.29], 0.09],
    ['Wuerfel', [0, 0.44, 0.84], [0.28, 0.27, 0.25]],
  ],
);
make(
  'Berühre mit der oberen Zangenspitze den Würfel, ohne die Kugel zu berühren.',
  [
    ['Leib', null, [0, 0.45, -0.4], 0.17, [0, 0.45, 0.18], 0.1],
    ...pair(s =>
      limb(
        s > 0 ? 'Oben' : 'Unten',
        'Leib',
        0.055,
        [0, 0.45 + s * 0.06, 0.15],
        [0, 0.45 + s * 0.28, 0.42],
        [0, 0.45 + s * 0.25, 0.73],
        [0, 0.45 + s * 0.14, 0.91],
      ),
    ),
    ...pair(s =>
      limb('Kufe' + s, 'Leib', 0.05, [s * 0.1, 0.38, -0.16], [s * 0.24, 0.05, -0.3], [s * 0.24, 0.05, 0.38]),
    ),
  ],
  [
    ['Wuerfel', [0, 0.62, 1.06], [0.14, 0.14, 0.14]],
    ['Kugel', [0, 0.49, 0.79], 0.085],
  ],
);
make(
  'Streiche mit dem mittleren Fühler zuerst über die kleine Kugel und dann über die große.',
  [
    ['Kamm', null, [-0.41, 0.2, 0], 0.11, [0.41, 0.2, 0]],
    ...many(3, i =>
      limb(
        'Fuehler' + i,
        'Kamm',
        0.036,
        [(i - 1) * 0.31, 0.27, 0],
        [(i - 1) * 0.4, 0.59, 0.16],
        [(i - 1) * 0.54, 0.72, 0.48],
        [(i - 1) * 0.6, 0.64, 0.76],
      ),
    ),
  ],
  [
    ['Klein', [-0.19, 0.51, 0.82], 0.06],
    ['Gross', [0.21, 0.49, 0.85], 0.115],
  ],
);
make('Senke zuerst beide Flügel, dann krümme den Schwanz nach oben.', [
  ['Brust', null, [0, 1, 0], 0.16, [0, 1, 0.43], 0.08],
  ...pair(s =>
    limb(
      'Fluegel' + s,
      'Brust',
      0.095,
      [s * 0.1, 1, 0.15],
      [s * 0.49, 1.25, 0.25],
      [s * 0.83, 1.12, 0],
      [s * 1.14, 1.2, -0.18],
    ),
  ),
  ...limb(
    'Schwanz',
    'Brust',
    0.09,
    [0, 1, 0],
    [0, 0.91, -0.25],
    [0, 0.77, -0.5],
    [0, 0.72, -0.78],
    [0, 0.75, -1],
  ),
  ...pair(s => limb('Bart' + s, 'Brust', 0.02, [s * 0.04, 1, 0.42], [s * 0.17, 0.83, 0.57])),
]);
make('Schließe alle fünf Blütenblätter gleichzeitig über der Mitte und öffne sie langsam wieder.', [
  ['Stiel', null, [0, 0, 0], 0.085, [0, 0.8, 0], 0.055],
  ...many(5, i => {
    const p = (r, y) => [r * Math.cos((i * 2 * Math.PI) / 5), y, r * Math.sin((i * 2 * Math.PI) / 5)];
    return limb('Blatt' + i, 'Stiel', 0.079, p(0.04, 0.8), p(0.26, 0.86), p(0.47, 0.99), p(0.58, 1.18));
  }),
]);
make('Hebe das einzelne Hinterbein für einen Moment an und balanciere auf den vier Vorderbeinen.', [
  ['Becken', null, [0, 0.58, -0.35], 0.14, [0, 0.53, 0.42]],
  ...limb(
    'Hinterbein',
    'Becken',
    0.08,
    [0, 0.55, -0.33],
    [0, 0.37, -0.63],
    [0, 0.07, -0.49],
    [0, 0.07, -0.27],
  ),
  ...many(2, i =>
    pair(s =>
      limb(
        'Vorderbein' + i + s,
        'Becken',
        0.05,
        [s * 0.09, 0.5, 0.04 + i * 0.33],
        [s * 0.38, 0.35, 0.04 + i * 0.33],
        [s * 0.31, 0.045, 0.04 + i * 0.33],
        [s * 0.31, 0.045, 0.2 + i * 0.33],
      ),
    ),
  ),
]);
make('Lass die beiden Köpfe einander zugewandt abwechselnd nicken.', [
  ['Stamm', null, [0, 0, 0], 0.28, [0, 0.44, 0], 0.14],
  ...pair(s => [
    ...limb(
      'Hals' + s,
      'Stamm',
      0.074,
      [s * 0.06, 0.43, 0],
      [s * 0.37, 0.63, 0],
      [s * 0.46, 0.95, 0],
      [s * 0.37, 1.2, 0],
    ),
    ['Kopf' + s, 'Hals' + s + '2', [s * 0.37, 1.2, 0], 0.12, [s * 0.16, 1.2, 0], 0.045],
  ]),
]);
make('Lass eine Welle vom kürzesten bis zum längsten Rückenstachel laufen.', [
  ['Ruecken', null, [0, 0.22, -0.8], 0.15, [0, 0.22, 0.8]],
  ...many(7, i =>
    limb(
      'Stachel' + i,
      'Ruecken',
      0.05,
      [0, 0.33, i * 0.24 - 0.72],
      [0, 0.46 + 0.03 * i, i * 0.24 - 0.76],
      [0, 0.56 + 0.07 * i, i * 0.24 - 0.81],
    ),
  ),
  ...pair(s =>
    limb(
      'Flosse' + s,
      'Ruecken',
      0.065,
      [s * 0.12, 0.2, 0],
      [s * 0.33, 0.16, -0.13],
      [s * 0.48, 0.18, -0.34],
    ),
  ),
]);
if (generate) writeFileSync(new URL('tasks.json', out), JSON.stringify(tasks, null, 2));
