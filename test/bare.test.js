import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pathTable } from '../src/table.js';
import { load, solveAll, writeGLB, check } from '../src/index.js';
import { loadBare, checkBare, takeClips, listClips, listBones } from '../src/bare.js';
import { readGLB } from '../src/gltf.js';
import { bendLines, hoverLines, clapLine, stepLine } from '../src/bends.js';
import { freeArms } from '../src/elbows.js';
import { inBody } from '../src/expect.js';
import { qmul, qaxis, dist } from '../src/math.js';

const glb = src => {
    const M = load(src);
    return Buffer.from(writeGLB(M, solveAll(M)));
  },
  one = (file, opts) => checkBare(file, opts).results[0];

test('a finished GLB is checked without a .rig file, with the box in it', () => {
  const file = glb(
      'figure h 1.75\npart Kiste box .35,.25,.25 at 0,.125,.42 free mat wood\nclip Szene 5\nidle\ngrab hands Kiste 1.3-3.6 to 0,.125,.45\n',
    ),
    { text } = one(file, {
      asks: ['hand.lr touches Kiste 1.5-3.4', 'Kiste.y >.6 2.6', 'Kiste touches Regal'],
      parts: ['Regal box .4,2,.4 at 0,1,3'],
    });
  // Tiefe Hocke mit einer Kiste am Boden ist kein Becken im Boden
  assert.doesNotMatch(text, /FLOOR|FLOATS|LOOSE|STRETCH|LEFT|CHANGED/, text);
  assert.match(text, /OK hand\.lr touches Kiste/);
  assert.match(text, /OK Kiste\.y >\.6 2\.6/);
  assert.match(text, /NO Kiste touches Regal/);
  assert.doesNotMatch(text, /`/, 'no command of the rig language in the answer');
});

test('a thrown thing flies freely, one that floats away is LOOSE', () => {
  const at = f =>
      Array.from({ length: 21 }, (_, i) => `${(0.5 + i / 30).toFixed(4)}:${f(i / 30).toFixed(4)}`).join(' '),
    scene = (y, z) =>
      one(
        glb(
          `figure h 1.75\npart Ball ball .1 at 0,1.2,.6 free\nclip Szene 1.17 fps 60\nidle\nBall.y ${at(y)} lin\nBall.z ${at(z)} lin\n`,
        ),
      ).text;
  assert.match(
    scene(
      t => 2 * t - 4.905 * t * t,
      t => 3 * t,
    ),
    /Ball flies freely/,
  );
  assert.match(
    scene(
      t => 0.2 * Math.sin(3 * t),
      t => 1.5 * t * t,
    ),
    /LOOSE Ball/,
  );
});

test('--like finds a correction that sets in too fast', () => {
  const calm = 'idle\ntorso.flex 0:0 1:20 2:20 3:0\nhips.y 0:0 1:-.1 2:-.1 3:0\n',
    figure = 'figure h 1.75\n',
    like = { file: glb(figure + 'clip Vorlage 3\n' + calm), clips: ['Vorlage'] },
    good = one(glb(figure + 'clip Szene 3\n' + calm), { like }).text,
    bad = one(glb(figure + 'clip Szene 3\n' + calm + '+hips.y 1.45:0 1.52:-.05 2.4:0\n'), { like }).text;
  assert.doesNotMatch(good, /JERK/, good);
  assert.match(
    bad,
    /JERK hips: acceleration changes by [\d.]+m\/s² within \.07s at 1\.[45]\d*, in Vorlage at most/,
  );
});

test('bones that are moved instead of turned, and a figure that changed', () => {
  const file = glb('figure h 1.75\nclip Szene 1\nidle\n'),
    edit = f => {
      const n = file.readUInt32LE(12),
        g = JSON.parse(file.subarray(20, 20 + n)),
        rest = file.subarray(20 + n);
      f(g);
      let j = Buffer.from(JSON.stringify(g));
      j = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 32)]);
      const head = Buffer.alloc(20);
      file.copy(head, 0, 0, 20);
      head.writeUInt32LE(20 + j.length + rest.length, 8);
      head.writeUInt32LE(j.length, 12);
      return Buffer.concat([head, j, rest]);
    },
    names = readGLB(new Uint8Array(file)).g.nodes.map(n => n.name),
    arm = listBones(file)
      .find(l => l.startsWith('elbow.l ='))
      .split(' ')[2];
  assert.ok(names.includes(arm), arm);
  // Der Unterarm bekommt die Verschiebung der Hüfte
  const pulled = edit(g => {
    const { channels } = g.animations[0],
      hips = channels.find(c => c.target.path === 'translation');
    channels.push({ ...hips, target: { node: names.indexOf(arm), path: 'translation' } });
  });
  assert.match(one(pulled).text, new RegExp(`STRETCH ${arm} by`));
  const other = edit(g => (g.nodes[names.indexOf(arm)].name = 'Anders'));
  assert.match(one(file, { base: file }).same, /^same figure/);
  assert.match(one(file, { base: other }).same, /^CHANGED .*Anders/);
});

test('take puts a clip on the figure, every track with every frame', () => {
  const motions = glb('figure h 1.75\nclip Wink 1\nidle\narm.r.abd 0:9 .5:120 1:9\nclip Steh 1\nidle\n'),
    figure = glb('figure h 1.2\nclip Eigen 1\nidle\n');
  assert.deepEqual(listClips(motions), ['Wink 1s', 'Steh 1s']);
  assert.deepEqual(listClips(motions, ['win']), ['Wink 1s']);
  const { g } = readGLB(new Uint8Array(takeClips(figure, motions, ['Wink']).glb));
  assert.deepEqual(
    g.animations.map(a => a.name),
    ['Wink'],
  );
  const n = new Set(g.animations[0].samplers.map(s => g.accessors[s.input].count));
  assert.equal(n.size, 1, [...n].join());
  assert.ok([...n][0] >= 48);
  // Gleich danach prüfen: Clip und Vorlage heißen gleich, und noch einmal übertragen geht auch
  const start = takeClips(figure, motions, ['Wink']).glb,
    { text } = one(start, { like: { file: motions, clips: ['Wink'] } });
  assert.doesNotMatch(text, /JERK/, text);
  assert.ok(takeClips(start, motions, ['Wink']).glb.length > 0);
  assert.throws(() => takeClips(start, motions, ['Wink'], { keep: true }), /already has a clip "Wink"/);
  assert.throws(
    () => takeClips(figure, motions, ['Fehlt']),
    /clip "Fehlt" not in the file, it has: Wink Steh/,
  );
});

test('a jump on a smaller figure plays faster, so that it still falls like in the recording', () => {
  const lib = glb('figure h 1.75\nclip Sprung 2\njump\nclip Stand 2\nidle\n'),
    { M } = takeClips(glb('figure h 1.6\nclip x 1\nidle\n'), lib, ['Sprung', 'Stand']),
    [jump, stand] = M.clips;
  assert.equal(jump.motion.tempo, 1.05);
  assert.ok(Math.abs(jump.dur - 2 / 1.05) < 0.02, `${jump.dur}`);
  assert.equal(stand.motion.tempo, undefined, 'so wenig Unterschied zählt nur im Flug');
});

test('path shows a clip as a short table', () => {
  const M = load(
      'figure h 1.75\npart Ball ball .1 at 0,.1,1 free\nclip Sprung 2\njump\nBall.y 0:0 1:.5 lin\n',
    ),
    S = solveAll(M)[0],
    lines = pathTable(M, S, { step: 0.5 }).split('\n');
  assert.match(lines[1], /^t +hips +foot\.l +foot\.r +hand\.l +hand\.r +head +Ball +hips m\/s$/);
  assert.equal(lines.length, 2 + 5 + 1);
  assert.match(lines[4], /^1 .* 0,60,100 /, lines[4]);
  assert.match(lines[2], /\d\*/, 'am Anfang stehen die Füße');
  assert.match(lines.at(-1), /^on the floor: foot\.l 0-[\d.]+, [\d.]+-2; foot\.r 0-/);
  const bend = pathTable(M, S, { names: ['knee.l.bend'], step: 1 }).split('\n');
  assert.match(bend[2], /^0 +\d+ /);
  assert.throws(() => pathTable(M, S, { names: ['Bal'] }), /no "Bal" here/);
});

test('against a thing the visible skin decides how deep the body is in it', () => {
  const walk = part =>
      one(glb('figure h 1.75\nclip Szene 1\nidle\nhips.z 0:0 .5:.3 1:0\n'), { parts: [part] }).text,
    sack = z => /HIT hips\/Sack .*deepest ([\d.]+)cm/.exec(walk(`Sack box .5,.3,.4 at 0,1,${z}`)),
    deep = +sack(0.5)[1];
  assert.ok(deep > 6, `${deep}`);
  // Rückt der Sack weg, bleibt genau so viel weniger übrig, und unter 3 cm zählt es nicht mehr
  assert.ok(Math.abs(deep - 2 - +sack(0.52)[1]) < 0.3);
  assert.equal(sack(0.5 + (deep - 2) / 100), null);
  // Zwischen den Punkten der Haut geht eine Stange leicht verloren
  assert.match(walk('Stange cyl .02,.3 at 0,1,.3'), /HIT hips\/Stange/);
});

test('BEND names wrists, ankles and backs that bend further than a person can', () => {
  const M = load('figure h 1.75\nclip Szene 1\nidle\n'),
    S = solveAll(M)[0];
  assert.deepEqual(bendLines(M, S), []);
  const turn = (name, deg, from, to) => {
    const { i } = M.by[name];
    S.frames.forEach((f, k) => {
      if (k >= from && k <= to) f.W = f.W.map((q, j) => (j === i ? qmul(qaxis([1, 0, 0], deg), q) : q));
    });
  };
  turn('hand.l', 130, 5, 8);
  turn('hand.r', 70, 5, 8);
  const [line, ...more] = bendLines(M, S);
  assert.match(line, /^BEND hand\.l 1[12345]\d° at .*people reach about 90/);
  assert.doesNotMatch(line, /hand\.r/);
  assert.deepEqual(more, []);
});

test('a back that bends and turns further than a person can is found on the table, not only on the finished file', () => {
  // Jedes Gelenk bleibt in seinen Grenzen, zusammen sind es 107°. Vorher meldete das erst `export --verify`
  const M = load(
      'figure h 1.75\nclip Beuge 3\ntorso.flex 0:0 1:88 2:88 3:0\nspine.turn 0:0 1:19 2:19 3:0\n' +
        'spine1.turn 0:0 1:19 2:19 3:0\nspine2.turn 0:0 1:24 2:24 3:0\n',
    ),
    [S] = solveAll(M),
    { text } = check(M, S);
  assert.doesNotMatch(text, /LIMIT/, text);
  assert.match(text, /BEND back 1\d\d° at [\d.]+ .*people reach about 80/, text);
  // Ein Tier hat andere Gelenke
  const B = load('beast dog\nclip Steh 1\nidle\n'),
    [T] = solveAll(B);
  assert.doesNotMatch(check(B, T).text, /BEND/);
});

test('HOVERS finds a hand that rests just above a thing', () => {
  const lines = y => {
    const M = load(
        `figure h 1.75\npart Tisch box .6,.04,.4 at 0,1,.5\nclip Szene 3\nidle\nik hand.l 0:.2,${y},.45 3:.2,${y},.45\n`,
      ),
      S = solveAll(M)[0];
    return hoverLines(M, S);
  };
  const all = [1.04, 1.06, 1.08, 1.1, 1.12, 1.2].map(y => lines(y).join());
  assert.match(all.join('\n'), /HOVERS hand\.l rests [1-5]\.\dcm above Tisch t=0-3/);
  assert.equal(all[0], '', 'liegt auf');
  assert.equal(all.at(-1), '', 'zu hoch zum Aufliegen');
});

test('take smooths tiny jolts, --calm 0 leaves them in', () => {
  const lib = glb('figure h 1.75\nclip Wink 1 fps 30\nidle\narm.r.abd 0:0 .5:60 .53:64 .57:60 1:0 lin\n'),
    figure = glb('figure h 1.75\nclip x 1\nidle\n'),
    of = calm => +/unrest (\d+)/.exec(one(takeClips(figure, lib, ['Wink'], { calm }).glb).text)[1];
  assert.ok(of(0.02) < 0.85 * of(0), `${of(0.02)} ${of(0)}`);
  assert.throws(() => takeClips(figure, lib, ['Wink'], { calm: 3 }), /--calm/);
});

test('a broom counts as stick and brush, not as one big box', () => {
  // Stiel und Bürste in einem Netz, wie es ein Agent schreibt
  const file = readGLB(
      new Uint8Array(glb('figure h 1.75\npart Besen box .3,.1,.06 at 0,.8,.4 free\nclip Szene 1\nidle\n')),
    ),
    { g } = file,
    box = (w, h, d, y) =>
      [-1, 1].flatMap(a =>
        [-1, 1].flatMap(b => [-1, 1].map(c => [(a * w) / 2, y + (b * h) / 2, (c * d) / 2])),
      ),
    P = [...box(0.3, 0.1, 0.06, -0.65), ...box(0.03, 1.3, 0.03, 0.05)],
    F = [
      0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7,
      3,
    ],
    pos = Buffer.from(new Float32Array(P.flat()).buffer),
    idx = Buffer.from(new Uint16Array([...F, ...F.map(i => i + 8)]).buffer),
    old = Buffer.from(file.bin),
    from = Math.ceil(old.length / 4) * 4,
    bin = Buffer.concat([old, Buffer.alloc(from - old.length), pos, idx]);
  g.bufferViews.push(
    { buffer: 0, byteOffset: from, byteLength: pos.length },
    { buffer: 0, byteOffset: from + pos.length, byteLength: idx.length },
  );
  const v = g.bufferViews.length;
  g.accessors.push(
    {
      bufferView: v - 2,
      componentType: 5126,
      count: 16,
      type: 'VEC3',
      min: [-0.15, -0.7, -0.03],
      max: [0.15, 0.7, 0.03],
    },
    { bufferView: v - 1, componentType: 5123, count: 72, type: 'SCALAR' },
  );
  const a = g.accessors.length;
  g.meshes[g.nodes.find(n => n.name === 'Besen').mesh].primitives = [
    { attributes: { POSITION: a - 2 }, indices: a - 1 },
  ];
  g.buffers[0].byteLength = bin.length;
  const j = Buffer.from(JSON.stringify(g)),
    json = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 32)]),
    body = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]),
    head = Buffer.alloc(20),
    mid = Buffer.alloc(8);
  head.write('glTF');
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(28 + json.length + body.length, 8);
  head.writeUInt32LE(json.length, 12);
  head.write('JSON', 16);
  mid.writeUInt32LE(body.length, 0);
  mid.write('BIN\0', 4);
  const M = loadBare(Buffer.concat([head, json, mid, body])),
    parts = M.nodes.filter(n => !n.fig && !n.finger && n.geo);
  assert.deepEqual(
    parts.map(n => [n.name, n.geo.kind, ...n.geo.dims.map(x => +x.toFixed(2))]),
    [
      ['Besen', 'box', 0.3, 0.1, 0.06],
      ['Besen_2', 'box', 0.03, 1.3, 0.03],
    ],
  );
  // Der Name steht weiter für die Mitte des Ganzen, und das Loch neben dem Stiel ist frei
  assert.ok(Math.abs(M.by.Besen.rest[1] - 0.8) < 0.01, `${M.by.Besen.rest}`);
});

test('TIP CLAP names slow and stiff applause, nothing else', () => {
  const line = every => {
    const at = (x, w) => `${w}.12,1.2,.4 `.replace('.12', x),
      keys = side =>
        [0, 1, 2, 3, 4, 5, 6, 7, 8]
          .map(k => `${(0.5 + (k * every) / 2).toFixed(3)}:${at(side * (k % 2 ? 0.04 : 0.16), '').trim()}`)
          .join(' '),
      M = load(
        `figure h 1.75\nclip Szene ${(1 + 4 * every).toFixed(2)} fps 60\nidle\nik hand.l ${keys(1)}\nik hand.r ${keys(-1)}\n`,
      );
    return clapLine(M, solveAll(M)[0]);
  };
  assert.match(line(0.5), /TIP CLAP 4 claps, one every 0\.5s: slow/);
  assert.doesNotMatch(line(0.25) ?? '', /slow/);
  const M = load('figure h 1.75\nclip Szene 3\nidle\n');
  assert.equal(clapLine(M, solveAll(M)[0]), null);
});

test('TIP STEP names a short step that is high and slow, not a low quick one', () => {
  const line = (high, time) => {
    const M = load(
      `figure h 1.75\nclip Szene 2\nidle\nik foot.l .5:.1,.08,0 ${0.5 + time / 2}:.1,${0.08 + high},.12 ${0.5 + time}:.1,.08,.24\n`,
    );
    return stepLine(M, solveAll(M)[0]);
  };
  assert.match(line(0.13, 0.7), /TIP STEP .*foot\.l/);
  assert.equal(line(0.05, 0.3), null);
});

test('a touch in a single frame of a 60 fps file is found, a lost name is explained once', () => {
  const src = load(
      'figure h 1.75\npart Knopf box .1,.1,.1 at .15,1.2,.5\nclip Szene 1 fps 60\nidle\nik hand.l 0:.2,1.1,.25 .5:.15,1.2,.42 .5166:.15,1.2,.42 1:.2,1.1,.25\n',
    ),
    file = Buffer.from(writeGLB(src, solveAll(src))),
    M = loadBare(file);
  assert.ok(M.fine, 'measures the frames of the file');
  assert.equal(M.fine(solveAll(M)[0]).times.length, 61);
  const { results } = checkBare(file, { asks: ['hand.l touches Hund .5', 'hand.r touches Hund .5'] });
  assert.equal(results[0].text.match(/there are figure/g).length, 1);
});

test('JUMP names a joint that flips in one frame while the hand stays', () => {
  const M = load('figure h 1.75\nclip Szene 2\nidle\nelbow.l.twist 0-1:0 1.03-2:80 lin\n'),
    file = Buffer.from(writeGLB(M, solveAll(M))),
    { results } = checkBare(file);
  assert.match(results[0].text, /JUMP elbow\.l flips \d+° between/);
});

test('take swings the elbow out of the belly and leaves the hands together', () => {
  const src = load(
      'figure h 1.75\nclip Beten 1\nidle\nik hand.l 0-1:.05,1.12,.17 pole .2,-1,-.6\nik hand.r 0-1:-.05,1.12,.17 pole -.2,-1,-.6\n',
    ),
    S = solveAll(src)[0],
    free = freeArms(src, S),
    deep = inBody(src, S, 'elbow.l'),
    gap = f => dist(f.p[src.by['hand.l'].i], f.p[src.by['hand.r'].i]);
  assert.ok(deep(S.frames[15]) > 0.012, `starts inside: ${deep(S.frames[15])}`);
  assert.ok(deep(free.frames[15]) < 0.7 * deep(S.frames[15]));
  assert.ok(Math.abs(gap(free.frames[15]) - gap(S.frames[15])) < 0.004);
});

test('a reworked clip is compared with the old one: small change, stiff parts, weaker blow', () => {
  const clips = (hit, arm, more = '') =>
      `clip strike_down 1\nidle\narm.r.flex 0:0 .3:${arm} ${hit}:20 1:0\nelbow.r.flex 0:10 .3:60 ${hit}:10 1:10\n${more}`,
    file = src => glb(`figure h 1.75\n${src}`),
    old = file(clips(0.4, 150)),
    lines = now => one(now, { base: old }).text;
  assert.doesNotMatch(lines(old), /against the old/);
  const soft = lines(file(clips(0.9, 150)));
  assert.match(soft, /against the old strike_down: turned most arm\.r/);
  assert.match(soft, /TIP WEAK hand\.r reaches/);
  assert.match(lines(file(clips(0.41, 146))), /TIP SMALL CHANGE/);
  const bold = lines(
    file(clips(0.4, 150, 'arm.l.flex 0:0 .3:-60 .6:60 1:0\nspine.flex 0:0 .3:-10 .5:25 1:0\n')),
  );
  assert.doesNotMatch(bold, /SMALL CHANGE|WEAK/);
});

test('a wrist bent alike in every clip of the file is named once', () => {
  const clip = (i, a) => `clip c${i} 1\nidle\narm.l.abd 0:0 .5:${20 + 10 * i} 1:0\nhand.r.flex 0-1:${a}\n`,
    file = a => glb(`figure h 1.75\n${[1, 2, 3, 4, 5].map(i => clip(i, a)).join('')}`),
    all = a =>
      checkBare(file(a))
        .results.map(r => r.text)
        .join('\n');
  assert.equal(
    all(35).match(/habit of the whole file: hand\.r starts bent 3\d° in 5 of 5 clips/g)?.length,
    1,
  );
  assert.doesNotMatch(all(0), /habit/);
});

test('a thing on a bone has a name, a tip, a speed and hits the own body', () => {
  const file = glb(
      'figure h 1.75\npart Schwert box .03,.03,.8 at -.75,1.42,.4 < hand.r\nclip Hieb 1\nidle\narm.r.flex 0:0 .3:120 .5:20 1:0\n',
    ),
    M = loadBare(file);
  assert.deepEqual(M.carried, ['Schwert']);
  assert.ok(listBones(file).some(l => /^Schwert = a thing on hand\.r .*Schwert\.tip/.test(l)));
  assert.match(pathTable(M, solveAll(M)[0]), /Schwert\.tip/);
  const { text } = one(file, { asks: ['Schwert.tip speed >2 .4'] });
  assert.match(text, /OK Schwert\.tip speed/);
  assert.match(
    text,
    /Schwert hangs on hand\.r: its far end Schwert\.tip is fastest at 0\.\d+ with [\d.]+m\/s/,
  );
  assert.doesNotMatch(text, /LOOSE|FLOATS|leaves the hand/);
  const taken = takeClips(file, file, ['Hieb']).glb;
  assert.deepEqual(loadBare(Buffer.from(taken)).carried, ['Schwert']);
});
