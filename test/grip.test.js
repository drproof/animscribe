import test from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, check } from '../src/index.js';

// Portalgreifer von Astra: senken, schließen, heben, 1,2 m fahren, auf der Platte ablegen
const rig = ({ L = '0-1:0 1.5-4.5:.08 5-6:0', R = '= -L', jaws = true, down = '-.4', hold = 'hold Box Hub 1.5-4.5' } = {}) => {
  const M = load(`part Rail box 2,.08,.18 at 0,1.1,0
part X box .23,.14,.25 at -.6,.94,0 slide x
part Hub box .48,.08,.2 < X at -.6,.68,0 slide y
${jaws ? 'part L box .04,.24,.16 < Hub at -.82,.52,0 slide x\npart R box .04,.24,.16 < Hub at -.38,.52,0 slide x' : ''}
part Box box .24,.24,.18 at -.6,.12,0 free
part Ziel box .42,.1,.32 at .6,.05,0
clip Sort 6
X 0-2:0 3.8-6:1.2
Hub 0:0 1-1.5:${down} 2-3.8:0 4.5-5:-.3 6:0
${jaws ? `L ${L}\nR ${R}` : ''}
${hold}
expect Box.x .599..0.601 end
expect Box touches Ziel.top 4.5-6
expect Box still 4.5-6
`),
    r = check(M, solveAll(M)[0]);
  return { text: r.text, hold: r.problems.filter(l => l.startsWith('HOLD')) };
};

test('closed jaws carry the box: no finding', () => {
  const r = rig();
  assert.deepEqual(r.hold, []);
  assert.match(r.text, /^OK/);
});

test('open jaws: hold still moves the box and every expectation is met, check says that nothing grips it', () => {
  const { hold, text } = rig({ L: '0-6:0' });
  assert.match(text, /EXPECT 3 of 3 met/);
  assert.equal(hold.length, 1);
  assert.match(hold[0], /Box rides along with Hub at 1\.\d+-4\.\d+.*L is 8cm away, R is 8cm away/);
});

test('one jaw alone does not clamp, and jaws that open on the way are named with the time', () => {
  assert.match(rig({ R: '0:0' }).hold[0], /nothing clamps it.*: R is 8cm away/);
  assert.match(rig({ L: '0-1:0 1.5-2.5:.08 3-6:0' }).hold[0], /at 2\.\d+-4\.\d+/);
});

test('a magnet holds by touching, not from a distance; a bucket carries from below', () => {
  assert.deepEqual(rig({ jaws: false }).hold, []);
  assert.match(rig({ jaws: false, down: '-.3' }).hold[0], /nothing touches it: Hub is 10cm away/);
  const M = load(`part Arm box .1,.1,.1 at 0,1,0 slide y
part Floor box .4,.04,.4 < Arm at 0,.5,0
part Ball ball .1 at 0,.62,0 free
clip Up 2
Arm 0:0 2:.5
hold Ball Floor 0-2
`);
  assert.doesNotMatch(check(M, solveAll(M)[0]).text, /HOLD/);
});
