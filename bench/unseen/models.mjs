import { body } from '../../test/creatures.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
export const bodies = [];
const generate = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
const tasks = [],
  out = new URL('../../out/u/', import.meta.url);
function make(task, bones, things = [], rigid = false) {
  const dir = new URL(tasks.push(task) + '/', out);
  bodies.push(body(bones, { things, rigid }));
  if (generate) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(new URL('model.glb', dir), bodies.at(-1));
  }
}
function limb(name, r, points, parent = 'core') {
  return points
    .slice(0, -1)
    .map((p, i) => [
      name + i,
      i ? name + (i - 1) : parent,
      p,
      r * (1 - (0.5 * i) / points.length),
      points[i + 1],
      r * (1 - (0.5 * (i + 1)) / points.length),
    ]);
}
const pair = f => [-1, 1].flatMap(s => f(s, s < 0 ? 'A' : 'B'));
const pedestal = (h, r) => ['core', null, [0, 0, 0], r, [0, h, 0], r * 0.72];
make(
  'Die beiden Trommelschlägel treffen gleichzeitig je eine der Platten und federn zurück.',
  [
    pedestal(0.68, 0.24),
    ...pair((s, n) =>
      limb('mallet' + n, 0.06, [
        [s * 0.14, 0.63, 0],
        [s * 0.45, 0.95, 0.18],
        [s * 0.5, 0.78, 0.56],
        [s * 0.5, 0.64, 0.78],
      ]),
    ),
  ],
  pair((s, n) => [['Pad' + n, [s * 0.5, 0.36, 0.78], [0.4, 0.1, 0.36]]]),
  true,
);
make(
  'Die Kelchranke berührt mit ihrer Spitze erst die Perle, dann den Würfel und richtet sich wieder auf.',
  [
    pedestal(0.28, 0.29),
    ...limb('vine', 0.082, [
      [0, 0.26, 0],
      [0, 0.58, -0.06],
      [0, 0.91, 0.01],
      [0, 1.12, 0.22],
      [0, 1.19, 0.47],
      [0, 1.15, 0.66],
    ]),
    ...pair((s, n) =>
      limb('leaf' + n, 0.07, [
        [s * 0.12, 0.2, 0],
        [s * 0.48, 0.34, -0.14],
        [s * 0.6, 0.55, -0.24],
      ]),
    ),
  ],
  [
    ['Perle', [-0.49, 0.89, 0.75], 0.096],
    ['Wuerfel', [0.58, 0.72, 0.69], [0.2, 0.2, 0.2]],
  ],
);
make(
  'Der Dreizack legt alle drei Taster gleichzeitig an ihre jeweilige Kugel und hält kurz inne.',
  [
    pedestal(0.48, 0.35),
    ...[-1, 0, 1].flatMap(s =>
      limb('prong' + (s + 1) + '_', 0.043, [
        [s * 0.21, 0.46, 0],
        [s * 0.32, 0.75, 0.19],
        [s * 0.38, 0.77, 0.48],
        [s * 0.4, 0.65, 0.66],
      ]),
    ),
  ],
  [-1, 0, 1].map(s => ['Orb' + (s + 1), [s * 0.53, 0.51, 0.77], 0.08]),
);
make(
  'Der Schwanenkran senkt die Hakenspitze auf die hohe Stufe und setzt sie danach auf die niedrige.',
  [
    pedestal(0.76, 0.19),
    ...limb('boom', 0.073, [
      [0, 0.73, 0],
      [0, 1.25, -0.16],
      [0, 1.42, 0.51],
      [0, 1.18, 0.98],
      [0, 0.95, 0.95],
    ]),
    ...limb('weight', 0.13, [
      [0, 0.62, 0],
      [0, 0.63, -0.44],
    ]),
  ],
  [
    ['Hoch', [-0.33, 0.4, 1], [0.48, 0.8, 0.42]],
    ['Tief', [0.37, 0.17, 1.12], [0.48, 0.34, 0.42]],
  ],
  true,
);
make(
  'Die fest verwurzelte Peitsche streckt sich so nah wie möglich zur Frucht, zögert und gibt nach.',
  [
    pedestal(0.21, 0.36),
    ...limb(
      'whip',
      0.064,
      Array.from({ length: 7 }, (_, i) => [0, 0.21 + 0.2 * i, 0.025 * i * i]),
    ),
  ],
  [['Frucht', [0.41, 0.84, 1.62], 0.08]],
);
make(
  'Der feststehende Signalarm versucht den Schalter zu erreichen und verharrt an seiner Reichweitengrenze.',
  [
    pedestal(0.93, 0.18),
    ...limb('lever', 0.055, [
      [0, 0.91, 0],
      [0.35, 1.03, 0],
      [0.46, 1.38, 0],
      [0.68, 1.4, 0],
    ]),
    ...pair((s, n) =>
      limb('brace' + n, 0.042, [
        [0, 0.32, 0],
        [0, 0.04, s * 0.48],
      ]),
    ),
  ],
  [['Schalter', [1.1, 1.25, 0.1], [0.12, 0.19, 0.19]]],
  true,
);
const trunk = (h, r, z) => ['core', null, [0, h, -z], r, [0, h, z]];
const legs = (h, zs, w) =>
  pair((s, n) =>
    zs.flatMap((z, i) =>
      limb('leg' + n + i + '_', 0.05, [
        [s * 0.1, h, z],
        [s * w, h * 0.65, z + 0.13],
        [s * w * 0.84, 0.03, z],
        [s * w * 0.84, 0.03, z + 0.11],
      ]),
    ),
  );
make('Der sechsbeinige Kammkäfer läuft flott geradeaus und bremst bis zum Stillstand.', [
  trunk(0.39, 0.14, 0.53),
  ...legs(0.39, [-0.42, 0, 0.42], 0.42),
  ...[-0.32, 0, 0.32].map((z, i) => ['crest' + i, 'core', [0, 0.47, z], 0.085, [0, 0.78, z - 0.15], 0.01]),
  ['nose', 'core', [0, 0.39, 0.5], 0.1, [0, 0.36, 0.78], 0.055],
]);
make('Das Stelzentier macht im Stand eine tiefe Verbeugung, alle vier Füße bleiben stehen.', [
  trunk(0.88, 0.16, 0.34),
  ...legs(0.88, [-0.31, 0.31], 0.34),
  ...limb('neck', 0.095, [
    [0, 0.9, 0.29],
    [0, 1.26, 0.43],
    [0, 1.57, 0.42],
    [0, 1.59, 0.78],
  ]),
  ...pair((s, n) =>
    limb(
      'ear' + n,
      0.042,
      [
        [s * 0.04, 1.59, 0.49],
        [s * 0.21, 1.8, 0.41],
      ],
      'neck2',
    ),
  ),
]);
make('Die Fächerkoralle winkt mit ihren fünf Ästen als Welle von einer Seite zur anderen.', [
  pedestal(0.53, 0.19),
  ...[-2, -1, 0, 1, 2].flatMap(k =>
    limb(
      'fan' + (k + 2) + '_',
      0.043,
      Array.from({ length: 5 }, (_, i) => [
        k * (0.055 + 0.112 * i),
        0.49 + i * (0.29 - 0.021 * k * k),
        0.024 * i,
      ]),
    ),
  ),
]);
make('Der Gabelschweif trabt vorwärts, während seine beiden Schwänze gegenläufig pendeln.', [
  trunk(0.53, 0.15, 0.45),
  ...legs(0.53, [-0.37, 0.37], 0.31),
  ...pair((s, n) =>
    limb('tail' + n, 0.053, [
      [s * 0.07, 0.54, -0.42],
      [s * 0.18, 0.67, -0.7],
      [s * 0.31, 0.75, -0.97],
      [s * 0.45, 0.68, -1.23],
      [s * 0.49, 0.57, -1.44],
    ]),
  ),
  ['head', 'core', [0, 0.54, 0.42], 0.12, [0, 0.68, 0.73]],
]);
make('Die schwebende Glockenqualle sinkt langsam ab, ihre vier Fäden schwingen nach.', [
  ['core', null, [0, 1.34, 0], 0.33, [0, 1.68, 0], 0.1],
  ...Array.from({ length: 4 }, (_, k) =>
    limb(
      'thread' + k + '_',
      0.037,
      Array.from({ length: 6 }, (_, i) => {
        const a = (k * Math.PI) / 2 + 0.11 * i,
          r = 0.22 + 0.055 * Math.sin(i);
        return [r * Math.cos(a), 1.35 - 0.155 * i, r * Math.sin(a)];
      }),
    ),
  ).flat(),
]);
make(
  'Der fünfbeinige Wächter bleibt stehen und tastet mit dem langen Fühler zweimal über den Boden vor sich.',
  [
    trunk(0.51, 0.21, 0.23),
    ...Array.from({ length: 5 }, (_, k) => {
      const a = ((k + 0.5) * Math.PI * 2) / 5,
        p = (r, y) => [r * Math.sin(a), y, r * Math.cos(a)];
      return limb('strut' + k + '_', 0.045, [p(0.16, 0.51), p(0.48, 0.57), p(0.61, 0.26), p(0.72, 0.012)]);
    }).flat(),
    ...limb('probe', 0.047, [
      [0, 0.53, 0.2],
      [0, 0.71, 0.47],
      [0, 0.69, 0.78],
      [0, 0.48, 0.99],
      [0, 0.3, 1.04],
    ]),
  ],
);
if (generate) writeFileSync(new URL('tasks.json', out), JSON.stringify(tasks, null, 2));
