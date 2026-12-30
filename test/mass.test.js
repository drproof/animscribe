// Der Rumpf hat Masse: Sein Tempo ändert sich nicht in einem Bild, weder im Gang noch beim Schlag noch im Sprung
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from './creatures.js';
import { checkBody, fixBody, openBody } from '../src/any/tools.js';
import { dist, qrot, sub } from '../src/math.js';

const beast = (text, glb) => {
    const { B, clips } = openBody(`creature from x.glb\n${text}\n`, () => glb),
      [S] = clips;
    return { B, S, text: checkBody(B, S).text };
  },
  // Größte Tempoänderung des Rumpfs von einem Bild zum nächsten bei 60 Bildern je Sekunde, in Körperlängen je Sekunde.
  // An diesem Maß hängt, welche von zwei Fassungen ein Mensch lieber sieht
  edge = ({ B, S }, from = 0, to = Infinity) => {
    const P = S.frames.map(f => f.p[B.body]),
      fps = 1 / (S.times[1] - S.times[0]);
    let most = 0;
    for (let i = 1; i + 1 < P.length; i++)
      if (S.times[i] >= from && S.times[i] <= to)
        most = Math.max(
          most,
          (dist(
            P[i + 1].map((x, c) => x + P[i - 1][c] - P[i][c]),
            P[i],
          ) *
            fps) /
            B.size,
        );
    return most;
  },
  speed = ({ B, S }) =>
    Math.max(...S.frames.slice(1).map((f, i) => dist(f.p[B.body], S.frames[i].p[B.body]))) /
    (S.times[1] - S.times[0]),
  strike =
    'kind leg1.lr arm\nnature body organic angry\nclip A auto\nposes\n0 rest\n1.5 at=0,60 face=30\n2 body=0,10,-10,0,-20 leg1.lr=0,60\n' +
    '2.4 body=0,14,-12,0,-28 leg1.lr=10,80\n2.65 hold\n2.9 body=0,2,20,0,8 leg1.lr=30,-10 hit\n3.2 hold\n4.2 rest',
  hops =
    'nature body organic playful\nclip A auto\nposes\n0 rest\n.4 crouch\n.7 body=0,45,10 at=0,40\n1 at=0,80 crouch\n' +
    '1.3 body=0,45,10 at=0,120\n1.6 at=0,160 crouch\n2.4 rest\ngo hop';

test('quick steps: the trunk does not shake to the side with every one of them', () => {
  // Acht Beine, fünf Schritte je Bein in anderthalb Sekunden. Vorher schwankte der Rumpf in jedem Schritt 3 cm hin und zurück
  const q = beast(strike, C.spider());
  assert.ok(edge(q, 0.2, 1.4) < 0.1, `${edge(q, 0.2, 1.4)}`);
  assert.doesNotMatch(q.text, /TIP JERK body/, q.text);
});

test('a strike: the limb hits, the trunk comes to rest over several frames, and still lunges', () => {
  const q = beast(strike, C.spider());
  assert.ok(edge(q, 2.4, 3.4) < 0.3, `${edge(q, 2.4, 3.4)}`);
  assert.ok(speed(q) > 1.5, `${speed(q)}`);
  assert.match(q.text, /^OK/, q.text);
});

test('hops: no kink at take-off and landing, and it still leaves the ground', () => {
  const q = beast(hops, C.hopper()),
    y = q.S.frames.map(f => f.p[q.B.body][1]);
  assert.ok(edge(q) < 0.3, `${edge(q)}`);
  assert.ok(Math.max(...y) > 1, `${Math.max(...y)}`);
});

test('a row the trunk cannot reach in time: check says how far it is short and how much time is missing', () => {
  const q = beast(hops, C.hopper());
  assert.match(
    q.text,
    /HEAVY the trunk is \d+cm short of row 1 .*`\+0\.\d+s` for row 1 and all later ones/,
    q.text,
  );
  // Mit der Zeit, die es nennt, kommt er hin
  const more = +q.text.match(/`\+(0\.\d+)s`/)[1],
    slow = hops.replace(/^([\d.]+) /gm, (m, t) => (+t >= 1 ? `${(+t + more).toFixed(2)} ` : m));
  assert.ok(beast(slow, C.hopper()).S.late.length < q.S.late.length);
  // Wer ruhig schreibt, bekommt den Hinweis nicht
  assert.doesNotMatch(beast('clip A auto\nposes\n0 rest\n1 crouch\n2 rest', C.hopper()).text, /HEAVY/);
});

test('a machine keeps its dead stops', () => {
  const rows = 'clip A auto\nposes\n0 rest\n.5 body=0,0,30\n.62 body=0,0,-20\n.74 body=0,0,30\n1.4 rest',
    hard = beast('nature body mech\n' + rows, C.walker()),
    soft = beast('nature body organic\n' + rows, C.walker());
  assert.equal(hard.S.late.length, 0);
  assert.ok(edge(hard) > 2 * edge(soft), `${edge(hard)} ${edge(soft)}`);
});

test('a walk in place stays a loop', () => {
  const q = beast(
      'nature body organic playful\nclip Walk loop\nposes\n0 rest\n1.2 rest\ngo walk speed 90',
      C.griffin(),
    ),
    [a, b] = [q.S.frames[0], q.S.frames.at(-1)];
  assert.ok(dist(a.p[q.B.body], b.p[q.B.body]) < 1e-6);
  assert.ok(edge(q) < 0.1, `${edge(q)}`);
});

// Schritte, die sich lohnen
const stepsOf = q =>
  [...q.S.steps].map(([c, L]) => ({ c, far: L.map((s, k) => dist(s.to, k ? L[k - 1].to : c.foot)) }));

test('no tiny steps when a walk starts, ends or turns: the foot waits until a step is worth it', () => {
  // Vorher: 5 cm zu Beginn und am Ende, und innen in der Kurve fünf Schritte von 2 bis 7 cm
  const walk = beast('clip A auto\nposes\n0 rest\n1.2 at=0,80\n2 rest', C.spider());
  for (const { c, far } of stepsOf(walk)) {
    assert.ok(Math.min(...far) > 0.09, `${c.name} ${far.map(d => d.toFixed(2))}`);
    // Jedes Bein kommt trotzdem dort an, wo es hingehört
    assert.ok(dist(walk.S.steps.get(c).at(-1).to, [c.foot[0], c.foot[1], c.foot[2] + 0.8]) < 1e-6);
  }
  assert.match(walk.text, /^OK/, walk.text);
  const turn = beast(
    'nature body organic angry\nclip A auto\nposes\n0 rest\n1.5 at=0,60 face=30\n2.5 rest',
    C.spider(),
  );
  for (const { c, far } of stepsOf(turn))
    assert.ok(far.length < 5 && Math.min(...far) > 0.08, `${c.name} ${far}`);
  assert.match(turn.text, /^OK/, turn.text);
});

test('a move of a few centimetres takes no steps: the trunk shifts over the feet', () => {
  const q = beast('clip A auto\nposes\n0 rest\n1 at=0,3\n2 at=0,3 hold', C.spider());
  assert.ok([...q.S.steps.values()].every(L => !L.length));
  assert.ok(Math.abs(q.S.frames.at(-1).p[q.B.body][2] - q.S.frames[0].p[q.B.body][2] - 0.03) < 0.004);
  assert.match(q.text, /^OK/, q.text);
});

test('far short of a row is a finding, and fix gives the row its time', () => {
  const far = beast(
    'clip A auto\nposes\n0 rest\n.5 body=0,0,25\n.62 body=0,0,-20\n.74 body=0,0,25\n1.4 rest',
    C.griffin(),
  );
  assert.match(far.text, /^\d+ ISSUES?/, far.text);
  assert.match(far.text.split('\n')[1], /HEAVY the trunk is \d+cm short of row/);
  const fixed = fixBody(
    'creature from x.glb\nclip A auto\nposes\n0 rest\n.5 body=0,0,25\n.62 body=0,0,-20\n.74 body=0,0,25\n1.4 rest\n',
    () => C.griffin(),
  );
  assert.match(fixed.text, /1 issue before, 0 left/, fixed.text);
  assert.match(fixed.src, /\n0\.82 body=0,0,-20\n0\.94 body=0,0,25\n1\.6 rest\n/, fixed.src);
});

test('a trunk that is lifted a little and held there stretches: the feet stay down, a real jump still leaves the ground', () => {
  // Der Greif steht mit fast geraden Beinen. 5 cm höher und halten: Vorher lösten sich alle Füße und er schwebte eine Sekunde (FLOATS)
  const tall = beast('clip A auto\nposes\n0 rest\n.5 body=0,-4\n.7 body=0,5\n1.2 hold\n2 rest', C.griffin());
  assert.match(tall.text, /^OK/, tall.text);
  assert.match(tall.text, /all feet on the ground the whole time/);
  assert.match(tall.text, /TALL the trunk stays \d(\.\d)?cm lower than the rows ask at/);
  const jump = beast('clip A auto\nposes\n0 rest\n.4 crouch\n.6 body=0,27\n.8 crouch\n1.4 rest', C.griffin());
  assert.match(jump.text, /on the ground: leg1\.r 0-0\.\d+ 0\.\d+-1\.4/, jump.text);
  assert.doesNotMatch(jump.text, /TALL|FLOATS/);
});

// Tiefster Punkt der Rumpfhaut über dem Boden, über alle Bilder
const belly = ({ B, S }) => {
  let low = Infinity;
  for (const f of S.frames)
    for (const j of [B.body, ...B.chains.spine.joints])
      for (const [m, i] of B.J[j].skin)
        low = Math.min(low, f.p[j][1] + qrot(f.W[j], sub(B.meshes[m].pos[i], B.J[j].rest))[1] - B.floor);
  return low;
};

test('a belly on the ground stays there: the trunk does not sink into the floor so that far feet can stand', () => {
  // Der Kriecher liegt 1,4 cm über dem Boden, ein hinteres Bein macht einen zu langen Schritt. Vorher ging der Rumpf den Beinen
  // zuliebe 2,4 cm hinunter und steckte 1,5 cm im Boden
  const far = beast(
    'clip A auto\nposes\n0 rest\n1.5 at=0,8 body=0,0.5\n3 at=0,16 body=0,0.5\n4.5 rest at=0,24\nstep leg5.l 1.0-2.9:0,28 up 3',
    C.creeper(),
  );
  assert.ok(belly(far) > -0.001, `${belly(far)}`);
  assert.doesNotMatch(far.text, /FLOOR/, far.text);
  // Bis an den Boden kommt er den Beinen weiter entgegen
  assert.ok(Math.max(...far.S.frames.map(f => f.low)) > 0.01);
  // Nase hoch und angehoben: Die vorderen Beine reichen nicht hinunter. Der Rat hieß `body` senken, der zu FLOOR das Gegenteil
  const up = beast('clip A auto\nposes\n0 rest\n1 body=0,6,0,0,-12\n2 hold\n3 rest', C.creeper());
  assert.match(
    up.text,
    /REACH leg1\.lr stays .* -> the trunk lies on the ground there and cannot come down to that foot/,
  );
  assert.doesNotMatch(up.text, /lower the body/);
  // Wer hoch steht, senkt sich wie bisher
  const tall = beast('clip A auto\nposes\n0 rest\n.5 body=0,-4\n.7 body=0,5\n1.2 hold\n2 rest', C.griffin());
  assert.ok(tall.S.frames.every(f => !f.kept));
});

test('a low body that sways from one side to the other does not jump: it gives way to its feet a little, and softly', () => {
  // Erst zogen die Füße der einen Seite, gleich darauf die der anderen weit über das Stück hinaus, das der Rumpf nachgibt.
  // Begrenzt wurde erst nach dem Glätten: Er sprang in einem Bild 4,9 cm zur Seite (Kante 3,2 und 2,2)
  const rows =
    'nature body organic\nclip A auto\nposes\n0 rest\n1 body=12,-4,10,20\n2 body=-12,-4,-10,-20\n3 rest';
  for (const glb of [C.creeper(), C.centipede()]) {
    const q = beast(rows, glb);
    assert.ok(edge(q) < 0.4, `${edge(q)}`);
    // Nachgegeben wird weiter, bis zur Grenze
    const most = Math.max(...q.S.frames.map(f => f.moved ?? 0));
    assert.ok(most > 0.3 * q.B.tall && most < 0.45 * q.B.tall, `${most}`);
  }
});

test('a low body does not push itself into the floor: leaning, walking, crouching and landing lift it as far as needed', () => {
  // Der Kriecher liegt 1,4 cm über dem Boden und ist 90 cm lang. Nase 5° hoch drückte sein Ende 2,2 cm hinein, Anlaufen 0,8 cm,
  // `crouch` 1,2 cm, die Landung 2 cm
  const rows = {
    lean: '0 rest\n1.5 at=0,8 body=0,0.5,0,0,-5,-6\n3 at=0,16 body=0,0.5,0,0,-4,-3\n4.5 rest at=0,24',
    walk: '0 rest\n1 at=0,40\n2 rest at=0,40',
    crouch: '0 rest\n.5 crouch\n1.2 hold\n2 rest',
    hop: '0 rest\n.4 crouch\n.6 body=0,10\n.8 crouch\n1.4 rest',
  };
  for (const [k, r] of Object.entries(rows)) {
    const q = beast(`clip A auto\nposes\n${r}`, C.creeper());
    assert.ok(belly(q) > -0.001, `${k} ${belly(q)}`);
    assert.match(q.text, /^OK/, `${k} ${q.text}`);
    assert.ok(edge(q) < 0.4, `${k} ${edge(q)}`);
  }
  // Geduckt liegt er auf, er schwebt nicht
  const low = beast(`clip A auto\nposes\n${rows.crouch}`, C.creeper());
  assert.ok(belly(low) < 0.002, `${belly(low)}`);
  // Was die Zeile selbst verlangt, bleibt: 4 cm tiefer bei 1,4 cm Platz steckt 2,6 cm im Boden, auch geneigt, und `check` nennt die
  // Zahl, mit der er aufliegt
  for (const lean of ['', ',0,0,-8']) {
    const deep = beast(`clip A auto\nposes\n0 rest\n1 body=0,-4${lean}\n2 hold\n3 rest`, C.creeper());
    assert.ok(Math.abs(belly(deep) + 0.026) < 0.002, `${belly(deep)}`);
    assert.match(deep.text, /FLOOR body sinks 2\.[5-7]cm .* -> `body=0,-1\.[3-5]` in row 1/);
  }
  // Wer hoch steht, merkt davon nichts
  const tall = beast('clip A auto\nposes\n0 rest\n1 at=0,60 body=0,-5,0,0,10\n2 rest at=0,60', C.griffin());
  assert.ok(tall.S.frames.every(f => !f.up && !f.kept));
});

test('a leg of one bone is stiff: it does not pull the trunk down at rest, and a foot too near slides out instead of sinking', () => {
  // Der Vielbeiner mit kurzen, dicken Beinen aus je einem Knochen. Für sie galt der Abstand, der gebeugten Beinen das Durchstrecken
  // erspart: Der Rumpf sank schon in Ruhe 0,6 cm, im Gehen steckten die Beine 3 cm im Boden und rutschten 20 cm
  const low = q => Math.max(...q.S.frames.map(f => f.low ?? 0)),
    rest = beast('clip A auto\nposes\n0 rest\n1 rest', C.crawler());
  assert.ok(low(rest) < 0.003, `${low(rest)}`);
  for (const rows of ['0 rest\n2 at=0,60\n3 rest at=0,60', '0 rest\n1 body=0,-8\n2 hold\n3 rest']) {
    const q = beast(`clip A auto\nposes\n${rows}`, C.crawler());
    assert.doesNotMatch(q.text, /FLOOR/, q.text);
  }
  // Mit den Namen von früher ist es derselbe Körper mit einem Beinpaar: vier Befunde vorher, alle FLOOR, schon in Ruhe
  const old = beast('clip A auto\nposes\n0 rest\n1 tail.f1=20,0 leg.l=10,10\n2 rest', C.crawler());
  assert.match(old.text, /^OK/, old.text);
  // Beine mit Knie behalten ihren Abstand
  const bent = beast('clip A auto\nposes\n0 rest\n2 at=0,60\n3 rest at=0,60', C.spider());
  assert.match(bent.text, /^OK/, bent.text);
});

// Die Raupe kriecht: Der Leib rückt vor, die vier Stummelbeine aus je einem Knochen machen lange, flache Schritte
const crawl =
  'clip A auto\nposes\n0 rest\n0.35 body=0,0,-1.8\n0.8 at=0,2.2 body=0,0.3,0\n2.3 at=0,14 body=0,0.3,0\n3 rest at=0,14\n' +
  'step leg5.r 0.40-2.10:0,14 up 3\nstep leg5.l 0.52-2.28:0,14 up 3\nstep leg4.r 0.46-2.2:0,14 up 3\nstep leg4.l 0.58-2.3:0,14 up 3\n' +
  'step leg3.r 0.9-1.5:0,14 up 3\nstep leg3.l 1.2-1.8:0,14 up 3\nstep leg2.r 1.0-1.6:0,14 up 3\nstep leg2.l 1.3-1.9:0,14 up 3\n' +
  'step leg1.r 1.1-1.7:0,14 up 3\nstep leg1.l 1.4-2.0:0,14 up 3';

test('a stiff foot does not jump in its own step: sliding out begins and ends softly, also when the foot rises past the hip', () => {
  // Stieg der Fuß im Schritt über die Höhe der Hüfte oder reichte das Bein gerade wieder, schaltete die Regel in einem Bild:
  // Die Füße sprangen 0,8 und 1,2 cm, erst nach außen, dann zurück
  const { B, S } = beast(crawl, C.looper());
  for (const c of B.legs.filter(c => c.joints.length === 1)) {
    const e = c.joints[0],
      T = S.frames.map(f => f.p[e].map((v, k) => v + qrot(f.W[e], sub(c.foot, B.J[e].rest))[k]));
    let most = 0;
    for (let i = 1; i + 1 < T.length; i++)
      most = Math.max(
        most,
        dist(
          T[i + 1].map((x, k) => x + T[i - 1][k] - T[i][k]),
          T[i],
        ),
      );
    assert.ok(most < 0.004 * B.size, `${c.name} ${most}`);
  }
});

test('only what hangs rigidly on the trunk bone is its underside: a bone behind a chain does not lift the whole body', () => {
  // Die zweite Zange der Raupe hängt hinter Kopf und Kiefer und gehört zu keiner Kette. Sie zählte als Rumpf: Neigte sich der Leib,
  // hob er sich ihretwegen 3,1 cm, das hintere Ende stand in der Luft, und `check` schrieb, der Rumpf liege auf
  const lean = beast('clip A auto\nposes\n0 rest\n0.5 body=0,0,0,0,6\n1 rest', C.looper());
  assert.ok(lean.S.frames.every(f => (f.up ?? 0) < 1e-4));
  assert.match(lean.text, /^OK/, lean.text);
  // Dafür legt sich der vordere Leib auf den Boden, und die Beine daran stehen weiter. Hinten heben die Stummel mit dem Leib ab
  assert.match(
    lean.text,
    /leg1\.r 0-1; leg1\.l 0-1; leg2\.r 0-1; leg2\.l 0-1; leg3\.r 0-1; leg3\.l 0-1/,
    lean.text,
  );
  // Nickt nur der Kiefer in den Boden, hebt das niemanden. Gemeldet wird es bei der Kette, an der die Zange hängt, nicht beim Rumpf
  const nod = beast('clip A auto\nposes\n0 rest\n0.5 jaw=0,-40\n1 rest', C.looper());
  assert.ok(nod.S.frames.every(f => (f.up ?? 0) < 1e-4));
  assert.match(nod.text, /FLOOR jaw sinks/);
  assert.doesNotMatch(nod.text, /FLOOR body/);
  // Der Rumpfknochen selbst hebt sich weiter, wenn er in den Boden käme
  const tail = beast('clip A auto\nposes\n0 rest\n0.5 body=0,0,0,0,-6\n1 rest', C.looper());
  assert.ok(Math.max(...tail.S.frames.map(f => f.up ?? 0)) > 0.01);
  assert.ok(belly(tail) > -0.001, `${belly(tail)}`);
});

test('a leg whose hip was moved when the body laid itself on the floor reaches for its foot again', () => {
  // Neigt sich ein Kriecher, legt sich sein Leib auf den Boden, statt darin zu verschwinden. Die Beine daran blieben so gebeugt, wie
  // sie für den Leib im Boden gestanden hatten: Die Füße hingen bis 3 und 5 cm in der Luft
  for (const [glb, lean] of [
    [C.creeper(), 6],
    [C.centipede(), -6],
  ]) {
    const q = beast(`clip A auto\nposes\n0 rest\n0.5 body=0,0,0,0,${lean}\n1 rest`, glb);
    assert.match(q.text, /^OK/, q.text);
    assert.match(q.text, /all feet on the ground the whole time/, q.text);
  }
});

test('a row of hops: every landing keeps its feet where they came down', () => {
  // Alle Hüpfer einer Reihe teilten sich einen Absprung und eine Landung: Dazwischen fuhren die Füße am Boden weiter, beim Hüpfer
  // ein Drittel bis die Hälfte seiner Größe weit, und `check` meldete SLIDE
  for (const rows of [
    '0 rest\n.4 crouch\n.7 body=0,45,10 at=0,40\n1 at=0,80 crouch\n1.3 body=0,45,10 at=0,120\n1.6 at=0,160 crouch\n2.4 rest',
    '0 rest\n.3 crouch\n.55 body=0,35 at=0,30\n.8 at=0,60 crouch\n1.05 body=0,35 at=0,90\n1.3 at=0,120 crouch\n1.55 body=0,35 at=0,150\n' +
      '1.8 at=0,180 crouch\n2.6 rest',
  ])
    for (const glb of [C.hopper(), C.griffin()]) {
      const { B, S, text } = beast(`nature body organic\nclip A auto\nposes\n${rows}`, glb);
      for (const c of B.legs) {
        const e = c.joints.at(-1),
          T = S.frames.map(f => f.p[e].map((v, k) => v + qrot(f.W[e], sub(c.foot, B.J[e].rest))[k])),
          low = p => p[1] < c.foot[1] + 0.01 * B.size;
        let way = 0;
        for (let i = 1; i < T.length; i++)
          if (low(T[i]) && low(T[i - 1])) way += Math.hypot(T[i][0] - T[i - 1][0], T[i][2] - T[i - 1][2]);
        assert.ok(way < 0.04 * B.size, `${c.name} ${way / B.size}`);
      }
      assert.doesNotMatch(text, /SLIDE/, text);
    }
});

test('an end with a pose of its own lifts off without a jump', () => {
  // Die Bahn nach oben begann erst bei einem Hundertstel des Wegs und dann mit voller Höhe: Die Tentakel einer Qualle sprangen
  // im achten Bild 1,2 cm, ein Fünftel ihrer Hubhöhe
  const { B, S } = beast(
    'nature body fluid calm\nclip A auto\nposes\n0 rest\n1.2 tentacles=0,30 body=0,-4\n2.0 tentacles=0,-25 body=0,25\n' +
      '3.4 tentacles=0,30 body=0,40',
    C.octopus(),
  );
  let most = 0;
  for (let j = 0; j < B.J.length; j++)
    for (let i = 1; i + 1 < S.frames.length && S.times[i] <= 0.5; i++) {
      const [a, b, c] = [S.frames[i - 1].p[j], S.frames[i].p[j], S.frames[i + 1].p[j]];
      most = Math.max(
        most,
        dist(
          c.map((x, k) => x + a[k] - b[k]),
          b,
        ),
      );
    }
  assert.ok(most < 0.002 * B.size, `${most / B.size}`);
});
