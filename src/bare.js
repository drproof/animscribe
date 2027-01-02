// Eine fertige GLB prüfen, ohne .rig-Datei: Figur, Clips und die Teile daneben kommen aus der Datei selbst.
import { load, solveAll } from './index.js';
import { calmFrames } from './calm.js';
import { freeArms } from './elbows.js';
import { check } from './check.js';
import { solveClip } from './solve.js';
import { readExpect } from './parse.js';
import { jerks, unrest, sameFigure } from './compare.js';
import { loadSkeleton, appendAnims, readGLB, readAcc } from './gltf.js';
import { motionNames, motionLength, motionRate, hungTracks } from './motion.js';
import { poseValues } from './poses.js';
import { dist } from './math.js';

const plain = n => n.replace(/[^\w-]+/g, '_').replace(/^(?=[^A-Za-z_])/, '_') || 'thing';

// Dieselbe Datei ohne ihre Clips. Sonst ginge ein eigener Clip vor, der so heißt wie der aus der Sammlung.
function withoutClips(file) {
  const b = Buffer.from(file),
    n = b.readUInt32LE(12),
    g = JSON.parse(b.subarray(20, 20 + n).toString('utf8')),
    rest = b.subarray(20 + n);
  delete g.animations;
  const j = Buffer.from(JSON.stringify(g)),
    json = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 32)]),
    head = Buffer.from(b.subarray(0, 20));
  head.writeUInt32LE(20 + json.length + rest.length, 8);
  head.writeUInt32LE(json.length, 12);
  return new Uint8Array(Buffer.concat([head, json, rest]));
}

// file: Bytes der GLB. parts: weitere feste Teile, je eine Zeile wie nach `part`. clips: nur diese Clips.
export function loadBare(file, { parts = [], clips = [] } = {}) {
  const buf = new Uint8Array(file),
    ext = loadSkeleton(buf),
    all = motionNames(ext),
    lost = clips.find(c => !all.includes(c));
  if (!all.length) throw new Error('the file has no animation');
  if (lost) throw new Error(`clip "${lost}" not in the file, it has: ${all.join(' ')}`);
  const own = new Set(parts.map(l => l.trim().split(/\s+/)[0])),
    given = new Set(own),
    // Ein Teil aus der Datei, für das eine eigene Zeile dasteht, gilt mit der Form aus dieser Zeile
    // Erst was neben dem Skelett liegt, dann was an einem Knochen hängt. In dieser Reihenfolge liefert motion.js die Bewegungen
    loose = [...ext.things, ...ext.hung],
    names = loose.map(t => {
      let n = plain(t.name);
      if (own.has(n)) return null;
      while (given.has(n)) n += '_';
      given.add(n);
      return n;
    }),
    r = v => +v.toFixed(5),
    lines = [
      'figure from file.glb',
      ...parts.map(l => `part ${l}`),
      ...loose.flatMap((t, i) =>
        names[i]
          ? // Der Drehpunkt bleibt die Mitte des Ganzen, auch wenn das Teil aus Stücken besteht
            (t.pieces ?? [t]).map((q, k) => {
              const off = q.mid.map((v, c) => v - t.mid[c]);
              return k
                ? `part ${names[i]}_${k + 1} ${q.shape} ${q.dims.map(r).join()} < ${names[i]} at ${t.rest.map((v, c) => r(v + off[c])).join()}`
                : `part ${names[i]} ${q.shape} ${q.dims.map(r).join()} at ${t.rest.map(r).join()}${t.pieces ? ` pivot ${off.map(v => r(-v)).join()}` : ''} free`;
            })
          : [],
      ),
      ...loose.flatMap((t, i) =>
        t.tip && names[i]
          ? [
              `part ${names[i]}.tip ball .002 < ${names[i]} at ${t.rest.map((v, c) => r(v + t.tip[c] - t.mid[c])).join()}`,
            ]
          : [],
      ),
    ],
    want = clips.length ? clips : all,
    // Schon in der Ruhehaltung liegt jedes Teil dort, wo es in der Datei liegt
    M = load(
      [...lines, ...want.map((_, i) => `clip c${i} auto\nmotion c${i}`)].join('\n') + '\n',
      () => buf,
      s =>
        s.clips.forEach((c, i) => {
          c.name = plain(want[i]);
          c.motion.name = want[i];
        }),
    );
  M.things = names;
  // Was am Knochen hängt, gehört zur Figur: Es fällt nicht, liegt auf nichts auf und berührt die eigene Hand
  loose.forEach((t, i) => {
    if (!t.bone || !names[i]) return;
    const side = /^(?:hand|elbow|paw)\.([lr])$|\.([lr])$/.exec(t.bone),
      held = /^(hand|paw|thumb|index|middle|ring|pinky)/.test(t.bone),
      own = new Set([M.by[names[i]].i]);
    M.nodes.forEach((n, k) => own.has(n.parent) && own.add(k));
    for (const k of own) M.nodes[k].hung = { bone: t.bone, held, side: held && side && (side[1] ?? side[2]) };
    for (const k of own) if (M.nodes[k].geo) M.nodes[k].geo = { ...M.nodes[k].geo, mesh: undefined };
    if (!held) return;
    // Gezeichnet wird das echte Netz mit seiner eigenen Bewegung, nicht mehr starr mit der Hand
    M.by[names[i]].geo = { ...M.by[names[i]].geo, mesh: t.mesh };
    M.external.meshes = M.external.meshes.filter(m => m.on !== t.name);
    M.carried = [...(M.carried ?? []), names[i]];
  });
  M.bare = true;
  // Ein Klatschen in einer Datei mit 60 Bildern berührt nur in einem Bild. Fragen messen deshalb alle Bilder der Datei, der Rest kommt mit 30 aus
  const rate = Math.max(...want.map(c => motionRate(ext, c)));
  if (rate > 33) M.fine = S => solveClip(M, { ...S.clip, fps: Math.min(60, Math.round(rate)) });
  return M;
}

// Alles auf einmal: prüfen, auf Wunsch gegen die benutzte Vorlage (like) und die unveränderte Figur (base)
export function checkBare(file, { asks = [], like, base, intentRows, ...opts } = {}) {
  const M = loadBare(file, opts);
  for (const c of M.clips) {
    c.expect = asks.map(a => readExpect(a));
    c.intentRows = intentRows;
  }
  if (like) M.like = template(file, like);
  // Steht der geprüfte Clip schon in der alten Datei, ist er eine Überarbeitung
  for (const b of [base, like?.file]) {
    if (!b || M.before) continue;
    const old = loadSkeleton(new Uint8Array(b));
    if (
      M.clips.some(c => motionNames(old).includes(c.motion.name)) &&
      !sameFigure(M.external, old).bad.length
    )
      M.before = old;
  }
  const text = solveAll(M).map(S => check(M, S));
  if (base) {
    const { bad, more } = sameFigure(M.external, loadSkeleton(new Uint8Array(base)));
    text[0].same = bad.length
      ? `CHANGED the figure is not the same as in the base file: ${bad.join('; ')}`
      : `same figure as the base file: mesh, skeleton and names unchanged${more.length ? `; new nodes: ${more.join(' ')}` : ''}`;
    if (bad.length) text[0].problems.push(text[0].same);
  }
  return { M, results: text };
}

// Die Vorlage auf derselben Figur abspielen und messen, wie stark sie höchstens ruckt
function template(file, { file: from, clips }) {
  const buf = new Uint8Array(from),
    names = motionNames(loadSkeleton(buf)),
    lost = clips.find(c => !names.includes(c));
  if (lost) throw new Error(`--like: "${lost}" not in the file, it has: ${names.join(' ')}`);
  const src = `figure from a.glb\nmotions from b.glb\n${clips.map((_, i) => `clip c${i} auto fps 60\nmotion c${i}\n`).join('')}`,
    T = load(
      src,
      p => (p === 'a.glb' ? withoutClips(file) : buf),
      s => s.clips.forEach((c, i) => (c.motion.name = clips[i])),
    ),
    peak = {};
  let calm = 0;
  for (const S of solveAll(T)) {
    for (const [k, L] of Object.entries(jerks(T, S))) peak[k] = Math.max(peak[k] ?? 0, ...L);
    const at = t => {
      const f = S.frames[Math.min(S.frames.length - 1, Math.round(t * 60))];
      return Object.fromEntries(T.nodes.filter(n => n.fig).map(n => [n.name, f.p[n.i]]));
    };
    calm = Math.max(calm, unrest(at, S.dur, T.scale).v);
  }
  return { name: clips.join('+'), peak, calm };
}

// Viele Clips brauchen Minuten: alle zehn sagen, wie weit es ist
function each(M, tell) {
  const all = M.clips,
    out = [];
  M.all ??= all;
  for (let i = 0; i < all.length; i += 10) {
    M.clips = all.slice(i, i + 10);
    out.push(...solveAll(M));
    if (all.length > 10) tell?.(Math.min(all.length, i + 10), all.length);
  }
  M.clips = all;
  return out;
}

// Einzelne Clips einer Sammlung auf die Figur übertragen: je Clip alle Spuren auf demselben Raster
export function takeClips(figure, motions, clips, { fps = 60, keep = false, calm = 0.02, tell } = {}) {
  const buf = new Uint8Array(motions),
    names = motionNames(loadSkeleton(buf)),
    want = clips.length === 1 && clips[0] === 'all' ? names : clips,
    lost = want.find(c => !names.includes(c));
  if (!want.length) throw new Error(`which clips? the file has: ${names.join(' ')}`);
  if (lost) throw new Error(`clip "${lost}" not in the file, it has: ${names.join(' ')}`);
  if (!(calm >= 0 && calm <= 0.1)) throw new Error('--calm 0..0.1');
  if (!(fps >= 10 && fps <= 120)) throw new Error('--fps 10..120');
  const own = keep ? motionNames(loadSkeleton(new Uint8Array(figure))) : [],
    both = want.find(c => own.includes(c));
  if (both) throw new Error(`the figure already has a clip "${both}"`);
  const M = load(
      `figure from a.glb\nmotions from b.glb\n${want.map((_, i) => `clip c${i} auto fps ${fps}\nmotion c${i}\n`).join('')}`,
      p => (p !== 'a.glb' ? buf : keep ? new Uint8Array(figure) : withoutClips(figure)),
      s =>
        s.clips.forEach((c, i) => {
          c.name = want[i];
          c.motion.name = want[i];
        }),
    ),
    source = loadSkeleton(buf),
    SS = each(M, tell).map(S => ({
      ...freeArms(M, calm ? calmFrames(M, S, calm) : S),
      full: true,
      hung: hungTracks(source, M.external, S.clip.motion.name, S.times),
    }));
  return { M, results: SS.map(S => check(M, S)), glb: appendAnims(M.external, M, SS, keep, true) };
}

// Sammlungen sind mal englisch, mal deutsch benannt. Gesucht wird nach allem, was dasselbe meint
const SAME = [
    'walk gehen geh gang lauf',
    'run jog sprint rennen renn laufen lauf',
    'jump leap sprung spring',
    'hit strike attack slash swing schlag hieb angriff',
    'punch jab faust boxen',
    'kick tritt',
    'throw toss wurf werf',
    'sit seated sitz setz',
    'stand rise aufsteh stehen steh',
    'climb kletter leiter ladder',
    'stairs step treppe stufe',
    'wave greet wink gruss hallo',
    'clap applause applau klatsch',
    'pickup pick lift aufheb heb',
    'carry hold trag halt',
    'push shove schieb druck stoss',
    'pull zieh',
    'open door tuer oeffn',
    'close shut schliess',
    'drink trink',
    'eat ess',
    'dance tanz',
    'crouch sneak duck hock schleich geduckt',
    'roll dodge rolle ausweich',
    'block guard defend abwehr deckung',
    'hurt react damage treffer getroffen',
    'die death dead sterb tod tot',
    'fall fallen faell stuerz sturz',
    'idle wait breath warten ruhe',
    'talk speak rede sprech',
    'turn drehen dreh wend',
    'point zeig',
    'knock klopf',
    'cast spell magic zauber',
    'shoot aim gun bow schiess ziel bogen',
    'sleep lie lying schlaf lieg',
    'swim schwimm',
    'look search schau such blick',
    'cheer victory win jubel sieg freu',
    'bend bow bueck verbeug',
  ].map(l => l.split(' ')),
  plainWord = w =>
    w.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss'),
  alike = w => {
    const p = plainWord(w);
    return [
      p,
      ...SAME.filter(L =>
        L.some(x => x === p || (p.length > 3 && x.length > 3 && (p.startsWith(x) || x.startsWith(p)))),
      ).flat(),
    ];
  };

// Namen und Dauer der Clips einer Datei, unabhängig von Skelett und Körperbau
export function listClips(file, words = []) {
  const glb = readGLB(new Uint8Array(file));
  return (glb.g.animations ?? [])
    .map((a, i) => {
      const name = a.name || `clip${i}`,
        dur = Math.max(0, ...(a.samplers ?? []).map(s => Number(readAcc(glb, s.input).at(-1)?.[0] ?? 0)));
      return { name, dur };
    })
    .filter(({ name }) => words.every(w => alike(w).some(a => plainWord(name).includes(a))))
    .map(({ name, dur }) => `${name} ${+dur.toFixed(2)}s`);
}

// Steckbrief: alles, was man für eine Posentabelle über die Figur wissen muss, in den Größen der Tabelle. Dazu Haltungen aus ihren Clips als Zeilen.
export function poseSheet(file, wanted = [], path = 'FIGURE.glb') {
  const ext = loadSkeleton(new Uint8Array(file)),
    names = motionNames(ext),
    first =
      names.find(n => /^idle(_loop)?$/i.test(n)) ?? names.find(n => /^(idle|stand|warten|ruhe)/i.test(n)),
    asked = (wanted.length ? wanted : [first ?? 'stand']).map(w => {
      const [, name, t] = /^([^@]+)(?:@([\d.]+))?$/.exec(w) ?? [null, w];
      if (name !== 'stand' && !names.includes(name))
        throw new Error(`no clip "${name}", the file has: ${names.join(' ')}`);
      return { w, name, t: +(t ?? 0) };
    }),
    held = ext.hung.filter(
      h => /^hand\./.test(h.bone) && !ext.hung.some(o => o !== h && o.node === ext.par?.[h.node]),
    ),
    M = load(
      `figure from a.glb\n${held.map(h => `weapon ${plain(h.name)} ${h.bone}\n`).join('')}${asked.map((q, i) => `clip c${i} ${q.name === 'stand' ? '4 loop\nidle' : `auto fps 60\nmotion M${i}`}\n`).join('')}`,
      () => new Uint8Array(file),
      s => s.clips.forEach((c, i) => c.motion && (c.motion.name = asked[i].name)),
    ),
    SS = solveAll(M),
    n = v => String(Math.round(v)).replace(/^-0$/, '0'),
    way = (...L) => 100 * L.slice(1).reduce((a, k, i) => a + dist(M.by[k].rest, M.by[L[i]].rest), 0),
    rows = asked.map((q, i) => {
      const S = SS[i],
        v = poseValues(M, S.frames[Math.round(Math.min(1, q.t / S.dur) * (S.frames.length - 1))]);
      return { q, v };
    }),
    top = Math.max(...(ext.meshes ?? []).flatMap(m => m.pos.map(p => p[1])), M.by.head.rest[1]);
  const { v } = rows[0],
    lines = [
      `${n(100 * top)}cm tall. All values below in cm and degrees: x to its left, y up, z forward; turn + = to its left, lean + = forward, tilt + = to its left`,
      `legs ${n(way('leg.l', 'knee.l', 'foot.l'))} long, arms ${n(way('arm.l', 'elbow.l', 'hand.l'))} from shoulder to wrist, shoulders at ${n(100 * M.by['arm.l'].rest[1])}; feet at x,z ${n(v['foot.r'][0])},${n(v['foot.r'][1])} (r) and ${n(v['foot.l'][0])},${n(v['foot.l'][1])} (l)`,
      ...held.map(h => {
        const name = plain(h.name);
        return `${name} hangs on ${h.bone}: \`weapon ${name} ${h.bone}\`, ${name}.tip is ${n(100 * dist(M.by[`${name}.tip`].rest, M.by[h.bone].rest))} from the wrist`;
      }),
      `clips: ${names.map(k => `${k} ${+motionLength(ext, k).toFixed(1)}s`).join(', ') || 'none'}`,
      ...rows.map(
        ({ q, v }) =>
          `${q.w}: ${['hips', 'chest', 'head', 'hand.r', 'hand.l'].map(k => `${k}=${v[k].map(n).join()}`).join(' ')}`,
      ),
    ];
  if (!wanted.length)
    lines.push(
      'Worked out and ready, one per clip instead of `poses`: `gait walk|run`, `idle look 1`, `greet to DEG times 3`, `strike slash|overhead|thrust`, `jump`, `pickup`, `hit`, `death` (`animscribe guide figure`). Rows are for what none of them covers',
      `Start your file like this, then add rows (\`animscribe guide pose\`):\nfigure from ${path}${held.map(h => `\nweapon ${plain(h.name)} ${h.bone}`).join('')}\nclip NEW auto\nposes\n0 ${asked[0].w}`,
    );
  return lines;
}

// Welcher Knochen der Datei welches Gelenk ist, mit seinem Platz in der Ruhehaltung
export function listBones(file) {
  const ext = loadSkeleton(new Uint8Array(file)),
    r = v => +v.toFixed(3);
  return [
    ...Object.entries(ext.map).map(
      ([k, i]) => `${k} = ${ext.g.nodes[i].name} at ${ext.joints[k].map(r).join()}`,
    ),
    ...ext.things.map(t => `${plain(t.name)} = a thing next to the figure at ${t.rest.map(r).join()}`),
    ...ext.hung.map(
      t =>
        `${plain(t.name)} = a thing on ${t.bone} at ${t.rest.map(r).join()}, ${plain(t.name)}.tip = its point farthest from that bone; use both names in path, look and -e`,
    ),
    ...(ext.virt.length ? [`not in this figure: ${ext.virt.join(' ')}`] : []),
    ...(ext.turned ? ['note: this figure faces -Z in its file, places here are turned to +Z'] : []),
  ];
}
