import { writeFileSync } from 'node:fs';
import { load, solveAll } from '../src/index.js';
import { drawables, render, png } from '../src/render.js';
import { cases } from './hand-cases.mjs';

const size = 320,
  width = size * 3,
  pixels = Buffer.alloc(width * width * 3, 255),
  shots = [...cases()].filter(c => c.height === 1.95 && c.side === 'l');
for (const [row, { src }] of shots.entries()) {
  const M = load(src),
    S = solveAll(M)[0],
    D = drawables(M);
  for (const [col, t] of [2.4, 3, 3.5].entries()) {
    const f = S.frames[S.times.indexOf(t)],
      bounds = { lo: [-0.39, 0.72, 0.28], hi: [0.09, 1.2, 0.76] },
      tile = render(M, D, f, [0.32, 0.24, 1], size, size, bounds, { ground: false });
    for (let y = 0; y < size - 2; y++) {
      const offset = ((row * size + y) * width + col * size) * 3;
      tile.copy(pixels, offset, y * size * 3, (y * size + size - 2) * 3);
    }
  }
}
writeFileSync(process.argv[2] ?? 'placement.png', png(pixels, width, width));
