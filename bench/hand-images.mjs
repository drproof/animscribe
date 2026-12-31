import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { drawables, render, png, text } from '../src/render.js';
import { cases } from './hand-cases.mjs';
const [dir, mode, path] = process.argv.slice(2);
if (!dir || !path || !['before', 'after'].includes(mode))
  throw Error('hand-images.mjs DIR before BASE_REPO | DIR after PNG_DIR');
const { load, solveAll, check } = await import(
  pathToFileURL(resolve(mode === 'before' ? path : '.', 'src/index.js')).href
);
mkdirSync(dir, { recursive: true });
if (mode === 'after') mkdirSync(path, { recursive: true });
for (const { id, src, side } of cases()) {
  const M = load(src),
    S = solveAll(M)[0],
    k = S.times.indexOf(2),
    f = S.frames[k],
    base = dir + '/' + id;
  const shot = { p: f.p, W: f.W };
  if (mode === 'before') {
    writeFileSync(base + '.json', JSON.stringify(shot));
    continue;
  }
  const frames = [JSON.parse(readFileSync(base + '.json')), shot];
  const size = 480,
    w = size * 2,
    rgb = Buffer.alloc(w * w * 3, 245),
    D = drawables(M);
  frames.forEach((frame, col) => {
    const centre = frame.p[M.by.D.i].map((v, j) => v + (j === 1 ? 0.036 : 0));
    const bounds = { lo: centre.map(v => v - 0.145), hi: centre.map(v => v + 0.145) };
    const sign = side === 'r' ? 1 : -1;
    [
      [sign, 0.02, 0.012],
      [sign * 0.15, 0.96, 0.4],
    ].forEach((view, row) => {
      const tile = render(M, D, frame, view, size - 2, size - 2, bounds, { ground: false });
      for (let i = 0; i < size - 2; i++)
        tile.copy(rgb, ((row * size + i) * w + col * size) * 3, i * (size - 2) * 3, (i + 1) * (size - 2) * 3);
      for (let y = 5; y < 33; y++)
        rgb.fill(
          245,
          ((row * size + y) * w + col * size + 5) * 3,
          ((row * size + y) * w + col * size + 180) * 3,
        );
      text(
        rgb,
        w,
        col * size + 12,
        row * size + 12,
        (col ? 'after' : 'before') + ' / ' + (row ? 'top' : 'side'),
        3,
      );
    });
  });
  writeFileSync(path + '/' + id + '.png', png(rgb, w, w));
  console.log(id, check(M, S).problems.join('; '));
}
