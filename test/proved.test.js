import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll } from '../src/index.js';
import { check } from '../src/check.js';
import { mendFast } from '../src/mendfast.js';
import { mendReport } from '../src/mend.js';
import { brief, helps, proved } from '../src/prove.js';
import { shapeFingers } from '../src/fingers.js';
import { add, mul, qang, qaxis, qmul, qrot, sub } from '../src/math.js';

const solved = src => {
  const M = load(src),
    [S] = solveAll(M);
  return { M, S, r: check(M, S) };
};
const KNEEL = 'figure h 1.75\nclip A auto\nposes\n0 stand\n1.4 kneel.r support.l\n2.4 hold\n3.8 stand\n';

test('no finger goes through the floor while a hand arrives, rests and leaves', () => {
  for (const extra of ['', 'fingers.r relaxed\n', 'fingers.l flat\n']) {
    const { M, S, r } = solved(KNEEL + extra),
      F = M.nodes.filter(n => n.finger?.c === 'l');
    if (extra) assert.ok(F.length, 'the figure has fingers');
    const low = Math.min(
      ...S.frames.flatMap(f =>
        F.map(n => {
          const kid = M.nodes.find(m => m.finger && m.parent === n.i),
            out = kid ? sub(kid.rest, n.rest) : mul(sub(n.rest, M.nodes[n.parent].rest), 0.85);
          return add(f.p[n.i], qrot(f.W[n.i], out))[1];
        }),
      ),
    );
    assert.ok(!F.length || low > -0.005, `${extra} ${low}`);
    assert.doesNotMatch(r.text, /FLOOR fingers/);
  }
});

test('a resting hand keeps the fingers its height was measured with', () => {
  // Bei manchen Figuren stellte die Form `flat` den Daumen danach 3 cm durch den Boden
  const { M, S } = solved(KNEEL + 'fingers.r relaxed\n'),
    i = Math.round((2 / S.dur) * (S.frames.length - 1)),
    n = M.by['thumb1.l'],
    laid = qmul(qaxis([0, 1, 0], 40), S.frames[i].W[n.i]);
  S.frames[i].W[n.i] = laid;
  shapeFingers(M, S.clip, S.frames, S.times, [], null);
  assert.ok(qang(S.frames[i].W[n.i], laid) < 1);
});

test('check names only changes that were tried and help', async () => {
  const src = KNEEL.replace(' support.l', '') + 'expect hand.l.low ..0.03 1.5-2.3\n',
    { r } = solved(src),
    job = { src, dir: '.', name: 'A', asks: [] };
  assert.match(
    await proved(r, job),
    /NO hand\.l\.low .* -> write `support\.l` in row 1\.4\n[^]*was tried and helps/,
  );
  // Ein Rat, der nichts bringt, steht nicht mehr da
  const cures = r.cures.map(q => ({ ...q, edits: [{ ln: q.edits[0].ln, token: 'head+=0,1' }] })),
    text = await proved({ ...r, cures }, job);
  assert.doesNotMatch(text, / -> /);
  assert.match(text, /changing one row was tried, no help/);
});

test('fix takes all changes that help in one go', async () => {
  const src =
      KNEEL.replace('kneel.r support.l', 'crouch:.9') +
      'expect hand.l.low ..0.03 1.5-2.3\nexpect knee.r.low ..0.03 1.5-2.3\n',
    R = await mendFast(src, '.', [], () => null);
  assert.match(R.src, /^1\.4 .*kneel\.r/m);
  assert.match(R.src, /^1\.4 .*support\.l/m);
  assert.ok(!R.done[0].after.problems.some(l => l.startsWith('NO')));
  assert.match(mendReport(R), /A: 2 issues before, \d left\n  done: /);
});

test('a finding that stays open with another number does not stop a change that helps', () => {
  const now = ['NO a: 1cm away', 'NO b: 2cm away'];
  assert.ok(helps(now, ['NO b: 2.1cm away']));
  assert.ok(!helps(now, ['NO c: 1cm away']));
  assert.ok(!helps(now, now));
});

test('the short report keeps findings and tips, not what is fine', () => {
  const text = '1 ISSUE A 2s\n  EXPECT 1 of 2 met\n    OK a: 1\n    NO b: 2\n  balance ok\n  TIP X y';
  assert.equal(brief(text), '1 ISSUE A 2s\n  EXPECT 1 of 2 met\n    NO b: 2\n  TIP X y');
});

test('a range may be open on one side, the head can be asked how far it looks down', () => {
  const { r } = solved(
    KNEEL.replace('support.l', 'support.l head=0,30') +
      'expect hips.y ..0.9 1.5-2.3\nexpect head.y 1.2.. end\nexpect head.pitch 10..60 1.4\nexpect head.pitch -8..8 end\n',
  );
  assert.match(r.text, /EXPECT 4 of 4 met/);
});
