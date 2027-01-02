// Beliebige Körper: lesen, bewegen, prüfen, schreiben. Alle Körper entstehen aus Zahlen (creatures.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as C from './creatures.js';
import { load } from '../src/index.js';
import { nature } from '../src/any/nature.js';
import { isStrange } from '../src/any/command.js';
import {
  checkBody,
  describe,
  exportBody,
  fixBody,
  loadBody,
  openBody,
  pathBody,
  picture,
  tellBody,
} from '../src/any/tools.js';

const run = (glb, text) => {
    const { B, clips } = openBody(`creature from x.glb\n${text}\n`, () => glb),
      [S] = clips;
    return { B, S, r: checkBody(B, S) };
  },
  clip = rows => `clip A auto\nposes\n${rows}`,
  last = q => q.S.frames.at(-1).p[q.B.body],
  names = B => Object.keys(B.chains);

test('every skeleton is read without a single known bone name', () => {
  assert.deepEqual(names(loadBody(C.snake())), ['spine']);
  const spider = loadBody(C.spider());
  assert.equal(spider.legs.length, 8);
  assert.ok(
    ['head', 'tail', 'leg1.l', 'leg4.r'].every(n => spider.chains[n]),
    names(spider).join(' '),
  );
  const kraken = loadBody(C.octopus());
  assert.equal(names(kraken).filter(n => /^tentacle\d$/.test(n)).length, 8);
  const many = loadBody(C.centipede());
  assert.equal(many.legs.length, 20);
  assert.ok(describe(many).length < 8, 'twenty equal legs stand in one line');
  const machine = loadBody(C.walker());
  assert.ok(machine.rigid && machine.legs.length === 2 && machine.chains.head);
});

test('size in cm and any facing give the same body and the same motion', () => {
  const rows = '0 rest\n1.6 at=0,80 face=40\n2.2 crouch leg1.lr.tip=0,30,0\n2.8 rest';
  for (const [turn, more, way] of [
    [p => p, '', [0, 0.8]],
    [p => p.map(v => 100 * v), '', [0, 0.8]],
    [p => [-p[0], p[1], -p[2]], 'faces -z\n', [0, -0.8]],
    [p => [p[2], p[1], -p[0]], 'faces +x\n', [0.8, 0]],
  ]) {
    const q = run(C.spider({ turn }), more + clip(rows)),
      e = last(q);
    assert.deepEqual(q.r.problems, []);
    assert.ok(Math.hypot(e[0] - way[0], e[2] - way[1]) < 0.02, `${more} ${e}`);
  }
});

test('legs step by themselves, whatever their number, and none slides', () => {
  for (const [k, way, legs] of [
    ['spider', 100, 8],
    ['centipede', 100, 20],
    ['walker', 200, 2],
  ]) {
    const q = run(C[k](), clip(`0 rest\n2.5 at=0,${way}\n3 rest`));
    assert.deepEqual(q.r.problems, [], k);
    assert.equal(q.S.steps.size, legs);
    assert.ok([...q.S.steps.values()].every(L => L.length > 0));
  }
});

test('a snake slithers, an octopus crawls, both arrive', () => {
  for (const k of ['snake', 'octopus']) {
    const q = run(C[k](), clip('0 rest\n2.5 at=0,80'));
    assert.deepEqual(q.r.problems, [], k);
    assert.ok(Math.abs(last(q)[2] - q.S.frames[0].p[q.B.body][2] - 0.8) < 0.02);
  }
  const bend = q => Math.max(...q.S.frames.map(f => Math.abs(f.p[7][0])));
  assert.ok(bend(run(C.snake(), clip('0 rest\n2.5 at=0,80'))) > 0.05, 'it goes in waves');
});

test('part of a chain rises, the rest stays on the ground, nothing sinks in', () => {
  const q = run(
    C.snake(),
    clip('0 rest\n.8 spine.mid=0,60 spine.front=0,-55\n1.4 hold\n1.6 spine=0,-20 hit\n2.4 rest'),
  );
  assert.deepEqual(q.r.problems, []);
  const f = q.S.frames[Math.round((1.2 / q.S.dur) * (q.S.frames.length - 1))];
  assert.ok(f.p[13][1] > 0.3 && f.p[3][1] < 0.1);
});

test('kind and character change the same rows', () => {
  const rows = clip('0 rest\n.6 head=40,0\n1.4 hold\n2 rest'),
    turn = q => q.S.frames.map(f => f.W[q.B.chains.head.joints[0]][1]),
    top = kind => Math.max(...turn(run(C.spider(), `nature all ${kind}\n${rows}\nlife 0`))),
    end = Math.sin((20 * Math.PI) / 180);
  assert.ok(Math.abs(top('mech') - end) < 0.02, 'a motor stops where it should');
  assert.ok(top('organic loose playful') > end + 0.02, 'muscles run past it');
  assert.ok(nature(['heavy'], assert.fail).pace < nature(['light'], assert.fail).pace);
  assert.ok(nature(['heavy:.5'], assert.fail).pace > nature(['heavy'], assert.fail).pace);
  assert.throws(() => run(C.spider(), `nature body wobbly\n${rows}`), /kinds: organic mech fluid/);
});

test('in place for games: the feet pass at the given speed and the loop closes', () => {
  const q = run(C.spider(), 'clip A loop\ngo walk speed 50\nposes\n0 rest\n2 rest');
  assert.deepEqual(q.r.problems, []);
  assert.match(q.r.text, /passes at 50cm\/s/);
});

test('a jump leaves the ground and lands, hopping too', () => {
  const q = run(C.walker(), clip('0 rest\n.5 crouch\n.8 body=0,55\n1.1 at=0,60\n2 rest'));
  assert.deepEqual(q.r.problems, []);
  const h = run(C.spider(), `clip A auto\ngo hop\nposes\n0 rest\n2 at=0,120`);
  assert.deepEqual(h.r.problems, []);
});

test('findings name the row that cures them, fix writes it', () => {
  const src = 'creature from x.glb\nclip A auto\nposes\n0 rest\n1 body=0,-60\n2 rest\n',
    q = openBody(src, () => C.walker()),
    r = checkBody(q.B, q.clips[0]),
    deep = 'creature from x.glb\nclip A auto\nposes\n0 rest\n1 body=0,-45\n2 rest\n',
    s = openBody(deep, () => C.spider()),
    bad = checkBody(s.B, s.clips[0]);
  assert.ok(!/REACH/.test(r.text));
  assert.match(bad.text, /FLOOR .* -> `body=0,-?[\d.]+` in row 1/);
  const m = fixBody(deep, () => C.spider());
  assert.match(m.text, /, 0 left/);
  assert.notEqual(m.src, deep);
});

test('expect answers with a number', () => {
  const q = run(
    C.octopus(),
    clip(
      '0 rest\n1 tentacle1.to=0,50,80\n1.6 hold\n2.4 rest\nexpect tentacle1.y .4..0.6 1.2\nexpect tentacle1 touches floor 1.2\nexpect length 2..3',
    ),
  );
  assert.match(q.r.text, /OK tentacle1\.y/);
  assert.match(q.r.text, /MISS tentacle1 touches floor 1\.2: [\d.]+cm away/);
});

test('written into the file and read again: the same motion, checked without a table', () => {
  for (const k of ['spider', 'walker', 'octopus']) {
    const q = run(C[k](), clip('0 rest\n2 at=0,60\n2.6 body=0,4,0,20\n3.2 rest')),
      again = openBody(exportBody(q.B, [q.S]), null),
      S = again.clips[0];
    assert.equal(S.name, 'A');
    assert.deepEqual(checkBody(again.B, S).problems, [], k);
    const i = Math.round(S.frames.length / 2);
    q.S.frames[i].p.forEach((p, j) =>
      p.forEach((v, n) => assert.ok(Math.abs(v - S.frames[i].p[j][n]) < 0.004, `${k} ${j}`)),
    );
  }
});

test('a finished clip that slides, jumps and sinks is found without any names', () => {
  const q = run(C.spider(), clip('0 rest\n2 rest\nlife 0')),
    f = q.S.frames;
  // Körper samt Füßen verschieben, ein Gelenk springen lassen
  q.S.frames = f.map((g, i) => ({
    p: g.p.map(p => [p[0], p[1] - (i > 60 && i < 80 ? 0.1 : 0), p[2] + i * 0.006]),
    W: g.W.map((w, j) => (j === 1 && i === 100 ? [0, 0.5, 0, Math.sqrt(0.75)] : w)),
  }));
  const again = openBody(exportBody(q.B, [q.S]), null),
    r = checkBody(again.B, again.clips[0]).text;
  assert.match(r, /SLIDE/);
  assert.match(r, /JUMP tail/);
  assert.match(r, /FLOOR/);
});

test('path, tell and a picture for any body', () => {
  const q = run(C.spider(), clip('0 rest\n1 at=0,50\n1.6 head=30,0\n2 rest'));
  assert.match(pathBody(q.B, q.S, { names: ['body', 'leg1.l'] }), /^A 2s\nt body leg1\.l\n0 0,/);
  assert.match(tellBody(q.B, q.S), /50cm forward/);
  assert.equal(picture(q.B, q.S, ['side'], 3).subarray(1, 4).toString(), 'PNG');
});

test('the command line sends people and other bodies to the right place', () => {
  const dir = mkdtempSync(join(tmpdir(), 'body')),
    glb = join(dir, 'x.glb'),
    rig = join(dir, 'x.rig'),
    go = (...a) =>
      execFileSync(process.execPath, [
        fileURLToPath(new URL('../bin/animscribe.js', import.meta.url)),
        ...a,
      ]).toString();
  writeFileSync(glb, C.spider());
  writeFileSync(rig, `creature from x.glb\n${clip('0 rest\n1 at=0,40\n1.5 rest')}\n`);
  assert.ok(isStrange('pose', glb, readFileSync(glb)));
  assert.match(go('pose', glb), /leg1\.lr/);
  assert.match(go('check', rig), /^OK A/);
  assert.match(go('export', rig, '-o', join(dir, 'y.glb')), /wrote/);
  assert.match(go('check', join(dir, 'y.glb')), /^OK A/);
  // `look` zeigt wie bei einer Figur, wo alles zu einer Zeit ist. Vorher: ERROR clip "0.5" not found
  assert.match(
    go('look', rig, '0.5,1'),
    /\nA 1\.5s\nt body .*leg1\.l.*\n0\.5 [-\d.]+,[-\d.]+,[-\d.]+ .*\n1 /,
  );
  assert.match(go('look', rig, '1', 'A', 'body', 'leg1.l'), /\nt body leg1\.l\n1 [-\d.,]+ [-\d.,]+\n$/);
  assert.match(go('guide', 'body'), /creature from/);
  assert.ok(!isStrange('check', 'a.rig', Buffer.from('figure h 1.75\nclip A 1\n')));
  assert.ok(load('figure h 1.75\nclip A 1\n'));
});

test('mistakes are explained with what there is', () => {
  const bad = (t, re) => assert.throws(() => run(C.spider(), t), re);
  bad(clip('0 rest\n1 arm=20'), /line 5: no chain "arm", there are: .*leg1\.l/);
  bad(clip('0 rest\n1 jump'), /a row takes rest hold hit/);
  bad(clip('1 rest\n.5 rest'), /times must grow/);
  bad('clip A\ngo gallop\nposes\n0 rest\n1 rest', /go: walk/);
  bad(clip('0 rest'), /last row sets the length/);
});

test('a place too close to a long tentacle: the cure names one it can reach', () => {
  const src =
      'creature from x.glb\nclip A auto\nposes\n0 rest\n.8 tentacle1.to=0,50,25\n1.4 hold\n2.2 rest\n',
    q = openBody(src, () => C.octopus());
  assert.match(
    checkBody(q.B, q.clips[0]).text,
    /long tentacle1 begins, so it folds: `tentacle1\.to=[-\d,]+` in row 0\.8/,
  );
  assert.match(fixBody(src, () => C.octopus()).text, /, 0 left/);
});

test('`~` gives every body and character enough time for short and long ways', () => {
  for (const k of ['spider', 'walker', 'centipede', 'octopus'])
    for (const how of ['organic heavy', 'organic playful light', 'mech'])
      for (const way of [30, 120]) {
        const q = run(C[k](), `nature body ${how}\n${clip(`0 rest\n~ at=0,${way}\n~ rest`)}`);
        assert.deepEqual(q.r.problems, [], `${k} ${how} ${way}`);
      }
});

test('a walk that is too fast: check says how much time is missing, fix moves the rows', () => {
  const src = 'creature from x.glb\nclip A auto\nposes\n0 rest\n.5 at=0,500\n.9 rest\n',
    q = openBody(src, () => C.walker()),
    m = fixBody(src, () => C.walker());
  assert.match(
    checkBody(q.B, q.clips[0]).text,
    /too fast for these legs: `\+[\d.]+s` for row 0\.5 and all later/,
  );
  assert.match(m.text, /, 0 left/);
  assert.match(m.src, /\n[\d.]+ at=0,500\n[\d.]+ rest/);
});

test('a dash too fast to run becomes one low leap: both feet in the air, the trunk rises and stays in front', () => {
  for (const glb of [C.walker(), C.spider(), C.hopper()]) {
    const s = 100 * loadBody(glb).size,
      z = Math.round(1.2 * s),
      q = run(glb, clip(`0 rest\n~ crouch:.4\n+.5 at=0,${z}\n~ rest at=0,${z}`)),
      y = q.S.frames.map(f => f.p[q.B.body][1]);
    assert.match(q.r.text, /too fast to run: it leaps/);
    assert.deepEqual(
      q.r.problems.filter(p => !/^HEAVY/.test(p)),
      [],
    );
    assert.ok(Math.max(...y) > y[0] + 0.08 * q.B.tall, `${Math.max(...y) - y[0]}`);
  }
});

test('a full turn faster than the legs can step becomes a leap, and a hard turn of the trunk stops where the feet hold it', () => {
  const spin = '0 rest\n.4 body=0,0,0,-30\n.8 face=180 body=0,0,0,20\n1.2 face=360\n1.8 face=360';
  for (const glb of [C.walker(), C.hopper()]) {
    const q = run(glb, clip(spin));
    assert.match(q.r.text, /too fast to run: it leaps/);
    assert.deepEqual(q.r.problems, []);
  }
  for (const glb of [C.spider(), C.hopper(), C.griffin()])
    assert.deepEqual(
      run(glb, clip('0 rest\n.15 head=60,40 body=0,0,0,20 hit\n.5 hold\n.9 rest')).r.problems,
      [],
    );
});

test('a snake reaches for a near place: it bends evenly and moves without a jump', () => {
  const q = run(C.snake(), clip('0 rest\n~ spine.to=30,40,10\n~ hold\n~ rest')),
    f = q.S.frames[Math.round(q.S.frames.length / 2)],
    J = q.B.chains.spine.joints,
    turn = J.slice(1).map((j, k) => {
      const d = [0, 1, 2, 3].reduce((a, n) => a + f.W[j][n] * f.W[J[k]][n], 0);
      return (2 * Math.acos(Math.min(1, Math.abs(d))) * 180) / Math.PI;
    });
  assert.deepEqual(q.r.problems, []);
  assert.ok(Math.max(...turn) < 45, `${turn.map(Math.round)}`);
});

test('kind: a chain gets another role, with steps, ground and names', () => {
  const src =
      'creature from x.glb\nkind leg1.lr arm\nclip A auto\nposes\n0 rest\n~ at=0,60 leg1.l=0,30 arm.r=0,30\n~ rest\n',
    q = openBody(src, () => C.spider());
  assert.equal(q.B.legs.length, 6);
  assert.ok(q.B.chains['arm.l'] && !q.B.chains['arm.l'].ground);
  assert.deepEqual(checkBody(q.B, q.clips[0]).problems, []);
  assert.throws(() => openBody(src.replace('arm\n', 'hoof\n'), () => C.spider()), /use one of leg arm/);
  assert.throws(() => openBody(src.replace('leg1.lr arm', 'paw leg'), () => C.spider()), /no such chain/);
});

test('things in the file: a goal, a question, an obstacle', () => {
  const kiste = { things: [['Kiste', [0, 0.2, 1.2], [0.4, 0.4, 0.4]]] },
    B = loadBody(C.octopus(kiste));
  assert.match(describe(B).at(-1), /Kiste -20\.\.20, [-\d]+\.\.\d+, 100\.\.140/);
  const q = run(
    C.octopus(kiste),
    clip(
      '0 rest\n~ tentacle1.to=Kiste\n~ hold\n~ rest\nexpect tentacle1 touches Kiste\nexpect tentacle4 touches Kiste',
    ),
  );
  assert.match(q.r.text, /OK tentacle1 touches Kiste/);
  assert.match(q.r.text, /MISS tentacle4 touches Kiste: [\d.]+cm away/);
  const w = run(
    C.walker({ things: [['Wand', [0, 1, 1.5], [2, 2, 0.4]]] }),
    clip('0 rest\n~ at=0,150\n~ rest'),
  );
  assert.match(w.r.text, /HIT \S+\/Wand/);
  assert.throws(
    () => run(C.octopus(kiste), clip('0 rest\n~ tentacle1.to=Ball')),
    /no such thing in the file, there are: Kiste/,
  );
  assert.equal(picture(q.B, q.S, ['side'], 3).subarray(1, 4).toString(), 'PNG');
});

test('a place out of reach: check says where to stand, fix walks there', () => {
  const src = 'creature from x.glb\nclip A auto\nposes\n0 rest\n~ tentacle1.to=0,20,200\n~ hold\n~ rest\n',
    q = openBody(src, () => C.octopus());
  assert.match(checkBody(q.B, q.clips[0]).text, /REACH .*stand nearer: `at=-?\d+,\d+` in row/);
  assert.match(fixBody(src, () => C.octopus()).text, /, 0 left/);
});

test('after `kind` all other chains keep their names, and the clip ends quietly after a hold', () => {
  const src =
      'creature from x.glb\nkind leg2.lr arm\nnature all fluid\nclip A auto\nposes\n0 rest\n1 leg2.lr=0,40 leg4.l.tip=0,6,0\n1.8 hold\n',
    { B, clips } = openBody(src, () => C.spider()),
    S = clips[0],
    N = S.frames.length;
  assert.deepEqual(B.legs.map(c => c.name).sort(), [
    'leg1.l',
    'leg1.r',
    'leg3.l',
    'leg3.r',
    'leg4.l',
    'leg4.r',
  ]);
  assert.ok(B.chains['arm.l'] && B.alias['leg2.l'] === 'arm.l');
  const go = Math.max(
    ...S.frames
      .slice(N - 15)
      .flatMap(f => f.p.map((p, j) => Math.hypot(...p.map((v, k) => v - S.frames[N - 1].p[j][k])))),
  );
  assert.ok(go < 0.015, `${go}`);
});

test('rows close together keep their flow: no jolt after a row, and `check` names one that is in a file', () => {
  const src =
      'creature from x.glb\nnature all organic playful\nclip A auto\nposes\n0 rest\n.35 tail=-20,25 body=4,-5\n.7 at=0,15 tail=20,-25 body=-4,0\n1.05 at=0,30 tail=-20,25 body=4,-5\n1.4 at=0,45 tail=20,-25 body=-4,0\n2 rest\n',
    { B, clips } = openBody(src, () => C.spider()),
    S = clips[0],
    dt = S.times[1] - S.times[0],
    kick = k =>
      Math.max(
        ...S.frames
          .slice(2)
          .map(
            (f, i) =>
              Math.hypot(
                ...[0, 1, 2].map(c => f.p[k][c] - 2 * S.frames[i + 1].p[k][c] + S.frames[i].p[k][c]),
              ) / dt,
          ),
      );
  assert.ok(
    kick(B.body) < 0.4 && kick(B.chains.tail.joints.at(-1)) < 0.95,
    `${kick(B.body)} ${kick(B.chains.tail.joints.at(-1))}`,
  );
  assert.doesNotMatch(checkBody(B, S).text, /JERK/);
  const hurt = {
    ...S,
    frames: S.frames.map((f, i) =>
      i < 60 ? f : { ...f, p: f.p.map(p => [p[0], p[1], p[2] + 0.02 * (i - 60)]) },
    ),
  };
  assert.match(checkBody(B, hurt).text, /TIP JERK/);
});

test('a table with the chain names of 0.51 still runs: the body is read for it as it was then, and check says so', () => {
  // Seit 0.52 ist die Spitze einer Kette ihr sichtbares Ende. Dieser Vielbeiner wird dadurch richtig gelesen, mit anderen Namen
  const names = o => Object.keys(loadBody(C.crawler(), o).chains).join(' ');
  assert.equal(names(), 'head leg1.r leg1.l leg2.r leg2.l leg3.r leg3.l leg4.r leg4.l tail spine');
  assert.equal(names({ legacy: true }), 'tail head leg.r leg.l tail.f1 tail.f2 tail.f3');
  const open = rows => {
    const q = openBody(`creature from x.glb\nclip A auto\nposes\n0 rest\n${rows}\n2 rest\n`, () =>
      C.crawler(),
    );
    return { ...q, text: checkBody(q.B, q.clips[0]).text };
  };
  const old = open('1 tail.f1=20,0 leg.l=10,10');
  assert.match(old.text, /OLD NAMES this table uses chain names from animscribe 0\.51 or earlier/);
  // Gelesen wie früher, gegriffen wie heute: Die Spitze ist das sichtbare Ende
  const c = old.B.chains['leg.l'];
  assert.ok(Math.abs(c.tip[1] - 0.06) < 1e-6 && Math.abs(c.tip[0] - 0.35) < 1e-6, `${c.tip}`);
  assert.doesNotMatch(open('1 leg3.lr=10,10').text, /OLD NAMES/);
  // Ein Name, den es nie gab, bleibt ein Fehler mit den Namen von heute
  assert.throws(() => open('1 wing.l=20,0'), /no chain "wing\.l", there are: head leg1\.r leg1\.l/);
  assert.doesNotThrow(() => open('1 leg.lr=10,10'));
  // Alte und neue Namen gemischt: Der Fehler sagt, welcher von früher ist
  assert.throws(
    () => open('1 tail.f1=20,0 leg3.lr=10,10'),
    /no chain "tail\.f1", there are: head leg1\.r .*"tail\.f1" is a name from animscribe 0\.51 or earlier: a table uses either/,
  );
  assert.throws(
    () => open('1 wing.l=20,0'),
    e => !/from animscribe 0\.51/.test(e.message),
  );
});

test('expect: a value that misses by a millimetre is shown with enough digits to see it', () => {
  // `it is 0.47..0.48` zu `0.47..0.49` sah erfüllt aus, gemessen waren 0,4697
  const q = text => {
    const { B, clips } = openBody(`creature from x.glb\nclip A auto\nposes\n${text}\n`, () => C.looper());
    return checkBody(B, clips[0]).text;
  };
  assert.match(
    q('0 rest\n0.5 at=0,1\n1 rest at=0,1.97\nexpect head.z 0.49..0.51 end'),
    /MISS head\.z 0\.49\.\.0\.51 end: it is 0\.4897\.\.0\.4897/,
  );
  assert.match(q('0 rest\n0.5 at=0,1\n1 rest at=0,1.97\nexpect head.z 0.48..0.51 end'), /EXPECT 1 of 1 met/);
  assert.match(q('0 rest\n0.5 at=0,1\n1 rest at=0,1.97\nexpect head.z >0.6 end'), /it is 0\.49\.\.0\.49/);
});

test('shake: the head rolls quickly to and fro, only in its time window', () => {
  const { B, clips } = openBody(
    'creature from x.glb\nclip A auto\nlife 0\nshake head 40 0.5-1.5\nposes\n0 rest\n2 rest\n',
    () => C.looper(),
  );
  const S = clips[0],
    j = B.chains.head.joints.at(-1),
    move = (a, b) => {
      let m = 0;
      S.times.forEach((t, i) => {
        if (i && t > a && t < b)
          m = Math.max(m, ...S.frames[i].W[j].map((v, k) => Math.abs(v - S.frames[i - 1].W[j][k])));
      });
      return m;
    };
  assert.ok(move(0.6, 1.4) > 0.03, `${move(0.6, 1.4)}`);
  assert.ok(move(0, 0.4) < 1e-3 && move(1.7, 2) < 1e-3, `${move(0, 0.4)} ${move(1.7, 2)}`);
});
