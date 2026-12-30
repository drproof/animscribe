import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load, solveAll, check } from '../src/index.js';
import { traceRig, parseTrace } from '../src/trace.js';
import { writeGLB } from '../src/gltf.js';
import { checkBody, loadBody } from '../src/any/tools.js';
import { readClips } from '../src/any/clips.js';

const px = p => [400 + p[2] * 200, 600 - p[1] * 200].map(v => v.toFixed(1)).join(',');
// Bekannte Bewegung als Bildpunkte, damit sich das Ergebnis nachmessen lässt
function pictures(side = 'right') {
  const M = load('figure h 1.75\nclip Run .7 loop\ngait run\n'),
    S = solveAll(M)[0],
    rows = [],
    x = s =>
      side === 'right' ? s : s.replace(/([\d.]+),([\d.]+)/g, (_, a, b) => `${(800 - a).toFixed(1)},${b}`);
  for (let i = 0; i < 12; i++) {
    const f = S.frames[Math.round((i / 12) * (S.frames.length - 1))],
      at = n => f.p[M.by[n].i],
      chest = at('arm.l').map((v, k) => (v + at('arm.r')[k]) / 2),
      down = ['l', 'r'].filter(s => at('foot.' + s)[1] < M.by['foot.' + s].rest[1] + 0.03);
    rows.push(
      `${i + 1} ${x(`hips=${px(at('hips'))} chest=${px(chest)} arm.l=${px(at('elbow.l'))},${px(at('hand.l'))} arm.r=${px(at('elbow.r'))},${px(at('hand.r'))} leg.l=${px(at('knee.l'))},${px(at('foot.l'))},${px(at('toe.l'))} leg.r=${px(at('knee.r'))},${px(at('foot.r'))},${px(at('toe.r'))}`)}${down.length ? ` down=${down.map(s => 'leg.' + s).join(',')}` : ''}`,
    );
  }
  return {
    M,
    S,
    src: `figure h 1.75\nclip T .7 loop\ntrace ${side}\npictures 12\nground 600\n${rows.join('\n')}\n`,
  };
}

test('trace gives a known run back from its pictures, facing right or left', () => {
  for (const side of ['right', 'left']) {
    const { M, S, src } = pictures(side),
      R = traceRig(src),
      M2 = load(R.src),
      S2 = solveAll(M2)[0];
    for (const n of ['knee.l', 'foot.r', 'hand.l']) {
      const off = S2.frames.map((f, i) => {
        const g = S.frames[Math.round((i / (S2.frames.length - 1)) * (S.frames.length - 1))],
          rel = (F, m, k) => F.p[m.by[n].i][k] - F.p[m.by.hips.i][k];
        return Math.hypot(rel(f, M2, 1) - rel(g, M, 1), rel(f, M2, 2) - rel(g, M, 2));
      });
      assert.ok(off.reduce((a, b) => a + b, 0) / off.length < 0.07, `${side} ${n}`);
    }
    assert.ok(R.speed > 2 && R.speed < 5, String(R.speed));
    assert.doesNotMatch(check(M2, S2).text, /LIMIT|the whole body skips/);
  }
});

test('trace keeps your own lines, loops cleanly and holds planted hooves', () => {
  const R = traceRig(readFileSync(new URL('../examples/gallop.trace', import.meta.url), 'utf8'));
  assert.match(R.src, /\+tail1\.flex/);
  assert.doesNotMatch(R.src, /trace|pictures|hips=/);
  const M = load(R.src),
    S = solveAll(M)[0],
    a = S.frames[0].p,
    b = S.frames.at(-1).p;
  for (const n of M.nodes) assert.ok(Math.hypot(...a[n.i].map((v, k) => v - b[n.i][k])) < 0.02, n.name);
  assert.doesNotMatch(check(M, S).text, /SLIDE|FLOOR|LIMIT/);
});

test('trace names the line and the cure', () => {
  const head = 'figure h 1.75\nclip T 1\ntrace right\nground 500\n',
    row = t => `${t} hips=100,300 chest=100,200 leg.l=100,400,100,480,120,495`;
  assert.throws(
    () => parseTrace(head + `${row(0)}\n${row(0.5)} tail=1,2\n${row(1)}`),
    /line 6: unknown "tail"/,
  );
  assert.throws(() => parseTrace(head + `${row(0)}\n0.5 hips=1,2\n${row(1)}`), /line 6: every picture needs/);
  assert.throws(
    () => traceRig(head + `${row(0)}\n${row(0.5)} down=leg.r\n${row(1)}`),
    /no picture shows leg.r/,
  );
  assert.throws(() => parseTrace(head + `${row(0)}\n${row(0.5)}\n${row(2)}`), /after the end/);
  assert.throws(
    () =>
      traceRig(
        head.replace('ground', 'ground') + `${row(0)}\n${row(0.5).replace(',120,495', '')}\n${row(1)}`,
      ),
    /leg.l needs 3 points/,
  );
});

test('trace fills a hidden arm by rule and lets text replace a limb', () => {
  // Lauf ohne den linken Arm: er kommt vom rechten, einen halben Zyklus versetzt
  const { M, S, src } = pictures(),
    R = traceRig(src.replace(/ arm\.l=\S+/g, ' arm.l=hidden')),
    M2 = load(R.src),
    S2 = solveAll(M2)[0];
  assert.match(
    R.notes.join('\n'),
    /arm\.l hidden in 12 of 12 pictures: like the other side half a cycle later/,
  );
  const off = S2.frames.map((f, i) => {
    const g = S.frames[Math.round((i / (S2.frames.length - 1)) * (S.frames.length - 1))],
      rel = (F, m, k) => F.p[m.by['hand.l'].i][k] - F.p[m.by.hips.i][k];
    return Math.hypot(rel(f, M2, 1) - rel(g, M, 1), rel(f, M2, 2) - rel(g, M, 2));
  });
  assert.ok(off.reduce((a, b) => a + b, 0) / off.length < 0.09, String(off));
  // Einmalige Bewegung: zuletzt vorn gesehen, dann verdeckt: der Arm hängt am Ende
  const row = (t, arm) =>
      `${t} hips=100,300 chest=100,200 arm.l=${arm} leg.l=100,400,100,480,120,495 leg.r=100,400,100,480,120,495 down=leg.l,leg.r`,
    one = `figure h 1.75\nclip T 1.5\ntrace right\nground 500\n${[row(0, '150,200,200,200'), row(0.3, '150,200,200,200'), row(0.8, 'hidden'), row(1.5, 'hidden')].join('\n')}\n`,
    hand = (text, t) => {
      const m = load(traceRig(text).src),
        s = solveAll(m)[0],
        f = s.frames[Math.round((t / 1.5) * (s.frames.length - 1))];
      return f.p[m.by['hand.l'].i][1] - f.p[m.by['arm.l'].i][1];
    };
  assert.ok(Math.abs(hand(one, 0.2)) < 0.15);
  assert.ok(hand(one, 1.5) < -0.4);
  assert.ok(hand(one + 'set arm.l .8-1.5 raise\n', 1.5) > 0.2);
  // Kein Wort ergibt einen gestreckten Arm nach vorn oder oben
  for (const word of ['raise', 'forward', 'guard', 'chest']) {
    const m = load(traceRig(`${one}set arm.l .8-1.5 ${word}\n`).src),
      p = solveAll(m)[0].frames.at(-1).p,
      at = n => p[m.by[n].i],
      d = (a, b) => Math.hypot(...at(a).map((v, k) => v - at(b)[k]));
    assert.ok(d('arm.l', 'hand.l') < 0.95 * (d('arm.l', 'elbow.l') + d('elbow.l', 'hand.l')), word);
  }
  // `chest`: die Hand steht vor der Brust, also näher an der Mitte als die Schulter
  const mc = load(traceRig(one + 'set arm.l .8-1.5 chest\n').src),
    pc = solveAll(mc)[0].frames.at(-1).p,
    [sh, ha] = ['arm.l', 'hand.l'].map(n => pc[mc.by[n].i]);
  assert.ok(
    Math.abs(ha[0]) < Math.abs(sh[0]) && ha[2] > sh[2] + 0.15 && Math.abs(ha[1] - sh[1]) < 0.2,
    String(ha),
  );
  assert.throws(() => traceRig(one + 'set arm.l 1-1.5 dance\n'), /line 9: "dance"/);
  assert.throws(() => parseTrace(one.replace('arm.l=150', 'hips=hidden arm.l=150')), /line 5/);
});

test('the gallop is clean at the source and in the file: hooves stay in their track, roll off and do not flip', () => {
  const R = traceRig(readFileSync(new URL('../examples/gallop.trace', import.meta.url), 'utf8')),
    M = load(R.src),
    S = solveAll(M)[0],
    r = check(M, S);
  assert.deepEqual(r.problems, []);
  assert.match(r.text, /balance in motion: .* in the air/);
  // Vorderhufe wandern im Stand nicht zur Seite
  for (const s of ['l', 'r']) {
    const n = M.by['paw.' + s],
      side = S.frames.filter(f => f.p[n.i][1] < n.rest[1] + 0.005).map(f => f.p[n.i][0]);
    assert.ok(side.length > 3 && Math.max(...side) - Math.min(...side) < 0.01, `paw.${s}`);
  }
  const B = loadBody(Buffer.from(writeGLB(M, [S])), {}),
    [c] = readClips(B, [], 60);
  assert.deepEqual(checkBody(B, c).problems.filter(l => /^(SLIDE|JUMP|FLOOR)/.test(l)), []);
  // Läuft der Boden mit falschem Tempo, rutschen die Hufe: Das bleibt ein Befund
  const M2 = load(R.src.replace(/^runs .*/m, 'runs 5.5'));
  assert.match(check(M2, solveAll(M2)[0]).text, /SLIDE/);
});
