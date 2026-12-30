import test from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, check, writeGLB } from '../src/index.js';
import { loadSkeleton, readGLB } from '../src/gltf.js';
import { qrot } from '../src/math.js';
import { qang, qinv } from '../src/math.js';
import { roundCone } from '../src/shapes.js';
const run = src => {
    const M = load(src),
      S = solveAll(M);
    return { M, S, R: S.map(s => check(M, s)) };
  },
  issues = r => r.R.flatMap(x => x.problems).join('\n');
test('Tiere: jede Art geht, trabt, galoppiert und steht ohne Befund', () => {
  for (const b of ['dog', 'cat', 'horse'])
    assert.equal(
      issues(
        run(
          `beast ${b}\nclip w ${{ dog: 0.9, cat: 0.7, horse: 1.15 }[b]} loop\ngait walk\nclip t ${{ dog: 0.5, cat: 0.4, horse: 0.7 }[b]} loop\ngait trot\nclip g ${{ dog: 0.42, cat: 0.34, horse: 0.46 }[b]} loop\ngait gallop\nclip i 6 loop\nidle`,
        ),
      ),
      '',
      b,
    );
});
test('Fluegel: falten, Fluegel an anderen Tieren, Flug ohne Fluegel wird abgelehnt', () => {
  const r = run('beast horse wings 1\nclip a 1.4 loop\ngait fly\nclip b 2\nidle look 0\nfold.lr 0:1 1:0 2:1');
  assert.equal(issues(r), '');
  const S = r.S[1],
    x = k => S.frames[k].p[r.M.by['fin1b.l'].i][0];
  assert.ok(x(30) > x(0) + 0.5);
  assert.throws(() => run('beast dog\nclip a 1\ngait fly'), /needs wings/);
});
test('Fremde Skelette ohne bekannte Namen: Zweibeiner und Vierbeiner werden aus dem Aufbau erkannt', () => {
  const anon = src => {
    const M = load(src),
      X = readGLB(writeGLB(M, [])),
      names = {};
    X.g.nodes.forEach((n, i) => {
      names['b' + i] = n.name;
      n.name = 'b' + i;
    });
    const j = new TextEncoder().encode(JSON.stringify(X.g)),
      J = new Uint8Array(Math.ceil(j.length / 4) * 4).fill(32);
    J.set(j);
    const o = new Uint8Array(28 + J.length + X.bin.length),
      v = new DataView(o.buffer);
    [0x46546c67, 2, o.length, J.length, 0x4e4f534a].forEach((x, i) => v.setUint32(i * 4, x, true));
    o.set(J, 20);
    v.setUint32(20 + J.length, X.bin.length, true);
    v.setUint32(24 + J.length, 0x004e4942, true);
    o.set(X.bin, 28 + J.length);
    return { o, M, names };
  };
  for (const [src, kind, not, clips] of [
    ['figure h 1.75', 'figure', 'beast', 'clip a 1 loop\ngait walk\nclip b 1.2\nstrike slash'],
    ['beast dog', 'beast', 'figure', 'clip a .9 loop\ngait walk\nclip b .5 loop\ngait trot'],
    ['beast horse', 'beast', 'figure', 'clip a 1.15 loop\ngait walk'],
  ]) {
    const { o, M, names } = anon(src),
      E = loadSkeleton(o, kind === 'beast');
    for (const k of ['hips', 'leg.l', 'knee.r', 'foot.l', 'toe.r', 'arm.l', 'elbow.r', 'hand.l', 'head'])
      assert.equal(names[E.g.nodes[E.map[k]].name], M.by[k].out, src + ' ' + k);
    assert.throws(() => loadSkeleton(o, kind !== 'beast'), new RegExp(`use "${kind} from`));
    const N = load(`${kind} from x.glb\n${clips}`, () => o);
    assert.equal(
      solveAll(N)
        .map(s => check(N, s))
        .flatMap(x => x.problems)
        .filter(p => !/^HIT/.test(p))
        .join('\n'),
      '',
      src,
    );
  }
});
test('Tiere: Treffer, Sterben, Sprung, Sitzen und Liegen ohne Befund, in jeder Groesse', () => {
  for (const [b, h, k] of [
    ['dog', 0.6, 1],
    ['cat', 0.3, 0.8],
    ['horse', 1.6, 1.4],
    ['dragon', 1.8, 1.5],
    ['dog', 0.35, 0.8],
  ]) {
    const c = [
        ['hit back', 0.6],
        ['hit left', 0.7],
        ['death right', 1.8],
        ['jump', 1.3],
        ...(b === 'horse'
          ? []
          : [
              ['sit', 1.1],
              ['lie', 1.5],
              ['lie back', 1.5],
            ]),
      ],
      M = load(
        `beast ${b} h ${h}\n` + c.map(([m, t], i) => `clip c${i} ${(t * k).toFixed(2)}\n${m}`).join('\n'),
      ),
      S = solveAll(M),
      y = (s, f, n) => s.frames.at(f).p[M.by[n].i];
    S.forEach((s, i) => assert.equal(check(M, s).problems.join('\n'), '', `${b} ${h} ${c[i][0]}`));
    assert.ok(
      y(S[2], -1, 'spine1')[1] < (b === 'dragon' ? 0.5 : 0.3) * h && y(S[2], -1, 'head')[1] < 0.3 * h,
    );
    assert.ok(
      Math.max(...S[3].frames.map(f => f.p[M.by.hips.i][1])) >
        y(S[3], 0, 'hips')[1] + ({ dragon: 0.15, cat: 0.25 }[b] ?? 0.4) * h,
    );
    assert.ok(y(S[3], -1, 'hips')[2] - y(S[3], 0, 'hips')[2] > h);
    if (b !== 'horse') {
      assert.ok(y(S[4], -1, 'hips')[1] < y(S[4], -1, 'spine2')[1] - 0.1 * h);
      assert.ok(y(S[5], -1, 'spine2')[1] < 0.5 * h);
      for (const n of ['hips', 'head', 'paw.l', 'toe.r'])
        assert.ok(Math.hypot(...y(S[6], -1, n).map((v, j) => v - y(S[5], 0, n)[j])) < 0.03 * h, b + n);
    }
  }
  assert.throws(() => run('beast horse\nclip a 2\nlie'), /needs at least/);
  assert.throws(() => run('beast dog\nclip a .5\ndeath'), /at least/);
  assert.throws(() => run('beast dog\nclip a 1.3\njump forward 9'), /raise height/);
});
test('Tiere: Heulen, Schlafen, Atmen im Liegen; Haut ist auch bei kraeftigen Tieren geschlossen', () => {
  for (const b of ['dog', 'wolf', 'cat', 'dragon']) {
    const k = b === 'dragon' ? 1.6 : 1,
      M = load(
        `beast ${b}${b === 'wolf' ? '' : ' bulk 1.25'}\nclip a ${4 * k}\nhowl\nclip b ${2.2 * k}\nlie sleep\nclip c ${4 * k} loop\nlie sleep stay\nclip d ${4 * k} loop\nsit stay`,
      ),
      S = solveAll(M),
      h = M.by.head.i,
      y = s => s.frames.map(f => f.p[h][1]);
    S.forEach(s => assert.equal(check(M, s).problems.join('\n'), '', b + ' ' + s.name));
    assert.ok(Math.max(...y(S[0])) > y(S[0])[0] + 0.1 * M.scale);
    assert.ok(y(S[1]).at(-1) < 0.4 * M.scale);
    assert.ok(Math.abs(y(S[2])[0] - y(S[1]).at(-1)) < 0.02 * M.scale);
    const K = M.figureSkin,
      E = new Map(),
      q = i => K.pos[i].map(v => Math.round(v * 1e5)).join();
    for (const t of K.idx)
      for (let i = 0; i < 3; i++) {
        const e = [q(t[i]), q(t[(i + 1) % 3])];
        if (e[0] !== e[1]) {
          const s = e.sort().join('|');
          E.set(s, (E.get(s) ?? 0) + 1);
        }
      }
    assert.equal([...E.values()].filter(n => n === 1).length, 0, b);
  }
});
test('Bruellen und Beissen: Maul oeffnet, Fuesse bleiben stehen', () => {
  for (const b of ['dragon', 'dog', 'horse']) {
    const M = load(`beast ${b}\nclip r 2.4\nroar\nclip b 1.2\nbite`);
    for (const S of solveAll(M)) {
      const R = check(M, S);
      assert.equal(R.problems.length, 0, b + ' ' + R.text);
      const a = S.frames.map(f => qang(f.W[M.by.head.i], f.W[M.by.jaw.i]));
      assert.ok(Math.max(...a) > 12 && a.at(-1) < 1.5);
    }
  }
});
test('Tiere: Schenkel und Ellbogen gehen am Rumpf vorbei statt hindurch', () => {
  for (const [b, w, g, lim] of [
    ['wolf', 1, 0.42, 0.05],
    ['dog', 0.9, 0.42, 0.05],
    ['cat', 0.7, 0.34, 0.05],
    ['horse', 1.15, 0.46, 0.09],
    ['bear', 1.3, 0.65, 0.09],
    ['dragon', 2.1, 0.95, 0.07],
  ]) {
    const { M, S } = run(`beast ${b}\nclip w ${w} loop\ngait walk\nclip g ${g} loop\ngait gallop`),
      H = M.scale,
      T = ['spine', 'spine1'].map(n => M.by[n]);
    let m = 0;
    for (const s of S)
      for (const f of s.frames)
        for (const [n, k] of [
          ['knee.l', 'foot.l'],
          ['knee.r', 'foot.r'],
          ['elbow.l', 'hand.l'],
          ['elbow.r', 'hand.r'],
        ]) {
          const a = M.by[n],
            c = M.by[k];
          for (const v of [0, 0.3, 0.6]) {
            const p = f.p[a.i].map((x, i) => x + (f.p[c.i][i] - x) * v),
              r = a.segs[0].ra + (a.segs[0].rb - a.segs[0].ra) * v;
            for (const t of T) {
              const q = qrot(
                qinv(f.W[t.i]),
                p.map((x, i) => x - f.p[t.i][i]),
              );
              for (const o of t.segs) m = Math.max(m, r - roundCone(q, o.a, o.b, o.ra, o.rb));
            }
          }
        }
    assert.ok(m < lim * H, `${b} ${(m / H).toFixed(3)}`);
  }
});
