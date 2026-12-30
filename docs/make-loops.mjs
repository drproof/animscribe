// Renders the loops on the start page with the built-in renderer: `node docs/make-loops.mjs [name ...]` (needs ffmpeg)
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { load, solveAll } from '../src/index.js';
import { drawables, bounds, render } from '../src/render.js';
import { lio } from '../examples/make-lio.mjs';

// name: [example, clip, view, frames per second, box to show, share of the scene, part of the clip: the view follows the hips]
const LOOPS = {
  greeting: ['greeting', 'Recognizes', 'front', 16, { lo: [-0.62, 0.98, -0.3], hi: [0.55, 1.84, 0.3] }],
  // from .1 to 10.2 s the walk before and after meet in the same step, 6 m further on: a loop without a seam
  salute: ['salute', 'Salute', '3/4', 15, { lo: [-0.28, 0, -0.28], hi: [0.28, 1.8, 0.28], floor: 0 }, 1, [0.1, 10.2]],
  wolf: ['wolf', 'gallop', '3/4', 25],
  dragon: ['dragon', 'hover', '3/4', 20, null, 0.8],
  octopus: ['octopus', 'lurk', '3/4', 12, null, 0.9],
  robot: ['robot', 'move', '3/4', 12],
};
const W = 400,
  H = 300,
  want = process.argv.slice(2);
for (const [name, [file, clip, view, fps, box, zoom = 1, part]] of Object.entries(LOOPS)) {
  if (want.length && !want.includes(name)) continue;
  const M = load(readFileSync(new URL(`../examples/${file}.rig`, import.meta.url), 'utf8'), () => lio()),
    S = solveAll(M).find(s => s.name === clip),
    D = drawables(M),
    all = bounds(M, S.frames, D),
    B = box ?? {
      lo: all.lo.map((v, i) => (v + all.hi[i]) / 2 - ((all.hi[i] - v) / 2) * zoom),
      hi: all.hi.map((v, i) => (v + all.lo[i]) / 2 + ((v - all.lo[i]) / 2) * zoom),
      floor: 0,
    },
    rate = (S.frames.length - 1) / S.dur,
    [from, to] = (part ?? [0, S.dur]).map(t => Math.round(t * rate)),
    n = Math.round(((to - from) / rate) * fps),
    hips = i => S.frames[i].p[M.by.hips.i],
    out = [];
  // Lio is the built-in figure as a .glb: take the colours from there, the renderer paints a .glb mesh in one colour
  if (M.external) {
    const own = drawables(load('figure h 1.75 fingers 1 top #156260\nclip a 1\nidle\n'));
    for (const d of D) d.col = own.find(o => o.n === d.n)?.col ?? d.col;
  }
  for (let k = 0; k < n; k++) {
    const i = from + Math.round((k / (S.loop || part ? n : n - 1)) * (to - from)),
      f = S.face?.poses ? { ...S.frames[i], face: S.face.poses[i] } : S.frames[i];
    const move = v => [v[0] + hips(i)[0], v[1], v[2] + hips(i)[2]],
      box = part ? { ...B, lo: move(B.lo), hi: move(B.hi) } : B;
    out.push(render(M, D, f, view, W, H, box, { scroll: (S.move || 0) * S.times[i] }));
  }
  const r = spawnSync(
    'ffmpeg',
    [
      ...`-y -loglevel error -f rawvideo -pix_fmt rgb24 -s ${W}x${H} -r ${fps} -i - -filter_complex`.split(' '),
      '[0]split[a][b];[a]palettegen=max_colors=96:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle',
      ...'-loop 0'.split(' '),
      fileURLToPath(new URL(`${name}.gif`, import.meta.url)),
    ],
    { input: Buffer.concat(out), maxBuffer: 1e9 },
  );
  if (r.status) throw new Error(String(r.stderr || r.error));
  console.log(name, n, 'frames');
}
