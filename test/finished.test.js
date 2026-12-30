// Variants, checking the finished file, time spans, roles, repair
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, solveAll, check, appendAnims, writeGLB } from '../src/index.js';
import { checkBare, loadBare } from '../src/bare.js';
import { dist } from '../src/math.js';
import { lio } from '../examples/make-lio.mjs';
import { mendRig } from '../src/mend.js';
import { poseValues } from '../src/poses.js';
import { openBody, checkBody, loadBody } from '../src/any/tools.js';
import { readClips } from '../src/any/clips.js';
import { verifyFile } from '../bin/verify.js';
import { spider } from './creatures.js';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const bin = fileURLToPath(new URL('../bin/animscribe.js', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'animscribe-'));
const out = join(dir, 'out');
const cli = (...args) => spawnSync(process.execPath, [bin, ...args], { cwd: dir, encoding: 'utf8' });
const ALARM = (hold, up, end) => `figure h 1.72 top #125c73
clip Alarm auto
poses
0 stand
.55 lookleft
.74 recoil cover
.94 crouch cover
1.65 kneel.r support.l hand.r=chest
${hold} hold
${up} stand
${end} hold
expect knee.r.low -.02..0.02 1.75-2.05
expect hand.l.low 0..0.03 1.75-2.05
expect hand.l tilt <15 1.75-2.05
expect figure still last .25`;
writeFileSync(join(dir, 'knie.rig'), ALARM(2.35, 3.05, 3.5));
writeFileSync(
  join(dir, 'katze.rig'),
  `beast cat h .34 tail 1.3 fur #c36731 belly #ffe2af
clip Schleichen .9 loop
gait walk speed .42 head -10 tail -12
clip Lauern 2 loop
idle look 0 tail .35
clip Satz 3.4
jump height .28 forward .82
clip Jagd 7
chain Schleichen 1.8 Lauern .55 Satz fit
expect hips.z 1.5..2.5 end
expect figure still last .2
`,
);

test('variants embeds three checked exports and the original contact requirements', () => {
  const r = cli('variants', 'knie.rig', 'Alarm', '-o', out);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const html = readFileSync(join(out, 'knie.variants.html'), 'utf8');
  for (const style of ['urgent', 'steady', 'weary']) {
    assert.ok(html.includes('poses style ' + style));
    assert.equal(readFileSync(join(out, 'knie.' + style + '.glb')).toString('ascii', 0, 4), 'glTF');
  }
  assert.equal(html.match(/GLB CHECK Alarm/g).length, 3);
  assert.equal(html.match(/EXPECT 4 of 4 met/g).length, 6);
});

test('verify reports the exported cat slip even when the source is clean', () => {
  const r = cli('build', 'katze.rig', 'Jagd', '--verify', '-o', out);
  assert.equal(r.status, 2, r.stderr + r.stdout);
  assert.match(r.stdout, /OK Jagd.*GLB sample Jagd: 32 joints, 211 samples.*GLB CHECK Jagd.*SLIDE.*JUMP/s);
  assert.equal(readFileSync(join(out, 'katze.glb.Jagd.verify.png')).toString('ascii', 1, 4), 'PNG');
});

test('auto duration for a beast chain separates offset and actual path', () => {
  const m = load(
    'beast cat\nclip A .9 loop\ngait walk\nclip B 2 loop\nidle\nclip C auto\nchain A 1.8 B .55\n',
  );
  const s = solveAll(m).find(s => s.name === 'C');
  const result = check(m, s);
  assert.match(result.text, /hips world/);
  assert.match(result.text, /chain offset/);
  assert.doesNotMatch(result.text, /instead of 0.1s/);
});

test('planted checks the requested interval and rejects invalid input', () => {
  const {
    B,
    clips: [s],
  } = openBody(
    'creature from x.glb\nnature body mech\nclip A auto\nposes\n0 rest\n1 hold\n2 at=0,60\nexpect leg1.l planted 0-0.4\nexpect leg1.l planted\nexpect leg1.l planted 2-1\nexpect leg1.l planted nonsense\n',
    () => spider(),
  );
  const r = checkBody(B, s);
  assert.match(r.text, /OK leg1.l planted 0-0.4/);
  assert.match(r.text, /MISS leg1.l planted: it moves/);
  assert.match(r.text, /MISS leg1.l planted 2-1/);
  assert.match(r.text, /MISS leg1.l planted nonsense/);
});

test('role pivot belongs to its chain, support feet cannot become props', () => {
  const glb = spider(),
    b = loadBody(glb);
  const pivot = b.J[b.chains.head.joints[0]].out;
  const role = { chain: 'head', kind: 'head', axis: '-y', pivot, ln: 2 };
  assert.deepEqual(loadBody(glb, { pivots: [role] }).chains.head.axis, [0, -1, 0]);
  assert.throws(() => loadBody(glb, { pivots: [{ ...role, pivot: 'missing' }] }), /not in/);
  assert.throws(() => loadBody(glb, { pivots: [{ ...role, chain: 'leg1.l' }] }), /non-support/);
});

test('repair extends the exit without changing the requested interval', () => {
  const src = ALARM(2.15, 2.85, 3.3);
  const result = mendRig(src);
  assert.match(result.done[0].before.text, /mm outside/);
  assert.equal(result.done[0].after.problems.length, 0);
  assert.doesNotMatch(result.done[0].after.text, /TIP ARM ONLY|NO WINDUP hand/);
  assert.equal(result.src.slice(result.src.indexOf('expect')), src.slice(src.indexOf('expect')));
  assert.match(result.src, /2.35 hold/);
  assert.throws(() => load(src.replace('poses', 'poses style bogus')), /style/);
});

// Zweite Übergabe (0.53.0): Ausdruck messen, doppelte Zeiten, müde vom Knie aufstehen
const GRUSS = readFileSync(fileURLToPath(new URL('../examples/greeting.rig', import.meta.url)), 'utf8').replace(
  /\r\n/g,
  '\n',
);
const figure = lio();

test('two rows at the same time name both lines, fix adds a later hold', () => {
  const src = GRUSS.replace(/^expect (?!figure).*\n?/gm, '');
  assert.throws(
    () => load(src.replace('4.3 hold', '3.8 hold'), () => figure),
    /line 11: duplicate pose time 3.8s \(line 10\)/,
  );
  const r = mendRig(src.replace('4.3 hold\n', ''), () => figure);
  assert.match(r.src, /4\.\d+ hold/);
  assert.equal(r.done[0].after.problems.length, 0);
});

test('face shapes, finger bend and head direction are measured at the source and in the exported file', () => {
  const M = load(GRUSS, () => figure),
    all = solveAll(M);
  assert.equal(check(M, all[0]).problems.length, 0);
  const file = appendAnims(M.external, M, all, false),
    [S] = solveAll(loadBare(file)),
    asks = all[0].clip.expect.map(e => e.text);
  assert.ok(S.face.poses.some(p => [...p.weights.values()].some(w => w.get(2) > 0.45)));
  assert.equal(asks.length, 7);
  assert.equal(checkBare(file, { asks }).results[0].problems.length, 0);
  const wrong = ['morph.jawOpen <.1 .8', 'morph.missing >0 .8', 'ring.r.bend <10 2.9', 'head.yaw 30..40 2.2'],
    { expected } = checkBare(file, { asks: wrong }).results[0];
  assert.equal(expected.filter(e => !e.ok).length, 4);
});

test("a creature's head direction is measured in degrees, the wrong side fails", () => {
  const glb = spider(),
    ask = range =>
      openBody(
        `creature from x.glb\nclip A auto\nposes\n0 rest\n1 head=35,0\n2 hold\n3 rest\nexpect head.yaw ${range} 1.5\n`,
        () => glb,
      ),
    text = ({ B, clips: [S] }) => checkBody(B, S).text;
  assert.match(text(ask('25..45')), /^OK/);
  assert.match(text(ask('-45..-25')), /MISS head.yaw/);
});

const REST = style => `figure h 1.75
clip Rast auto
poses${style}
0 stand
.85 bow:.45
2.4 kneel.r support.l hand.r=chest
3.7 hold
5.6 stand
6 hold
expect knee.r.low -.02..0.02 2.6-3.3
expect hand.l.low 0..0.03 2.6-3.3
expect figure still last .25`;
test('rising tired from a knee the head comes up last, knee, hand and timing stay', () => {
  const [weary, plain] = [' style weary', ''].map(style => {
    const M = load(REST(style)),
      [S] = solveAll(M);
    assert.equal(S.dur, 6);
    assert.equal(check(M, S).problems.length, 0);
    return poseValues(M, S.frames[Math.round((4.6 / S.dur) * (S.frames.length - 1))]).head[1];
  });
  assert.ok(weary > plain + 8, `${weary} ${plain}`);
});

test('a hand on the knee reaches the thigh where the feet put it', () => {
  // Vorher rechnete sie mit dem Schenkel, bevor die Füße ihn stellten, und blieb im Knien 26 cm daneben
  for (const row of [
    'kneel.r hand.l=knee.l',
    'kneel.l hand.r=knee.r hand.l=hip',
    'crouch:.4 bow:.8 hand.l=knee.l hand.r=knee.r',
  ]) {
    const M = load(`figure h 1.72\nclip A auto\nposes\n0 stand\n1.5 ${row}\n3 hold`),
      [S] = solveAll(M),
      r = check(M, S);
    assert.equal(r.problems.length, 0, row + r.text);
    assert.ok(
      S.touch.filter(q => q.body).every(q => q.short < 0.02),
      row,
    );
  }
  // Auch die Hand, die sich von selbst aufs Knie legt. Beugt sich die Figur tief vor, bleibt sie neben dem Bein
  const at = row => {
    const M = load(`figure h 1.72\nclip A auto\nposes\n0 stand\n1.5 ${row}\n3 hold`),
      [S] = solveAll(M),
      f = S.frames[Math.round(0.75 * (S.frames.length - 1))];
    return { S, gap: dist(f.p[M.by['hand.l'].i], f.p[M.by['knee.l'].i]) };
  };
  assert.ok(at('kneel.r').gap < 0.17);
  assert.equal(at('kneel.r bow:1.2').S.touch.filter(q => q.to === 'knee.l').length, 0);
});

test('check names a hand that has to swing around the front leg', () => {
  const src = `figure h 1.72
clip A auto
poses style weary
0 stand
1.5 crouch:.3
3.2 at=0,60 crouch:.4
4.5 crouch:.7 bow:1.2 chest+=0,10 at=0,90
5.3 crouch:.8 bow:1.2 chest+=0,4 at=0,90 hand.l=-6.5,-46,-12
6.4 kneel.r hand.r=floor:-28,106 elbow.r=-0.6,-.8,-.3 hips+=0,0,0,0,8 chest+=0,22 hand.l=6,-34,8 at=0,90
7.3 hold`;
  const text = s => {
    const M = load(s);
    return check(M, solveAll(M)[0]).text;
  };
  assert.match(text(src), /TIP DETOUR hand\.l .* to stay out of leg\.l/);
  assert.doesNotMatch(text(REST('')), /DETOUR/);
});

// Dritte Bewertung (0.54.0): Die fertige Datei wird mit den Namen der Quelle geprüft
const KRAN = `part Rail box 2,.08,.18 at 0,1.1,0
part X box .23,.14,.25 at -.6,.94,0 slide x
part Hub box .48,.08,.2 < X at -.6,.68,0 slide y
part L box .04,.24,.16 < Hub at -.82,.52,0 slide x
part R box .04,.24,.16 < Hub at -.38,.52,0 slide x
part Box box .24,.24,.18 at -.6,.12,0 free
part Ziel box .42,.1,.32 at .6,.05,0
clip Sort 6
X 0-2:0 3.8-6:1.2
Hub 0:0 1-1.5:-.4 2-3.8:0 4.5-5:-.3 6:0
L 0-1:0 1.5-4.5:.08 5-6:0
R = -L
hold Box Hub 1.5-4.5
expect Box.x .599..0.601 end
expect Box touches Ziel.top 4.5-6
expect Box still 4.5-6
`;
const WOLF = `beast wolf h .78 tail 1.15 fur #7c8690 belly #eadfce
clip Ruf 4
howl
expect head.top >1.05 2
`;
test('verify checks machine and beast in the written file with the names of the source', () => {
  for (const [name, src, met] of [
    ['kran', KRAN, 3],
    ['wolf', WOLF, 1],
  ]) {
    writeFileSync(join(dir, name + '.rig'), src);
    const r = cli('build', name + '.rig', '--verify', '-o', 'out'),
      after = r.stdout.slice(r.stdout.indexOf('GLB CHECK'));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(after, /source names, motion from the file/);
    assert.match(after, new RegExp(`EXPECT ${met} of ${met} met`));
  }
  // Steht in der Datei etwas anderes als in der Quelle, fällt es auf
  const M = load(KRAN),
    [S] = solveAll(M),
    other = load(KRAN.replace('3.8-6:1.2', '3.8-6:1')),
    lines = [];
  writeFileSync(join(dir, 'anders.glb'), writeGLB(other, solveAll(other)));
  assert.equal(
    verifyFile(join(dir, 'anders.glb'), [S], {}, M, l => lines.push(l)),
    true,
  );
  assert.match(lines.join('\n'), /GLB motion Sort: .* against the source[^]*NO Box\.x/);
});

test('a loose crate moves in a file without its source, what cannot be checked is no issue', () => {
  const M = load(KRAN),
    B = loadBody(writeGLB(M, solveAll(M))),
    [S] = readClips(B, ['Sort']),
    ask = line => {
      S.clip = { expect: [{ line, a: line.split(' ') }] };
      return checkBody(B, S);
    };
  for (const line of [
    'Box.x .599..0.601 end',
    'Box.top .33..0.35 end',
    'Box touches Ziel 4.5-6',
    'Box still 4.5-6',
  ])
    assert.match(ask(line).text, /EXPECT 1 of 1 met/, line);
  assert.match(ask('Box.x <0 end').text, /MISS Box\.x/);
  assert.match(ask('Box still 1-3').text, /MISS Box still/);
  const r = ask('Bax.x >1 end');
  assert.match(r.text, /EXPECT 0 of 1 met, 1 could not be checked\n\s+NOT CHECKED Bax/);
  assert.equal(r.problems.filter(p => /Bax/.test(p)).length, 0);
  assert.equal(r.open, 1);
});

test('front legs of a wolf file are legs, its eyelids are no ears', () => {
  const M = load(WOLF),
    B = loadBody(writeGLB(M, solveAll(M))),
    names = Object.keys(B.chains);
  assert.equal(B.legs.length, 4);
  assert.ok(names.includes('eye.l') && !names.some(n => /tentacle|ear/.test(n)), names.join(' '));
});

test('an arm nothing is written for hangs down while kneeling bent forward', () => {
  // Vorher drehte er starr mit der Brust mit und stand 49° nach hinten ab
  const M = load(`figure h 1.72
clip A auto
poses style weary
0 stand
1.8 kneel.r hand.l=knee.l bow:.5
3.2 kneel.r hand.l=knee.l bow:.7
5 stand
5.6 hold`),
    [S] = solveAll(M),
    f = S.frames[Math.round((3.2 / S.dur) * (S.frames.length - 1))],
    [x, y] = ['arm.r', 'elbow.r'].map(n => f.p[M.by[n].i]),
    back = (Math.atan2(x[2] - y[2], x[1] - y[1]) * 180) / Math.PI;
  assert.ok(back < 18, `${back}`);
  assert.equal(check(M, S).problems.length, 0);
});
