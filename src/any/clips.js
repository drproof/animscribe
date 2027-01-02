// Fertige Clips einer Datei lesen und neue hineinschreiben, für jedes Skelett
import { sub, add, qmul, qinv, qrot, qnorm, slerp, mix, dist } from '../math.js';
import { pick } from './move.js';
import { Bin, anim, readAcc, mat4, mm, mrot, minv } from '../gltf.js';

const at = m => [m[12], m[13], m[14]],
  mv = (m, v) => [0, 1, 2].map(k => m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2] + m[12 + k]);

export const clipNames = B => (B.g.animations ?? []).map((a, i) => a.name ?? `clip${i}`);

// every: dazu alle Knoten der Datei in der Welt, nicht nur die Gelenke des Körpers
export function readClips(B, names = [], fps = 60, sampleTimes = null, every = false) {
  const all = clipNames(B),
    lost = names.find(n => !all.includes(n));
  if (lost) throw new Error(`clip "${lost}" not found: ${all.join(' ') || 'the file has none'}`);
  return (B.g.animations ?? [])
    .map((a, i) => ({ a, name: all[i] }))
    .filter(q => !names.length || names.includes(q.name))
    .map(({ a, name }) => {
      const S = a.samplers.map(s => ({
          t: readAcc(B, s.input).map(v => +(v[0] ?? v)),
          v: readAcc(B, s.output),
          how: s.interpolation ?? 'LINEAR',
        })),
        dur = Math.max(1e-3, ...S.map(s => s.t.at(-1))),
        N = Math.max(2, Math.round(dur * fps)),
        times = sampleTimes ?? Array.from({ length: N + 1 }, (_, i) => (i / N) * dur),
        moved = new Map();
      for (const c of a.channels)
        if (c.target.node !== undefined && c.target.path !== 'weights')
          moved.set(c.target.node, { ...moved.get(c.target.node), [c.target.path]: S[c.sampler] });
      const moves = i => i >= 0 && (moved.has(i) || moves(B.par[i])),
        loose = Object.entries(B.things).flatMap(([k, t]) => (moves(t.node) ? [[k, t.node]] : []));
      const value = (s, t, turn) => {
        const cub = s.how === 'CUBICSPLINE',
          get = k => s.v[cub ? 3 * k + 1 : k];
        if (t <= s.t[0]) return get(0);
        if (t >= s.t.at(-1)) return get(s.t.length - 1);
        let k = 0;
        while (s.t[k + 1] < t) k++;
        if (s.how === 'STEP') return get(k);
        const u = (t - s.t[k]) / (s.t[k + 1] - s.t[k]);
        if (cub) {
          const h = s.t[k + 1] - s.t[k],
            [a0, b0, a1, b1] = [get(k), s.v[3 * k + 2], get(k + 1), s.v[3 * k + 3]],
            r = a0.map(
              (v, i) =>
                (2 * u ** 3 - 3 * u * u + 1) * v +
                h * (u ** 3 - 2 * u * u + u) * b0[i] +
                (3 * u * u - 2 * u ** 3) * a1[i] +
                h * (u ** 3 - u * u) * b1[i],
            );
          return turn ? qnorm(r) : r;
        }
        return turn ? slerp(get(k), get(k + 1), u) : mix(get(k), get(k + 1), u);
      };
      const frames = times.map(t => {
        const M = [],
          world = i => {
            if (M[i]) return M[i];
            const n = B.g.nodes[i],
              c = moved.get(i),
              own = c
                ? mat4({
                    ...parts(n),
                    ...(c.translation && { translation: value(c.translation, t) }),
                    ...(c.rotation && { rotation: value(c.rotation, t, true) }),
                    ...(c.scale && { scale: value(c.scale, t) }),
                  })
                : mat4(n);
            return (M[i] = B.par[i] < 0 ? (B.root ? mm(B.root, own) : own) : mm(world(B.par[i]), own));
          };
        return {
          ...(every && {
            nodes: B.g.nodes.map((_, i) => ({ p: at(world(i)), W: qnorm(mrot(world(i))) })),
          }),
          // Lose Dinge, die sich bewegen, etwa die Kiste neben einem Greifer
          ...(loose.length && {
            things: Object.fromEntries(
              loose.map(([k, n]) => [
                k,
                { p: at(world(n)), W: qnorm(qmul(mrot(world(n)), qinv(mrot(B.world[n])))) },
              ]),
            ),
          }),
          p: B.J.map(j => at(world(j.node))),
          W: B.J.map(j => qnorm(qmul(mrot(world(j.node)), qinv(mrot(B.world[j.node]))))),
        };
      });
      const first = frames[0],
        last = frames.at(-1),
        same = B.J.every(j => Math.abs(first.W[j.i].reduce((s, v, k) => s + v * last.W[j.i][k], 0)) > 0.9995);
      const goals = a.extras?.animscribeGoals;
      if (
        goals !== undefined &&
        (!Array.isArray(goals) || goals.some(x => typeof x !== 'string' || !x.trim()))
      )
        throw new Error('Invalid animscribeGoals in ' + name);
      return {
        name,
        dur,
        ...(goals && { clip: { expect: goals.map(line => ({ line, a: line.trim().split(/\s+/) })) } }),
        times,
        frames,
        bare: true,
        loop: a.extras?.loop ?? same,
        rows: [],
        move: a.extras?.speed ?? 0,
      };
    });
}
const parts = n => {
  if (!n.matrix) return n;
  const w = n.matrix;
  return {
    translation: w.slice(12, 15),
    rotation: mrot(w),
    scale: [0, 1, 2].map(c => Math.hypot(w[c * 4], w[c * 4 + 1], w[c * 4 + 2])),
  };
};

// Dieselbe Datei mit den neuen Clips. Haut, Knochen und Namen bleiben, wie sie sind
export function writeClips(B, solved, keep) {
  const g = structuredClone(B.g),
    bin = new Bin(g, B.bin);
  g.animations = keep ? (g.animations ?? []).filter(a => !solved.some(S => S.name === a.name)) : [];
  for (const S of solved) {
    // Ketten, die ein Ding berühren, werden genauer geschrieben: Kleine Fehler je Gelenk werden an der Spitze zu einem sichtbaren Spalt
    const near = new Set(
      (S.rows ?? [])
        .flatMap(r => r.on ?? [])
        .filter(o => o.k.endsWith('.to'))
        .flatMap(o => pick(B, o.k.slice(0, -3), () => {}) ?? [])
        .flatMap(c => c.joints),
    );
    const L = B.J.map(j => {
      const P = B.par[j.node],
        WP = P < 0 ? B.root : B.world[P],
        Rp = WP ? mrot(WP) : [0, 0, 0, 1],
        Ri = mrot(B.world[j.node]),
        a = j.parent,
        inv = WP ? minv(WP) : null,
        k = inv ? Math.hypot(inv[0], inv[1], inv[2]) : 1,
        T = S.frames.map(f => {
          const x = a < 0 ? f.p[j.i] : add(B.J[a].rest, qrot(qinv(f.W[a]), sub(f.p[j.i], f.p[a])));
          return inv ? mv(inv, x) : x;
        }),
        still = inv ? mv(inv, j.rest) : j.rest,
        l = {
          node: j.node,
          r: S.frames.map(f => qmul(qinv(a < 0 ? Rp : qmul(f.W[a], Rp)), qmul(f.W[j.i], Ri))),
        };
      // Am Rumpf hängt alles: Er wird genauer geschrieben, sonst knickt seine Bahn an jedem Bild, das fehlt
      const fine = j.i === B.body || near.has(j.i) ? 0.25 : 1;
      if (fine < 1) l.rtol = 0.06 * fine;
      if (T.some(t => dist(t, still) > 1e-5 * B.size * k))
        Object.assign(l, { t: T, tol: 1e-4 * B.size * k * fine });
      const n = g.nodes[j.node];
      if (n.matrix) {
        Object.assign(n, parts(n));
        delete n.matrix;
      }
      return l;
    });
    g.animations.push({
      ...anim(bin, S, L),
      extras: {
        loop: !!S.loop,
        ...(S.clip?.expect?.some(e => e.a[0] === 'motion' || e.a[1] === 'planted') && {
          animscribeGoals: S.clip.expect.map(e => e.line),
        }),
        ...(S.move && { speed: S.move }),
        ...(Object.keys(B.roles).length && { kind: B.roles }),
        ...(B.groups && { groups: 1 }),
        ...(B.faced && { faces: B.faced }),
      },
    });
  }
  if (!g.animations.length) delete g.animations;
  return bin.glb();
}
