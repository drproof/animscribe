import { faceBody, faceClip } from './face/clip.js';
import { posedFrames } from './poses.js';
import { parse, newClip, RigError } from './parse.js';
import { build } from './model.js';
import { solveClip } from './solve.js';
import { alternatives } from './workspace.js';
import { loadSkeleton } from './gltf.js';
import { bridge, chain } from './bridge.js';
import { planClimb } from './climb.js';
import { liftBody } from './lift.js';
import { planThrow } from './throw.js';
import { planBlow } from './blow.js';
import { worldAnchor } from './joints.js';
import { clipFlights } from './flight.js';
import { motionLength, motionLoops, motionNames, motionSource } from './motion.js';
import { badness, check } from './check.js';
import { add, dist, qang, qinv, qmul, qrot } from './math.js';
import { pureRows } from './words.js';

export { check, look } from './check.js';
export { writeGLB, appendAnims } from './gltf.js';
export { godotAnims } from './godot.js';
export { feel, tell } from './feel.js';
export { analyzeAnatomy, analyzeGLB } from './analyze.js';

// Wer nach etwas greift, sieht vorher hin, und beim Abstellen auf den Platz. Eine eigene look-Zeile oder ein fertiger Clip geht vor.
function watchHands(clip) {
  const L = [...clip.holds, ...clip.grips, ...clip.pairs]
    .filter(h => h.reach && h.eye)
    .sort((a, b) => a.t0 - b.t0);
  if (!L.length || clip.motion || clip.tracks.some(t => t.type === 'look')) return;
  const k = [],
    see = (a, b, v) => {
      a = Math.max(0, a, (k.at(-1)?.[0] ?? -1) + 0.05);
      if (b > a) k.push([a, v], [b, v]);
    };
  for (const h of L) {
    see(h.t0 - 0.4, h.t0 + 0.1, h.eye);
    if (h.to) see(h.t1 - 0.6, h.t1 + 0.1, { off: h.to });
  }
  clip.tracks.push({ type: 'look', k, fade: 0.45, body: 0, auto: true, ln: L[0].ln });
}

// Kleine Figuren bewegen sich schneller, große langsamer (Pendel: Wurzel aus der Größe). Das gilt für Clips von anderen Skeletten,
// wenn sich die Größe deutlich unterscheidet und keine eigene Dauer oder pace dasteht.
// Fliegt die Figur in dem Clip, zählt die Beinlänge, denn mit ihr schrumpft die Sprunghöhe. Sonst fiele sie zu langsam oder zu schnell.
function setTempo(model, clip, files) {
  const m = clip.motion;
  if (!m) return;
  const file = motionSource(files, m.name);
  if (m.tempo === undefined && !clip.pace && !clip.given && file !== model.external && file.joints?.head) {
    const own = Object.fromEntries(Object.entries(model.by).map(([k, n]) => [k, n.rest])),
      jumps = own['leg.l'] && file.joints['leg.l'] && clipFlights(file, m.name).some(f => f.g > 5),
      size = J => (jumps ? dist(J['leg.l'], J['knee.l']) + dist(J['knee.l'], J['foot.l']) : J.head[1]),
      fast = own.head ? Math.sqrt(size(file.joints) / size(own)) : 1;
    if (Math.abs(fast - 1) > (jumps ? 0.02 : 0.1)) {
      m.tempo = Math.round(Math.min(2, Math.max(0.6, fast)) * 100) / 100;
      m.sized = true;
    }
  }
  if (m.tempo && !clip.given && !clip.pace) clip.dur = m.dur / m.tempo;
}

// Namen aller fertigen Bewegungen, die eine Datei erreicht
export function motionList(src, readFile) {
  const spec = parse(src, true),
    list = [];
  for (const { from, take } of spec.motions ?? []) {
    const names = motionNames(loadSkeleton(new Uint8Array(readFile(from))));
    list.push(...(!take.length || take[0] === 'all' ? names : take));
  }
  if (spec.figure?.from)
    list.push(...motionNames(loadSkeleton(new Uint8Array(readFile(spec.figure.from)), false, spec.bones)));
  return [...new Set(list)];
}

// readFile(pfad) liefert die Bytes einer externen GLB-Datei.
// edit: Die Angaben aus dem Text vor dem Bauen ändern (src/bare.js)
export function load(src, readFile, edit) {
  const spec = parse(src);
  edit?.(spec);
  const external = spec.figure?.from
    ? loadSkeleton(
        new Uint8Array(readFile(spec.figure.from)),
        !!spec.figure.beast,
        spec.bones,
        spec.weapons.map(w => w.part).filter(n => !spec.parts.some(p => p.name === n)),
      )
    : null;
  // Sammlungen fertiger Bewegungen, auch von anderen Skeletten
  const library = (spec.motions ?? []).map(({ from, take, ln }) => {
    try {
      const file = loadSkeleton(new Uint8Array(readFile(from)));
      for (const name of take[0] === 'all' ? motionNames(file) : take) {
        motionSource([file], name);
        const own = name.replace(/[^\w.-]+/g, '_');
        if (spec.clips.some(c => c.name === own))
          throw new Error(
            `clip ${own} is there twice: \`motions from\` brings it in as well. A clip of the figure's own file needs no \`motions from\`: leave that line out, \`clip ${own} auto\` with \`motion ${name}\` changes it under its own name. For a motion of another file give your clip another name`,
          );
        spec.clips.push({
          ...newClip(own, ln),
          loop: motionLoops(file, name),
          motion: { name, cycles: 1, steady: 'ground', ln },
          source: true,
        });
      }
      return file;
    } catch (e) {
      throw new RigError(`line ${ln}: ${e.message}`);
    }
  });
  const files = [external, ...library].filter(Boolean);
  for (const clip of spec.clips) {
    clip.given = clip.dur !== null;
    if (clip.motion)
      try {
        const file = motionSource(files, clip.motion.name);
        if (file !== external) {
          clip.motion.steady ||= 'ground';
          clip.motion.foreign = true;
        }
        clip.motion.dur = motionLength(file, clip.motion.name) * clip.motion.cycles;
        clip.dur ??= clip.pace?.k.at(-1)[0] ?? clip.motion.dur;
      } catch (e) {
        throw new RigError(`line ${clip.motion.ln}: ${e.message}`);
      }
  }
  for (const clip of spec.clips) {
    watchHands(clip);
    if (spec.figure)
      faceBody(clip, (ln, m) => {
        throw new RigError(`line ${ln}: ${m}`);
      });
  }
  const model = build(spec, external);
  model.library = library;
  for (const clip of model.clips) setTempo(model, clip, files);
  for (const clip of model.clips) liftBody(model, clip);
  // Die CLI darf die Ausgabe einschränken. Abhängigkeiten bleiben verfügbar.
  model.all = model.clips;
  return model;
}

export function solveAll(model) {
  const all = model.all ?? model.clips;
  const solved = new Map();

  // Ganze Aktionen in einer Zeile: erst die Bewegung ohne Zusätze ansehen, dann Zeiten und Körper planen
  function plan(clip) {
    if (clip.blow && !clip.blow.planned) {
      const { ln } = clip.blow,
        rest = { p: model.nodes.map(n => n.rest), W: model.nodes.map(() => [0, 0, 0, 1]) };
      try {
        planBlow(model, clip, solveClip(model, plain(clip)), a => {
          if (!a.ref) return a.off;
          const n = model.by[a.ref];
          if (!n) throw new Error(`strike at: "${a.ref}" does not exist`);
          return worldAnchor(n, rest, a.anchor ?? 'center', a.off);
        });
      } catch (e) {
        throw e instanceof RigError ? e : new RigError(`line ${ln}: ${e.message}`);
      }
      clip.blow.planned = true;
      // Wer schlägt, sieht sein Ziel an, vom Ausholen bis kurz nach dem Treffer
      const { impact, opt, see } = clip.blow;
      if (opt.at && impact && !clip.tracks.some(t => t.type === 'look')) {
        const from = Math.max(0.05, impact - Math.max(0.35, see.hit - see.wind) - 0.15),
          to = Math.min(clip.dur - 0.05, impact + 0.2);
        if (to > from)
          clip.tracks.push({
            type: 'look',
            k: [
              [from, opt.at],
              [to, opt.at],
            ],
            fade: 0.4,
            body: 0,
            auto: true,
            ln,
          });
      }
    }
    if (clip.climb && !clip.climb.planned) {
      const { ln } = clip.climb;
      try {
        if (!clip.motion)
          throw new Error(
            'over needs a finished climb or vault: `motion NAME` (jumping over: jump, jump run)',
          );
        const rest = { p: model.nodes.map(n => n.rest) };
        // Mit kürzerem Anlauf noch einmal ansehen
        if (planClimb(model, clip, solveClip(model, plain(clip)), rest))
          planClimb(model, clip, solveClip(model, plain(clip)), rest);
      } catch (e) {
        throw e instanceof RigError ? e : new RigError(`line ${ln}: ${e.message}`);
      }
      clip.climb.planned = true;
    }
    const throws = (clip.pairs ?? []).filter(h => h.throws && !h.planned);
    if (!throws.length) return;
    if (throws.length > 1)
      throw new RigError(`line ${throws[1].ln}: one throw per clip, put two clips into a chain`);
    const [h] = throws;
    try {
      if (!model.by[h.part] || !model.by['hand.l']?.fig || !model.by['hand.r']?.fig)
        throw new Error('grab hands: needs a figure with two hands');
      if (h.aim?.ref && !model.by[h.aim.ref]) throw new Error(`throw to: "${h.aim.ref}" does not exist`);
      if (!clip.motion && clip.dur < h.t1 + 0.5)
        throw new Error(`grab ... throw: the clip needs at least ${(h.t1 + 0.5).toFixed(1)}s`);
      planThrow(model, clip, h, clip.motion && solveClip(model, plain(clip)));
    } catch (e) {
      throw e instanceof RigError ? e : new RigError(`line ${h.ln}: ${e.message}`);
    }
    for (const g of clip.grips) if (g.pair === h) Object.assign(g, { t0: h.t0, t1: h.t1 });
    h.planned = true;
  }
  // `throw to` meint die Stelle, an der das Ding liegen bleibt. Es rutscht oder rollt nach dem Aufkommen weiter, also früher aufkommen lassen.
  function settle(clip, S) {
    const h = (clip.pairs ?? []).find(h => h.throws && h.goal && !h.aim.ref);
    if (!h) return S;
    const by = S => {
      const p = S.frames.at(-1).p[h.n.i];
      return [h.goal[0] - p[0], 0, h.goal[2] - p[2]];
    };
    let best = { S, d: by(S), lead: [0, 0, 0] };
    for (let k = 0; k < 3 && Math.hypot(...best.d) > 0.03; k++) {
      const lead = best.lead.map((v, i) => v + best.d[i]);
      if (Math.hypot(...lead) > 0.6 * Math.hypot(h.goal[0] - h.n.rest[0], h.goal[2] - h.n.rest[2])) break;
      h.lead = lead;
      const next = solveClip(model, clip),
        d = by(next);
      if (Math.hypot(...d) >= Math.hypot(...best.d)) {
        h.lead = best.lead;
        best.S = solveClip(model, clip);
        break;
      }
      best = { S: next, d, lead };
    }
    return best.S;
  }
  // `strike at DING` ohne eigene Angabe: Was hoch aufragt, trifft man von vorn oder von der Seite, nicht von oben.
  // Die Arten der Reihe nach rechnen und die nehmen, die sauber trifft.
  function choose(clip) {
    const o = clip.gait?.kind === 'strike' && !model.beast && !clip.gait.opt.word && clip.gait.opt,
      n = o && o.at?.ref && model.by[o.at.ref];
    if (!n || n.fig || !n.samples?.length) return null;
    const rest = { p: model.nodes.map(m => m.rest), W: model.nodes.map(m => m.M ?? [0, 0, 0, 1]) },
      goal = worldAnchor(n, rest, o.at.anchor, o.at.off),
      top = Math.max(...n.samples.map(q => n.rest[1] + (n.R ? qrot(n.R, q.p) : q.p)[1] + q.r)),
      chest = model.by['arm.' + (o.hand ?? 'r')]?.rest[1];
    if (!(top > goal[1] + 0.22 * model.scale) || !chest) return null;
    const armed = model.held.some(w => w.hand === (o.hand ?? 'r')),
      kinds = armed
        ? [
            ['slash', 0.75],
            ['slash', 0],
            ['overhead', 0],
          ]
        : [
            ['thrust', 0.75],
            ['thrust', 0.82],
            ['thrust', 0.65],
            ['slash', 0.75],
            ['overhead', 0],
          ];
    let best = null;
    for (const [word, u] of kinds) {
      const up = Math.min(Math.max(u * chest, goal[1]), Math.max(goal[1], top - 0.1 * model.scale)) - goal[1],
        at = { ...o.at, off: add(o.at.off ?? [0, 0, 0], qrot(qinv(n.M ?? [0, 0, 0, 1]), [0, up, 0])) },
        S = solveClip(model, { ...clip, gait: { ...clip.gait, opt: { ...o, word, at } } }),
        bad = badness(check(model, S).problems);
      S.chose = { word, y: goal[1] + up, part: o.at.ref };
      if (!best || bad < best.bad) best = { S, bad };
      if (!bad) break;
    }
    // Steht das Ziel dichter vor der Figur, als ein Schlag Platz braucht?
    const arm = dist(model.by['arm.' + (o.hand ?? 'r')].rest, model.by['hand.' + (o.hand ?? 'r')].rest),
      room = 1.3 * arm - Math.hypot(goal[0], goal[2]);
    if (best.bad && !armed && room > 0.02 * model.scale) best.S.chose.room = room;
    return best.S;
  }
  const plain = clip => ({
    ...newClip(clip.name, clip.ln),
    motion: { ...clip.motion, steady: false },
    dur: clip.motion.dur / (clip.motion.tempo ?? 1),
    loop: false,
    plain: true,
  });

  function solve(clip) {
    if (!solved.has(clip)) {
      plan(clip);
      const result = clip.poses
        ? posed(clip)
        : clip.bridge || clip.chain
          ? compose(clip)
          : (choose(clip) ?? settle(clip, solveClip(model, clip)));
      let selected = result;
      if (clip.march?.opt.workspace && result.march) {
        const issues = check(model, result).problems;
        const hits = issues.filter(p => p.startsWith('HIT ')).flatMap(p => p.split(' ')[1].split('/'));
        if (issues.some(p => /^(HIT|REACH|JUMP) /.test(p)))
          for (const plan of alternatives) {
            if (plan.edge && !hits.length) continue;
            const option = {
              ...clip,
              march: { ...clip.march, opt: { ...clip.march.opt, plan: { ...plan, hits } } },
            };
            const trial = solveClip(model, option);
            if (!check(model, trial).problems.length) {
              selected = trial;
              break;
            }
          }
      }
      const whole = clip.end ? toEnd(clip, selected) : selected;
      solved.set(clip, model.figure ? faceClip(model, clip, whole) : whole);
    }
    return solved.get(clip);
  }

  // Posentabelle: Grundlage ist die Haltung eines Clips, sonst der ruhige Stand
  function posed(clip) {
    const fail = (ln, m) => {
        throw new RigError(`line ${ln}: ${m}`);
      },
      // Mit einer Bewegung darunter ändert die Tabelle nur sie
      under =
        clip.motion &&
        solveClip(model, {
          ...newClip(clip.name, clip.ln),
          motion: clip.motion,
          calm: clip.calm,
          fps: clip.fps,
          dur: clip.dur,
        }),
      make = tune => {
        const over = posedFrames(model, clip, (name, ln) => poseOf(name, ln), fail, tune, under),
          S = solveClip(model, { ...clip, motion: undefined, over });
        return {
          ...S,
          clip: { ...S.clip, motion: clip.motion },
          blows: over.blows,
          steps: over.steps,
          touch: over.touch,
          detour: over.detour,
        };
      };
    let best = null;
    // Trifft etwas den eigenen Körper oder springt ein Gelenk, probiert das Tool andere Bögen, bevor es das meldet
    for (const tune of [
      {},
      { near: 1.3 },
      { round: 0.32 },
      { near: 1.3, round: 0.32 },
      { near: 2.4, round: 0.1 },
    ]) {
      const S = make(tune);
      // Andere Bögen ändern nur Schläge und eigene ik-Zeilen. Ohne sie braucht es hier keine Prüfung, die am Ende ohnehin kommt
      if (!clip.poses.fill || under || !(S.blows.length || clip.tracks.some(T => T.type === 'ik'))) {
        best ??= { S };
        break;
      }
      const { problems } = check(model, S),
        bad = badness(problems);
      if (!best || bad < best.bad) best = { S, bad };
      // Ein anderer Bogen hilft nur gegen Befunde rund um den Schlag. Liegen alle woanders, kostet das Probieren nur Zeit
      const near = p => {
        const m = /t=([\d.]+)-([\d.]+)/.exec(p) ?? / at ([\d.]+)()/.exec(p);
        return !m || S.blows.some(b => +m[1] < b.b + 0.8 && +(m[2] || m[1]) > b.a - 0.4);
      };
      if (!bad || !(clip.tracks.some(T => T.type === 'ik') || problems.some(near))) break;
    }
    if (!under) best.S.off = offPose(best.S);
    return best.S;
  }
  // Wie weit eine Zeile, die nur eine Haltung nennt, daneben liegt: das Gelenk mit der größten Abweichung
  function offPose(S) {
    const { rows } = S.clip.poses,
      out = [];
    pureRows(rows).forEach((pure, i) => {
      if (!pure || !rows[i].name) return;
      const name = rows[i].name.replace(/\+-?[\d.]+,-?[\d.]+$/, ''),
        A = poseOf(name, rows[i].ln),
        B = S.frames[Math.round((rows[i].t / S.dur) * (S.frames.length - 1))],
        local = (F, n) => (n.parent < 0 ? F.W[n.i] : qmul(qinv(F.W[n.parent]), F.W[n.i]));
      let most = [0],
        legs = 0;
      for (const n of model.nodes) {
        if (!(n.fig || n.finger) || n.name === 'hips') continue;
        const d = qang(local(A, n), local(B, n));
        if (/^(leg|knee|foot|toe)/.test(n.name)) legs = Math.max(legs, d);
        else if (d > most[0]) most = [d, n.name];
      }
      out.push({ t: rows[i].t, name, deg: most[0], joint: most[1], legs });
    });
    return out;
  }
  function poseOf(name = 'stand', ln = 0) {
    const q = /^([^@]+)(?:@([\d.]+))?$/.exec(name),
      own = all.find(c => c.name === q[1] && !c.poses),
      S = own
        ? solve(own)
        : q[1] === 'stand'
          ? solveClip(model, {
              ...structuredClone({ ...newClip('stand', ln), dur: 4, loop: true }),
              gait: { ...parse('figure\nclip A 4 loop\nidle\n').clips[0].gait, ln },
            })
          : null;
    if (S) return S.frames[Math.round(Math.min(1, +(q[2] ?? 0) / S.dur) * (S.frames.length - 1))];
    try {
      const file = motionSource([model.external, ...(model.library ?? [])].filter(Boolean), q[1]),
        dur = motionLength(file, q[1]);
      const R = solveClip(model, {
        ...newClip('start', ln),
        dur,
        motion: {
          name: q[1],
          cycles: 1,
          dur,
          ln,
          ...(file !== model.external && { foreign: true, steady: 'ground' }),
        },
        plain: true,
      });
      return R.frames[Math.round(Math.min(1, +(q[2] ?? 0) / dur) * (R.frames.length - 1))];
    } catch {
      throw new RigError(
        `line ${ln}: pose "${q[1]}" is no clip here: stand ${[model.external, ...(model.library ?? [])]
          .filter(Boolean)
          .flatMap(f => motionNames(f))
          .join(' ')}`,
      );
    }
  }

  // `end stand`: Aufnahmen hören mitten in der Bewegung auf. Hier läuft die Figur in den Stand, das letzte Bild ist die erste Haltung der Ruhe.
  function toEnd(clip, A) {
    const { to, s, ln } = clip.end,
      fail = m => {
        throw new RigError(`line ${ln}: ${m}`);
      };
    if (clip.loop) fail('end: a loop has no end, remove loop');
    if (clip.bridge || clip.chain)
      fail('end: put it into the last clip of the chain or name an idle clip there');
    const own = all.find(c => c.name === to && c !== clip);
    if (!own && to !== 'stand') fail(`end: clip "${to}" not found, or use: end stand`);
    const R = own
        ? solve(own)
        : solveClip(model, {
            ...structuredClone({ ...newClip(clip.name, ln), dur: 4, loop: true }),
            gait: { ...parse('figure\nclip A 4 loop\nidle\n').clips[0].gait, ln },
          }),
      // Eine Schleife hört dort auf, wo sie anfängt. Alles andere bleibt in seiner ersten Haltung stehen.
      n = Math.max(2, Math.round(s * clip.fps)),
      last = R.frames.length - 1,
      step = last / Math.max(1, Math.round(R.dur * clip.fps)),
      pick = Array.from({ length: n + 1 }, (_, i) =>
        R.loop ? R.frames[Math.round((((last - (n - i) * step) % last) + last) % last)] : R.frames[0],
      ),
      B = {
        ...R,
        name: 'stand',
        loop: false,
        dur: n / clip.fps,
        frames: pick,
        times: pick.map((_, i) => i / clip.fps),
      },
      whole = chain(
        model,
        {
          ...newClip(clip.name, ln),
          fps: clip.fps,
          dur: 0.1,
          chain: {
            L: [
              { n: clip.name, s: null },
              { n: to, s: null },
            ],
            ln,
            blend: 1,
            brake: 0,
            free: true,
          },
        },
        [A, B],
        m =>
          fail(
            /different heights/.test(m)
              ? `end: ${clip.name} does not end on its feet (sitting, lying or hanging), chain it with a clip that gets up first`
              : m,
          ),
      ),
      free = model.nodes.map(m => {
        while (m.parent >= 0) m = model.nodes[m.parent];
        return !m.fig;
      }),
      Z = A.frames.at(-1);
    // Was die Figur geworfen oder abgestellt hat, bleibt liegen
    whole.frames.forEach((f, k) => {
      if (whole.times[k] <= A.dur) return;
      free.forEach((is, i) => {
        if (is) {
          f.p[i] = Z.p[i];
          f.W[i] = Z.W[i];
        }
      });
    });
    return {
      ...A,
      frames: whole.frames,
      times: whole.times,
      dur: whole.dur,
      belt: whole.belt,
      beltX: whole.beltX,
      own: whole.own,
      clip: { ...A.clip, dur: whole.dur },
      ended: { at: A.dur, to },
    };
  }

  // Änderungen an Tempo, Bogen oder Sitz gelten nur für diese Variante.
  function vary(source) {
    return (edit, name = source.name) => {
      const from = all.find(c => c.name === source.name) ?? source.clip,
        // Von einer fertigen Bewegung braucht die Drehung daneben nur den Takt, nicht die Kurven
        variant = structuredClone(from.motion ? { ...newClip(from.name, from.ln), fps: from.fps } : from);
      variant.name = name;
      edit(variant);
      return solveClip(model, variant);
    };
  }

  function compose(clip) {
    const kind = clip.chain ? 'chain' : 'bridge';
    function fail(message) {
      throw new RigError(`line ${(clip.bridge ?? clip.chain).ln}: ${message}`);
    }

    function resolve(name) {
      const source = all.find(c => c.name === name);
      if (!source) {
        const choices = all.filter(c => !c.bridge && !c.chain).map(c => c.name);
        fail(`clip "${name}" not found: ${choices.join(' ')}`);
      }
      if (source.bridge || source.chain) {
        fail(`${kind} connects normal clips, not another bridge or chain`);
      }
      return solve(source);
    }

    const lines =
      clip.tracks.length ||
      clip.holds.length ||
      clip.grips?.length ||
      clip.drops.length ||
      clip.loose.length ||
      clip.natural > 0;
    if (clip.gait || clip.march)
      fail(`a ${kind} clip has no move of its own, give it a clip and name it here`);
    if (clip.bridge && lines) fail('a bridge clip has no other lines, write them into a chain');
    if (clip.chain) {
      const scene = chain(
        model,
        clip,
        clip.chain.L.map(step => resolve(step.n)),
        fail,
        vary,
      );
      if (!lines) return scene;
      const { chain: _, ...own } = clip,
        over = solveClip(model, { ...own, dur: scene.dur, over: scene });
      return {
        ...scene,
        frames: over.frames,
        drops: over.drops,
        notes: [...scene.notes, ...over.notes],
      };
    }
    return bridge(model, clip, resolve(clip.bridge.a), resolve(clip.bridge.b), fail);
  }

  return model.clips.map(solve);
}
