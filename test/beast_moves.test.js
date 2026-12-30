import test from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, check } from '../src/index.js';
import { dist } from '../src/math.js';
const run = src => {
    const M = load(src),
      S = solveAll(M);
    return { M, S, R: S.map(s => check(M, s)) };
  },
  issues = r => r.R.flatMap(x => x.problems).join('\n');
test('Baer und Prankenhieb: sauber, Pranke holt aus und zieht quer durch', () => {
  const R = run(
    'beast bear\nclip w 1.3 loop\ngait walk\nclip t .75 loop\ngait trot\nclip g .65 loop\ngait gallop stretch .3\nclip s 1.6\nsit\nclip l 2.4\nlie sleep\nclip d 2.4\ndeath',
  );
  assert.equal(issues(R), '');
  for (const [b, t] of [
    ['bear', 1.9],
    ['dog', 1.1],
    ['cat', 1.1],
    ['dragon', 2.4],
  ]) {
    const r = run(`beast ${b}\nclip x ${t}\nswipe left`),
      S = r.S[0],
      h = r.M.by['hand.l'].i,
      H = r.M.scale,
      p = S.frames.map(f => f.p[h]);
    assert.equal(issues(r), '', b);
    assert.ok(Math.max(...p.map(q => q[1])) > p[0][1] + 0.3 * H);
    assert.ok(Math.max(...p.map(q => q[0])) - Math.min(...p.map(q => q[0])) > 0.18 * H);
    assert.ok(Math.hypot(...p.at(-1).map((v, i) => v - p[0][i])) < 0.01 * H);
  }
  assert.throws(() => run('beast horse\nclip x 1.5\nswipe'), /cannot swipe/);
});
test('Pferd steht mit einem Vorderbein zuerst auf, Tiere schuetteln sich und fressen am Boden', () => {
  {
    const M = load('beast horse\nclip a 3.5\nlie back'),
      S = solveAll(M)[0],
      n = k => M.nodes.find(x => x.name === k).i,
      at = (k, t) => S.frames[Math.round((t / S.dur) * (S.frames.length - 1))].p[n(k)];
    assert.match(check(M, S).text, /^OK/);
    const z = (k, t) => at(k, t)[2] - at(k, 0)[2];
    assert.ok(z('paw.l', 1.05) > 0.3 && Math.abs(z('paw.r', 1.05)) < 0.1, 'erst das linke Vorderbein');
    assert.ok(
      at('spine2', 1.2)[1] > at('spine2', 0)[1] + 0.1 && at('hips', 1.2)[1] < at('hips', 0)[1] + 0.1,
      'Brust halb oben, Hinterhand noch unten',
    );
    for (const k of ['toe.l', 'toe.r'])
      for (const t of [2.2, 2.4, 2.6])
        assert.ok(
          Math.hypot(...at(k, t).map((v, i) => v - at(k, 2.05)[i])) < 0.01,
          'Hinterhufe stehen, waehrend sie den Rumpf hochstemmen',
        );
  }
  for (const b of ['dog', 'cat', 'horse', 'bear', 'dragon']) {
    const k = b === 'dragon' ? 1.8 : b === 'horse' ? 1.4 : 1,
      M = load(`beast ${b}\nclip s ${1.6 * k}\nshake\nclip e ${4 * k} loop\neat`),
      S = solveAll(M),
      h = M.nodes.find(x => x.name === 'head').i;
    for (const x of S) assert.match(check(M, x).text, /^OK/, b + ' ' + x.name);
    assert.ok(
      Math.max(...S[1].frames.map(f => f.p[h][1])) < 0.55 * S[0].frames[0].p[h][1],
      b + ' Kopf unten',
    );
  }
});
test('Aufrichten: Brust steigt, Hinterfuesse bleiben stehen, Vorderfuesse landen wieder am alten Platz', () => {
  for (const [b, t] of [
    ['bear', 3.4],
    ['dog', 2.6],
    ['cat', 2.6],
    ['horse', 3.3],
    ['dragon', 4.4],
  ]) {
    const r = run(`beast ${b}\nclip a ${t}\nrear\nclip b 3 loop\nrear stay`),
      f = r.S[0].frames,
      p = n => f.map(x => x.p[r.M.by[n].i]),
      H = r.M.scale;
    assert.equal(issues(r), '', b);
    assert.ok(
      Math.max(...p('spine2').map(q => q[1])) > p('spine2')[0][1] + (b === 'dragon' ? 0.15 : 0.28) * H,
      b,
    );
    assert.ok(Math.max(...p('toe.l').map(q => dist(q, p('toe.l')[0]))) < 0.03 * H, b);
    assert.ok(dist(p('paw.r').at(-1), p('paw.r')[0]) < 0.01 * H, b);
  }
});
test('gehaltene Kugel rollt in die Schaufel, Pferd legt sich hin und steht auf', () => {
  const { R } = run(
    'beast horse\nclip a 3.5\nlie\nclip b 3\nlie back\nclip c 2.5\nsit\nclip d 4 loop\nlie sleep stay',
  );
  for (const r of R) assert.equal(r.problems.length, 0, r.text);
  assert.throws(() => load('beast horse\nclip a 1\nlie') && run('beast horse\nclip a 1\nlie'), /at least/);
  const M = load(
      'part s hoe .7,.6,.7 at 0,.5,0 hinge x\npart k ball .15 at 0,.44,-.12 free\nclip a 3\ns 1:0 2:40\nhold k s 0-3',
    ),
    S = solveAll(M)[0],
    q = S.frames.map(f => Math.hypot(...f.p[M.by.k.i].map((v, i) => v - f.p[M.by.s.i][i])));
  assert.ok(Math.abs(q[30] - q[0]) > 0.02);
  assert.ok(Math.abs(q.at(-1) - q[60]) < 0.01);
});
test('Vergleich 4: gewaehlte Fassungen gelten ohne eigene Angabe, neue Tierbewegungen ohne Befund', () => {
  for (const [b, c] of [
    ['cat', 'clip a 1.9\njump height .28 forward .85\nclip b 1.5\nswipe taps 3\nclip c 1.2\nswipe high'],
    ['bear', 'clip a 1.9\nswipe high\nclip b 2.2\nswipe high both\nclip c 4.4\nrear\nclip d 3.8\nrear roar'],
    ['dragon', 'clip a 3.2\ndeath\nclip b 3\ndeath side\nclip c 4.2\ndeath rear\nclip d 1\ngait gallop'],
    ['horse', 'clip a .46 loop\ngait gallop\nclip b 2.8\nrear\nclip c 2.2\njump'],
  ])
    assert.equal(issues(run(`beast ${b}\n${c}`)), '', b);
  const T = (a, b) => {
    const p = s =>
      run(`figure\nclip a 2.3\n${s}`)
        .S[0].frames.map(f =>
          f.p
            .flat()
            .map(v => v.toFixed(5))
            .join(),
        )
        .join();
    return p(a) === p(b);
  };
  assert.ok(T('cast', 'cast power .5'));
  assert.ok(!T('cast', 'cast power 1'));
  const low = b => {
    const M = load(`beast ${b}\nclip a 1.6\nrear`),
      f = solveAll(M)[0].frames[0],
      k = M.by['toe.l'].i;
    return Math.abs(f.p[k][1] - M.by['toe.l'].rest[1]);
  };
  for (const b of ['bear', 'dog']) assert.ok(low(b) < 0.008, b); // Fuesse stehen, sie schweben nicht
  assert.throws(() => run('beast cat\nclip a .9\nswipe taps 6'), /needs at least/);
});
test('Vergleich 5: Katze tatzelt im Sitzen, Pferd legt sich in beiden Reihenfolgen, Greifarm schlaengelt und tastet, Drache oeffnet die Fluegel', () => {
  const c = run(
    'beast cat\nclip a 1.8\nswipe sit taps 3\nclip b 1.6\njump\nclip c 1.4\njump height .16 forward 1',
  );
  assert.equal(issues(c), '');
  const f = c.S[0].frames,
    i = n => c.M.by[n].i;
  assert.ok(f[0].p[i('hips')][1] < 0.7 * f[0].p[i('spine2')][1]);
  assert.ok(Math.max(...f.map(x => dist(x.p[i('toe.l')], f[0].p[i('toe.l')]))) < 0.01);
  const j = c.S[1].frames.map(x => x.p[i('paw.l')][2] - x.p[i('head')][2]);
  assert.ok(Math.max(...j) > 0, 'Vorderpfoten greifen im Sprung nach vorn');
  const h = run('beast horse\nclip a 4\nlie\nclip b 4\nlie hind\nclip c 2.6\nlie hind');
  assert.equal(issues(h), '');
  const low = (s, n) => {
    const y = s.frames.map(x => x.p[h.M.by[n].i][1]);
    return y.findIndex(v => v < (y[0] + y.at(-1)) / 2);
  };
  assert.ok(low(h.S[0], 'spine2') < low(h.S[0], 'hips'));
  assert.ok(low(h.S[1], 'hips') < low(h.S[1], 'spine2'));
  const arm =
      'part sockel cyl .34,.8 at 0,.4,0\ntentacle arm .1,.03 from 0,.8,0 via 0,1.4,.6 to 0,1,2.3 < sockel seg 24\npart tonne cyl .2,.66 at 0,.33,1.3 free\n',
    g = run(
      arm +
        'clip a 7\narm.coil 0:-1\ngrab arm tonne .3-6.7 to 1.1,.33,.7\nclip b 7\ngrab arm tonne .3-6.7 snake 0',
    );
  assert.equal(issues(g), '');
  const mid = (s, a, b) => {
    const p = s.frames.slice(a * 30, b * 30).map(x => x.p[g.M.by['arm.7'].i]);
    return Math.max(...p.map(q => dist(q, p[0])));
  };
  assert.ok(mid(g.S[0], 2.9, 3.3) > 0.02, 'der gehaltene Bogen lebt');
  const tip = g.S[0].frames.map(x => x.p[g.M.by['arm.tip'].i]);
  assert.ok(
    tip.slice(30, 80).some(q => Math.hypot(q[0], q[2] - 1.3) < 0.25 && Math.abs(q[1] - 0.7) < 0.08),
    'Spitze tupft auf das Fass',
  );
  const d = run('beast dragon\nclip a 2.6\nswipe high\nclip b 2.8\nswipe bite');
  assert.equal(issues(d), '');
  const span = x => dist(x.p[d.M.by['fin2b.l'].i], x.p[d.M.by['fin2b.r'].i]),
    S = d.S[0].frames.map(span);
  assert.ok(Math.max(...S) > 2 * S[0]);
});
test('Hocke und Losgehen: Katze und Hund sitzen mit dem Gesaess am Boden, Knie oben, das Gewicht geht vor dem ersten Schritt aufs Standbein', () => {
  for (const b of ['cat', 'dog', 'wolf']) {
    const r = run(
      `beast ${b}\nclip a 1.3\nsit\nclip b 1.3\nsit back\nclip c 4 loop\nsit stay\nclip d 1.6\nswipe sit`,
    );
    assert.equal(issues(r), '', b);
    const f = r.S[0].frames.at(-1),
      y = n => f.p[r.M.by[n].i][1],
      z = n => f.p[r.M.by[n].i][2];
    assert.ok(y('leg.l') < 0.5 * y('arm.l'), b);
    assert.ok(y('knee.l') > y('leg.l') && y('knee.l') > 2 * y('foot.l'), b);
    assert.ok(z('toe.l') > z('hips') + 0.1 * r.M.scale, b);
  }
  const g = run(
    'figure h 1.8\nclip s 5 loop\nidle\nclip g 1.05 loop\ngait walk\nclip a 1.2\nbridge s g\nclip b 1.5\nbridge g s',
  );
  assert.equal(issues(g), '');
  const S = g.S[2],
    i = n => g.M.by[n].i,
    up = ['l', 'r'].map(c =>
      S.frames.findIndex(f => f.p[i('toe.' + c)][1] > S.frames[0].p[i('toe.' + c)][1] + 0.02),
    ),
    k = Math.min(...up.map(v => (v < 0 ? 1e9 : v))),
    side = up[0] === k ? -1 : 1;
  assert.ok(side * (S.frames[k].p[i('hips')][0] - S.frames[0].p[i('hips')][0]) > 0.02);
});
