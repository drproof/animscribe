// Nach etwas greifen und es nachmessen: Die sichtbare Spitze kommt an, und `expect` sagt, womit und wie weit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from './creatures.js';
import { checkBody, loadBody, openBody, pathBody } from '../src/any/tools.js';
import { add, sub, dist, qrot } from '../src/math.js';

const balls = [
    ['KugelA', [0.25, 0.9, 0.75], 0.05],
    ['KugelB', [-0.3, 0.5, 0.6], 0.05],
    // liegt seitlich am Unterarm an, weit weg von der Spitze
    ['KugelS', [0.1, 0.92, 0.12], 0.05],
  ],
  rows = 'clip A auto\nposes\n0 rest\n1.2 spine.to=KugelA\n1.8 hold\n3 spine.to=KugelB\n3.6 hold\n4.6 rest\n',
  arm = (text, o = {}) => {
    const { B, clips } = openBody(`creature from x.glb\nnature body mech\n${text}\n`, () =>
        C.prober({ things: balls, ...o }),
      ),
      [S] = clips;
    return { B, S, text: checkBody(B, S).text };
  },
  // Wo das sichtbare Ende des Tasters zur Zeit t ist: der Punkt, an dem sein Netz aufhört
  end = ({ B, S }, t) => {
    const j = B.chains.spine.joints.at(-1),
      f = S.frames[Math.round(t / (S.times[1] - S.times[0]))];
    return add(f.p[j], qrot(f.W[j], sub([0, 1.25, 0.61], B.J[j].rest)));
  },
  says = (line, o) => arm(rows + 'expect ' + line, o).text.match(/(OK|MISS) .*$/m)[0];

test('reaching for a thing: the visible end of a long thin last link arrives, also on a fine mesh', () => {
  // Ein Taster von 21 cm, der sich verjüngt. Vorher blieb sein Ende 2 bis 3 cm vor der Kugel, und `check` meldete OK
  for (const o of [{}, { rings: 12 }, { rings: 12, rigid: true }]) {
    const q = arm(rows, o);
    for (const [t, c] of [
      [1.5, balls[0][1]],
      [3.3, balls[1][1]],
    ]) {
      const gap = dist(end(q, t), c) - 0.05;
      assert.ok(gap > -0.005 && gap < 0.01, `${JSON.stringify(o)} ${t}: ${gap}`);
    }
    assert.ok(dist(q.B.chains.spine.tip, [0, 1.25, 0.61]) < 1e-6);
  }
});

test('expect measures the tip alone, with a measure in cm and for how long', () => {
  assert.match(says('spine.tip touches KugelA 1.3-1.8'), /^OK .*: [\d.]+cm/);
  assert.match(says('spine.tip touches KugelA 1cm 1.3-1.8', { rings: 12 }), /^OK/);
  assert.match(says('spine.tip touches KugelB 1cm 1.3-1.8'), /^MISS .*: [\d.]+cm away at 1\.\d+/);
  assert.match(says('spine.tip touches KugelB for .4'), /^OK .*: [\d.]+s, until 3\.\d+/);
  assert.match(says('spine.tip touches KugelB for 2'), /^MISS .*: only [\d.]+s without a break/);
  assert.match(says('spine.tip touches floor'), /^MISS .*: [\d.]+cm away at best, at [\d.]+/);
  // Ohne Zeit: irgendwann, und die Antwort nennt, wann
  assert.match(says('spine.tip touches KugelA'), /^OK .*cm at 1\.\d+/);
});

test('a chain that touches with its side only: expect says so and names the line for the tip', () => {
  const side = says('spine touches KugelS 0');
  assert.match(
    side,
    /^OK .*with its side: the tip is \d+(\.\d)?cm away \(`expect spine\.tip touches KugelS`\)/,
  );
  assert.match(says('spine.tip touches KugelS 0'), /^MISS .*: \d+(\.\d)?cm away/);
});

test('expect clear and still for a creature, as for a figure', () => {
  assert.match(says('spine clear KugelB 2cm 0-2.5'), /^OK .*: [\d.]+cm at least, at [\d.]+/);
  assert.match(says('spine clear KugelB 2cm'), /^MISS .*: \d/);
  assert.match(says('spine clear floor'), /^OK/);
  assert.match(says('spine.tip clear spine'), /^OK .*: [\d.]+cm at least/);
  assert.match(says('spine clear spine'), /^MISS .*are the same/);
  assert.match(says('spine still 1.3-1.8'), /^OK .*: moves 0cm/);
  assert.match(says('body still last 1'), /^OK/);
  assert.match(says('spine still 2-3'), /^MISS .*: moves [\d.]+cm/);
  assert.match(says('figure still 1.3-1.8'), /^OK/);
});

test('expect tells what it does not understand', () => {
  assert.match(says('arm touches KugelA'), /no chain "arm": .*spine/);
  assert.match(says('spine touches Kugel'), /no "Kugel": floor body figure KugelA KugelB KugelS spine/);
  assert.match(says('spine touches KugelA 5-9'), /time must lie inside the clip/);
  assert.match(says('spine touches KugelA soon'), /use: CHAIN\|CHAIN\.tip\|body\|figure touches/);
  assert.match(says('spine still'), /use: CHAIN\|body\|figure still T-T/);
});

test('a chain that bows meets a thing where its last link comes from: it stays out of the thing, on the way and at it', () => {
  // Der Taster kam im Bogen schräg an und steckte mit der Seite 1,5 cm tief in der Kugel, beim Anfahren und beim Halten
  for (const o of [{}, { rings: 12 }]) {
    const t = arm(
      rows +
        'expect spine clear KugelA 0-4.6\nexpect spine clear KugelB 0-4.6\n' +
        'expect spine.tip touches KugelA 1cm 1.3-1.8\nexpect spine.tip touches KugelB 1cm 3.1-3.6',
      o,
    ).text;
    assert.match(t, /EXPECT 4 of 4 met/, t);
  }
});

test('a tail that stands at an angle is as thick as it is across: its tip comes down to the floor, and the floor is named when it is in the way', () => {
  // Die Dicke wurde an der Höhe in der Ruhe gemessen, bei einem schrägen Schwanz doppelt so viel wie quer:
  // Die Spitze blieb 7 cm über dem Ziel und 12 cm daneben, und `check` meldete nichts
  const tail = rows => {
    const { B, clips } = openBody(
        `creature from x.glb\nnature body organic\nclip A auto\nposes\n0 rest\n${rows}\n2.6 rest\n`,
        () => C.hopper(),
      ),
      [S] = clips;
    return {
      text: checkBody(B, S).text,
      at: pathBody(B, S, { names: ['tail'], times: [1.3] })
        .split('\n')
        .at(-1),
    };
  };
  let q = tail('1 tail.to=6,4,-76\n1.6 hold');
  assert.equal(q.at, '1.3 6,4,-76');
  assert.match(q.text, /^OK/);
  // Sie zeigt nach unten: So kommt sie bis an den Boden
  q = tail('1 tail.to=6,0,-76\n1.6 hold\nexpect tail touches floor 1cm 1.1-1.6');
  assert.match(q.text, /OK tail touches floor/);
  assert.match(q.at, /^1\.3 6,[01](\.\d)?,-76$/);
  q = tail('1 tail.to=6,-10,-76\n1.6 hold');
  assert.match(
    q.text,
    /REACH tail stays 1\d(\.\d)?cm short of its place at [\d.]+ -> the floor is in the way: the tip of tail cannot go below y=[\d.]+ here/,
  );
});

// Zwei Beine, zwei hängende Arme, ein Rücken aus zwei Teilen
const upright = () =>
  C.body([
    ['Hips', null, [0, 0.9, 0], 0.11, [0, 1.05, 0], 0.11],
    ['Chest', 'Hips', [0, 1.05, 0], 0.11, [0, 1.4, 0], 0.12],
    ['Head', 'Chest', [0, 1.48, 0], 0.08, [0, 1.7, 0.03], 0.08],
    ...[-1, 1].flatMap(s => {
      const n = s < 0 ? 'R' : 'L';
      return [
        ['Arm' + n, 'Chest', [0.2 * s, 1.38, 0], 0.04, [0.28 * s, 1.1, 0], 0.035],
        ['Fore' + n, 'Arm' + n, [0.28 * s, 1.1, 0], 0.035, [0.3 * s, 0.8, 0.03], 0.03],
        ['Thigh' + n, 'Hips', [0.1 * s, 0.88, 0], 0.06, [0.11 * s, 0.47, 0.03], 0.05],
        ['Shin' + n, 'Thigh' + n, [0.11 * s, 0.47, 0.03], 0.05, [0.12 * s, 0.03, 0], 0.035],
      ];
    }),
  ]);

test('a hand or a mouth that is too far from its place takes the body along: it bends, the feet stay', () => {
  // Der Kopf frisst vom Boden, die Hand hebt etwas neben dem Fuß auf
  for (const [glb, name, text] of [
    [C.griffin(), 'head', B => `head.to=0,0,${Math.round(100 * B.chains.head.tip[2])}`],
    [C.tripod(), 'head', B => `head.to=0,0,${Math.round(100 * B.chains.head.tip[2])}`],
    [upright(), 'arm.r', () => 'arm.r.to=-25,0,25'],
  ]) {
    const B0 = loadBody(glb);
    const src = `creature from x.glb\nclip A auto\nposes\n0 rest\n1 ${text(B0)}\n1.8 hold\n2.6 rest\n`,
      { B, clips } = openBody(src, () => glb),
      [S] = clips,
      r = checkBody(B, S),
      f = S.frames[Math.round(1.4 / (S.times[1] - S.times[0]))];
    assert.deepEqual(
      r.problems.filter(p => /^(REACH|FLOOR|SLIDE|FLOATS|JUMP)/.test(p)),
      [],
      name,
    );
    assert.match(r.text, /the body goes along so that/);
    assert.ok(f.p[B.body][1] < B.J[B.body].rest[1]);
  }
});
