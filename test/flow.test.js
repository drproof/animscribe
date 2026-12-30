// Uebergaenge ohne Halt: Drehen, Losgehen, Hinsetzen, Fliegen
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, check } from '../src/index.js';
import { qrot } from '../src/math.js';

const last = src => {
  const M = load(src),
    S = solveAll(M).at(-1),
    yaw = (f, n) => {
      const v = qrot(f.W[M.by[n].i], [0, 0, 1]);
      return (Math.atan2(v[0], v[2]) * 180) / Math.PI;
    },
    hip = f => f.p[M.by.hips.i];
  return { M, S, yaw, hip, r: check(M, S) };
};
const off = a => Math.abs(((((a + 180) % 360) + 360) % 360) - 180);

test('chain: a turn runs into the gait, the angle stays exact and nobody stops in between', () => {
  for (const [body, deg, dur, beat] of [
    ['figure', 150, 1.7, 1.05],
    ['beast wolf', 180, 2.5, 0.95],
    ['beast cat', 180, 2.2, 0.75],
  ])
    for (const first of ['Idle .5', 'Walk 1']) {
      const { S, yaw, hip, r } = last(
        `${body}\nclip Idle 4 loop\nidle\nclip Walk ${beat} loop\ngait walk\nclip T ${dur}\nturn left ${deg}\nclip All 8\nchain ${first} T Walk`,
      );
      assert.deepEqual(r.problems, [], body);
      const n = S.frames.length - 1,
        k = Math.round((beat / S.dur) * n);
      // ueber ganze Doppelschritte gemittelt zeigt der Weg genau in die neue Richtung
      const a = hip(S.frames[n - 2 * k]),
        b = hip(S.frames[n]);
      assert.ok(off((Math.atan2(b[0] - a[0], b[2] - a[2]) * 180) / Math.PI - deg) < 1.5, body);
      // keine Stehpause zwischen Drehen und Gehen
      const done = S.frames.findIndex(f => off(yaw(f, 'hips') - deg) < 6),
        at = hip(S.frames[done]),
        gone = hip(S.frames[Math.min(n, done + Math.round((0.6 / S.dur) * n))]);
      assert.ok(
        Math.hypot(gone[0] - at[0], gone[2] - at[2]) > 0.05,
        `${body} ${first}: waits after the turn`,
      );
    }
});

test('to: sets off in a curve instead of turning on the spot first', () => {
  const { S, yaw, hip, r } = last(
    'figure\nclip Idle 4 loop\nidle\nclip Walk 1.05 loop\ngait walk\nclip All 2\nchain Idle .4 Walk to -3,.5 Idle 1',
  );
  assert.deepEqual(r.problems, []);
  const i = S.frames.findIndex(f => Math.abs(yaw(f, 'hips')) > 60),
    p = hip(S.frames[i]);
  assert.ok(Math.hypot(p[0], p[2]) > 0.12, 'still on the spot when it has turned');
  const e = hip(S.frames.at(-1));
  assert.ok(Math.hypot(e[0] + 3, e[2] - 0.5) < 0.1);
});

test('wolf and cat: the head leads the turn and never looks past the goal', () => {
  for (const kind of ['wolf', 'cat']) {
    const { S, yaw, r } = last(`beast ${kind}\nclip T 2.5\nturn left 180`);
    assert.deepEqual(r.problems, []);
    const f = S.frames[Math.round(0.25 * (S.frames.length - 1))];
    assert.ok(
      yaw(f, 'head') > 90 && yaw(f, 'head') > yaw(f, 'spine2') + 40 && yaw(f, 'spine2') > yaw(f, 'hips') + 15,
    );
    let a = 0;
    for (const g of S.frames) a += ((((yaw(g, 'head') - a + 180) % 360) + 360) % 360) - 180;
    assert.ok(Math.abs(a - 180) < 2);
  }
});

test('dragon: flight covers ground in a chain and the landing brakes it without a jolt', () => {
  const { S, hip, r } = last(
    'beast dragon\nclip Idle 5 loop\nidle\nclip Up 2.6\ntakeoff\nclip Fly 1.2 loop\ngait fly\nclip Down 3\nland\nclip All 14\nchain Idle .5 Up Fly 4 Down Idle',
  );
  assert.deepEqual(r.problems, []);
  const dt = S.times[1],
    v = S.frames.slice(1).map((f, i) => (hip(f)[2] - hip(S.frames[i])[2]) / dt),
    top = Math.max(...v);
  assert.ok(top > 7);
  for (let i = 3; i < v.length; i++)
    assert.ok(Math.abs(v[i] - v[i - 3]) < 0.25 * top, `jolt at ${S.times[i]}`);
  assert.ok(Math.abs(v.at(-1)) < 0.05);
});
