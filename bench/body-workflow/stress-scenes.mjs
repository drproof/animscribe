import * as C from '../../test/creatures.js';
import { cases, obstacle } from './obstacles.mjs';
import { loadBody } from '../../src/any/tools.js';

export const defaultSeed = 58173;

function fork(legs, links, span, r) {
  const bones = [['hub', undefined, [0, 0.56, 0], 0.115, [0, 0.76, 0]]];
  for (let i = 0; i < legs; i++) {
    const a = (2 * Math.PI * (i + 0.5)) / legs;
    const at = (d, h) => [Math.sin(a) * d, h, Math.cos(a) * d];
    bones.push(
      ['base' + i, 'hub', at(0.12, 0.52), 0.04],
      ['knee' + i, 'base' + i, at(0.34, 0.32), 0.03, at(0.45, 0.02)],
    );
  }
  for (const s of [-1, 1]) {
    const p = t => [s * span, 0.7, 0.1 + t * 0.9];
    const label = s === 1 ? 'left' : 'right';
    for (let i = 0; i < links; i++)
      bones.push([
        label + i,
        i ? label + (i - 1) : 'hub',
        p(i / links),
        r,
        i === links - 1 ? p(1) : undefined,
      ]);
  }
  return bones;
}

export function generate(id, seed = defaultSeed) {
  let state = (seed ^ Math.imul(id + 1, 0x9e3779b1)) >>> 0;
  const rand = (a, b) => a + (b - a) * ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const scale = [rand(0.86, 1.14), rand(0.87, 1.13), rand(0.86, 1.14)];
  const turn = p => p.map((x, j) => x * scale[j]);
  const group = id % 20 < 14 ? 'obstacles' : id % 20 < 17 ? 'self' : 'mixed';
  const things = [];
  const block = (p, d) =>
    things.push(['Block' + things.length, p, [0, 1, 2].map(() => d * rand(0.75, 1.25))]);
  let model,
    pose,
    kind = '',
    make,
    pair;
  if (group === 'obstacles') {
    const index = (Math.floor(id / 20) * 14 + (id % 20)) % cases.length;
    const [name, chain, values, role] = cases[index];
    model = name + ' / ' + chain;
    kind = role ?? '';
    const [, centre, dims] = obstacle(index),
      d = dims[0];
    const count = 1 + Math.floor(rand(0, 3));
    for (let k = 0; k < count; k++) {
      const spread = k ? 0.95 : 0.42;
      block(
        centre.map(x => x + rand(-spread, spread) * d),
        d * rand(0.65, 1.25),
      );
    }
    const tip = values.startsWith('.tip=');
    const amplitude = rand(0.9, 1.12);
    const v = values
      .replace('.tip=', '')
      .split(',')
      .map((x, i) => Math.round(+x * amplitude * (tip ? scale[i] : 1)));
    pose = chain + (tip ? '.tip=' : '=') + v.join(',');
    make = () => C[name]({ turn, things });
  } else {
    const legs = 3 + (id % 7),
      links = 5 + (id % 4),
      span = rand(0.12, 0.22),
      r = rand(0.034, 0.054);
    model = 'fork' + legs;
    const bones = fork(legs, links, span, r);
    if (group === 'mixed') block([rand(0.05, 0.18), rand(0.62, 0.78), rand(0.78, 0.97)], rand(0.1, 0.17));
    const body = C.body(bones, { turn, things });
    make = () => body;
    const B = loadBody(make());
    const arms = ['left', 'right'].map(label =>
      Object.values(B.chains).find(c => c.joints.some(j => B.J[j].out === label + '0')),
    );
    pair = { names: arms.map(c => c.name), r, links };
    const z = rand(0.77, 0.91),
      sweep = rand(0.16, 0.29),
      rise = rand(0.07, 0.13);
    pose = pair.names
      .map((n, k) => {
        const sign = k ? 1 : -1;
        const target = turn([sign * sweep, 0.7 + sign * rise, z])
          .map(x => Math.round(x * 100))
          .join(',');
        return n + '.to=' + target;
      })
      .join(' ');
  }
  const time = rand(1.15, 1.7);
  const src = `creature from model.glb
${kind}
clip Stress auto
poses
0 rest
${time.toFixed(2)} ${pose}
${(time + 0.3).toFixed(2)} hold
${(2 * time + 0.3).toFixed(2)} rest
`;
  return { id, seed, group, model, scale, pair, things, src, glb: make() };
}
