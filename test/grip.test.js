import test from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, check } from '../src/index.js';
import { add, sub, qrot } from '../src/math.js';

// Portalgreifer: senken, schließen, heben, 1,2 m fahren, auf der Platte ablegen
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

const found = (src, change) => {
  const M = load(src),
    S = solveAll(M)[0];
  change?.(M, S);
  const r = check(M, S);
  return { text: r.text, grip: r.problems.filter(l => /^(HOLD|GRIP)/.test(l)) };
};
const ARM =
  'part sockel cyl .34,.8 at 0,.4,0\ntentacle arm .1,.03 from 0,.8,0 via 0,1.4,.6 to 0,1,2.3 < sockel seg 24\npart tonne cyl .2,.66 at 0,.33,1.3 free\nclip b 7\n';

test('a tentacle carries what it winds round, not what it touches on one side or not at all', () => {
  assert.deepEqual(found(ARM + 'grab arm tonne .3-6.7 snake 0\n').grip, []);
  assert.match(
    found(ARM + 'grab arm tonne .3-6.7 snake 0 turns .2\n').grip[0],
    /HOLD tonne is carried by arm at 2\.\d+-5\.\d+, but arm touches it on one side only: .*turns \.6/,
  );
  assert.match(
    found(ARM + 'hold tonne arm.tip 1-5\narm.curl 1:0 3:-30\n').grip[0],
    /HOLD tonne is carried by arm .*does not touch it/,
  );
});

const DESK = 'figure h 1.8\npart Tisch box .9,.05,.5 at 0,.8,.62\n',
  GRAB = ' free\nclip A 4\nidle\ngrab hand.r D 1-3 to .18,.95,.5\n';
test('cup and book are held, but a book attached to an open hand is still flagged', () => {
  const cup = found(`${DESK}part D cyl .035,.11 at -.12,.88,.5${GRAB}`);
  assert.deepEqual(cup.grip, []);
  assert.match(cup.text, /hand\.r closes around D/);
  const src = `${DESK}part D box .2,.03,.14 at -.12,.84,.5${GRAB}`;
  assert.deepEqual(found(src).grip, []);
  // Recreate the old failure explicitly: carry the book with straight fingers.
  const book = found(src, (M, S) => {
    const hand = M.by['hand.r'];
    for (const f of S.frames)
      for (const n of M.nodes)
        if (n.finger?.c === 'r') {
          f.p[n.i] = add(f.p[hand.i], qrot(f.W[hand.i], sub(n.rest, hand.rest)));
          f.W[n.i] = f.W[hand.i];
        }
  });
  assert.match(book.grip[0], /GRIP D is carried .* the fingers of hand\.r do not close round it/);
  assert.doesNotMatch(book.text, /closes around D/);
});

test('two hands: when one leaves the box on the way, check names the hand and the time', () => {
  const src =
    'figure h 1.75\npart K box .35,.25,.25 at 0,0,.42 pivot bottom free\nclip A 5\nidle\ngrab hands K 1.3-3.6 to 0,0,.45\n';
  assert.deepEqual(found(src).grip, []);
  const r = found(src, (M, S) => {
    // Die linke Hand geht ab 2 s zur Seite, die Kiste fährt weiter mit
    const mine = M.nodes.filter(n => n.name === 'hand.l' || n.finger?.c === 'l');
    S.frames.forEach((f, i) => {
      if (S.times[i] >= 2) for (const n of mine) f.p[n.i] = [f.p[n.i][0] + 0.3, ...f.p[n.i].slice(1)];
    });
  });
  assert.match(r.grip.join(), /GRIP K is carried at 2\S*-3\.\d+, but hand\.l is \d+\S*cm away at 2/);
});
