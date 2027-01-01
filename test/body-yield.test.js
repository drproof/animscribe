import test from 'node:test';
import assert from 'node:assert/strict';
import { tripod } from './creatures.js';
import { openBody, checkBody } from '../src/any/tools.js';
import { moveBody } from '../src/any/move.js';
import { sunk } from '../src/any/yield.js';
import { dist, sub, add, qrot, qang } from '../src/math.js';

// S: as it comes out. O: the same rows without giving way
const take = (glb, rows, lines = '') => {
  const { B, spec, clips } = openBody(
    `creature from tripod.glb\nclip T auto\n${lines}\nposes\n0 rest\n${rows}\n`,
    () => glb,
  );
  return { B, S: clips[0], O: moveBody(B, spec, spec.clips[0], true, false) };
};
const most = L => Math.max(...L);
const walk = [
  '1.5 at=0,25 body=0,-12,0,0,8\n3 at=0,50 body=0,-12,0,0,8\n4 rest at=0,50\n5 hold',
  'go walk stride 28 lift 8',
];

test('a low body makes room for the knee that swings in front, and comes back', () => {
  const { B, S, O } = take(tripod(), ...walk),
    deep = T => most(sunk(B, T.frames, B.chains.leg1, B.chains.head, true).map(q => q.over));
  assert.ok(deep(O) > 0.02, `${deep(O)}`);
  assert.ok(deep(S) <= 0);
  assert.deepEqual(checkBody(B, S).problems, []);
  // Feet stay where they stood, the body is up to some centimetres higher and ends as written
  const up = S.frames.map((f, i) => f.p[B.body][1] - O.frames[i].p[B.body][1]);
  assert.ok(most(up) > 0.01 && most(up) < 0.1, `${most(up)}`);
  assert.ok(Math.abs(up[0]) < 1e-6 && Math.abs(up.at(-1)) < 1e-6);
  const dt = S.times[1] - S.times[0];
  for (let i = 1; i < up.length - 1; i++)
    assert.ok(Math.abs(up[i + 1] - 2 * up[i] + up[i - 1]) / dt ** 2 < 6);
  for (const c of Object.values(B.chains).filter(c => c.ground))
    for (const [i, f] of S.frames.entries()) {
      const e = c.joints.at(-1);
      if (f.feet.find(x => x.c === c)?.on) assert.ok(dist(f.p[e], O.frames[i].p[e]) < 0.01);
    }
});

test('who walks upright and asks for nothing walks as before', () => {
  const { S, O } = take(tripod(), '1.5 at=0,25\n3 at=0,50\n4 rest at=0,50', walk[1]);
  assert.equal(S.gave, null);
  for (const [i, f] of S.frames.entries()) assert.deepEqual(f.W, O.frames[i].W);
});

test('a distance asked for between leg and trunk is kept by the body', () => {
  const { B, S, O } = take(tripod(), walk[0] + '\nexpect leg1 clear head 1cm', walk[1]);
  assert.match(checkBody(B, O).text, /MISS leg1 clear head 1cm: about [\d.]+cm deep inside/);
  assert.match(checkBody(B, S).text, /OK leg1 clear head 1cm: [\d.]+cm at least/);
});

test('a free chain keeps the distance it is asked to keep, and only there', () => {
  const rows = '1 wing.lr=0,-70\n2 hold\n3 rest\n3.6 hold\n',
    { B, S, O } = take(tripod({ fins: true }), rows + 'expect wings clear legs 7cm');
  assert.match(checkBody(B, O).text, /MISS wings clear legs 7cm/);
  assert.deepEqual(checkBody(B, S).problems, []);
  assert.ok(S.cleared.length > 0);
  for (const c of [B.chains['wing.l'], B.chains['wing.r']]) {
    const turn = S.frames.map((f, i) => most(c.joints.map(j => qang(f.W[j], O.frames[i].W[j]))));
    assert.ok(turn[0] < 1e-6 && turn.at(-1) < 1e-6);
    assert.ok(most(turn) < 20, `${most(turn)} degrees`);
    for (let i = 1; i < turn.length; i++) assert.ok(Math.abs(turn[i] - turn[i - 1]) < 1.5);
  }
  for (const line of ['expect wings clear legs', 'expect wings clear legs 3cm'])
    assert.deepEqual(take(tripod({ fins: true }), rows + line).S.cleared, []);
});

test('a body that walks past a branch steps around it', () => {
  const { B, S, O } = take(
    tripod({ things: [['Branch', [0.15, 0.62, 0.7], 0.07]] }),
    '3 at=0,110\n4 rest at=0,110',
  );
  assert.ok(checkBody(B, O).problems.some(p => /^HIT .*Branch/.test(p)));
  assert.deepEqual(checkBody(B, S).problems, []);
  assert.ok(S.detours.at(-1).shift);
});

test('still last: everything that swings by itself comes to rest before', () => {
  const ask = want => {
    const { B, S } = take(
        tripod({ fins: true }),
        `1 head=0,35 wing.lr=0,40\n1.5 head=0,20 wing.lr=0,-20\n2.1 hold${want}`,
        'nature head fluid playful\nnature wing.lr fluid playful loose',
      ),
      n = S.frames.length - 1;
    return most(
      ['head', 'wing.l', 'wing.r'].map(k => {
        const c = B.chains[k],
          e = c.joints.at(-1),
          tip = f => add(f.p[e], qrot(f.W[e], sub(c.tip, B.J[e].rest)));
        return dist(tip(S.frames[n - 18]), tip(S.frames[n]));
      }),
    );
  };
  const [free, still] = [ask(''), ask('\nexpect figure still last .3')];
  assert.ok(still < 0.002 && still < 0.3 * free, `${free} ${still}`);
});

test('who gives way says so, gives no more than each place needs, and starts no earlier than the body sinks', () => {
  const { B, S, O } = take(
      tripod(),
      '1.5 at=0,25 body=0,-12,0,0,8\n3 at=0,50 body=0,-12,0,0,8\n4 body=0,0\n5 body=0,-7,0,0,4\n6 hold',
      walk[1],
    ),
    up = S.frames.map((f, i) => f.p[B.body][1] - O.frames[i].p[B.body][1]),
    rest = B.J[B.body].rest[1];
  assert.match(checkBody(B, S).text, /makes room for leg1 under head: body up to [\d.]+cm higher/);
  assert.doesNotMatch(checkBody(B, O).text, /makes room/);
  // While it goes down it never comes up first
  for (const [i, f] of S.frames.entries())
    if (S.times[i] < 0.8)
      assert.ok(f.p[B.body][1] < Math.max(rest, O.frames[i].p[B.body][1]) + 0.01, `${S.times[i]}`);
  assert.ok(most(up.slice(-30)) < 0.7 * most(up), `${most(up.slice(-30))} ${most(up)}`);
});

test('a tip sent to a thing touches it, it does not stop short', () => {
  const { B, S } = take(
    tripod({ things: [['Ball', [0, 0.3, 1.0], 0.07]] }),
    '1.2 head.to=Ball\n2 hold\n3 rest\nexpect head.tip touches Ball 1.2cm for .6',
  );
  assert.deepEqual(checkBody(B, S).problems, []);
});

test('a clip begins in its first row, even when the body has to make room at once', () => {
  const { B, S, O } = take(
      tripod(),
      '.3 at=0,12 body=0,-16,0,0,10\n1.5 hold\n2.4 rest at=0,12\n3 hold',
      walk[1],
    ),
    up = S.frames.map((f, i) => f.p[B.body][1] - O.frames[i].p[B.body][1]);
  assert.ok(most(up.slice(0, 30)) > 0.01, `${most(up.slice(0, 30))}`);
  assert.ok(Math.abs(up[0]) < 1e-6 && Math.abs(up.at(-1)) < 1e-6, `${up[0]} ${up.at(-1)}`);
});
