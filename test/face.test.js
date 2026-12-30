import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, check, appendAnims } from '../src/index.js';
import { qang } from '../src/math.js';
import { withFace, inside } from './faces.js';

const SHAPES = withFace('shapes', { own: true }),
  BONES = withFace('bones');
const run = (file, clip) => {
  const M = load(`figure from f.glb\npart Ball ball .05 at .8,1.6,1 mat red\n${clip}`, () => file),
    S = solveAll(M);
  return { M, S: S.at(-1), all: S, text: check(M, S.at(-1)).text };
};
// Wie stark eine Form zu jedem Bild steht
const form = ({ M, S }, name) => {
  const node = M.external.g.nodes.findIndex(n => n.name === 'Miene'),
    k = M.external.g.meshes[M.external.g.nodes[node].mesh].extras.targetNames.indexOf(name);
  return S.face.tracks.find(q => q.node === node).w.map(w => w[k]);
};
const near = (S, t) => Math.round((t / S.dur) * (S.frames.length - 1));

test('face: moods move the shapes of the file and cross-fade', () => {
  const R = run(SHAPES, 'clip A 4\nposes\n0 stand\n1 stand mood=happy\n2.4 stand mood=angry\n4 stand\n'),
    smile = form(R, 'mouthSmileLeft'),
    down = form(R, 'browDownLeft');
  assert.ok(smile[0] < 0.1);
  assert.ok(smile[near(R.S, 1.6)] > 0.3, `${smile[near(R.S, 1.6)]}`);
  assert.ok(down[near(R.S, 3)] > 0.3 && smile[near(R.S, 3)] < 0.1);
  const jump = Math.max(...smile.slice(1).map((v, i) => Math.abs(v - smile[i])));
  assert.ok(jump < 0.25, `no jump, ${jump}`);
  assert.match(R.text, /face: happy at 1, angry at 2.4/);
});

test('face: it blinks by itself, looks at parts and speaks', () => {
  const R = run(SHAPES, 'clip A 5\nidle\neyes 1-2.5:Ball\nsay 3-4.4 hallo zusammen, alles gut\n'),
    lid = form(R, 'eyeBlinkLeft'),
    jaw = form(R, 'jawOpen');
  assert.ok(Math.max(...lid) > 0.8 && Math.min(...lid) < 0.15);
  assert.ok(Math.max(...jaw.slice(near(R.S, 3), near(R.S, 4.4))) > 0.15);
  assert.ok(Math.max(...jaw.slice(0, near(R.S, 2.8))) < 0.05);
  assert.match(R.text, /eyes on Ball 1-2.5; speaks 3-4.4/);
});

test('face: bones for eyes and jaw turn, the head helps the eyes', () => {
  const R = run(BONES, 'clip A 3\nposes\n0 stand\n1 stand eyes=Ball mouth=.8\n2 stand hold\n3 stand\n'),
    turn = name => {
      const l = R.S.face.tracks.find(q => q.node === R.M.external.g.nodes.findIndex(n => n.name === name));
      return qang(l.r[0], l.r[near(R.S, 1.6)]);
    },
    H = R.M.by.head.i;
  assert.ok(turn('LeftEye') > 4, `${turn('LeftEye')}`);
  assert.ok(turn('Jaw') > 6, `${turn('Jaw')}`);
  assert.ok(qang(R.S.frames[0].W[H], R.S.frames[near(R.S, 1.6)].W[H]) > 6);
});

test('face: the export carries the shapes, `face off` leaves them out', () => {
  const tracks = clip => {
    const M = load(`figure from f.glb\n${clip}`, () => SHAPES),
      out = appendAnims(M.external, M, solveAll(M), false),
      g = inside(out.glb ?? out),
      A = g.animations.find(a => a.name === 'Neu');
    return A.channels.filter(c => c.target.path === 'weights').length;
  };
  assert.equal(tracks('clip Neu 2\nidle\nmood sad\n'), 1);
  assert.equal(tracks('clip Neu 2\nidle\nface off\n'), 0);
});

test('face: a motion of the file keeps its own face until a mood is written', () => {
  const own = run(SHAPES, 'clip A auto\nmotion Alt\n'),
    jaw = form(own, 'jawOpen');
  assert.ok(Math.abs(jaw[near(own.S, own.S.dur / 2)] - 1) < 0.05);
  assert.match(own.text, /face as in the motion itself/);
  const other = run(SHAPES, 'clip A auto\nmotion Alt\nmood asleep\n');
  assert.ok(Math.max(...form(other, 'jawOpen')) < 0.5);
  assert.ok(Math.min(...form(other, 'eyeBlinkLeft').slice(5)) > 0.6);
});

test('face: without a face head and shoulders tell the mood, and check says so', () => {
  const clip = m => `clip A 3\nposes\n0 stand\n1 stand${m}\n3 stand hold\n`,
    make = src => {
      const M = load(`figure h 1.75\n${src}`),
        S = solveAll(M)[0];
      return { M, S, text: check(M, S).text };
    },
    a = make(clip('')),
    b = make(clip(' mood=sad')),
    i = near(a.S, 2);
  assert.ok(qang(a.S.frames[i].W[a.M.by.head.i], b.S.frames[i].W[a.M.by.head.i]) > 5);
  assert.match(make(clip(' mood=sad mouth=.5')).text, /TIP FACE this figure has no face/);
  assert.doesNotMatch(a.text, /face/i);
  assert.throws(() => make('clip A 1\nmood froh_und_heiter\n'), /line 3/);
});
