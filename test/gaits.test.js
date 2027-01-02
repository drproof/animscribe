// Gehen mit ganz verschiedenen Beinen: vorwärts, zur Seite, im Drehen und auf der Stelle, jeweils ohne Nacharbeit
import test from 'node:test';
import assert from 'node:assert/strict';
import { body, centipede, spider } from './creatures.js';
import { openBody, checkBody } from '../src/any/tools.js';

const both = L =>
    L.flatMap(([n, up, a, r, b, r2]) =>
      ['L', 'R'].map((s, k) => {
        const at = p => [k ? -p[0] : p[0], p[1], p[2]];
        return [n + s, up.endsWith('_') ? up.slice(0, -1) + s : up, at(a), r, at(b), r2];
      }),
    ),
  upright = h => [
    ['Hips', null, [0, h, 0], 0.1, [0, h + 0.15, 0], 0.1],
    ['Chest', 'Hips', [0, h + 0.15, 0], 0.1, [0, h + 0.4, 0.02], 0.08],
    ['Head', 'Chest', [0, h + 0.45, 0.02], 0.08, [0, h + 0.55, 0.16], 0.05],
  ],
  leg = (n, up, x, h, z) =>
    both([
      ['T' + n, up, [x, h, z], 0.04, [x, h / 2, z + 0.03], 0.036],
      ['S' + n, `T${n}_`, [x, h / 2, z + 0.03], 0.036, [x, 0.03, z], 0.032],
    ]),
  stilts = () => body([...upright(0.8), ...leg('', 'Hips', 0.1, 0.78, 0)]),
  four = () =>
    body([
      ['Pelvis', null, [0, 0.6, -0.4], 0.1, [0, 0.6, 0], 0.1],
      ['Chest', 'Pelvis', [0, 0.6, 0], 0.1, [0, 0.6, 0.4], 0.1],
      ['Head', 'Chest', [0, 0.65, 0.4], 0.07, [0, 0.75, 0.65], 0.05],
      ...leg('a', 'Chest', 0.1, 0.58, 0.35),
      ...leg('b', 'Pelvis', 0.1, 0.58, -0.35),
    ]),
  toes = () =>
    body([
      ...upright(0.8),
      ...both([
        ['T', 'Hips', [0.1, 0.78, 0], 0.05, [0.1, 0.42, 0.04], 0.04],
        ['S', 'T_', [0.1, 0.42, 0.04], 0.04, [0.1, 0.07, -0.02], 0.03],
        ['F', 'S_', [0.1, 0.07, -0.02], 0.035, [0.1, 0.03, 0.1], 0.03],
        ['Z', 'F_', [0.1, 0.03, 0.1], 0.03, [0.1, 0.025, 0.18], 0.025],
      ]),
    ]),
  frog = () =>
    body([
      ['Leib', null, [0, 0.16, -0.15], 0.1, [0, 0.2, 0.12], 0.1],
      ['Kopf', 'Leib', [0, 0.2, 0.12], 0.09, [0, 0.2, 0.28], 0.06],
      ...both([
        ['V', 'Leib', [0.1, 0.16, 0.1], 0.03, [0.17, 0.09, 0.08], 0.025],
        ['W', 'V_', [0.17, 0.09, 0.08], 0.025, [0.17, 0.015, 0.14], 0.015],
        ['T', 'Leib', [0.09, 0.14, -0.14], 0.04, [0.25, 0.14, 0.06], 0.035],
        ['S', 'T_', [0.25, 0.14, 0.06], 0.03, [0.2, 0.03, -0.16], 0.02],
        ['F', 'S_', [0.2, 0.02, -0.16], 0.02, [0.24, 0.015, 0.06], 0.015],
      ]),
    ]),
  clean = (make, rows, head = 'clip T') => {
    const glb = make(),
      { B, clips } = openBody(`creature from m.glb\n${head}\n${rows}`, () => glb);
    assert.deepEqual(checkBody(B, clips[0]).problems, [], rows);
    return { B, S: clips[0] };
  };

test('side steps: the leg on that side goes first and the legs never cross', () => {
  for (const x of [70, -70]) for (const make of [stilts, four]) clean(make, `0 rest\n~ at=${x},0`);
});

test('turning on the spot, both ways, on two, four and twenty legs', () => {
  for (const a of [90, -90]) for (const make of [stilts, four, toes]) clean(make, `0 rest\n~ face=${a}`);
  clean(centipede, '0 rest\n~ face=90');
});

test('a foot with toe bones stays flat: a walk, a walk in place and a hop', () => {
  clean(toes, '0 rest\n~ at=0,140');
  clean(toes, 'go walk', 'clip T loop');
  clean(toes, 'go trot', 'clip T loop');
  clean(toes, 'go hop\n0 rest\n~ at=0,140');
});

test('the folded hind legs of a frog are legs', () => {
  const { B } = clean(frog, '0 rest\n~ at=0,60');
  assert.equal(B.legs.length, 4);
  clean(frog, 'go walk', 'clip T loop');
});

test('a leap with `~` takes as long as rising and falling takes, and no foot drags along the ground', () => {
  for (const [make, far, up] of [
    [four, 120, 18],
    [stilts, 120, 25],
    [frog, 45, 7],
  ]) {
    const { S } = clean(
      make,
      `0 rest\n~ crouch:.6\n~ at=0,${far / 2} body=0,${up}\n~ at=0,${far} crouch:.4\n~ at=0,${far}`,
    );
    assert.ok(S.rows[3].t - S.rows[1].t < 1.2, `${S.rows[3].t - S.rows[1].t}s`);
  }
});

test('a leg that leaves the ground lifts its foot first and comes down from above', () => {
  for (const [make, l] of [
    [stilts, 'leg.l'],
    [toes, 'leg.r'],
    [four, 'leg1.l'],
  ])
    clean(make, `0 rest\n~ ${l}=0,25\n+.4 hold\n~ rest`);
});

test('there and back again: the turn in between has its own steps', () => {
  for (const make of [stilts, toes, four])
    clean(make, '0 rest\n~ at=0,130\n~ at=0,130 face=180\n~ at=0,0 face=180');
});

test('`go run`: its own pace with `~`, in place, at a given speed, and by itself when the time is short', () => {
  for (const make of [stilts, toes, four]) {
    const size = openBody('creature from m.glb\nclip T\n0 rest\n1 hold', make).B.size * 100;
    const at = n => Math.round(n * size),
      walk = clean(make, `0 rest\n~ at=0,${at(3)}`).S.dur ?? 0,
      run = clean(make, `go run\n0 rest\n~ at=0,${at(3)}`).S.dur ?? 0;
    assert.ok(run < 0.8 * walk, `${run}s, walking ${walk}s`);
    clean(make, `0 rest\n${(1.15 * run).toFixed(2)} at=0,${at(3)}\n+.4 hold`);
    clean(make, 'go run', 'clip T 2 loop');
    clean(make, 'go walk speed 230', 'clip T 2 loop');
  }
});

test('an S shaped way that does not fit the facing: the feet keep clear of each other', () => {
  for (const make of [stilts, toes, four])
    clean(make, '0 rest\n~ at=70,120 face=40\n~ at=-20,240 face=-40\n+.4 hold');
});

test('a jump with a half turn: the feet go around, not through each other', () => {
  for (const make of [stilts, toes, four])
    clean(make, '0 rest\n~ crouch:.6\n~ face=90 body=0,26\n~ face=180 crouch:.4\n~ face=180');
});

test('`shake body` on a trunk without a chain of its own moves the whole body', () => {
  const { B, S } = clean(toes, '0 rest\n2 hold\nshake body 8 .3-1.5');
  const tilt = S.frames.map(f => f.W[B.body][2]);
  assert.ok(Math.max(...tilt) - Math.min(...tilt) > 0.05);
});

test('wings: a `go fly` loop without a seam, a take-off with `flap wings`, and the fins of a moth are its wings', () => {
  const bird = () =>
      body([
        ['Rumpf', null, [0, 0.45, -0.1], 0.1, [0, 0.55, 0.15], 0.09],
        ['Kopf', 'Rumpf', [0, 0.6, 0.2], 0.05, [0, 0.65, 0.35], 0.03],
        ...both([
          ['Oben', 'Rumpf', [0.08, 0.55, 0.08], 0.03, [0.35, 0.56, 0.06], 0.025],
          ['Unten', 'Oben_', [0.35, 0.56, 0.06], 0.025, [0.65, 0.55, 0.02], 0.02],
          ['Hand', 'Unten_', [0.65, 0.55, 0.02], 0.02, [1.0, 0.53, -0.08], 0.012],
        ]),
        ...leg('', 'Rumpf', 0.06, 0.4, -0.02),
      ]),
    moth = () =>
      body([
        ['Leib', null, [0, 1, -0.1], 0.02, [0, 1, 0.1], 0.02],
        ...both([
          ['Vorn', 'Leib', [0.02, 1, 0.04], 0.01, [0.22, 1.02, 0.1], 0.008],
          ['Hinten', 'Leib', [0.02, 1, -0.04], 0.01, [0.18, 1, -0.12], 0.008],
          ['Fuehler', 'Leib', [0.01, 1.01, 0.1], 0.003, [0.04, 1.05, 0.2], 0.002],
        ]),
      ]),
    swing = (B, S, name) => {
      const j = B.chains[name].joints[0],
        y = S.frames.map(f => f.W[j][2]);
      return Math.max(...y) - Math.min(...y);
    };
  for (const make of [bird, moth]) {
    clean(make, 'go fly', 'clip T 2 loop');
    const { B, S } = clean(make, '0 rest\n2 hold\nflap wings 40 .3-1.7');
    assert.ok(swing(B, S, make === bird ? 'wing.l' : 'fin2.l') > 0.4);
  }
  clean(bird, '0 rest\n.4 crouch:.5\n1.4 body=0,90 at=0,60\n3 body=0,90 at=0,300\nflap wings 40 .4-3');
});

test('six and eight legs close together: long feet keep their distance, forward, backward and turning', () => {
  const many = (n, gap, foot) => () =>
    body([
      ['Huefte', null, [0, 0.4, -0.25], 0.05, [0, 0.4, -0.08], 0.05],
      ['Bauch', 'Huefte', [0, 0.4, -0.08], 0.05, [0, 0.4, 0.08], 0.05],
      ['Schulter', 'Bauch', [0, 0.4, 0.08], 0.05, [0, 0.4, 0.25], 0.05],
      ...Array.from({ length: n }, (_, i) => gap * ((n - 1) / 2 - i)).flatMap((z, i) =>
        both([
          ['O' + i, 'Bauch', [0.04, 0.4, z], 0.02, [0.14, 0.18, z + 0.02], 0.016],
          ['U' + i, `O${i}_`, [0.14, 0.18, z + 0.02], 0.016, [0.32, 0.012, z], 0.011],
          ['F' + i, `U${i}_`, [0.32, 0.011, z], 0.011, [0.32, 0.011, z + foot], 0.009],
        ]),
      ),
    ]);
  for (const make of [many(4, 0.155, 0.135), many(3, 0.155, 0.08)]) {
    for (const z of [70, -70]) clean(make, `0 rest\n~ at=0,${z}`);
    clean(make, '0 rest\n~ face=90');
    clean(make, 'go walk', 'clip T 2 loop');
  }
});

test('small jumpers: a short hop backward rises as high as it lasts, and a spin starts when the feet are free', () => {
  const small = () =>
    body([
      ['Rumpf', null, [0, 0.13, 0], 0.02, [0, 0.19, 0], 0.02],
      ['Kopf', 'Rumpf', [0, 0.2, 0], 0.015, [0, 0.22, 0.02], 0.01],
      ...both([
        ['O', 'Rumpf', [0.02, 0.125, 0], 0.008, [0.025, 0.065, 0.006], 0.007],
        ['U', 'O_', [0.025, 0.065, 0.006], 0.007, [0.03, 0.006, 0], 0.005],
      ]),
    ]);
  const { B, S } = clean(
    small,
    '0 rest\n.35 crouch:.6\n.6 at=0,-9 body=0,3.9\n.85 at=0,-18 crouch:.4\n1.3 at=0,-18',
  );
  const top = Math.max(...S.frames.map(f => f.p[B.body][1])) - B.J[B.body].rest[1];
  assert.ok(top > 0.035 && top < 0.1, `${top}`);
  for (const make of [small, stilts, four])
    clean(
      make,
      '0 rest\n~ crouch:.6\n~ face=90 body=0,4.5\n~ face=180 crouch:.4\n~ face=180'.replace(
        '4.5',
        make === small ? '4.5' : '26',
      ),
    );
});

test('a big body does not rock back and forth between its feet, and a fast stretch of the way gets more steps', () => {
  const big = () =>
    body([
      ['Becken', null, [0, 2.9, -2.6], 0.35, [0, 2.9, -0.8], 0.35],
      ['Bauch', 'Becken', [0, 2.9, -0.8], 0.35, [0, 2.9, 0.8], 0.35],
      ['Schulter', 'Bauch', [0, 2.9, 0.8], 0.35, [0, 2.9, 2.6], 0.35],
      ['Kopf', 'Schulter', [0, 3, 2.7], 0.25, [0, 3.2, 3.6], 0.15],
      ...leg('a', 'Schulter', 0.35, 2.8, 2.5),
      ...leg('b', 'Becken', 0.35, 2.8, -2.5),
    ]);
  for (const rows of ['~ at=400,0', '~ at=400,660 face=50\n~ at=-130,1320 face=-50']) {
    const { B, S } = clean(big, `0 rest\n${rows}\n+.4 hold`),
      P = S.frames.map(f => f.p[B.body]),
      dt = S.times[1] - S.times[0],
      most = Math.max(
        ...P.slice(1, -1).map(
          (p, i) => Math.hypot(...[0, 2].map(k => P[i][k] + P[i + 2][k] - 2 * p[k])) / dt ** 2,
        ),
      );
    assert.ok(most < 15, `${most.toFixed(1)} m/s² in ${rows}`);
  }
});

test('a jump on the spot with `~` lasts as long as its height needs, and two in a row land in between', () => {
  for (const make of [stilts, toes, four]) {
    const { B, S } = clean(make, '0 rest\n~ crouch:.6\n~ body=0,24\n~ crouch:.4\n~ rest'),
      y = S.frames.map(f => f.p[B.body][1] - B.J[B.body].rest[1]),
      air = (y.filter(v => v > 0.03).length * S.dur) / y.length;
    assert.ok(Math.max(...y) > 0.17, `${Math.max(...y)}`);
    assert.ok(air < 0.62, `${air}s`);
    clean(make, '0 rest\n.3 crouch:.5\n.5 body=0,20\n.75 crouch:.4\n.95 body=0,20\n1.2 crouch:.4\n1.6 rest');
  }
});

test('a body that tips over falls on its side and lies there, its legs go along instead of staying planted', () => {
  for (const make of [stilts, toes, four])
    for (const side of [1, -1]) {
      const h = Math.round(100 * openBody('creature from m.glb\nclip T\n0 rest\n1 rest', make).B.tall),
        { B, S } = clean(
          make,
          `0 rest\n.3 body=0,0,0,0,0,${10 * side}\n1.1 body=0,${-0.7 * h},0,0,0,${80 * side}\n2 hold`,
        ),
        end = S.frames.at(-1),
        low = Math.min(...end.p.map(p => p[1]));
      // Nichts steht mehr: Alle Füße und der Rumpf liegen tief
      assert.ok(low > -0.01, `${low}`);
      for (const c of B.legs) {
        const [hip, foot] = [end.p[c.joints[0]], end.p[c.joints.at(-1)]];
        assert.ok(Math.abs(hip[1] - foot[1]) < 0.35 * B.tall, `${c.name} ${hip[1]} ${foot[1]}`);
      }
    }
  // Nach vorn und nach hinten, und wieder hoch
  for (const lean of [85, -85])
    clean(stilts, `0 rest\n.3 body=0,0,0,0,${lean / 8}\n1.1 body=0,-64,0,0,${lean}\n2 hold`);
  clean(four, '0 body=0,-42,0,0,0,80\n.5 hold\n1.8 rest\n2.2 hold');
  // Wer sich nur verbeugt oder aufbäumt, bleibt auf seinen Füßen
  for (const [make, rows] of [
    [stilts, '0 rest\n.8 body=0,-3,0,0,60\n1.4 hold\n2.2 rest'],
    [four, '0 rest\n.8 body=0,8,0,0,-30 leg1.lr.tip=0,25,10\n1.4 hold\n2.2 rest'],
  ])
    assert.ok(!clean(make, rows).S.frames.some(f => f.tipped));
});

test('who sits down low folds its legs only as far as they go, and no knee sinks into the ground', () => {
  const long = () =>
    body([
      ['Pelvis', null, [0, 0.62, -0.7], 0.1, [0, 0.62, 0], 0.1],
      ['Chest', 'Pelvis', [0, 0.62, 0], 0.1, [0, 0.62, 0.7], 0.1],
      ['Head', 'Chest', [0, 0.7, 0.72], 0.07, [0, 0.85, 1], 0.05],
      ...leg('a', 'Chest', 0.1, 0.6, 0.6),
      ...leg('b', 'Pelvis', 0.1, 0.6, -0.6),
    ]);
  for (const make of [long, four, stilts]) {
    const { S } = clean(make, '0 rest\n1 body=0,-18,0,0,-15\n2.5 hold\n3.3 rest');
    assert.ok(S.frames.every(f => !f.tipped));
  }
  // Wie viel er höher bleibt, sagt `check`. Wo die Beine Platz lassen, sinkt er so tief, wie die Zeile es nennt
  const at = (make, y) => {
    const { B, clips } = openBody(`creature from m.glb\nclip T\n0 rest\n1 body=0,${y}\n2 hold\n3 rest`, make),
      f = clips[0].frames[Math.round(1.5 * (clips[0].frames.length / 3))];
    return { down: B.J[B.body].rest[1] - f.p[B.body][1], text: checkBody(B, clips[0]).text };
  };
  assert.match(at(four, -50).text, /^OK[^]*the legs fold no further: in row [12] the trunk stays \d+/);
  for (const make of [four, spider])
    assert.ok(Math.abs(at(make, -15).down - 0.15) < 0.02, `${at(make, -15).down}`);
});

test('a punch and a stomp may snap: `hit` allows a fast limb, without it the same row is a jump', () => {
  const rows = '0 rest\n.5 leg.r=0,40\n.63 rest hit\n1.2 hold';
  clean(stilts, rows);
  const { B, clips } = openBody('creature from m.glb\nclip T\n' + rows.replace(' hit', ''), stilts);
  assert.match(checkBody(B, clips[0]).problems[0], /^JUMP leg\.r/);
});

test('a kick swings past the ground: the foot is drawn up instead of scraping, the toes do not dig in', () => {
  for (const make of [stilts, toes, four]) {
    const B = openBody('creature from m.glb\nclip T\n0 rest\n1 rest', make).B,
      leg = B.legs[0];
    const { S } = clean(make, `0 rest\n~ ${leg.name}=-20,15\n+.15 ${leg.name}=45,20 hit\n+.2 hold\n~ rest`);
    assert.ok(S.frames.length > 20);
  }
});
