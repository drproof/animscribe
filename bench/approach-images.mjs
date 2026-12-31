import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { drawables, render, png } from '../src/render.js';
import { scene } from './placement-cases.mjs';
import * as current from '../src/index.js';

const previous = await import(pathToFileURL(resolve(process.argv[2], 'src/index.js')).href);
const size = 360,
  width = size * 2,
  rgb = Buffer.alloc(width * 3 * size * 3, 255);
const shots = process.argv[4] === 'axes' ? [
  [3, 30, null, 0.19, [0.2, 0.38, 1]],
  [7, 60, null, 0.2, [-0.4, 0.85, 0.6]],
  [15, 90, null, 0.21, [0.45, 0.25, 1]],
] : [
  [0, 21, [-0.24, 0.94, 0.39], 0.36, [1, 0.18, 0.3]],
  [9, 22, [0, 1.14, 0.28], 0.59, [0.3, 0.16, 1]],
  [273, 69, [0, 0.87, 0.51], 0.26, [0.05, 0.08, 1]],
];
for (const [row, [id, k, centre, span, eye]] of shots.entries()) {
  for (const [col, api] of [previous, current].entries()) {
    const M = api.load(scene(id).src),
      S = api.solveAll(M)[0];
    const focus = centre ?? S.frames[k].p[M.by.D.i].map((v, i) => v + (i === 1 ? 0.04 : 0));
    const bounds = { lo: focus.map(v => v - span), hi: focus.map(v => v + span) };
    const tile = render(M, drawables(M), S.frames[k], eye, size, size, bounds, { ground: false });
    for (let y = 0; y < size - 2; y++) {
      tile.copy(rgb, ((row * size + y) * width + col * size) * 3, y * size * 3, (y * size + size - 2) * 3);
    }
  }
}
writeFileSync(process.argv[3] ?? 'approach.png', png(rgb, width, size * 3));
