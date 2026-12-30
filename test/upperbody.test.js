import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load, solveAll, check } from '../src/index.js';
import { qmul, qinv, qang, qrot, dist } from '../src/math.js';

const model = load(`figure
clip Walk 1.1 loop fps 60
gait walk speed 1.3
clip Base 1.1 loop fps 60
gait walk speed 1.3 upper 0
clip Half 1.1 loop fps 60
gait walk speed 1.3 upper .5
clip Run .7 loop fps 60
gait run speed 3 upper 1
clip Slow .7 loop fps 30
gait run speed 3 upper 1
clip Idle 4 loop
idle upper 1
clip Still 4 loop
idle upper 0
clip Look 6 loop
idle look 1 sway 0 shift 0 breath 0 upper 1
clip Fixed 1.1 loop
gait walk speed 1.3 arms 0
clip Manual 1.1 loop
gait walk speed 1.3
hand.l 0:4,0,0`);
const [walk, base, half, run, slow, idle, still, look, fixed, manual] = solveAll(model);
const local = (f, name) => {
  const n = model.by[name];
  return qmul(qinv(f.W[n.parent]), f.W[n.i]);
};
function excursion(s, name) {
  const start = local(s.frames[0], name);
  return Math.max(...s.frames.map(f => qang(start, local(f, name))));
}

test('Oberkörper lässt Becken und Beine unverändert', () => {
  for (const n of model.nodes.filter(n => /^(hips|leg|knee|foot|toe)/.test(n.name))) {
    walk.frames.forEach((f, i) => {
      assert.deepEqual(f.p[n.i], base.frames[i].p[n.i]);
      assert.deepEqual(f.W[n.i], base.frames[i].W[n.i]);
    });
  }
});

test('Handgelenke schwingen dosierbar nach und respektieren feste Vorgaben', () => {
  for (const side of 'lr') {
    const name = 'hand.' + side;
    assert.ok(excursion(base, name) < 0.001);
    assert.ok(excursion(fixed, name) < 0.001);
    const full = excursion(walk, name);
    assert.ok(full > 4 && full < 15);
    assert.ok(Math.abs(excursion(half, name) / full - 0.5) < 0.03);
    assert.ok(excursion(run, name) > 6 && excursion(run, name) < 22);
  }
  assert.ok(excursion(manual, 'hand.l') < 0.001);
  assert.ok(excursion(manual, 'hand.r') > 4);
});

test('Blick beginnt vor der Brustdrehung, Atmung bewegt den Kopf weniger', () => {
  const yaw = (name, time) => qrot(look.frames[Math.round(time * 30)].W[model.by[name].i], [0, 0, 1])[0];
  assert.ok(yaw('head', 0.7) > 0.08);
  assert.ok(Math.abs(yaw('spine2', 0.7)) < 0.001);
  assert.ok(yaw('spine2', 1.5) > 0.15);
  const pitchRange = s => {
    const y = s.frames.map(f => qrot(f.W[model.by.head.i], [0, 0, 1])[1]);
    return Math.max(...y) - Math.min(...y);
  };
  assert.ok(pitchRange(idle) < pitchRange(still) * 0.4);
  assert.ok(excursion(idle, 'clav.l') > 1);
});

test('Schleifen bleiben nahtlos und die Oberkörperbewegung ist bildratenunabhängig', () => {
  for (const s of [walk, run, look, idle]) {
    assert.deepEqual(check(model, s).problems, []);
    for (const n of model.nodes) {
      assert.ok(qang(s.frames[0].W[n.i], s.frames.at(-1).W[n.i]) < 0.001, n.name);
    }
  }
  // Beide Raster treffen Anfang, Mitte und Ende des Zyklus.
  for (const u of [0, 0.5, 1]) {
    const at = s => s.frames[(s.frames.length - 1) * u];
    for (const n of ['hand.r', 'head', 'arm.l', 'elbow.r']) {
      const { i } = model.by[n];
      assert.ok(dist(at(run).p[i], at(slow).p[i]) < 1e-8);
      assert.ok(qang(at(run).W[i], at(slow).W[i]) < 0.001);
    }
  }
});

test('upper akzeptiert nur Werte zwischen 0 und 1', () => {
  for (const cmd of ['gait walk upper 1.2', 'idle upper -.5', 'gait run upper 2']) {
    assert.throws(() => load('figure\nclip W 1 loop\n' + cmd), /upper 0\.\.1/);
  }
});

test('Bei langsamen Schritten bleibt auch bei großen Figuren Platz zwischen Arm und Rippen', () => {
  const tall = load('figure h 2.1\nclip W 1.48 loop fps 60\ngait walk speed .77');
  const [motion] = solveAll(tall);
  assert.deepEqual(check(tall, motion).problems, []);
});

test('Beispiel Blick: eine halbe Sekunde später schauen, alle Schritte behalten', () => {
  const rig = load(readFileSync(new URL('../examples/look.rig', import.meta.url), 'utf8'));
  const [straight, first, later] = solveAll(rig);
  for (const clip of [straight, first, later]) assert.deepEqual(check(rig, clip).problems, []);
  const legNodes = rig.nodes.filter(n => /^(hips|leg|knee|foot|toe)/.test(n.name));
  const head = rig.by.head.i;
  const start = clip =>
    clip.frames.findIndex((f, index) => qang(f.W[head], straight.frames[index].W[head]) > 1);
  assert.ok(start(first) > 0);
  assert.equal(start(later) - start(first), 30);
  for (const clip of [first, later]) {
    assert.deepEqual(clip.times, straight.times);
    clip.frames.forEach((f, index) => {
      for (const { i } of legNodes) {
        assert.deepEqual(f.p[i], straight.frames[index].p[i]);
        assert.deepEqual(f.W[i], straight.frames[index].W[i]);
      }
    });
  }
});

test('ohne Angabe: Gehen volle, Stehen halbe, Rennen und Gangstile keine Zusatzbewegung', () => {
  const m = load(`figure
clip W 1.1 loop
gait walk
clip W1 1.1 loop
gait walk upper 1
clip R .7 loop
gait run
clip R0 .7 loop
gait run upper 0
clip H 1.15 loop
gait walk style happy
clip H0 1.15 loop
gait walk style happy upper 0
clip I 4 loop
idle
clip I5 4 loop
idle upper .5`),
    S = solveAll(m);
  for (let k = 0; k < S.length; k += 2)
    S[k].frames.forEach((f, i) => assert.deepEqual(f.p, S[k + 1].frames[i].p, S[k].name));
});
