import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, check, writeGLB, appendAnims } from '../src/index.js';
import { solveClip } from '../src/solve.js';
import { loadSkeleton } from '../src/gltf.js';
import { add, sub, len, dot, norm, qrot } from '../src/math.js';

const CLUB = `figure h 1.8
part Club cone .02,.055,.7 mat wood
weapon Club hand.r
`;
const run = (src, read) => {
  const M = load(src, read),
    S = solveAll(M);
  return { M, S, by: Object.fromEntries(S.map(s => [s.name, s])) };
};
// Kleinster Abstand der Waffe zum Ziel in einem Bild, negativ heißt eingedrungen
const gap = (M, f, target) => {
  let d = 1e9;
  const q = M.by[target],
    back = f.W[q.i].map((v, i) => (i < 3 ? -v : v));
  for (const n of M.held[0].tree)
    for (const s of n.samples)
      d = Math.min(d, q.sdf(qrot(back, sub(add(f.p[n.i], qrot(f.W[n.i], qrot(n.R, s.p))), f.p[q.i]))) - s.r);
  return d;
};

test('a weapon sits in the closed hand and moves with it', () => {
  const { M, S } = run(CLUB + 'clip a 2 loop\nidle\n'),
    w = M.held[0],
    hand = M.by['hand.r'];
  assert.equal(M.by.Club.parentName, 'hand.r');
  // Griff in Reichweite der Handfläche, Spitze zur Daumenseite
  assert.ok(len(w.at) > 0.05 && len(w.at) < 0.14);
  assert.ok(dot(w.axis, qrot([0, 0, 0, 1], [0, 0, 1])) > 0.85);
  assert.ok(w.mass > 1 && w.mass < 4);
  for (const f of S[0].frames) {
    const d = len(sub(f.p[M.by.Club.i], f.p[hand.i]));
    assert.ok(Math.abs(d - len(sub(M.by.Club.rest, hand.rest))) < 1e-6);
  }
  assert.deepEqual(check(M, S[0]).problems, []);
});

test('overhead, slash and thrust stop on the surface of the target', () => {
  const { M, S } = run(
    `${CLUB}part Barrel cyl .2,1.2 at 0,.6,1.45 mat red
clip a 1.3
strike overhead at Barrel
clip b 1.3
strike slash at Barrel
clip c 1.3
strike thrust at Barrel
`,
  );
  for (const s of S) {
    const G = s.frames.map(f => gap(M, f, 'Barrel')),
      i = s.times.findIndex(t => t >= s.gait.impact - 1e-6);
    assert.ok(Math.abs(G[i]) < 0.012, `${s.name} gap ${G[i]}`);
    assert.ok(Math.min(...G) > -0.02, `${s.name} goes ${Math.min(...G)} into it`);
    assert.ok(G[i - 4] > 0.1, `${s.name} comes from outside`);
    assert.ok(s.strike.speed > 4);
    const c = check(M, s);
    assert.deepEqual(c.problems, []);
    assert.match(c.text, /hits Barrel at [\d.]+s with Club, .*then stops/);
  }
});

test('through passes, bounce comes back', () => {
  const { M, by } = run(
    `${CLUB}part Post cyl .06,1.6 at 0,.8,1.4 mat wood
clip stop 1.3
strike slash at Post
clip cut 1.3
strike slash at Post through
clip back 1.3
strike slash at Post bounce
`,
  );
  const after = (s, d) => s.frames[Math.round((s.gait.impact + d) * 60)],
    tip = f => add(f.p[M.by['hand.r'].i], qrot(f.W[M.by['hand.r'].i], M.held[0].axis)),
    way = s => len(sub(tip(after(s, 0.1)), tip(after(s, 0))));
  assert.ok(way(by.cut) > 3 * way(by.stop));
  assert.ok(way(by.back) > 1.5 * way(by.stop));
  assert.ok(gap(M, after(by.back, 0.1), 'Post') > 0.05);
  assert.deepEqual(check(M, by.cut).problems, []);
});

test('check says how far off a target is', () => {
  const at = z => {
    const { M, S } = run(
      `${CLUB}part Barrel cyl .2,.9 at 0,.45,${z}\nclip a 1.3\nstrike overhead at Barrel\n`,
    );
    return check(M, S[0]).problems.join('\n');
  };
  assert.match(at(2.2), /MISS Barrel by [\d.]+cm .* closer/);
  assert.match(at(0.7), /CLOSE Barrel .* further away/);
  assert.equal(at(1.4), '');
});

test('a heavier weapon swings slower and trails further behind the hand', () => {
  const one = kg => {
    const M = load(`${CLUB.replace('hand.r', 'hand.r mass ' + kg)}clip a 1.6\nstrike overhead\n`),
      s = solveClip(M, M.clips[0]);
    return s.strike;
  };
  const light = one(0.8),
    heavy = one(6);
  assert.ok(heavy.speed < 0.85 * light.speed);
  assert.ok(heavy.t > light.t);
});

test('walks up to the target, stops in striking distance and hits', () => {
  const { M, by } = run(
    `${CLUB}part Barrel cyl .25,.9 at 2,.45,2.4
clip Stand 4 loop
idle
clip Walk 1.05 loop
gait walk
clip Blow 1.3
strike overhead at Barrel
clip Scene 8
chain Stand .4 Walk to Barrel Blow Stand 1
`,
  );
  const c = check(M, by.Scene);
  assert.match(c.text, /hits Barrel at/);
  assert.ok(!/MISS|CLOSE/.test(c.text));
  assert.ok(Math.min(...by.Scene.frames.map(f => gap(M, f, 'Barrel'))) > -0.02);
  assert.doesNotMatch(check(M, by.Blow).text, /MISS/);
});

test('the fist strikes too, and the left hand', () => {
  const { M, S } = run(
    'figure h 1.8\npart Bag cyl .18,.9 at 0,1.2,1.15\nclip a 1.1\nstrike thrust at Bag\nclip b 1.1\nstrike thrust at Bag hand l\n',
  );
  for (const s of S) assert.match(check(M, s).text, /hits Bag at .* with fist/);
});

test('weapon and target are written into a foreign character file', () => {
  const M0 = load('figure h 1.75\nclip a 1\nidle\n'),
    bytes = writeGLB(M0, solveAll(M0)),
    { M, S } = run(
      `figure from X.glb
part Club cone .02,.055,.7 mat wood
part Ring cyl .06,.02 < Club at Club.top mat steel
weapon Club hand.l
part Barrel cyl .2,1 at 0,.5,1.4
clip a 1.3
strike slash hand l at Barrel
`,
      () => bytes,
    ),
    out = loadSkeleton(new Uint8Array(appendAnims(M.external, M, S))),
    at = name => out.g.nodes.findIndex(n => n.name === name),
    pos = i => out.W[i].slice(12, 15);
  for (const n of ['Club', 'Ring', 'Barrel']) assert.ok(out.g.nodes[at(n)].mesh !== undefined, n);
  assert.ok(out.g.nodes[out.map['hand.l']].children.includes(at('Club')));
  assert.ok(out.g.nodes[at('Club')].children.includes(at('Ring')));
  for (const n of ['Club', 'Ring', 'Barrel'])
    assert.ok(len(sub(pos(at(n)), M.by[n].rest)) < 1e-4, `${n} ${pos(at(n))} ${M.by[n].rest}`);
  assert.ok(norm(M.held[0].axis));
});

test('weapon lines explain what is wrong', () => {
  const bad = (src, re) => assert.throws(() => load(src), re);
  bad('figure\npart A box .02,.5,.02\nweapon A foot.r\n', /use: weapon PART hand\.r/);
  bad('figure\nweapon A hand.r\n', /part "A" does not exist/);
  bad('figure\npart A cyl .2,.5\nweapon A hand.r\n', /too much for this hand/);
  bad('figure\npart A box .02,.5,.02 < hand.r\nweapon A hand.r\n', /already hangs on hand\.r/);
  bad('figure\nclip a 1.2\nstrike slash through\n', /need "at PART"/);
  assert.throws(
    () => run('figure\npart A box .02,.5,.02\nweapon A hand.r mass 12\nclip a .7\nstrike slash\n'),
    /needs at least/,
  );
});
