import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load, solveAll, check } from '../src/index.js';
import { qrot, qmul } from '../src/math.js';
import { qang, qinv } from '../src/math.js';
const run = src => {
    const M = load(src),
      S = solveAll(M);
    return { M, S, R: S.map(s => check(M, s)) };
  },
  issues = r => r.R.flatMap(x => x.problems).join('\n');
const r1 = (src, name) => {
  const r = run(src),
    i = name ? r.S.findIndex(x => x.name === name) : r.S.length - 1;
  return { M: r.M, S: r.S[i], r: r.R[i].text };
};
test('Uebergang: beginnt und endet genau in den beiden Clips, Fuesse haften, Tempo laeuft mit', () => {
  const near = (r, X, f) =>
      Math.min(
        ...X.frames.map(g => Math.max(...r.M.nodes.map((n, i) => (n.fig ? qang(g.W[i], f.W[i]) : 0)))),
      ),
    by = (r, n) => r.S.find(s => s.name === n);
  const a = run(readFileSync(new URL('../examples/transitions.rig', import.meta.url), 'utf8'));
  assert.equal(issues(a), '');
  for (const S of a.S.filter(s => s.clip.bridge)) {
    assert.ok(near(a, by(a, S.clip.bridge.a), S.frames[0]) < 8, S.name);
    assert.ok(near(a, by(a, S.clip.bridge.b), S.frames.at(-1)) < 13, S.name);
  } // Zwischenbild: bis ein halbes Bild Abstand
  assert.match(
    a.R.find((_, i) => a.S[i].name === 'WalkRun').text,
    /leaves `Walk` at .*start `Run` at .*speed 1[.\d]* to [23]/,
  );
  const w = run(
    'beast wolf\nclip s 5 loop\nidle\nclip g .9 loop\ngait walk\nclip t .5 loop\ngait trot\nclip r .42 loop\ngait gallop\nclip a .6\nbridge s g\nclip b .5\nbridge g t\nclip c .5\nbridge t r\nclip d .7\nbridge r s',
  );
  assert.equal(issues(w), '');
  assert.ok(near(w, w.S[0], w.S.at(-1).frames.at(-1)) < 0.1);
  const m = run(
    'part a box .2,.2,.2 at 0,.1,0\npart b box .1,.6,.1 at 0,.5,0 < a hinge x -90..90\nclip c 1\nb 0:0 1:45\nclip d 1\nb 0:-30\nclip e .5\nbridge c d',
  );
  assert.equal(issues(m), '');
  const x = m.S[2].frames;
  assert.ok(near({ M: { nodes: m.M.nodes.map(n => ({ ...n, fig: 1 })) } }, m.S[1], x.at(-1)) < 0.1);
  assert.throws(
    () => run('beast wolf\nclip a 1.1\nsit\nclip b .9 loop\ngait walk\nclip c .5\nbridge a b'),
    /different heights/,
  );
  assert.throws(() => run('figure\nclip a 1 loop\ngait walk\nclip c .5\nbridge a z'), /z/);
});
test('chain: ganze Szene mit fertigen Uebergaengen, die Figur legt den Weg zurueck, Fuesse haften', () => {
  const r = run(
    'figure h 1.8\nclip s 5 loop\nidle\nclip g 1.05 loop\ngait walk\nclip r .7 loop\ngait run\nclip h 1.2\nstrike slash\nclip j 1.8\njump height .4 forward 1\nclip film 14\nchain s .6 g 2 r 1.5 g 1 s\nclip kampf 8\nchain s .3 h s .2 j s .2 g',
  );
  assert.equal(issues(r), '');
  const z = S => S.frames.map(f => f.p[r.M.by.hips.i][2]);
  assert.ok(z(r.S[5]).at(-1) > 8);
  const k = z(r.S[6]);
  k.forEach((v, i) => i && assert.ok(Math.abs(v - k[i - 1]) < 0.16, 'kein Ruck bei ' + i));
  assert.ok(k.at(-1) > 2);
  const w = run(
    'beast wolf\nclip s 5 loop\nidle\nclip g .9 loop\ngait walk\nclip a 1.3\nsit\nclip b 4 loop\nsit stay\nclip c 1.3\nsit back\nclip f 14\nchain s .5 g 1.8 s .3 a b 1.5 c s',
  );
  assert.equal(issues(w), '');
  assert.throws(
    () => run('figure\nclip a 5 loop\nidle\nclip b 1 loop\ngait walk\nclip c 2\nchain a 1 b 3 a'),
    /at least/,
  );
});
test('Sprung aus dem Rennen und Schlag im Gehen: niemand bleibt stehen, der Treffer faellt mit dem Aufsetzen des Gegenfusses zusammen', () => {
  const r = run(
    'figure h 1.8\nclip s 5 loop\nidle\nclip g 1.05 loop\ngait walk\nclip r .7 loop\ngait run\nclip h 1.2\nstrike slash\nclip j 1.7\njump run .7\nclip f 9\nchain s .3 r 1 j r .8 s\nclip k 6\nchain g 1 h g\nclip l 5\nchain r 1 h r',
  );
  assert.equal(issues(r), '');
  const i = n => r.M.by[n].i,
    v = (S, a, b) =>
      S.frames
        .slice(1)
        .map((f, k) => (f.p[i('hips')][2] - S.frames[k].p[i('hips')][2]) / (S.times[1] - S.times[0]))
        .filter((_, k) => S.times[k] > a && S.times[k] < b);
  assert.ok(Math.min(...v(r.S[5], 2, 5)) > 2.2, 'Sprung');
  assert.ok(Math.min(...v(r.S[6], 0, 6)) > 0.9, 'Gehen');
  assert.ok(Math.min(...v(r.S[7], 0, 5)) > 2.4, 'Rennen');
  const K = r.S[6],
    t = +/h ([\d.]+)/.exec(K.gait.info)[1] + r.S[3].gait.impact,
    F = K.frames[Math.round(t * 30)];
  assert.ok(F.p[i('foot.l')][2] > F.p[i('foot.r')][2] + 0.3);
  assert.throws(
    () => run('figure\nclip g 1 loop\ngait walk\nclip j 1.7\njump run .7\nclip f 9\nchain g 1 j g'),
    /run clip/,
  );
});
test('Uebergaenge zum Seitschritt: Fuesse kreuzen nicht', () => {
  const M = load(
      'figure h 1.75\nclip stand 4 loop\nidle\nclip walk 1.1 loop\ngait walk\nclip side 1.1 loop\ngait strafe left\nclip a 1.2\nbridge stand side\nclip b 1.4\nbridge side stand\nclip c .9\nbridge walk side\nclip d .7\nbridge side walk',
    ),
    l = M.by['foot.l'].i,
    r = M.by['foot.r'].i;
  for (const s of solveAll(M).slice(3)) {
    assert.ok(check(M, s).text.startsWith('OK'), check(M, s).text);
    assert.ok(
      s.frames.every(f => f.p[l][0] > f.p[r][0]),
      s.name,
    );
  }
});
test('Kurven: aufgesetzte Fuesse stehen, der Koerper neigt sich hinein, innen kuerzere Schritte', () => {
  for (const [g, T] of [
    ['walk turn 45', 1.1],
    ['run turn -80', 0.7],
    ['walk back turn 30', 1.1],
  ]) {
    const { S, r } = r1(`figure h 1.8\nclip K ${T} loop\ngait ${g}\n`);
    assert.match(r, /^OK K/m, r);
    assert.match(r, /turns \d+ degrees\/s/);
    assert.ok(S.spin);
  }
  for (const [b, T, w] of [
    ['wolf', 1.1, 35],
    ['horse', 1.4, -20],
    ['cat', 0.9, 35],
  ])
    assert.match(r1(`beast ${b}\nclip K ${T} loop\ngait walk turn ${w}\n`).r, /^OK K/m);
});
test('Umdrehen auf der Stelle: Endrichtung stimmt, Fuesse rutschen nicht', () => {
  for (const [f, T, d] of [
    ['figure h 1.8', 1.4, 90],
    ['figure h 1.8', 2.4, -180],
    ['figure h 1.2', 1, 45],
    ['beast wolf', 1.9, 90],
    ['beast horse', 3.4, -90],
    ['beast dragon', 3.2, 90],
  ]) {
    const { S, M, r } = r1(`${f}\nclip D ${T}\nturn ${d > 0 ? 'left' : 'right'} ${Math.abs(d)}\n`);
    assert.match(r, /^OK D/m, r);
    const q = S.frames.at(-1).W[M.by.hips.i],
      a = qrot(qmul(q, qinv(S.frames[0].W[M.by.hips.i])), [0, 0, 1]);
    assert.ok(
      Math.abs(a[0] - Math.sin((d * Math.PI) / 180)) < 0.03 &&
        Math.abs(a[2] - Math.cos((d * Math.PI) / 180)) < 0.03,
      `${f} ${d}: ${a}`,
    );
  }
});
test('chain mit Drehung: zum Stuhl gehen, umdrehen, setzen', () => {
  const { r, S, M } = r1(
    'figure h 1.8\nclip G 1.05 loop\ngait walk\nclip K 1.05 loop\ngait walk turn 45\nclip U 2.4\nturn right 180\nclip H 2\nsit\nclip D 16\nchain G 2 K 2 G 1 U H\n',
    'D',
  );
  assert.match(r, /OK D/, r);
  assert.match(r, /front edge of the seat at x/);
  const p = S.frames.at(-1).p[M.by.hips.i];
  assert.ok(p[0] > 0.8 && p[2] > 1.5, String(p));
});
test('Ziele im Raum: ankommen, davor stehen bleiben, hinsetzen, ausweichen', () => {
  const G =
      'clip G 1.05 loop\ngait walk\nclip R .7 loop\ngait run\nclip I 5 loop\nidle\nclip H 1.7\nsit\nclip Z 6 loop\nsit stay\n',
    go = (p, c) => {
      const x = r1(`figure h 1.8\n${p}${G}clip D 1\n${c}\n`, 'D'),
        i = x.M.by.hips.i,
        f = x.S.frames.at(-1),
        v = qrot(f.W[i], [0, 0, 1]);
      assert.match(x.r, /^OK D/m, x.r);
      return {
        ...x,
        p: [(f.p[x.M.by['foot.l'].i][0] + f.p[x.M.by['foot.r'].i][0]) / 2, f.p[i][2]],
        a: (Math.atan2(v[0], v[2]) * 180) / Math.PI,
      };
    },
    near = (a, b, e, m) => assert.ok(Math.abs(a - b) < e, `${m}: ${a} statt ${b}`);
  let q = go('', 'chain I .5 G to 2,-1 face 90 I');
  assert.match(q.r, /arrives at .* x 2 z -1, facing 90/);
  near(q.p[0], 2, 0.05, 'x');
  near(q.p[1], -1, 0.06, 'z');
  near(q.a, 90, 4, 'Blick');
  q = go('', 'chain I .5 G to 0,1 I');
  assert.match(q.r, /x 0 z 1, facing 0/);
  q = go('', 'chain I .5 G to 1.5,3 R to 0,9 I');
  assert.match(q.r, /passes at x 1.5 z 3/);
  assert.match(q.r, /x 0 z 9/);
  const K = 'part K box 1.2,.8,.8 at 0,.4,2.5\n';
  q = go(K, 'chain I .5 G to K I');
  near(q.p[1], 1.71, 0.08, 'vor der Kiste');
  q = go(K, 'chain I .5 G to 0,5 I');
  assert.match(q.r, /around K/);
  near(q.p[1], 5, 0.06, 'dahinter');
  q = go(
    'part S box .44,.04,.42 at 2,.485,1\npart l box .44,.4,.03 < S at 2,.8,.8\n',
    'chain I .5 G to S H Z 1',
  );
  assert.match(q.r, /facing 0/);
  near(q.S.frames.at(-1).p[q.M.by.hips.i][0], 2, 0.03, 'sitzt mittig');
  for (const [b, w] of [
    ['wolf', 1],
    ['horse', 1.05],
  ])
    assert.match(
      r1(
        `beast ${b}\nclip G ${w} loop\ngait walk\nclip I 5 loop\nidle\nclip D 1\nchain I .5 G to 3,4 I\n`,
        'D',
      ).r,
      /x 3 z 4/,
    );
  assert.throws(() => r1(`figure h 1.8\n${G}clip D 1\nchain I .5 R to 0,1 I\n`, 'D'), /too short/);
  assert.throws(() => r1(`figure h 1.8\n${G}clip D 1\nchain I .5 G to Haus I\n`, 'D'), /not a part/);
});
