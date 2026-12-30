import test from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, check } from '../src/index.js';
import { measureContacts } from '../src/contacts.js';
import { drawables } from '../src/render.js';
import { dist, qang, qinv, qmul } from '../src/math.js';

const model = load(`figure h 1.75
clip Walk 1.1 loop
gait walk speed 1.3
clip Travel 1.1 loop
gait walk speed 1.3 travel
clip Jog .76 loop fps 24
gait run speed 1.5
clip Run .7 loop
gait run speed 3
clip Fast .65 loop fps 120
gait run speed 4`);
const [walk, travel, jog, run, fast] = solveAll(model);

test('Schuhgewichte sind gültig und die Sohle vor dem Ballen bleibt an den Zehen', () => {
  const { pos, W, J } = model.figureSkin;
  for (const side of 'lr') {
    const toe = model.by['toe.' + side];
    let count = 0;
    pos.forEach(([x, y, z], i) => {
      if (x * toe.rest[0] <= 0 || y > 0.01) return;
      assert.ok(W[i].every(w => w >= 0 && w <= 1));
      assert.ok(Math.abs(W[i].reduce((a, b) => a + b) - 1) < 1e-10);
      if (z < toe.rest[2] + 0.01) return;
      assert.ok(W[i][J[i].indexOf(toe.i)] > 0.9);
      count++;
    });
    assert.ok(count > 10);
  }
});

test('Gehen und Laufen behalten messbaren Kontakt mit wenig Schlupf', () => {
  for (const motion of [walk, travel, jog, run, fast]) {
    const contact = measureContacts(model, motion);
    assert.deepEqual(check(model, motion).problems, [], motion.name);
    assert.ok(contact.samples >= (motion.frames.length - 1) * 0.45, motion.name);
    assert.ok(contact.meanSpeed < 0.025, motion.name);
    assert.equal(contact.skidDuration, 0, motion.name);
    for (const foot of Object.values(contact.grounded)) {
      assert.ok(foot.some(Boolean) && !foot.every(Boolean), motion.name);
    }
  }
});

test('Mit und ohne Vortrieb bleiben die Füße auf derselben Weltbahn', () => {
  for (const side of 'lr') {
    for (const joint of ['foot', 'toe']) {
      const { i } = model.by[joint + '.' + side];
      walk.frames.forEach((frame, k) => {
        const [x, y, z] = frame.p[i];
        const expected = [x, y, z + walk.times[k] * walk.gait.speed];
        assert.ok(dist(expected, travel.frames[k].p[i]) < 1e-8);
      });
    }
  }
});

test('Beim Abrollen bleibt die sichtbare Sohle am Boden auch ohne Kontaktfilter ortsfest', () => {
  const [body] = drawables(model);
  const toe = model.by['toe.l'].rest;
  const patch = model.figureSkin.pos.flatMap(([x, y, z], i) =>
    x > 0 && y < 0.002 && z > toe[2] + 0.01 && z < toe[2] + 0.06 ? [i] : [],
  );
  assert.ok(patch.length > 10);
  // Dieselben Hautpunkte durch die gesamte Abrollphase verfolgen, unabhängig
  // davon, ob die Kontaktmessung sie im einzelnen Bild als aufliegend einstuft.
  const stance = travel.frames.filter((_, i) => {
    const phase = travel.times[i] / travel.dur / travel.gait.duty;
    return phase >= 0.25 && phase <= 0.98;
  });
  assert.ok(stance.length >= 12);
  const origin = body.xf(stance[0]);
  for (const frame of stance) {
    const points = body.xf(frame);
    for (const i of patch) {
      assert.ok(dist(origin[i], points[i]) < 0.001);
      assert.ok(Math.abs(points[i][1]) < 0.002);
    }
  }
});

test('Beim Joggen federn beide Knie die Landung schon bei 24 Bildern pro Sekunde ab', () => {
  for (const side of 'lr') {
    const knee = model.by['knee.' + side];
    const local = jog.frames.map(f => qmul(qinv(f.W[knee.parent]), f.W[knee.i]));
    const strike = side === 'l' ? 0 : (local.length - 1) / 2;
    assert.ok(qang(local[strike], local[strike + 1]) < 12);
  }
});

test('Lange Laufschritte ziehen das Becken nicht über den ganzen Zyklus nach unten', () => {
  const hips = model.by.hips;
  const height = fast.frames.map(f => f.p[hips.i][1]);
  assert.ok(Math.min(...height) > 0.82);
  assert.ok(Math.max(...height) - Math.min(...height) > 0.04);
});
