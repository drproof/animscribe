// Zeitkurven auswerten und die Pose für jedes Bild berechnen.
import { curve, arc, swing, yawQ, slower as easeIn } from './turn.js';
import {
  add,
  sub,
  mul,
  dot,
  cross,
  norm,
  len,
  dist,
  clamp,
  mix,
  lerp,
  QI,
  qmul,
  qinv,
  qang,
  qrot,
  qaxis,
  qeuler,
  qframe,
  qfromto,
  qnorm,
  slerp,
  solveLin,
  D,
} from './math.js';
import { roundCone } from './shapes.js';
import { GROUPS, makeGait, heelOf } from './figure.js';
import { makeBeastGait, BGROUPS } from './beast.js';
import { foldAngles, wingShut, shutPose } from './wing.js';
import { spring, noise } from './natural.js';
import { makeMarch, sole } from './march.js';
import { cyclicSeeds } from './cyclic.js';
import { fall, liftOver, seat } from './drop.js';
import { bodyConstraints } from './bodyik.js';
import { prefer, preferAll } from './knowledge.js';
import { poseSoft, lively, orient, sway } from './soft.js';
import { RigError, ANCH, CHANNEL, compileExpr } from './parse.js';
import { localAnchor, worldAnchor, figAngles, figE, nearLimits } from './joints.js';
import { makeStrike } from './weapon.js';
import { guardArms } from './avoid.js';
import { makeClear, climbFlaws } from './climb.js';
import { blowPose, guardWeapon, makeBlow } from './blow.js';
import { prepareThrow, speedAt, throwPose } from './throw.js';
import { palmFrame } from './weapon.js';
import { reachTip } from './tip.js';
import {
  bow,
  calm,
  carryPoint,
  handLong,
  kneeGap,
  level,
  liftFrame,
  liftPose,
  sidePose,
  squeeze,
} from './lift.js';
import {
  carryPose,
  planPlacement,
  surface,
  levelPose,
  staysLevel,
  clingPose,
  fingerTurn,
  slideGrip,
  graspFingers,
  gripFrame,
  gripPose,
} from './hand.js';
import { startLater, liftCurve, motionFor, motionPose, paceCurve, steadyFeet } from './motion.js';
import { calmed } from './jolts.js';
import { shapeFingers } from './fingers.js';

const err = (ln, s) => {
  throw new RigError(`line ${ln}: ${s}`);
};
// ---- Kurven: monoton-kubisch, schwingt nicht ueber
function sampler(tr, dur, loop, map = v => v) {
  const K = tr.k.map(([t, v]) => [t, map(v)]),
    n = K.length,
    w = K[0][1].length;
  if (tr.ease === 'step')
    return t => {
      let i = 0;
      while (i < n - 1 && K[i + 1][0] <= t + 1e-9) i++;
      return K[i][1];
    };
  const cyc =
    loop &&
    n > 2 &&
    K[0][0] === 0 &&
    Math.abs(K[n - 1][0] - dur) < 1e-6 &&
    K[0][1].every((v, j) => Math.abs(v - K[n - 1][1][j]) < 1e-9);
  const sl = (i, j) => (K[i + 1][1][j] - K[i][1][j]) / (K[i + 1][0] - K[i][0] || 1e-9),
    hm = (a, b, ha, hb) => (a * b <= 0 ? 0 : (3 * (ha + hb)) / ((2 * hb + ha) / a + (hb + 2 * ha) / b));
  const tan = K.map((k, i) =>
    Array.from({ length: w }, (_, j) => {
      let a = i - 1,
        b = i;
      if (i === 0 || i === n - 1) {
        if (!cyc) return 0;
        a = n - 2;
        b = 0;
      }
      return hm(sl(a, j), sl(b, j), K[a + 1][0] - K[a][0], K[b + 1][0] - K[b][0]);
    }),
  );
  return t => {
    if (t <= K[0][0]) return K[0][1];
    if (t >= K[n - 1][0]) return K[n - 1][1];
    let i = 0;
    while (K[i + 1][0] < t) i++;
    const h = K[i + 1][0] - K[i][0],
      u = (t - K[i][0]) / h;
    if (tr.ease === 'lin') return mix(K[i][1], K[i + 1][1], u);
    const u2 = u * u,
      u3 = u2 * u;
    return K[i][1].map(
      (a, j) =>
        a * (2 * u3 - 3 * u2 + 1) +
        tan[i][j] * h * (u3 - 2 * u2 + u) +
        K[i + 1][1][j] * (3 * u2 - 2 * u3) +
        tan[i + 1][j] * h * (u3 - u2),
    );
  };
}
const sm = (a, b, x) => {
  x = clamp((x - a) / (b - a), 0, 1);
  return x * x * (3 - 2 * x);
};
export function solveClip(M, clip) {
  const { nodes, by } = M,
    N = (n => (clip.loop && clip.gait && n % 2 ? n + 1 : n))(Math.max(1, Math.round(clip.dur * clip.fps))),
    notes = [],
    note = (k, n, t, v, x) => notes.push({ k, n, t, v, x });
  const get = (name, ln) =>
    by[name] ??
    err(
      ln,
      `"${name}" does not exist${
        by[name + '.l']
          ? ` (use ${name}.l, .r or .lr)`
          : `; joints and parts: ${[
              ...new Set(
                nodes.map(n =>
                  n.name.replace(/\.[lr]$/, m =>
                    by[n.name.slice(0, -1) + (m === '.l' ? 'r' : 'l')] ? '.l/.r' : m,
                  ),
                ),
              ),
            ]
              .filter(x => !/\.rod$/.test(x))
              .slice(0, 60)
              .join(' ')}`
      }`,
    );
  const S = nodes.map(n =>
    n.joint === 'fig'
      ? { a: [0, 0, 0], d: [0, 0, 0], q: null }
      : n.joint === 'ball'
        ? { a: [0, 0, 0] }
        : n.joint === 'free'
          ? { d: [0, 0, 0], a: [0, 0, 0], q: null }
          : { v: 0 },
  );
  let gait, makeGait0, slower, motion, two;
  // Dicke Beine brauchen auch auf der Linie etwas Platz nebeneinander
  const legRoom = () =>
    clamp((by['leg.l'].segs.at(-1).rb + by['knee.l'].segs[0].ra) / 2 - 0.06 * M.scale, 0, 0.032 * M.scale);
  if (clip.gait)
    clip = {
      ...clip,
      gait: {
        ...clip.gait,
        opt: {
          ...(M.out > 1 && { out: M.out }),
          ...(clip.gait.kind === 'walk' && clip.gait.opt.line && { apart: legRoom() }),
          ...(clip.natural > 0 && /^(walk|run)$/.test(clip.gait.kind) && !M.beast && { vary: clip.natural }),
          ...preferAll(
            [M.figure.beast ?? 'human', M.figure.wolf && 'wolf', M.stance?.hunch > 5 && 'hunched'].filter(
              Boolean,
            ),
            [
              clip.gait.kind,
              clip.gait.opt.word && `${clip.gait.kind}.${clip.gait.opt.word}`,
              clip.gait.opt.back && `${clip.gait.kind}.back`,
              clip.gait.opt.style && `${clip.gait.kind}.styled`,
            ].filter(Boolean),
          ),
          ...clip.gait.opt,
        },
      },
    };
  if (clip.gait?.kind === 'idle' && !M.beast && clip.gait.opt.look > 0) {
    const p = prefer('human', 'look'),
      o = clip.gait.opt,
      k = Math.min(1, o.look);
    clip.gait.opt = {
      ...o,
      look: o.look * p.look,
      shift: o.shift ?? 1 + (p.shift - 1) * k,
      breath: o.breath ?? 1 + (p.breath - 1) * k,
    };
  }
  try {
    const rest = Object.fromEntries(nodes.filter(n => n.fig).map(n => [n.name, n.rest]));
    const cyc = clip.gait?.opt.cycles ?? 1;
    if (!(cyc >= 1 && cyc % 1 === 0)) throw new Error('cycles 1, 2, 3 ...');
    const D1 = clip.dur / cyc,
      many = g => {
        if (cyc === 1) return g;
        const p = g.pose;
        return {
          ...g,
          stride: g.stride * cyc,
          cycles: cyc,
          pose: u => (u >= 1 ? p(1, cyc - 1) : p((u * cyc) % 1, Math.floor(u * cyc))),
        };
      };
    makeGait0 = r => {
      const { turn, bank, ...o } = clip.gait.opt;
      return many(
        turn
          ? curve(
              makeBeastGait(
                clip.gait.kind,
                o,
                D1,
                rest,
                M.scale,
                M.beast,
                r * (o.speed == null ? easeIn(clip.gait.kind, turn) : 1),
              ),
              turn,
              clip.gait.kind,
              rest,
              true,
              M.beast,
              bank,
            )
          : makeBeastGait(clip.gait.kind, o, D1, rest, M.scale, M.beast, r),
      );
    };
    two = opt => {
      const { turn, bank, ...o } = opt,
        make = o =>
          makeGait(
            clip.gait.kind,
            o,
            D1,
            rest,
            M.scale,
            {
              l: by['toe.l'].toeLen,
              r: by['toe.r'].toeLen,
              heel: { l: by['foot.l'].heel, r: by['foot.r'].heel },
            },
            M.stance,
          );
      let g = make(o);
      if (turn) {
        if (o.speed == null) g = make({ ...o, speed: Math.abs(g.speed) * easeIn(clip.gait.kind, turn) });
        g = curve(g, turn, clip.gait.kind, rest, false, {}, bank);
      }
      return many(g);
    };
    const v0 = clip.gait?.opt.speed;
    slower = r =>
      M.beast
        ? v0
          ? many(
              makeBeastGait(clip.gait.kind, { ...clip.gait.opt, speed: v0 * r }, D1, rest, M.scale, M.beast),
            )
          : makeGait0(r)
        : two({ ...clip.gait.opt, speed: Math.abs(gait.speed || gait.side) * r });
    gait = clip.gait && (M.beast ? makeGait0(1) : two(clip.gait.opt));
  } catch (e) {
    throw new RigError(`clip ${clip.name}: ${e.message}`);
  }
  const restPose = { W: nodes.map(() => QI), p: nodes.map(n => n.rest) };
  const GR = M.beast
      ? Object.fromEntries(Object.entries(BGROUPS).map(([k, a]) => [k, a.filter(n => by[n])]))
      : GROUPS,
    CHAIN = { foot: ['leg', 'knee', 'foot', 'toe'], hand: ['arm', 'elbow', 'hand', 'paw'] },
    LEGS = M.beast
      ? [
          ['foot', 'l'],
          ['foot', 'r'],
          ['hand', 'l'],
          ['hand', 'r'],
        ]
      : [
          ['foot', 'l'],
          ['foot', 'r'],
        ];
  let F;
  const W = i => F.W[i],
    P = i => F.p[i];
  const fk = (from = 0) => {
    for (let i = from; i < nodes.length; i++) {
      const n = nodes[i],
        s = S[i],
        h = n.parent,
        Wp = h < 0 ? QI : F.W[h],
        Xp = h < 0 ? QI : F.X[h];
      let d = null,
        E = QI;
      if (s.world) {
        F.W[i] = F.X[i] = s.world.W;
        F.p[i] = s.world.p;
        continue;
      }
      if (n.joint === 'fig') {
        E = s.q ?? figE(n, s.a);
        F.X[i] = qmul(Xp, E);
        // Fremder Flügel: erst die Lage des eigenen, dann der Knochen, wie er zu ihr steht
        const as = M.beast?.wingAs?.[n.name];
        if (as) {
          const first = !M.beast.wingAs[nodes[h].name],
            c = n.name.at(-1),
            k = wingShut(S[by['wing1.' + c].i].a[2]);
          (F.XW ??= {})[i] = { q: qmul(first ? Xp : F.XW[h].q, E), base: first ? Xp : F.XW[h].base };
          F.X[i] = slerp(qmul(F.XW[i].q, as), qmul(F.XW[i].base, shutPose(c === 'l' ? 1 : -1)), k);
        }
        F.W[i] = qmul(F.X[i], n.M);
        d = s.d;
      } else {
        if (n.joint === 'hinge') E = qaxis(n.axis, s.v);
        else if (n.joint === 'slide') d = mul(n.axis, s.v);
        else if (n.joint === 'ball' || n.joint === 'free') {
          E = qmul(qmul(n.R, qeuler(s.a)), qinv(n.R));
          d = s.d;
        }
        F.W[i] = F.X[i] = qnorm(qmul(Wp, s.base ? qmul(s.base.q, E) : E));
        if (s.base) d = d ? add(s.base.d, d) : s.base.d;
      }
      const o = sub(n.rest, h < 0 ? [0, 0, 0] : nodes[h].rest);
      F.p[i] = add(h < 0 ? [0, 0, 0] : F.p[h], qrot(Wp, d ? add(o, d) : o));
    }
  };
  const setCh = (n, ch, v, plus, ln) => {
    const s = S[n.i];
    if (motion && n.fig && turnMotion(n, s, ch, v, plus, ln)) return;
    if (n.joint === 'hinge' || n.joint === 'slide') {
      if (v.length !== 1) err(ln, `${n.name} is a ${n.joint}: one value per key`);
      s.v = plus ? s.v + v[0] : v[0];
      return;
    }
    if (n.joint === 'fixed') err(ln, `${n.name} has no joint; add hinge/slide/ball/free to its part line`);
    const posCh =
        n.joint === 'free'
          ? ch === 'pos' || 'xyz'.includes(ch)
          : n.name === 'hips' && (ch === 'pos' || (ch && 'xyz'.includes(ch))),
      tgt = posCh ? s.d : s.a;
    // Verschieben lässt die Drehung einer fertigen Bewegung stehen
    if (!(motion && posCh)) s.q = null;
    if (ch === null || ch === 'pos' || ch === 'rot') {
      if (v.length !== 3)
        err(ln, `${n.name} needs 3 values "a,b,c" or a channel like ${n.name}.${n.fig ? 'flex' : 'x'}`);
      for (let k = 0; k < 3; k++) tgt[k] = plus ? tgt[k] + v[k] : v[k];
    } else {
      if (v.length !== 1) err(ln, 'one value per key here');
      const k = CHANNEL[ch];
      tgt[k] = plus ? tgt[k] + v[0] : v[0];
    }
  };
  // Winkel einer fertigen Bewegung ändern, ohne die übrigen Achsen anzufassen
  const turnMotion = (n, s, ch, v, plus, ln) => {
    if (n.name === 'hips' && (ch === 'pos' || (ch && 'xyz'.includes(ch)))) return false;
    if (ch === 'pos') return false;
    const all = ch === null || ch === 'rot';
    if (v.length !== (all ? 3 : 1))
      err(ln, all ? `${n.name} needs 3 values "a,b,c"` : 'one value per key here');
    const d = all ? v : [0, 0, 0].map((_, k) => (k === CHANNEL[ch] ? v[0] : 0));
    if (n.hinge && plus) s.q = qmul(s.q, qaxis(n.hinge, d[0]));
    else {
      const a = figAngles(n, s.q);
      s.q = figE(
        n,
        a.map((x, k) => (plus ? x + d[k] : all || k === CHANNEL[ch] ? d[k] : x)),
      );
    }
    s.edited = true;
    return true;
  };
  const fingers = { l: nodes.filter(n => n.finger?.c === 'l'), r: nodes.filter(n => n.finger?.c === 'r') };
  const tracks = clip.tracks.map(tr => {
    const T = { ...tr },
      soft = M.softs.find(c => c.name === (tr.type === 'ik' ? tr.end.ref : tr.node));
    if (soft) T.soft = soft;
    else if (tr.type === 'wave' || tr.type === 'wrap')
      err(tr.ln, `${tr.type}: "${tr.node}" is not a tentacle`);
    if (soft && (tr.type === 'key' || tr.type === 'expr')) {
      if (!['curl', 'side', 'tip', 'coil'].includes(tr.ch))
        err(tr.ln, `${tr.node} takes .curl .side .tip .coil, wave, ik and wrap`);
      T.type = 'soft' + tr.type;
      T.f = tr.type === 'key' ? sampler(tr, clip.dur, clip.loop) : compileExpr(tr.src);
      return T;
    }
    if (tr.type === 'key' && /^grip\.[lr]$/.test(tr.node)) {
      T.grip = tr.node.at(-1);
      if (!fingers[T.grip].length) err(tr.ln, 'grip needs a character with finger bones (figure from ...)');
      T.f = sampler(tr, clip.dur, clip.loop);
      if (tr.w) T.much = sampler({ ...tr, k: tr.w }, clip.dur, clip.loop);
    } else if (tr.type === 'key' && /^fold\.[lr]$/.test(tr.node)) {
      T.fold = tr.node.at(-1);
      if (!M.beast?.wings) err(tr.ln, 'fold needs a beast with wings');
      T.f = sampler(tr, clip.dur, clip.loop);
    } else if (tr.type === 'key') {
      T.nodes = (GR[tr.node] ?? [tr.node]).map(x => get(x, tr.ln));
      T.f = sampler(tr, clip.dur, clip.loop, v => (GR[tr.node] ? v.map(x => x / GR[tr.node].length) : v));
    }
    if (tr.type === 'expr') {
      T.nodes = (GR[tr.node] ?? [tr.node]).map(x => get(x, tr.ln));
      T.f = compileExpr(tr.src);
    }
    if (tr.type === 'ik') {
      T.n = soft
        ? by[soft.name + '.tip']
        : get(
            (tr.end.ref ?? err(tr.ln, 'ik needs a part name')).replace(/^(palm|fist)\.(?=[lr]$)/, 'hand.'),
            tr.ln,
          );
      T.fist = /^fist\.[lr]$/.test(tr.end.ref);
      if (T.fist && !clip.motion && !clip.over)
        err(tr.ln, 'fist.l and fist.r work in a clip with a motion or chain line, else use palm');
      T.palm = /^palm\.[lr]$/.test(tr.end.ref);
      // `here+x,y,z`: vom Ort der Waffenspitze beim ersten Schlüssel aus, etwa um eine steckende Klinge herauszuziehen
      const own = tr.k.some(k => k[1].ref === 'here');
      if (own && !T.n.blade)
        err(tr.ln, 'here works with the tip of a weapon: ik SWORD.tip 1:here 1.5:here+0,.1,-.2');
      T.here = own;
      const live = own || tr.k.some(k => k[1].live),
        pos = v => {
          if (v.ref === 'here') return add(T.home ?? T.n.rest, v.off);
          if (!v.live) return M.locate(v, tr.ln);
          const n = get(v.ref, tr.ln);
          return add(worldAnchor(n, F, v.anchor), qrot(F.W[n.i], v.off));
        };
      T.f = live ? t => sampler(tr, clip.dur, clip.loop, pos)(t) : sampler(tr, clip.dur, clip.loop, pos);
      T.tip = add(localAnchor(T.n, tr.end.anchor), qrot(T.n.R, tr.end.off));
      T.t0 = tr.k[0][0];
      T.t1 = tr.k.at(-1)[0];
      if (T.from) get(T.from, tr.ln);
    }
    if (tr.type === 'look') {
      // Zeiten gleicher Ziele zusammenfassen; vor und nach jedem Ziel wird überblendet
      T.goals = [];
      for (const [t, v] of tr.k) {
        const last = T.goals.at(-1);
        if (last?.v === v) last.t1 = t;
        else T.goals.push({ v, t0: t, t1: t });
      }
      for (const q of T.goals)
        q.at = q.v.deg
          ? null
          : () => {
              if (!q.v.live && !by[q.v.ref]) return M.locate(q.v, tr.ln);
              const n = get(q.v.ref, tr.ln);
              return add(worldAnchor(n, F, q.v.anchor), qrot(F.W[n.i], q.v.off));
            };
    }
    if (tr.type === 'wrap') {
      T.n = get(tr.part, tr.ln);
      T.f = sampler(tr, clip.dur, clip.loop);
      T.t0 = tr.k[0][0];
      T.t1 = tr.stay ? clip.dur : tr.k.at(-1)[0];
    }
    if (tr.type === 'plant')
      T.nodes = tr.of
        .filter(x => !(by[x] && !by[x].fig))
        .map(x => {
          if (!(M.beast ? /^(foot|hand)\./ : /^foot\./).test(x))
            err(tr.ln, 'plant foot.l | foot.r | foot.lr');
          return get(x, tr.ln);
        });
    return T;
  });
  for (const tr of clip.tracks)
    if (tr.type === 'plant')
      for (const x of tr.of)
        if (by[x] && !by[x].fig) {
          const n = by[x],
            s = sole(n);
          let j = n;
          while (j.joint === 'fixed' && j.parent >= 0) j = nodes[j.parent];
          tracks.push({
            type: 'ik',
            march: true,
            n,
            tip: sub(s, n.rest),
            from: undefined,
            ln: tr.ln,
            aim:
              n.geo && n.geo.ext[1] < 0.8 * Math.max(n.geo.ext[0], n.geo.ext[2]) ? sub(s, j.rest) : undefined,
            t0: 0,
            t1: clip.dur,
            k: [],
            f: () => s,
          });
        } // Maschinenfuss bleibt stehen
  const wob = [];
  if (clip.natural > 0) {
    for (const T of tracks)
      if (T.type === 'key' && T.nodes?.every(n => n.fig))
        T.f = spring(T.f, T.nodes.at(-1).name, clip.dur, clip.loop, clip.natural);
    for (const n of nodes)
      if (
        n.fig &&
        !/^(leg|knee|foot|toe|eye)/.test(n.name) &&
        !(M.beast && /^(clav|arm|elbow|hand|paw)/.test(n.name))
      ) {
        const f = noise(n.name, clip.dur, clip.loop, clip.natural);
        if (f) wob.push([n.i, f]);
      }
  }
  const blinks =
      clip.dur < 2.4 || clip.gait?.kind === 'death'
        ? []
        : clip.dur < 5
          ? [0.37]
          : clip.dur < 9
            ? [0.23, 0.71]
            : [0.13, 0.41, 0.46, 0.83],
    lids = t => {
      let v = 0;
      for (const b of blinks) v = Math.max(v, 1 - Math.abs(t - b * clip.dur) / 0.11);
      return sm(0, 0.8, v);
    }; // Lidschlag in ruhigen, laengeren Bewegungen
  let march = null;
  if (clip.march) {
    // Fuesse als bewegte ik-Ziele, der Rumpf liegt auf seinen eigenen Schluesseln
    const { ln, opt } = clip.march,
      b = get(clip.march.body, ln),
      feet = clip.march.feet.map(n => get(n, ln));
    if (b.joint !== 'free') err(ln, `march: ${b.name} must be a free part`);
    try {
      march = makeMarch(nodes, b, feet, opt, clip.dur);
    } catch (e) {
      err(ln, e.message);
    }
    march.b = b;
    const go = t => (opt.travel ? march.speed * t : 0);
    for (const q of march.feet) {
      const r = sub(q.restSole ?? q.S, q.f.rest);
      // On a spherical foot the lowest point is always vertically below its centre.
      // Keep that offset in world space instead of rotating it with the shin.
      const sphere = q.f.geo?.kind === 'ball' && len(q.f.geo.off ?? [0, 0, 0]) < 1e-8;
      let j = q.f;
      while (j.joint === 'fixed' && j.parent >= 0) j = nodes[j.parent];
      tracks.push({
        type: 'ik',
        march: true,
        n: q.f,
        continuous: clip.march.opt.continuous,
        cycleIds:
          clip.loop &&
          clip.march.opt.continuous &&
          clip.march.opt.cyclic !== 0 &&
          !q.flat &&
          q.joints.length > 3
            ? q.joints.map(n => n.i)
            : null,
        tip: sphere ? [0, 0, 0] : r,
        from: undefined,
        ln,
        aim: q.flat ? sub(q.restSole ?? q.S, j.rest) : undefined,
        t0: 0,
        t1: clip.dur,
        k: [],
        f: t => {
          const target = add(q.at(clip.loop ? (t / clip.dur) % 1 : t / clip.dur).p, [0, 0, go(t)]);
          return sphere ? sub(target, r) : target;
        },
      });
    }
    march.go = go;
  }
  for (const l of clip.loose) {
    l.n = get(l.part, l.ln);
    if (!['hinge', 'ball', 'free'].includes(l.n.joint) || l.n.parent < 0)
      err(l.ln, `loose: ${l.part} needs a parent and a hinge or ball joint`);
  }
  for (const h of clip.holds) {
    h.n = get(h.part, h.ln);
    h.h = get(h.by, h.ln);
    if (h.n.parent >= 0 || h.n.joint !== 'free')
      err(h.ln, `hold: ${h.part} must be a free part without parent`);
    if (h.t1 > clip.dur - 0.05) {
      // Bis zum Ende halten heißt nicht im letzten Bild loslassen
      h.t1 = clip.dur;
      clip.drops = clip.drops.filter(d => d.part !== h.part || d.t < clip.dur - 0.05);
    }
    if (h.reach) {
      if (!h.h.fig || M.beast) err(h.ln, 'grab: use hand.l or hand.r of a figure, or a tentacle');
      h.grip = gripFrame(M, h);
    }
  }
  const grips = clip.grips ?? [];
  for (const h of grips) {
    h.n = get(h.part, h.ln);
    h.h = get(h.by, h.ln);
    if (!h.h.fig || M.beast) err(h.ln, 'grab: use hand.l or hand.r of a figure');
    if (h.t1 > clip.dur - 0.05) h.t1 = clip.dur;
    h.grip = gripFrame(M, h);
  }
  const reaches = [...clip.holds.filter(h => h.reach), ...grips.filter(h => !h.both)];
  const pairs = clip.pairs ?? [];
  for (const h of pairs) {
    h.idle = true; // bis prepareLift gemessen hat
    h.n = get(h.part, h.ln);
    if (!by['hand.l']?.fig || !by['hand.r']?.fig || M.beast)
      err(h.ln, 'grab hands: needs a figure with two hands');
    if (h.t1 > clip.dur - 0.05) h.t1 = clip.dur;
    if (!h.to && !h.throws && h.t1 < clip.dur)
      err(
        h.ln,
        `grab hands: say where it goes, \`to x,y,z\`, or hold it to the end of the clip (${+clip.dur.toFixed(2)}s)`,
      );
  }
  for (const d of clip.drops) {
    d.n = get(d.part, d.ln);
    if (d.by) d.h = get(d.by, d.ln);
    if (d.n.parent >= 0 || d.n.joint !== 'free')
      err(d.ln, `drop: ${d.part} must be a free part without parent`);
  }
  for (const g of nodes)
    if (g.meshes) {
      // Zahnrad (oder seine Welle) laeuft mit dem Partner mit
      const up = q => {
          while (q.joint === 'fixed' && q.parent >= 0) q = nodes[q.parent];
          return q;
        },
        n = up(g),
        d = up(g.meshes);
      if (n === d || n.joint !== 'hinge' || tracks.some(T => T.nodes?.includes(n))) continue;
      if (d.joint !== 'hinge' || Math.abs(dot(d.axis, n.axis)) < 0.99) continue;
      const k = (-Math.sign(dot(d.axis, n.axis)) * g.meshes.geo.dims[2]) / g.geo.dims[2];
      tracks.push({ type: 'expr', nodes: [n], ch: null, ln: n.ln, f: () => S[d.i].v * k });
    }
  const driven = new Set(
      tracks.flatMap(T => (T.nodes && (T.type === 'key' || T.type === 'expr') ? T.nodes.map(n => n.i) : [])),
    ),
    up = n => {
      const r = [];
      for (let i = n.i; i >= 0; i = nodes[i].parent) r.push(i);
      return r;
    };
  for (const T of tracks)
    if (T.type === 'ik' && !T.n.fig && !T.soft)
      for (let i = T.n.i; i >= 0; i = nodes[i].parent) {
        driven.add(i);
        if (nodes[i].name === T.from) break;
      } // was ik stellt, darf ein Zapfen nicht wieder verstellen
  const pins = clip.pins
    .map(p => {
      // Zapfen: ungetriebene Gelenke beider Ketten so stellen, dass die Punkte zusammenfallen
      const [a, b] = [p.a, p.b].map(e => {
        const n = get(e.ref, p.ln);
        return { n, tip: add(localAnchor(n, e.anchor), qrot(n.R, e.off)), up: up(n) };
      });
      return {
        a,
        b,
        dof: [
          ...a.up.filter(i => !b.up.includes(i)).map(i => [i, 1]),
          ...b.up.filter(i => !a.up.includes(i)).map(i => [i, -1]),
        ].filter(([i]) => (nodes[i].joint === 'hinge' || nodes[i].joint === 'slide') && !driven.has(i)),
      };
    })
    .filter(p => p.dof.length);
  const rams = nodes.filter(n => n.ram?.k === 0).map(a => [a, by[a.name + '.rod']]);
  function solveRams(t, rec) {
    for (const [a, b] of rams) {
      const L = dist(P(a.i), P(b.i)),
        l = a.ram.l;
      for (const [n, o] of [
        [a, b],
        [b, a],
      ]) {
        const w = W(n.parent),
          d0 = qrot(n.R, [0, 1, 0]),
          d = qrot(qinv(w), norm(sub(P(o.i), P(n.i))));
        F.W[n.i] = F.X[n.i] = qmul(w, qfromto(d0, d));
      }
      if (rec && (L > 1.96 * l || L < 1.02 * l))
        note('RAM', a.name, t, L > 1.96 * l ? L - 1.96 * l : 1.02 * l - L, {
          L,
          long: L > 1.96 * l,
          lo: 1.02 * l,
          hi: 1.96 * l,
        });
    }
  }
  const hang = M.softs.map(c => ({ c, G: [], hold: [] }));
  function solveSofts(t, rec, scope) {
    // Tentakel nach allen starren Teilen, deren Kinder danach
    for (const H of hang) {
      const c = H.c,
        st = { curl: 0, side: 0, tip: 0, coil: 0, waves: [], ik: null, wrap: null },
        first = c.nodes[0],
        Wp = first.parent < 0 ? QI : W(first.parent),
        fade = (T, d) => {
          const f = T.fade ?? d,
            g = T.fadeOut ?? f,
            w = Math.min(
              T.t0 > 0 ? clamp((t - T.t0 + f) / f, 0, 1) : 1,
              T.t1 < clip.dur - 1e-6 ? clamp((T.t1 + g - t) / g, 0, 1) : 1,
            );
          return w * w * (3 - 2 * w);
        };
      for (const T of tracks)
        if (T.soft === c) {
          if (T.type === 'softkey') st[T.ch] = T.f(t)[0] + (T.plus ? st[T.ch] : 0);
          else if (T.type === 'softexpr') st[T.ch] = T.f(scope);
          else if (T.type === 'wave') {
            const k = clip.loop ? Math.max(1, Math.round(T.rate)) : T.rate;
            st.waves.push({
              amp: T.amp,
              side: T.side,
              both: T.both,
              waves: T.waves,
              phase: (k * t) / clip.dur,
              k2: clip.loop ? (k + 1) / k : 1.3,
            });
          } else if (T.type === 'ik') {
            const w = fade(T, 0.5);
            if (w > 0 && w >= (st.ik?.w ?? 0)) st.ik = { w, target: T.f(t), aim: T.aim };
          } else if (T.type === 'wrap') {
            const w = fade(T, 0.6),
              n = T.n,
              g = n.geo;
            if ((w > 0 || T.live) && g) {
              const a = qrot(W(n.i), qrot(n.R, g.zdir)),
                up = qinv(qmul(W(n.i), n.R)),
                ax = g.zdir.map(Math.abs),
                e = g.ext,
                h = dot(e, ax),
                rr = (q => (/box|tray|wedge/.test(g.kind) ? Math.hypot(...q) * 0.97 : Math.max(...q)))(
                  e.filter((_, i) => ax[i] < 0.5),
                );
              if (T.hook)
                T.rr ??= Math.min(
                  1.5 * rr,
                  Math.max(
                    rr,
                    ...nodes
                      .filter(o => o.parent === n.i && o.joint === 'fixed' && o.samples)
                      .flatMap(o =>
                        o.samples.map(q => {
                          const p = add(sub(o.rest, n.rest), qrot(o.R, q.p)),
                            z = qrot(n.R, g.zdir);
                          return len(sub(p, mul(z, dot(p, z)))) + q.r;
                        }),
                      ),
                  ),
                ); // Reifen und Griffe am Teil zaehlen mit
              const q = T.live && (t - T.live.a) / T.live.D,
                live =
                  T.live &&
                  lively(c, st, T.live, q, t, P(first.i), worldAnchor(n, F, 'center'), a, T.rr ?? rr, h);
              if (w > 0)
                st.wrap = {
                  live,
                  w,
                  turns: T.f(t)[0],
                  center: worldAnchor(n, F, 'center'),
                  axis: a,
                  r: T.rr ?? rr,
                  h,
                  hook: T.hook && n.name,
                  max: T.max,
                  dirn: T.dirn,
                };
            }
          }
        }
      const r = poseSoft(c, P(first.i), Wp, st, rec ? (k, n, v, x) => note(k, n, t, v, x) : null);
      put(c, r.P, Wp);
      if (rec) {
        H.G.push(r.P);
        H.hold.push(r.hold);
      }
    }
  }
  const put = (c, Q, Wp, f = F) => {
    const q = orient(Q, Wp, c.dirs);
    c.nodes.forEach((n, k) => {
      f.W[n.i] = q[k];
      f.p[n.i] = Q[k];
      if (f.X) f.X[n.i] = q[k];
    });
    const t = by[c.name + '.tip'].i;
    f.W[t] = q.at(-1);
    f.p[t] = Q.at(-1);
    if (f.X) f.X[t] = q.at(-1);
    follow(f, c.nodes[0].i, t);
  };
  // Teile, die an der Kette haengen, mitnehmen
  const follow = (f, a, b) => {
    const moved = new Set();
    for (let i = a; i <= b; i++) moved.add(i);
    for (let i = b + 1; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.parent < 0 || !moved.has(n.parent)) continue;
      moved.add(i);
      const h = n.parent;
      let E = QI,
        d = sub(n.rest, nodes[h].rest);
      if (n.joint === 'hinge') E = qaxis(n.axis, S[i].v);
      else if (n.joint === 'slide') d = add(d, mul(n.axis, S[i].v));
      else if (n.joint === 'ball' || n.joint === 'free') E = qmul(qmul(n.R, qeuler(S[i].a)), qinv(n.R));
      f.W[i] = qmul(f.W[h], E);
      if (f.X) f.X[i] = f.W[i];
      f.p[i] = add(f.p[h], qrot(f.W[h], d));
    }
  };
  function solvePins() {
    // alle Zapfen gemeinsam, damit auch mehrgliedrige Getriebe schliessen
    const dof = [...new Set(pins.flatMap(p => p.dof.map(d => d[0])))];
    if (!dof.length) return;
    const at = e => add(P(e.n.i), qrot(W(e.n.i), e.tip));
    for (let it = 0; it < 60; it++) {
      const pt = pins.map(p => [at(p.a), at(p.b)]),
        r = pt.flatMap(([a, b]) => sub(b, a));
      if (Math.hypot(...r) < 1e-6) break;
      const J = dof.map(i =>
        pins.flatMap((p, k) => {
          const d = p.dof.find(x => x[0] === i);
          if (!d) return [0, 0, 0];
          const n = nodes[i],
            ax = qrot(n.parent < 0 ? QI : W(n.parent), n.axis),
            q = pt[k][d[1] > 0 ? 0 : 1];
          return mul(n.joint === 'hinge' ? cross(ax, sub(q, P(i))) : ax, d[1]);
        }),
      );
      const y = solveLin(
        r.map((_, x) => r.map((_, z) => J.reduce((s, j) => s + j[x] * j[z], 0) + (x === z ? 1e-9 : 0))),
        r,
      );
      dof.forEach((i, k) => {
        const n = nodes[i],
          d = J[k].reduce((s, v, x) => s + v * y[x], 0);
        S[i].v += n.joint === 'hinge' ? clamp(d / D, -30, 30) : d;
        if (n.lim) S[i].v = clamp(S[i].v, ...n.lim[0]);
      });
      fk(Math.min(...dof));
    }
  }
  function limb(end, target, pole) {
    // analytische Zwei-Knochen-IK
    const c = nodes[end],
      b = nodes[c.parent],
      a = nodes[b.parent],
      arm = c.name[0] === 'h',
      Xp = F.X[a.parent];
    const r1 = sub(b.rest, a.rest),
      r2 = sub(c.rest, b.rest),
      L1 = len(r1),
      L2 = len(r2),
      O = P(a.i),
      to = sub(target, O),
      full = len(to),
      dd = clamp(full, Math.abs(L1 - L2) + 0.02 * L1, (L1 + L2) * 0.9995);
    const t = norm(to);
    let u = sub(pole, mul(t, dot(pole, t)));
    if (len(u) < 1e-3) {
      u = qrot(Xp, [0, 0, arm ? -1 : 1]);
      u = sub(u, mul(t, dot(u, t)));
    }
    u = norm(u);
    const ca = clamp((L1 * L1 + dd * dd - L2 * L2) / (2 * L1 * dd), -1, 1),
      sa = Math.sqrt(1 - ca * ca),
      el = add(mul(t, L1 * ca), mul(u, L1 * sa)),
      d1 = norm(el),
      d2 = norm(sub(mul(t, dd), el));
    const h = norm(cross(u, t)),
      hx = [b.sign[0], 0, 0],
      n1 = qrot(a.M, norm(r1)),
      n2 = qrot(b.M, norm(r2)); // h: Beugeachse
    const X1 = qframe(n1, hx, d1, h),
      X2 = qframe(n2, hx, d2, h),
      qa = qmul(qinv(Xp), X1),
      qb = qmul(qinv(X1), X2);
    S[a.i].q = qa;
    S[b.i].q = qb;
    fk(a.i);
    return Math.max(0, full - (L1 + L2) * 0.9995);
  }
  function chainIK(T, target, aim) {
    // bei Fehlschlag mehrere feste Startlagen probieren
    const cost = r => r.miss + r.aim * 0.002;
    let best = chainStep(T, target, aim);
    if (cost(best) < 0.003) return best;
    const ids = [];
    for (let i = T.n.i; i >= 0; i = nodes[i].parent) {
      if (S[i].v !== undefined && nodes[i].joint !== 'fixed') ids.push(i);
      if (nodes[i].name === T.from) break;
    }
    let keep = ids.map(i => S[i].v);
    for (const f of [0.5, 0.7, 0.3, 0.85, 0.15]) {
      if (cost(best) < 0.003) break;
      ids.forEach(i => {
        const [a, b] = nodes[i].lim?.[0] ?? (nodes[i].joint === 'hinge' ? [-120, 120] : [-0.2, 0.2]);
        S[i].v = a + (b - a) * f;
      });
      fk(ids.at(-1));
      const r = chainStep(T, target, aim);
      if (cost(r) < cost(best) - 1e-4) {
        best = r;
        keep = ids.map(i => S[i].v);
      }
    }
    ids.forEach((i, k) => {
      S[i].v = keep[k];
    });
    fk(ids.at(-1));
    return best;
  }
  function chainStep(T, target, aim) {
    // aim: Richtung vom letzten Gelenk zur Spitze // gedaempfte kleinste Quadrate ueber alle Gelenke der Kette
    const ch = [];
    for (let i = T.n.i; i >= 0; i = nodes[i].parent) {
      const n = nodes[i];
      if (n.joint === 'hinge' || n.joint === 'slide') ch.push(n);
      if (n.name === T.from) break;
    }
    if (!ch.length) err(T.ln, `ik ${T.n.name}: no hinge/slide joints above it`);
    let jn = T.n;
    while (jn.joint === 'fixed' && jn.parent >= 0) jn = nodes[jn.parent];
    const reach = sub(add(T.n.rest, T.tip), jn.rest),
      down = len(reach) > 1e-6 ? norm(reach) : [0, 1, 0],
      a = aim && norm(aim);
    let e;
    for (let it = 0; it < 80; it++) {
      const tip = add(P(T.n.i), qrot(W(T.n.i), T.tip)),
        dv = qrot(W(T.n.i), down);
      e = sub(target, tip);
      const r = [...e, ...(a ? mul(sub(a, dv), 0.3) : [])];
      if (Math.hypot(...r) < 1e-5) break;
      const J = ch.map(n => {
        const ax = qrot(n.parent < 0 ? QI : W(n.parent), n.axis),
          q = n.joint === 'hinge' ? cross(ax, sub(tip, P(n.i))) : ax;
        return [...q, ...(a ? mul(n.joint === 'hinge' ? cross(ax, dv) : [0, 0, 0], 0.3) : [])];
      });
      let act = ch.map((_, i) => i),
        dq;
      for (let pass = 0; pass < 3; pass++) {
        const A = r.map((_, x) =>
            r.map((_, y) => act.reduce((s, k) => s + J[k][x] * J[k][y], 0) + (x === y ? 1e-5 : 0)),
          ),
          y = solveLin(A, r);
        dq = ch.map((_, k) => (act.includes(k) ? J[k].reduce((s, v, x) => s + v * y[x], 0) : 0));
        const bad = act.filter(k => {
          const n = ch[k],
            v = S[n.i].v + dq[k] / (n.joint === 'hinge' ? D : 1);
          return (
            n.lim &&
            (v > n.lim[0][1] + 1e-6 || v < n.lim[0][0] - 1e-6) &&
            Math.abs(S[n.i].v - clamp(v, ...n.lim[0])) < 1e-6
          );
        });
        if (!bad.length) break;
        act = act.filter(k => !bad.includes(k));
      }
      ch.forEach((n, k) => {
        const s = S[n.i];
        s.v += n.joint === 'hinge' ? clamp(dq[k] / D, -20, 20) : dq[k];
        if (n.lim) s.v = clamp(s.v, ...n.lim[0]);
      });
      fk(Math.min(...ch.map(n => n.i)));
    }
    return {
      miss: len(sub(target, add(P(T.n.i), qrot(W(T.n.i), T.tip)))),
      aim: a ? Math.acos(clamp(dot(a, qrot(W(T.n.i), down)), -1, 1)) / D : 0,
    };
  }
  // Hand als Handflaeche fuehren: Mitte der Flaeche ans Ziel, Flaeche zum Gegenstand drehen
  function palmTo(n, target, pole, face, lock) {
    const left = n.name.endsWith('l') ? 1 : -1,
      n0 = [-left, 0, 0],
      off = [-0.016 * left * M.scale, -0.085 * M.scale, 0],
      e = n.parent;
    let miss;
    for (let it = 0; it < 24; it++) {
      if (it > 7 && dist(target, add(P(n.i), qrot(F.X[n.i], off))) < 5e-4) break;
      miss = limb(n.i, sub(target, qrot(F.X[n.i], off)), pole);
      if (face || lock) {
        const Xf = F.X[e],
          E = qmul(qinv(Xf), lock ?? qmul(qfromto(qrot(Xf, n0), face), Xf)),
          tw = qnorm([0, E[1], 0, E[3] || 1e-9]);
        S[e].q = qmul(S[e].q, tw);
        S[n.i].q = qmul(qinv(tw), E);
        fk(e);
      }
    }
    return Math.max(miss, dist(target, add(P(n.i), qrot(F.X[n.i], off))));
  }
  // Knie und Ellbogen gleiten aussen am Rumpf vorbei: das Bein dreht um die Linie Huefte-Knoechel, bis es frei liegt; der Fuss bleibt stehen
  const flank = nodes.filter(n => /^(hips|spine\d?)$/.test(n.name) && n.segs);
  function clearFlank(k, c, w) {
    const [a, b, f] = CHAIN[k].map(x => by[x + '.' + c]),
      A = P(a.i),
      B = P(b.i),
      T = P(f.i),
      ax = norm(sub(T, A)),
      side = c === 'l' ? 1 : -1,
      q = b.segs?.[0];
    if (!q) return;
    const deep = d => {
      const Q = qaxis(ax, d);
      let m = -1;
      for (const v of [0, 0.3, 0.6]) {
        const p = add(A, qrot(Q, sub(add(B, mul(sub(T, B), v)), A))),
          r = lerp(q.ra, q.rb, v);
        for (const n of flank) {
          if (n.name === (k === 'foot' ? 'hips' : 'spine2')) continue;
          const l = qrot(qinv(W(n.i)), sub(p, P(n.i)));
          for (const o of n.segs) m = Math.max(m, r * 0.55 - roundCone(l, o.a, o.b, o.ra, o.rb));
        }
      }
      return m;
    };
    let m0 = deep(0);
    if (m0 <= 0) return;
    const h = clamp(m0 / (0.05 * M.scale), 0, 1),
      ease = h * h * (3 - 2 * h);
    const v = cross(ax, sub(B, A)),
      s = side * Math.sign(qrot(qinv(W(by.hips.i)), v)[0] || 1),
      e = clamp(len(v) / (0.13 * M.scale), 0, 1),
      twist = d =>
        Math.abs(figAngles(f, qmul(qinv(qmul(qaxis(ax, s * d), F.X[b.i])), F.X[f.i]))[2]) >
        f.lim[2][1] * 0.94,
      free = 40 * e * e * w;
    let MAX = free,
      d = 0,
      best = [m0, 0];
    if (MAX > 0 && twist(MAX)) {
      let lo = 0;
      for (let i = 0; i < 9; i++) {
        const m = (lo + MAX) / 2;
        if (twist(m)) MAX = m;
        else lo = m;
      }
    }
    for (let d0 = 0; d0 < MAX; d0 = d) {
      d = Math.min(MAX, d0 + 3);
      const m = deep(s * d);
      if (m < best[0]) best = [m, d];
      if (m <= 0) {
        best = [0, d - ((d - d0) * -m) / (m0 - m || 1)];
        break;
      }
      m0 = m;
    }
    if (!best[1]) return;
    const Q = qaxis(ax, s * best[1] * ease),
      Xa = qmul(Q, F.X[a.i]),
      Xb = qmul(Q, F.X[b.i]),
      Xf = F.X[f.i];
    S[a.i].q = qmul(qinv(F.X[a.parent]), Xa);
    S[b.i].q = qmul(qinv(Xa), Xb);
    S[f.i].q = qmul(qinv(Xb), Xf);
    fk(a.i);
  }
  const sideOf = (T, t) => {
    // Flaeche des Gegenstands, an der gerade gegriffen wird
    let b = null;
    for (const [kt, v] of T.k)
      if (v.anchor && v.anchor !== 'center' && (!b || Math.abs(kt - t) < Math.abs(b[0] - t))) b = [kt, v];
    if (!b) return null;
    const n = by[b[1].ref];
    return mul(qrot(b[1].live ? W(n.i) : QI, qrot(n.R, ANCH[b[1].anchor])), -1);
  };
  const footTo = (c, ankle, X, toe, pole, k = 'foot') => {
    const f = by[k + '.' + c],
      miss = limb(
        f.i,
        ankle,
        pole ?? qrot(M.beast ? F.X[nodes[nodes[f.parent].parent].parent] : X, [0, 0, k === 'hand' ? -1 : 1]),
      );
    S[f.i].q = qmul(qinv(F.X[f.parent]), X);
    const te = by[CHAIN[k][3] + '.' + c];
    if (toe != null) S[te.i].a = [toe, 0, 0];
    fk(f.i);
    return miss;
  };

  let hipBase = 0;
  const lowest = L => {
      let y = 1e9;
      for (const n of L)
        for (const q of n.hull ?? n.samples ?? []) y = Math.min(y, P(n.i)[1] + qrot(W(n.i), q.p)[1] - q.r);
      return y;
    },
    shanks = nodes.filter(n => /^(leg|knee)\./.test(n.name)),
    limbs = nodes.filter(n => n.fig && /^(arm|elbow|hand|paw|leg|knee|foot|toe)\./.test(n.name)),
    trunk = nodes.filter(n => /^(hips|spine\d?|neck|head)$/.test(n.name) && n.fig);
  const ahead = () => qrot(W(by.hips.i), [0, 0, 1]);
  const squat = (g, c, k, L) => {
    // tief in der Hocke zeigt das Knie ueber die Zehen, sonst faellt es bei breitem Stand nach innen
    const lr = by['leg.' + c]?.rest[1] - by['foot.' + c]?.rest[1],
      w = M.beast || k !== 'foot' || !gait.act || gait.falls ? 0 : clamp((-g.hipY / lr - 0.15) / 0.2, 0, 0.6);
    if (!w) return undefined;
    const d = sub(by['toe.' + c].rest, by['foot.' + c].rest),
      a = (Math.PI / 180) * -L.pitch,
      X = [0, -Math.sin(a), Math.cos(a)];
    return qrot(L.yaw, mix(X, norm([d[0] * 1.3, 0, d[2]]), w));
  };
  const setFoot = (g, c, k = 'foot', deep) => {
    let L = (k === 'foot' ? g.feet : g.hands)[c];
    if (L.from) L = { ...L, p: add(mul(L.p, 1 - L.w), mul(add(P(by[L.from].i), L.off), L.w)) };
    const miss = footTo(
      c,
      L.p,
      qmul(L.yaw, qaxis([1, 0, 0], -L.pitch)),
      L.toe,
      gait.falls && !M.beast
        ? add(ahead(), gait.falls === 'back' ? [(c === 'l' ? 0.5 : -0.5) * g.lie, 0, 0] : [0, 0, 0])
        : (L.pole ?? squat(g, c, k, L)),
      k,
    );
    {
      const f = by[k + '.' + c],
        a = figAngles(f, S[f.i].q).map((v, k) => {
          const l = clamp(v, ...f.lim[k]);
          return Math.abs(v - l) < 8 || (k === 1 && gait.act && !gait.falls)
            ? l
            : gait.falls
              ? lerp(v, l, Math.min(1, g.lie * 3))
              : v;
        }); // knapp ueber der Grenze: Fuss gibt nach
      S[f.i].a = a;
      S[f.i].q = null;
      fk(f.i);
      if (gait.act && !gait.falls && !deep && L.p[1] < f.rest[1] + 0.02 * M.scale) {
        const F2 = [f, by[CHAIN[k][3] + '.' + c]],
          y =
            lowest(F2) -
            Math.min(0, ...F2.flatMap(n => (n.hull ?? n.samples ?? []).map(q => n.rest[1] + q.p[1] - q.r))) *
              (M.beast?.flat ? clamp(1 - Math.abs(L.pitch) / 30, 0, 1) : 0);
        if (y < -0.002)
          return setFoot(
            { ...g, [k === 'foot' ? 'feet' : 'hands']: { [c]: { ...L, p: add(L.p, [0, -y, 0]) } } },
            c,
            k,
            true,
          );
      }
    }
    return miss;
  }; // Knoechel am Anschlag: der Fuss rollt auf die Kante
  function settle(g) {
    // Aktionen: Rumpf auf den Boden legen, Beine nicht ueberstrecken, liegende Arme ablegen
    const h = by.hips.i,
      move = d => {
        if (Math.abs(d) < 1e-6) return;
        S[h].d[1] += d;
        fk(h);
      };
    if (M.beast) {
      const B = nodes.filter(n => /^(hips|spine\d?)$/.test(n.name)),
        k = Math.max(g.lie ?? 0, g.belly ?? 0);
      if (k > 0) {
        const y = lowest(B);
        move(y < 0 ? -y : -y * k ** 2);
      }
      if (gait.falls) {
        if (g.air > 0) {
          const y = lowest(limbs);
          if (y < 0) move(-y * Math.min(1, g.air * 1.5));
        }
        return;
      }
    }
    if (gait.falls) {
      const back = gait.falls === 'back',
        B = trunk.filter(n => n !== by.head),
        y = lowest(back ? [...B, by['leg.l'], by['leg.r']] : B);
      move(y < 0 ? -y : -y * g.lie); // der Kopf traegt den Koerper nicht: er hebt sich im Nacken, wenn Ohren oder Nase zuerst aufkommen
      if (back && g.lie > 0) {
        const L = ['spine1', 'spine2'].map(n => by[n]).filter(Boolean),
          a0 = L.map(n => S[n.i].a[0]),
          set = m => {
            L.forEach((n, i) => {
              S[n.i].a[0] = a0[i] - m / L.length;
            });
            fk(L[0].i);
          };
        let lo = 0,
          hi = 20;
        if (lowest([by.spine2]) > 0.03 * M.scale) {
          for (let i = 0; i < 9; i++) {
            const m = (lo + hi) / 2;
            set(m);
            if (lowest([by.spine2]) > 0.03 * M.scale && lowest([by.spine1]) > -0.004) lo = m;
            else hi = m;
          }
          set(lo * g.lie ** 2);
        }
      } // krummer Ruecken streckt sich im Liegen
      if (back && lowest([by.head]) < 0) {
        const N = by.neck,
          z = [S[N.i].a[2], S[by.head.i].a[2]],
          turn = f => {
            S[N.i].a[2] = z[0] * f;
            S[by.head.i].a[2] = z[1] * f;
            fk(N.i);
          };
        let lo = 0,
          hi = 1;
        for (let i = 0; i < 7; i++) {
          const m = (lo + hi) / 2;
          turn(m);
          if (lowest([by.head]) < 0) hi = m;
          else lo = m;
        }
        turn(lo);
      } // grosse Ohren: Kopf dreht nur so weit, wie sie es zulassen
      if (lowest([by.head]) < 0) {
        const N = by.neck,
          a = S[N.i].a[0],
          h = S[by.head.i].a[0],
          d = back ? 1 : -1;
        let lo = 0,
          hi = 34;
        for (let i = 0; i < 9; i++) {
          const m = (lo + hi) / 2;
          S[N.i].a[0] = a + d * m * 0.6;
          S[by.head.i].a[0] = h + d * m * 0.4;
          fk(N.i);
          if (lowest([by.head]) < 0) lo = m;
          else hi = m;
        }
      }
      if (gait.falls === 'front' && g.lie > 0)
        for (const c of 'lr') {
          // baeuchlings: Beine strecken sich nach hinten aus
          const A = P(by['leg.' + c].i),
            f = g.feet[c],
            L =
              (dist(by['leg.' + c].rest, by['knee.' + c].rest) +
                dist(by['knee.' + c].rest, by['foot.' + c].rest)) *
              0.994,
            y = f.p[1] - A[1],
            x = f.p[0] - A[0],
            z = -Math.sqrt(Math.max(0, L * L - y * y - x * x));
          f.p = [f.p[0], f.p[1], lerp(f.p[2], A[2] + z, g.lie)];
        }
      if (gait.falls === 'front')
        for (let i = 0; i < 6; i++) {
          for (const c of 'lr') {
            setFoot(g, c);
            const y = lowest([by['foot.' + c], by['toe.' + c]]);
            if (y < 0) g.feet[c].p = add(g.feet[c].p, [0, -y, 0]);
          }
          const k = lowest(shanks);
          if (k > -0.004) break;
          move(-k * 1.1);
        }
    } // Knie nicht durch den Boden
    let top = 1e9;
    for (const c of 'lr') {
      const A = by['leg.' + c],
        K = by['knee.' + c],
        T = by['foot.' + c],
        L = (dist(A.rest, K.rest) + dist(K.rest, T.rest)) * 0.996,
        d = sub(g.feet[c].p, P(A.i)),
        q = L * L - d[0] ** 2 - d[2] ** 2;
      if (q > 0) top = Math.min(top, d[1] + Math.sqrt(q));
    }
    if (top < 0 && !(g.lie > 0.3)) move(top);
    if (g.lie > 0)
      for (const c of 'lr') {
        const a = by['arm.' + c],
          L = [by['elbow.' + c], by['hand.' + c]],
          f0 = S[a.i].a[0];
        let lo = -30,
          hi = 75;
        for (let i = 0; i < 16; i++) {
          const m = (lo + hi) / 2;
          S[a.i].a[0] = f0 + m;
          fk(a.i);
          if (lowest(L) < 0.002) lo = m;
          else hi = m;
        }
        S[a.i].a[0] = f0 + hi * g.lie;
        fk(a.i);
      }
  }
  if (clip.motion) motion = prepareMotion();
  // Eine fertige Szene (chain) ist die Grundlage, die Zeilen des Clips kommen darauf
  if (clip.over) motion = overScene(clip.over);
  function overScene({ frames, times }) {
    const last = frames.length - 1,
      still = nodes.map(n => (n.parent < 0 ? n.rest : sub(n.rest, nodes[n.parent].rest)));
    return {
      time: t => t,
      pose: t => {
        const x = clamp(t / times[last], 0, 1) * last,
          i = Math.min(last - 1, Math.floor(x)),
          k = x - i,
          [a, b] = [frames[i], frames[i + 1]],
          W = nodes.map((_, j) => (k < 1e-6 ? a.W[j] : slerp(a.W[j], b.W[j], k))),
          p = nodes.map((_, j) => (k < 1e-6 ? a.p[j] : mix(a.p[j], b.p[j], k))),
          names = Object.fromEntries(nodes.filter(n => n.fig).map(n => [n.name, n.i])),
          pick = L => Object.fromEntries(Object.entries(names).map(([name, j]) => [name, L[j]])),
          pose = motionPose(nodes, { W: pick(W), p: pick(p) });
        nodes.forEach((n, j) => {
          if (n.fig) return;
          const up = n.parent < 0 ? QI : qinv(W[n.parent]);
          S[j].base = {
            q: qnorm(qmul(up, W[j])),
            d: sub(qrot(up, n.parent < 0 ? p[j] : sub(p[j], p[n.parent])), still[j]),
          };
        });
        return pose;
      },
    };
  }
  function prepareMotion() {
    const source = clip.motion,
      { dur } = source,
      one = dur / source.cycles;
    let at, moved, things;
    try {
      ({ at, moved, things } = motionFor(M, source.name));
    } catch (e) {
      err(source.ln, e.message);
    }
    if (source.cut) at = startLater(at, source.cut, source.shift);
    const K = clip.pace?.k;
    if (K && (K[0][0] > 0 || Math.abs(K.at(-1)[0] - clip.dur) > 1e-3))
      err(clip.pace.ln, `pace must run from 0 to the clip end ${+clip.dur.toFixed(3)}`);
    if (K && K.at(-1)[1][0] > dur + 1e-3) err(clip.pace.ln, `the motion is only ${+dur.toFixed(3)}s long`);
    const time = K ? paceCurve(K) : t => (t / clip.dur) * dur;
    if (clip.calm)
      at = calmed(
        M,
        at,
        one,
        clip.calm.map(q => ({ a: time(q.a) % one, b: time(Math.min(clip.dur, q.b)) % one || one, k: q.k })),
      );
    // Das letzte Bild einer Schleife bleibt das Endbild der Quelle
    const read = (s, t) => {
      const k = Math.min(source.cycles - 1, Math.floor(s / one + 1e-9));
      const now = at(Math.min(one, Math.max(0, s - k * one)), move.lift?.(t));
      return motionPose(nodes, source.yaw ? turned(now) : now);
    };
    // Die ganze Bewegung um die Startstelle der Hüfte drehen
    const turned = ({ W, p }) => {
      const q = qaxis([0, 1, 0], source.yaw),
        c = (move.pivot ??= at(0).p.hips),
        about = v => add([c[0], 0, c[2]], qrot(q, [v[0] - c[0], v[1], v[2] - c[2]])),
        each = (o, f) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]));
      return { W: each(W, v => qmul(q, v)), p: each(p, about) };
    };
    const body = t =>
      clip.blow?.skip ? blowPose(clip.blow, dur, time, s => read(s, t))(t) : read(time(t), t);
    if (clip.blow) clip.blow.time = time;
    // Eine fertige Datei kann neben der Figur auch Teile bewegen
    const others = M.things?.length && !moved ? M.things.map(x => x && by[x]) : null,
      pose = t => {
        if (others)
          things(Math.min(dur, Math.max(0, time(t)))).forEach((o, i) => {
            const n = others[i];
            if (n) S[n.i].base = { q: o.q, d: sub(o.p, n.rest) };
          });
        return body(t);
      };
    const move = { pose, time, moved };
    return move;
  }
  // Hand oder Fuß einer fertigen Bewegung um die nötige Strecke verschieben. Ohne Abstand zum Ziel ändert sich nichts.
  // Die Hand bleibt am Unterarm, wie sie ist. Der Fuß behält seine Lage im Raum (keepTurn).
  // share = Anteil auf dem Weg dorthin, damit sich der Oberarm nicht gleich im ersten Bild mitdreht.
  // Bei weiten Wegen gilt mit `pole` zunehmend diese Richtung für den Ellbogen, denn die alte Beugeebene passt dort nicht mehr.
  // Von a nach b um die Achse drehen. Gemischte Richtungen würden umschlagen, wenn sie fast entgegengesetzt sind.
  function swingTo(a, b, axis, u) {
    return qrot(qaxis(axis, (Math.atan2(dot(cross(a, b), axis), dot(a, b)) / D) * u), a);
  }
  function nudge(n, tip, target, weight, keepTurn, pole, share = 1, body) {
    const b = nodes[n.parent],
      a = nodes[b.parent],
      tipNow = () => add(P(n.i), qrot(W(n.i), tip)),
      from = tipNow(),
      want = mix(from, target, weight);
    if (dist(from, want) < 1e-6) return 0;
    const A = P(a.i),
      B = P(b.i),
      C = keepTurn ? P(n.i) : from,
      L1 = dist(A, B),
      L2 = dist(B, C),
      to = sub(add(C, sub(want, from)), A),
      far = clamp(len(to), Math.abs(L1 - L2) * 1.02, (L1 + L2) * 0.9995),
      dir = norm(to),
      old = norm(sub(C, A)),
      flat = (v, along) => sub(v, mul(along, dot(v, along))),
      natural = norm(flat(qrot(F.X[a.i], [0, 0, n.name[0] === 'h' ? -1 : 1]), old)),
      own = flat(sub(B, A), old),
      // Ein fast gestrecktes Glied hat keine eigene Beugeebene, dann gilt die des Gelenks
      stiff = 1 - sm(0, 0.12 * L1, dot(own, natural)),
      kept = norm(flat(qrot(qfromto(old, dir), add(own, mul(natural, 0.12 * L1 * stiff))), dir)),
      far1 = pole ? Math.max(pole.firm ?? 0, sm(0.25 * (L1 + L2), 0.7 * (L1 + L2), dist(want, from))) : 0,
      straight = body
        ? sm(0, 0.35, weight)
        : pole
          ? Math.min(share, sm(0, 0.1 * (L1 + L2), dist(want, from)))
          : 0,
      c = clamp((L1 * L1 + far * far - L2 * L2) / (2 * L1 * far), -1, 1),
      side = body
        ? norm(
            mix(
              kept,
              body.elbow(n.name.at(-1), A, dir, L1 * c, L1 * Math.sqrt(1 - c * c), kept, want),
              weight,
            ),
          )
        : far1
          ? pole.firm
            ? swingTo(kept, norm(flat(pole(dir), dir)), dir, far1)
            : norm(flat(mix(kept, norm(flat(pole(dir), dir)), far1), dir))
          : kept,
      B1 = add(A, add(mul(dir, L1 * c), mul(side, L1 * Math.sqrt(1 - c * c)))),
      Q1 = qfromto(norm(sub(B, A)), norm(sub(B1, A))),
      Q2 = qfromto(norm(qrot(Q1, sub(C, B))), norm(sub(add(A, mul(dir, far)), B1))),
      Xb = qmul(Q2, qmul(Q1, F.X[b.i])),
      Xn = F.X[n.i];
    let Xa = qmul(Q1, F.X[a.i]);
    if (straight) {
      // Der Oberarm dreht sich mit, damit der Ellbogen nur beugt und nicht seitlich knickt
      const d = qrot(qinv(Xa), sub(add(A, mul(dir, far)), B1)),
        bent = Math.hypot(d[0], d[2]) / L2,
        bends = n.name[0] === 'f' ? -1 : 1; // das Knie beugt nach hinten, der Ellbogen nach vorn
      // Ist der Arm fast gestreckt, gibt die Beugeebene die Drehung vor, sonst verdreht sich der Unterarm gegen den Oberarm
      const flat = qrot(qinv(Xa), mul(side, -1)),
        sure = sm(0.03, 0.2, bent),
        long = Math.hypot(d[0], d[2]) || 1,
        [u, v] = pole ? [0, 2].map(k => lerp(flat[k], d[k] / long, sure)) : [d[0], d[2]];
      Xa = qmul(Xa, qaxis([0, 1, 0], (Math.atan2(bends * u, bends * v) / D) * straight * (pole ? 1 : sure)));
      if (body && a.lim) {
        const twist = nearLimits(a, figAngles(a, qmul(qinv(F.X[a.parent]), Xa)))[2];
        const correction = clamp(twist, ...a.lim[2]) - twist;
        Xa = qmul(Xa, qaxis([0, 1, 0], clamp(correction, -7, 7) * a.sign[2] * straight));
      }
    }
    S[a.i].q = qnorm(qmul(qinv(F.X[a.parent]), Xa));
    S[b.i].q = qnorm(qmul(qinv(Xa), Xb));
    if (keepTurn) S[n.i].q = qnorm(qmul(qinv(Xb), Xn));
    for (const j of [a, b, n]) S[j.i].edited = true;
    fk(a.i);
    return dist(want, tipNow());
  }
  // Eine aufgestützte Hand liegt flach: Handfläche nach unten, Finger über das Hindernis, Handgelenk so hoch, dass nichts darin steckt
  function layHand(n, target, w, pole) {
    const c = clip.climb,
      side = n.name.at(-1),
      own = palmFrame(by, side, M.scale, 0, M.external),
      parts = [n, ...fingers[side]],
      // Finger nach drüben und etwas nach außen, die ganze Zeit gleich, auch wenn der Körper darüber hinweggeht
      out = norm(add(c.face, mul(cross([0, 1, 0], c.face), side === 'l' ? 0.3 : -0.3))),
      turn = qfromto(own.out, out),
      palm = qrot(turn, own.palm),
      X = qmul(qaxis(out, Math.atan2(dot(cross(palm, [0, -1, 0]), out), -palm[1]) / D), turn),
      lay = () => {
        // Die Drehung um die Längsachse macht der Unterarm, den Rest das Handgelenk, so weit es kann
        const fore = nodes[n.parent];
        const rel = qmul(qinv(F.X[fore.i]), X),
          roll = (2 * Math.atan2(rel[1], rel[3])) / D,
          Xf = qmul(F.X[fore.i], qaxis([0, 1, 0], roll - 360 * Math.round(roll / 360)));
        const e = nearLimits(fore, figAngles(fore, qnorm(qmul(qinv(F.X[fore.parent]), Xf))));
        if (fore.lim) e[2] = clamp(e[2], fore.lim[2][0] + 2, fore.lim[2][1] - 2);
        S[fore.i].q = figE(fore, e);
        fk(fore.i);
        const want = qmul(qinv(F.X[n.parent]), X),
          free = q =>
            !n.lim ||
            nearLimits(n, figAngles(n, q)).every((v, k) => v > n.lim[k][0] + 1 && v < n.lim[k][1] - 1),
          none = figE(n, [0, 0, 0]);
        let lo = 0,
          hi = 1;
        if (free(want)) lo = 1;
        else
          for (let k = 0; k < 9; k++) {
            const m = (lo + hi) / 2;
            if (free(slerp(none, want, m))) lo = m;
            else hi = m;
          }
        S[n.i].q = slerp(none, want, lo);
        S[n.i].edited = true;
        fk(n.i);
      };
    const chain = [nodes[nodes[n.parent].parent], nodes[n.parent], ...parts],
      old = chain.map(j => S[j.i].q ?? figE(j, S[j.i].a));
    for (const f of fingers[side]) S[f.i].q = qaxis(f.finger.axis, f.finger.lo);
    let miss = 0,
      up = 0;
    for (let k = 0; k < 3; k++) {
      miss = nudge(n, [0, 0, 0], add(target, [0, up, 0]), 1, false, pole, 3);
      lay();
      let low = 1e9;
      for (const m of parts) {
        const kid = m.finger && nodes.find(o => o.finger && o.parent === m.i),
          L = m.finger
            ? [
                {
                  p: qrot(
                    m.M ? qinv(m.M) : QI,
                    kid ? sub(kid.rest, m.rest) : mul(sub(m.rest, nodes[m.parent].rest), 0.85),
                  ),
                  r: m.thick ?? 0.006 * M.scale,
                },
              ]
            : (n.samples ?? []).map(q => ({ p: n.R ? qrot(n.R, q.p) : q.p, r: q.r }));
        for (const q of L) {
          const p = add(P(m.i), qrot(W(m.i), q.p)),
            z = dot(p, c.face);
          if (z + q.r > c.near && z - q.r < c.far) low = Math.min(low, p[1] - q.r);
        }
      }
      if (low > 1e8) break;
      up += c.top + 0.002 * M.scale - low;
    }
    if (w < 1) {
      chain.forEach((j, k) => {
        const q = S[j.i].q;
        S[j.i].q =
          k === 1
            ? figE(
                j,
                figAngles(j, old[k]).map((v, m) => lerp(v, figAngles(j, q)[m], w)),
              )
            : slerp(old[k], q, w);
      });
      fk(chain[0].i);
    }
    return miss;
  }
  // Knickt das Handgelenk beim Zugreifen zu weit, fasst die Hand Rundes von einer anderen Seite
  function turnGrip(h) {
    // Das erste Bild, in dem die Hand am Ziel ist. Dazwischen wäre sie noch unterwegs.
    const step = clip.dur / N,
      t0 = Math.min(Math.ceil(h.t0 / step - 1e-6) * step, clip.dur);
    h.turn = 0;
    h.tilt = undefined;
    h.wrist = null;
    h.idle = true;
    frame(t0, false);
    const loose = wristOf(h.h);
    h.idle = false;
    const arm = [h.h, nodes[h.h.parent], nodes[nodes[h.h.parent].parent]],
      excess = () =>
        arm.reduce((s, n) => {
          const a = nearLimits(n, S[n.i].q ? figAngles(n, S[n.i].q) : S[n.i].a);
          return s + a.reduce((q, v, k) => q + Math.max(0, n.lim[k][0] - v, v - n.lim[k][1]), 0);
        }, 0),
      over = () => {
        h.way = h.put = h.cling = h.start = h.from = h.base = null;
        h.extra = undefined;
        frame(t0, false);
        return excess();
      };
    if (h.place || h.grip.opposed?.own) {
      // Ganze Wege vergleichen, damit die Beugeebene nicht mitten im Griff wechselt.
      const [hand, elbow, shoulder] = arm,
        obstacles = nodes.filter(n => !n.fig && n.sdf),
        across = h.crossBody,
        routes = across
          ? [
              [32, 0.25, 0.2, 0.15],
              [20, 0.05, 0.24, 0.2],
              [42, 0.45, 0.16, 0.18],
              [25, -0.18, 0.22, 0.17],
              [0, 0.45, 0.26, 0.17],
            ]
          : [
              [0, 0.45, 0.04, 0.12],
              [0, 0.25, 0.06, 0.2],
              [12, 0.65, 0.1, 0.16],
              [-12, 0.2, 0.08, 0.19],
            ],
        penalty = (p, r, gap) => {
          let deep = r - gap(p);
          for (const n of flank) {
            if (n.name === 'spine2') continue;
            const local = qrot(qinv(W(n.i)), sub(p, P(n.i)));
            for (const o of n.segs) deep = Math.max(deep, r - roundCone(local, o.a, o.b, o.ra, o.rb));
          }
          return (1000 * Math.max(0, deep)) / M.scale;
        };
      let winner,
        least = Infinity;
      h.rise = Math.min(t0, across ? 0.85 : 0.65);
      for (const [yaw, width, side, lift] of routes) {
        h.route = { yaw, width, side, lift, angle: across ? (h.grip.opposed.ball ? 20 : 10) : 0 };
        let cost = over() * 5 + Math.abs(yaw) * 0.03;
        cost += (1000 * dist(P(hand.i), add(h.way.spot, h.way.move))) / M.scale;
        for (const u of [0.32, 0.5, 0.68, 0.84]) {
          if (cost >= least) break;
          const f = frame(t0 - h.rise * (1 - u), false),
            gap = surface(obstacles, f),
            A = P(shoulder.i),
            B = P(elbow.i),
            C = P(hand.i);
          cost +=
            penalty(B, 0.05 * M.scale, gap) +
            penalty(mix(A, B, 0.6), 0.05 * M.scale, gap) +
            penalty(mix(B, C, 0.6), 0.04 * M.scale, gap);
          for (const finger of ['index3.', 'thumb3.', 'middle2.', 'pinky3.']) {
            const tip = by[finger + hand.name.at(-1)];
            if (tip) cost += Math.max(0, 0.025 * M.scale - gap(P(tip.i))) * 1000;
          }
        }
        if (cost < least) {
          least = cost;
          winner = h.route;
        }
      }
      // Gleiche Griffachse vom Schließen bis zum Öffnen. Die Vorschau friert
      // die Hand-Objekt-Transformation wie der spätere Aufnahmedurchlauf ein.
      const end = Math.floor(h.t1 / step + 1e-6) * step,
        o = h.grip.opposed,
        [x, , z] = h.n.geo.ext,
        axes = o.ball || o.own ? [false] : [x < z, x >= z].filter(lateral => (lateral ? x : z) <= 0.075 * M.scale),
        i = hand.i,
        j = h.n.i,
        samples = [
          t0 - 0.25 * h.rise,
          t0,
          ...[0.18, 0.38, 0.55, 0.72, 0.9, 1].map(u => lerp(t0, end, u)),
          end + 0.1,
          end + 0.38,
          end + 0.65,
        ].filter(t => t >= 0 && t <= clip.dur);
      let minimum = Infinity,
        chosen = winner;
      // Eine eigene Figur darf auch schräg zufassen, wenn sich der Arm sonst überdreht
      for (const swings of o.own
        ? [
            [0, 9, -9],
            [-18, 18, -30, 30],
          ]
        : [[0, 9, -9]]) {
        if (minimum < 1) break;
        for (const lateral of axes) {
          const preferred = across ? (o.ball ? 20 : lateral ? 6 : 10) : 0;
          for (const angle of swings.map(v => preferred + v)) {
            h.route = { ...winner, angle, lateral };
            let score = over() + 0.03 * Math.abs(angle - preferred) + (lateral !== (x < z) ? 2 : 0);
            const inv = qinv(W(i));
            h.rel = { W: qmul(inv, W(j)), p: qrot(inv, sub(P(j), P(i))) };
            h.start = { W: W(j), p: P(j) };
            for (const t of samples) {
              if (score >= minimum) break;
              frame(t, false);
              score += excess();
              if (t >= t0 && t <= end)
                score += 1000 * Math.max(0, dist(P(i), add(h.way.spot, h.way.move)) - 0.000001);
            }
            h.rel = null;
            if (score < minimum) {
              minimum = score;
              chosen = h.route;
            }
          }
        }
      }
      h.route = chosen;
    }
    let best = { cost: over(), turn: 0 };
    if (!h.grip.opposed && best.cost > 3 && /^(ball|cyl|cap|cone)$/.test(h.n.geo?.kind))
      for (const tilt of h.n.geo.kind === 'ball' ? [undefined, 0.97, 0.5, 0.25] : [undefined])
        for (const turn of [0, 25, -25, 50, -50, 75, -75, 100, -100]) {
          h.turn = turn;
          h.tilt = tilt;
          const cost = over() + 0.05 * Math.abs(turn) + (tilt ? 2 : 0);
          if (cost < best.cost - 1) best = { cost, turn, tilt };
        }
    h.turn = best.turn;
    h.tilt = best.tilt;
    over();
    h.seized = h.wrist;
    // Je weiter sich die Hand drehen muss, desto früher beginnt der Weg
    const swing = Math.max(
      ...wristOf(h.h).flatMap((a, k) => a.map((v, j) => (k && j < 2 ? 0 : Math.abs(v - loose[k][j])))),
    );
    h.rise = Math.max(h.route ? h.rise : 0.45, Math.min(swing / 170, 0.9, h.t0));
    h.way = h.put = h.cling = h.start = h.from = h.base = null;
    h.extra = undefined;
  }
  // `grab hand.r DING von-bis [to ORT]`: Die Hand kommt rechtzeitig zum Gegenstand, mit `to` trägt sie ihn dorthin und stellt ihn ab.
  // Davor und danach gibt der Arm den Umweg weich an die übrige Bewegung zurück.
  function reachHand(h, t, rec) {
    const step = clip.dur / N,
      first = Math.ceil(h.t0 / step - 1e-6) * step,
      last = Math.floor(h.t1 / step + 1e-6) * step,
      after = h.rel && t > first + 1e-6;
    if (h.fixed) {
      guideHand(h, 'way', t, rec, first, last, h.cling && t > first + 1e-6 ? 1 : false);
      if (t <= first + 1e-6) {
        const q = qinv(W(h.n.i));
        h.cling = { W: qmul(q, W(h.h.i)), p: qrot(q, sub(P(h.h.i), P(h.n.i))) };
      }
      return;
    }
    if (h.carry || h.flat) {
      guideHand(h, 'way', t, rec, first, last, after ? clamp((t - first) / (last - first), 0, 1) : false);
      return;
    }
    guideHand(h, 'way', t, rec, first, first, false);
    if (h.to && after) guideHand(h, 'put', t, rec, last, last, 1);
    if (!after || t > last + 1e-6 || !M.ground) return;
    // Was die Hand trägt, darf dabei nicht in den Boden tauchen
    const q = qmul(W(h.h.i), h.rel.W),
      at = add(P(h.h.i), qrot(W(h.h.i), h.rel.p)),
      low = Math.min(
        ...h.grip.parts.flatMap(k =>
          (k.samples ?? []).map(o => at[1] + qrot(q, add(sub(k.rest, h.n.rest), qrot(k.R, o.p)))[1] - o.r),
        ),
      );
    if (low < 0) nudge(h.h, [0, 0, 0], add(P(h.h.i), [0, -low, 0]), 1, true);
  }
  const spin = (j, q) => {
    S[j.i].q = qnorm(qmul(qmul(qinv(F.X[j.parent] ?? QI), q), F.X[j.i]));
    S[j.i].edited = true;
    fk(j.i);
  };
  // Wohin der Ellbogen zeigt, hängt davon ab, wohin der Arm zeigt: hängend nach hinten, nach vorn gestreckt nach unten, über Kopf nach vorn
  const elbowPole = (n, wide = 0.45, firm = 0) => {
    const upper = nodes[nodes[n.parent].parent],
      chest = by['clav.' + n.name.at(-1)]?.parent ?? upper.parent,
      left = n.name.at(-1) === 'l' ? 1 : -1;
    const pole = dir => {
      const X = F.X[chest],
        v = qrot(qinv(X), dir);
      return qrot(X, [left * wide, -0.8 * v[2] - 0.2, 0.8 * v[1] - 0.2]);
    };
    pole.firm = firm;
    return pole;
  };
  // Winkel von Handgelenk und Unterarm
  const wristOf = n =>
    [n, nodes[n.parent]].map(j => nearLimits(j, S[j.i].q ? figAngles(j, S[j.i].q) : S[j.i].a));
  // Hand um q drehen und um move verschieben, beides mit dem Anteil w. In grip.wrist steht die Haltung am Gegenstand.
  function placeHand(n, q, move, w, grip, before, even, wide, firm) {
    const fore = nodes[n.parent],
      upper = nodes[fore.parent];
    spin(n, slerp(QI, q, w));
    const miss = nudge(
        n,
        [0, 0, 0],
        add(P(n.i), mul(move, w)),
        1,
        true,
        elbowPole(n, wide, firm),
        (firm || grip.route ? 8 : 3) * w,
      ),
      // Die Drehung um die Längsachse gehört in den Unterarm, nicht ins Handgelenk
      X = F.X[n.i];
    let Xf = F.X[fore.i];
    // Bei starker Beugung konvergiert die Verteilung der Drehung langsamer.
    const opposed = grip.grip?.opposed;
    for (let k = 0; k < (opposed ? 12 : 4); k++) {
      const twist = figAngles(n, qnorm(qmul(qinv(Xf), X)))[2];
      if (opposed && Math.abs(twist) < 0.001) break;
      Xf = qmul(Xf, qaxis([0, 1, 0], n.sign[2] * twist));
    }
    S[fore.i].q = qnorm(qmul(qinv(F.X[upper.i]), Xf));
    fk(fore.i);
    const wrist = nearLimits(n, figAngles(n, qmul(qinv(F.X[fore.i]), X))),
      bow = nearLimits(fore, figAngles(fore, S[fore.i].q));
    if (w === 1) grip.wrist = { hand: wrist, twist: bow[2] };
    if (w < 1 && grip.wrist && even) {
      // Auf dem Weg hin und zurück drehen sich Unterarm und Handgelenk gleichmäßig zwischen ihrer Haltung vorher und der am Gegenstand
      S[fore.i].q = figE(fore, [bow[0], bow[1], lerp(before[1][2], grip.wrist.twist, w)]);
      S[n.i].q = figE(n, mix(before[0], grip.wrist.hand, w));
    } else S[n.i].q = qnorm(qmul(qinv(F.X[fore.i]), X));
    fk(fore.i);
    return miss;
  }
  // `ik Dolch.tip 1:POS 2:POS [aim x,y,z]`: Die Spitze der Waffe geht durch die Punkte, die Klinge zeigt vom Griff zur Spitze in Richtung aim.
  // Ohne aim zeigt sie wie bei einem Stich vom Schultergelenk zum Ziel. Der Rumpf geht mit, bevor der Arm ganz gestreckt ist.
  function leadTip(T, t, rec) {
    if (T.here && !T.home) return;
    // Beim Stich geht die Spitze das letzte Stück gerade in Richtung der Klinge, mit vollem Tempo bis zum Halt, und ebenso wieder heraus
    const far = 0.3 * M.scale,
      quick = far / (9 * Math.sqrt(M.scale)),
      slow = 0.16,
      back = !T.stab
        ? 0
        : t < T.t0
          ? (far * Math.min(T.t0 - t, (clip.over?.tune?.near ?? 1.8) * quick)) / quick
          : t > T.t1
            ? far * (Math.min(t - T.t1, 2 * slow) / slow) ** 1.6
            : 0;
    if (T.wrist) {
      // Das Handgelenk dreht sich früher und langsamer hinein als der Arm, sonst knickt es kurz hin und her
      const [a, b] = T.wrist,
        k = T.t1 > T.t0 ? clamp((t - T.t0) / (T.t1 - T.t0), 0, 1) : 0,
        room = v => Math.max(T.fade ?? 0.25, Math.hypot(...v) / 90),
        u = Math.min(
          T.t0 > 0 ? smooth(clamp((t - T.t0) / Math.min(room(a), T.t0) + 1, 0, 1)) : 1,
          T.t1 < clip.dur - 1e-6
            ? smooth(clamp((T.t1 - t) / Math.min(room(b), clip.dur - T.t1) + 1, 0, 1))
            : 1,
        ),
        j = by['hand.' + T.n.blade.hand];
      if (u > 0) {
        const q = S[j.i].q ?? figE(j, S[j.i].a);
        S[j.i].q = figE(
          j,
          add(nearLimits(j, figAngles(j, q)), [lerp(a[0], b[0], k) * u, lerp(a[1], b[1], k) * u, 0]),
        );
        S[j.i].edited = true;
        fk(j.i);
      }
    }
    const fd = T.fade ?? 0.25,
      [on, off] = T.stab ? [T.t0 - quick, T.t1 + 0.6 * slow] : [T.t0, T.t1],
      w = smooth(
        Math.min(
          T.t0 > 0 ? clamp((t - on + fd) / fd, 0, 1) : 1,
          T.t1 < clip.dur - 1e-6 ? clamp((off + fd - t) / fd, 0, 1) : 1,
        ),
      );
    if (w <= 0) return;
    const { hand, axis, reach, at } = T.n.blade,
      n = by['hand.' + hand],
      fore = nodes[n.parent],
      upper = nodes[fore.parent],
      root = by.spine ?? by.spine1 ?? by['clav.' + hand] ?? upper,
      links = [],
      tip = add(at, mul(axis, reach)),
      goal = T.f(t),
      // Ohne `aim` zählt nur der Punkt, die Klinge behält ungefähr ihre Richtung
      loose = !T.stab && !T.aim && !T.dir,
      now = add(P(n.i), qrot(W(n.i), tip)),
      // Dann wandert das Ziel vom Ort der Spitze weich zum Punkt, so ist jede Haltung dazwischen schon ganz gelöst
      target = loose ? mix(now, goal, w) : back && T.dir ? sub(goal, mul(T.dir, back)) : goal,
      much = loose ? 1 : w;
    for (let j = n; ; j = nodes[j.parent]) {
      const h = j.parent;
      links.unshift({
        n: j,
        q: S[j.i].q ?? figE(j, S[j.i].a),
        off: qrot(qinv(W(h)), sub(P(j.i), P(h))),
        role:
          j === n ? 'hand' : j === fore ? 'fore' : j === upper ? 'upper' : /^(spine|clav)/.exec(j.name)?.[0],
      });
      if (j === root) break;
    }
    const h = root.parent,
      way = T.stab && T.dir ? T.dir : T.aim ? norm(T.aim) : T.dir ? T.dir : norm(sub(target, P(upper.i))),
      got = reachTip({
        links,
        W0: W(h),
        X0: F.X[h],
        p0: P(h),
        tip,
        axis,
        target,
        way,
        share: T.body ?? (clip.over?.blows ? 0.35 : 1), // in einer Posentabelle steht der Rumpf schon da
        scale: M.scale,
        last: Math.abs(t - T.last?.t) < 0.07 ? T.last.x : undefined,
        loose,
        firm: !!T.wrist,
      });
    T.last = { t, x: got.x };
    links.forEach(({ n: j, q }, k) => {
      // Scharniergelenke je Achse mischen, sonst knicken sie seitlich aus
      const angles = v => nearLimits(j, figAngles(j, v));
      S[j.i].q =
        much === 1
          ? got.Q[k]
          : j === fore
            ? figE(j, mix(angles(q), angles(got.Q[k]), much))
            : slerp(q, got.Q[k], much);
      S[j.i].edited = true;
    });
    fk(root.i);
    if (rec && w === 1) {
      if (got.miss > 0.003)
        note('REACH', T.n.name, t, got.miss, { d: sub(target, add(P(n.i), qrot(W(n.i), tip))) });
      if (T.aim && got.off > 15) note('AIM', T.n.name, t, got.off);
    }
  }
  // `grab hands DING von-bis [to ORT]`: Der Gegenstand folgt dem Körper, beide Hände liegen an seinen Seiten
  function liftHands(h, t, rec) {
    const i = h.n.i,
      hands = ['l', 'r'].map(c => by['hand.' + c]),
      spine = ['spine', 'spine1', 'spine2'].map(k => by[k]).filter(Boolean);
    S[i].world = null;
    fk(i);
    if (h.throws) {
      if (t > h.t0 + 1e-6) S[i].world = throwPose(h, t);
    } else if (t > h.t1 + 1e-6 && h.last) S[i].world = { W: h.last.W, p: h.to ?? h.last.p };
    else if (t > h.t0 + 1e-6) {
      S[i].world = liftPose(M, h, F, t);
      h.last = S[i].world;
    }
    fk(i);
    const near = h.t0 > 0 ? smooth(clamp((t - h.t0 + h.near) / h.near, 0, 1)) : 1,
      w = near * (1 - smooth(clamp((t - h.t1 - (h.throws ? 0.03 : 0.1)) / 0.6, 0, 1)));
    if (w <= 0) return;
    // Nach dem Abwurf schwingen die Hände aus und gehen auseinander, das Ding fliegt weiter
    const gone = h.throws && t > h.t1 + 1e-6 && S[i].world,
      open = gone ? 0.07 * M.scale * smooth(clamp((t - h.t1) / 0.12, 0, 1)) : 0;
    if (gone) {
      S[i].world = throwPose(h, t, true);
      fk(i);
    }
    const reach = n => {
        const a = nodes[nodes[n.parent].parent],
          spot = add(P(i), qrot(W(i), h.frame.grips[n.name.at(-1)].at));
        const q = sidePose(M, h, n.name.at(-1), F, sub(spot, P(a.i)));
        return open ? { ...q, p: add(q.p, mul(q.face, open)) } : q;
      },
      arm = n => {
        const b = nodes[n.parent];
        return dist(nodes[b.parent].rest, b.rest) + dist(b.rest, n.rest);
      },
      short = () =>
        Math.max(...hands.map(n => dist(P(nodes[nodes[n.parent].parent].i), reach(n).p) - 0.93 * arm(n)));
    // Reichen die Arme nicht, neigt sich der Rumpf
    // Nach oben hilft kein Vorbeugen: Dann bleibt der Rumpf gerade
    const under =
      dot([0, 1, 0], sub(mix(...hands.map(n => P(nodes[nodes[n.parent].parent].i)), 0.5), P(i))) / M.scale;
    if (gone ? h.deg > 0 : spine.length && under > -0.05 && short() > 0) {
      let turned = false;
      const old = spine.map(j => S[j.i].q ?? figE(j, S[j.i].a)),
        hips = by.hips,
        hip0 = S[hips.i].q ?? figE(hips, S[hips.i].a),
        d0 = S[hips.i].d ?? [0, 0, 0],
        a = P(spine[0].i),
        axis = norm(
          cross(sub(mix(...hands.map(n => P(nodes[nodes[n.parent].parent].i)), 0.5), a), sub(P(i), a)),
        ),
        feet = ['l', 'r'].map(c => {
          const n = by['foot.' + c],
            up = [nodes[nodes[n.parent].parent], nodes[n.parent]];
          return { n, p: P(n.i), X: F.X[n.i], up, q: up.map(j => S[j.i].q ?? figE(j, S[j.i].a)) };
        }),
        ahead = level(sub(P(i), P(hips.i))),
        // So weit können die Knie noch vor, bis sie an das Ding stoßen oder das Fußgelenk am Ende ist
        room = Math.max(
          0,
          Math.min(
            ...['l', 'r'].map(c => {
              const knee = P(by['knee.' + c].i),
                foot = P(by['foot.' + c].i);
              return Math.min(
                dot(sub(add(P(i), qrot(W(i), h.frame.mid)), knee), ahead) - h.frame.deep - 0.08 * M.scale,
                1.4 * (0.6 * dist(knee, foot) - dot(sub(knee, foot), ahead)),
              );
            }),
          ),
        ),
        // Die ersten 15 Grad beugt der Rücken, danach auch die Hüfte bei stehenden Füßen. Sie geht dabei auf das Ding zu.
        // Danach kommen die Schultern mit nach vorn und zuletzt geht es noch tiefer in die Knie
        clavs = hands.map(n => by['clav.' + n.name.at(-1)]).filter(Boolean),
        clav0 = clavs.map(j => S[j.i].q ?? figE(j, S[j.i].a)),
        lean = (deg, more = 0) => {
          const sink = 0.3 * M.scale * Math.max(0, more - 0.5),
            pull = 20 * Math.min(0.5, more);
          clavs.forEach((j, k) => (S[j.i].q = clav0[k]));
          const bend = 0.45 * Math.max(0, deg - 15);
          spine.forEach((j, k) => (S[j.i].q = old[k]));
          if (bend || sink || turned) {
            S[hips.i].q = hip0;
            S[hips.i].d = add(
              d0,
              add(mul(ahead, Math.min(0.005 * bend * M.scale, room)), [0, 0.001 * bend * M.scale - sink, 0]),
            );
            fk(hips.i);
            spin(hips, qaxis(axis, bend));
            // Die Knie zeigen dabei erst weiter dorthin, wohin der Clip sie stellt, und je tiefer es geht, desto mehr über die Füße
            const over = 0.999 * smooth(clamp(bend / 14, 0, 1));
            for (const { n, p, X, up, q } of feet) {
              up.forEach((j, k) => (S[j.i].q = q[k]));
              fk(up[0].i);
              nudge(
                n,
                [0, 0, 0],
                p,
                1,
                true,
                over && Object.assign(() => qrot(X, [0, 0, 1]), { firm: over }),
                over,
              );
              S[n.i].q = qmul(qinv(F.X[n.parent]), X);
              fk(n.i);
            }
            turned = true;
          } else fk(spine[0].i);
          spine.forEach(j => spin(j, qaxis(axis, (deg - bend) / spine.length)));
          if (pull)
            hands.forEach(n => {
              const j = by['clav.' + n.name.at(-1)],
                upper = j && nodes[nodes[n.parent].parent];
              if (!j) return;
              const out = sub(P(upper.i), P(j.i)),
                turn = cross(out, sub(reach(n).p, P(upper.i)));
              if (len(turn) < 1e-6) return;
              spin(j, qaxis(norm(turn), pull));
              if (!j.lim) return;
              const was = nearLimits(j, figAngles(j, clav0[clavs.indexOf(j)]));
              S[j.i].q = figE(
                j,
                nearLimits(j, figAngles(j, S[j.i].q)).map((v, k) =>
                  clamp(v, Math.min(j.lim[k][0], was[k]), Math.max(j.lim[k][1], was[k])),
                ),
              );
              fk(j.i);
            });
        };
      let lo = 0,
        hi = 70 * smooth(clamp((under + 0.05) / 0.25, 0, 1));
      if (gone) hi = h.deg;
      else
        for (let k = 0; k < 9; k++) {
          const deg = (lo + hi) / 2;
          lean(deg);
          if (short() > 0) lo = deg;
          else hi = deg;
        }
      let more = gone ? (h.more ?? 0) : 0;
      if (!gone && hi > 0) {
        lean(hi);
        if (short() > 0) {
          let a = 0,
            b = 1;
          for (let k = 0; k < 7; k++) {
            const m = (a + b) / 2;
            lean(hi, m);
            if (short() > 0) a = m;
            else b = m;
          }
          more = b;
        }
      }
      lean(hi * w, more * w);
      h.deg = hi;
      h.more = more;
    } else h.deg = h.more = 0;
    // Über dem Kopf zeigen die Ellbogen nach vorn, sonst zur Seite
    const // Beim Werfen gilt die Richtung des Ellbogens durchgehend. Sonst springt er, sobald die Hände des Clips in die Nähe kommen.
      firm = h.throws ? smooth(clamp((t - h.tw + 0.6) / 0.5, 0, 1)) * Math.min(1, 2.5 * w) : 0,
      broad = h.frame.grips.l.wide - 0.5 * dist(by['arm.l'].rest, by['arm.r'].rest),
      // Um ein breites Ding herum gehen die Ellbogen weiter nach außen
      bowed = lerp(0.8 + 0.8 * clamp(broad / (0.12 * M.scale), 0, 1), 0.35, h.over ? firm : 0);
    hands.forEach((n, k) => {
      const b = nodes[n.parent],
        a = nodes[b.parent],
        before = wristOf(n),
        old = [a, b, n].map(j => S[j.i].q ?? figE(j, S[j.i].a));
      let to = reach(n);
      // Erst hinreichen, dann zeigt sich, woher der Unterarm kommt
      nudge(n, [0, 0, 0], to.p, 1, true, elbowPole(n, bowed, firm));
      to = sidePose(M, h, n.name.at(-1), F, sub(P(n.i), P(b.i)));
      if (open) to.p = add(to.p, mul(to.face, open));
      [a, b, n].forEach((j, m) => (S[j.i].q = old[m]));
      fk(a.i);
      if (gone) {
        // Ausschwingen mit leicht gebeugtem Arm
        const d = sub(to.p, P(a.i)),
          most = 0.92 * arm(n);
        if (len(d) > most) to.p = add(P(a.i), mul(norm(d), most));
      }
      // Von der Seite heran und wieder weg, nicht durch die Kiste
      const move = add(sub(to.p, P(n.i)), mul(to.face, 0.45 * (1 - w) * M.scale));
      if (M.ground && w > 0.02 && w < 1) {
        // Auf dem Weg hinunter bleiben hängende Finger über dem Boden
        const out = palmFrame(by, n.name.at(-1), M.scale, 0, M.external).out,
          hang = q => Math.max(0, -qrot(q, out)[1]),
          need = 0.12 * handLong(M, n) + handLong(M, n) * lerp(hang(W(n.i)), hang(to.W), w),
          gap = need - (P(n.i)[1] + move[1] * w);
        if (gap > 0) move[1] += (gap * smooth(clamp(w / 0.3, 0, 1))) / w;
      }
      const grip = (h.sides ??= [{}, {}])[k],
        miss = placeHand(n, qnorm(qmul(to.X, qinv(F.X[n.i]))), move, w, grip, before, true, bowed, firm);
      if (rec && w === 1 && !gone && miss > 0.003)
        note('REACH', n.name, t, miss, { d: mul(norm(move), miss) });
    });
    if (gone) {
      S[i].world = gone;
      fk(i);
    } else kneesIn();
    heelsUp();
  }
  // Tief in der Hocke hebt sich die Ferse, sobald das Fußgelenk nicht weiter beugt. Der Ballen bleibt stehen.
  function heelsUp() {
    for (const c of 'lr') {
      const n = by['foot.' + c],
        toe = by['toe.' + c];
      if (!n?.lim || !toe) continue;
      const flex = () => nearLimits(n, figAngles(n, S[n.i].q ?? figE(n, S[n.i].a)))[0],
        most = n.lim[0][1] - 3;
      if (flex() <= most || P(toe.i)[1] > toe.rest[1] + 0.05 * M.scale) continue;
      const ball = P(toe.i),
        from = P(n.i),
        X = F.X[n.i],
        toeX = F.X[toe.i],
        side = norm(level(qrot(X, [1, 0, 0]))),
        lift = deg => {
          const Q = qaxis(side, deg);
          nudge(n, [0, 0, 0], add(ball, qrot(Q, sub(from, ball))), 1, true);
          S[n.i].q = qmul(qinv(F.X[n.parent]), qmul(Q, X));
          fk(n.i);
        };
      let lo = 0,
        hi = 50;
      for (let k = 0; k < 7; k++) {
        const m = (lo + hi) / 2;
        lift(m);
        if (flex() > most) lo = m;
        else hi = m;
      }
      lift(hi);
      S[toe.i].q = qmul(qinv(F.X[n.i]), toeX);
      S[toe.i].edited = true;
      fk(toe.i);
    }
  }
  // Dicke von Arm und Bein um den Knochen
  function girth(n, end) {
    if (n.girth) return n.girth;
    const u = norm(sub(end.rest, n.rest)),
      L = (n.samples ?? []).map(q => {
        const p = n.R ? qrot(n.R, q.p) : q.p;
        return len(sub(p, mul(u, dot(p, u)))) + q.r;
      });
    L.sort((a, b) => a - b);
    return (n.girth = L.length ? L[Math.floor(0.8 * L.length)] : 0.06 * M.scale);
  }
  // Tief in der Hocke gehen die Knie zwischen die Arme, statt in ihnen zu stecken. Die Füße bleiben, wo sie sind.
  function kneesIn() {
    const s = M.scale,
      side = level(qrot(W(by.hips.i), [1, 0, 0])),
      ahead = [-side[2], 0, side[0]];
    for (const c of 'lr') {
      const L = c === 'l' ? 1 : -1,
        [leg, knee, foot, a, b, n] = ['leg', 'knee', 'foot', 'arm', 'elbow', 'hand'].map(
          k => by[k + '.' + c],
        );
      if (!leg || !knee || !foot) continue;
      const line = [P(a.i), P(b.i), P(n.i)],
        X = F.X[foot.i],
        axis = norm(sub(P(foot.i), P(leg.i))),
        old = S[leg.i].q ?? figE(leg, S[leg.i].a),
        thick = Math.min(0.24 * s, Math.max(0.12 * s, girth(leg, knee) + girth(a, b) + 0.01 * s)),
        spots = () => [0.55, 0.7, 0.85, 1].map(u => L * dot(mix(P(leg.i), P(knee.i), u), side)),
        // Wie weit Knie und Oberschenkel ausweichen müssen, damit sie nicht im Arm stecken
        need = [0.55, 0.7, 0.85, 1].map(u => {
          const p = mix(P(leg.i), P(knee.i), u);
          return Math.max(
            0,
            ...[0, 1].map(j => {
              const [A, B] = [line[j], line[j + 1]],
                h = Math.max(1e-4, A[1] - B[1]),
                q = mix(A, B, clamp((A[1] - p[1]) / h, 0, 1)),
                d = sub(q, p),
                near =
                  (1 - smooth(clamp((Math.abs(dot(d, ahead)) - 0.06 * s) / (0.12 * s), 0, 1))) *
                  (1 - smooth(clamp((Math.abs(d[1]) - 0.03 * s) / (0.1 * s), 0, 1)));
              return (thick - L * dot(d, side)) * near;
            }),
          );
        }),
        turn = deg => {
          S[leg.i].q = old;
          fk(leg.i);
          spin(leg, qaxis(axis, deg));
        };
      if (Math.max(...need) < 1e-3) continue;
      const at0 = spots();
      turn(5);
      // In welche Richtung sich das Bein dafür dreht. Die Knie stoßen dabei nicht aneinander.
      const spin1 = at0[3] > spots()[3] ? 1 : -1,
        mid = L * dot(P(by.hips.i), side),
        most = Math.max(0, at0[3] - mid - Math.max(0.075 * s, 0.95 * girth(knee, foot)));
      let lo = 0,
        hi = 45;
      for (let k = 0; k < 9; k++) {
        const m = (lo + hi) / 2;
        turn(spin1 * m);
        if (spots().some((x, k) => at0[k] - x < Math.min(need[k], most))) lo = m;
        else hi = m;
      }
      turn(spin1 * hi);
      S[foot.i].q = qmul(qinv(F.X[foot.parent]), X);
      S[foot.i].edited = true;
      fk(foot.i);
    }
  }
  // Vorab messen: wo das Ding steht, wohin der Körper es trägt und wie lange Anheben und Absetzen dauern
  function prepareLift(h) {
    h.idle = true;
    h.last = h.sides = h.endA = null;
    h.own = false;
    S[h.n.i].world = null;
    const at = t => frame(clamp(t, 0, clip.dur), false);
    if (h.throws) {
      h.size = M.scale;
      h.pace = motion?.time;
      h.near = Math.min(0.7, Math.max(0.3, h.t0));
      prepareThrow(M, h, at);
      h.idle = false;
      if (h.t0 > 0) at(h.t0);
      return;
    }
    const f0 = at(h.t0);
    h.frame = liftFrame(M, h, f0);
    if (clip.motion) {
      // Führt der Clip die Hände schon vor dem Körper zusammen, bleibt das Ding zwischen ihnen
      const need = h.frame.grips.l.wide + h.frame.grips.r.wide;
      let good = 0;
      for (let k = 0; k <= 10; k++) {
        const q = carryPoint(M, h, at(lerp(h.t0, h.t1, k / 10)), true);
        if (q.front > 0.12 * M.scale && Math.abs(q.wide - need) < 0.4 * M.scale) good++;
      }
      h.own = good >= 7;
    }
    const f = at(h.t0),
      A = carryPoint(M, h, f, h.own),
      c = add(f.p[h.n.i], qrot(f.W[h.n.i], h.frame.mid)),
      time = y => bow(clamp((0.86 * M.scale - y) / (0.735 * M.scale), 0, 1));
    h.start = { W: f.W[h.n.i], c, A: A.p, yaw: Math.atan2(A.z[0], A.z[2]) / D };
    h.up = time(c[1]).up;
    h.near = Math.min(0.55 + 0.7 * (time(c[1]).down - 0.45), Math.max(0.3, h.t0)); // aus der Hocke kommen die Hände schon beim Beugen nach vorn
    h.down = h.to ? time(h.to[1] + h.frame.mid[1]).down : 0.5;
    Object.assign(h, h.to ? squeeze(h.up, h.down, h.t1 - h.t0 - 0.17) : { top: 1 });
    if (h.to) h.endA = carryPoint(M, h, at(h.t1), h.own).p;
    const end = Math.min(h.t1, clip.dur),
      count = Math.max(2, Math.ceil((end - h.t0) * 30) + 1),
      fps = (count - 1) / Math.max(end - h.t0, 1e-3),
      gaps = Array.from({ length: count }, (_, k) => kneeGap(M, h, at(h.t0 + k / fps), h.t0 + k / fps));
    h.push = { fps, k: calm(gaps, 1 / fps) };
    h.idle = false;
    if (h.t0 > 0) at(h.t0); // Haltung der Handgelenke beim Zugreifen
    h.last = null;
  }
  // Ein Weg der Hand: bei from ist sie am Ziel, ab until gibt sie ihn zurück. on = Fortschritt beim Tragen, sonst false.
  function guideHand(h, key, t, rec, from, until, on) {
    const n = h.h,
      fore = nodes[n.parent],
      upper = nodes[fore.parent],
      spine = ['spine', 'spine1', 'spine2'].map(k => by[k]).filter(Boolean),
      arm = dist(upper.rest, fore.rest) + dist(fore.rest, n.rest),
      carry = on !== false,
      rise = key === 'put' ? 0.6 : (h.rise ?? 0.45),
      near = from > 0 ? smooth(clamp((t - from + rise) / rise, 0, 1)) : 1,
      // Je weiter der Umweg war, desto länger dauert der Rückweg
      home = h[key] ? clamp(0.35 + 1.3 * len(h[key].move), 0.4, 0.9) : 0.4,
      // Vom abgestellten Gegenstand löst sich die Hand erst, dann schwingt der Arm zurück
      frees = until > from || key === 'put',
      w = near * (1 - smooth(clamp((t - until - (frees ? 0.12 : 0)) / home, 0, 1)));
    if (w <= 0) return;
    // Der Rumpf neigt sich mit, wenn der Arm allein nicht reicht
    const clav = by['clav.' + n.name.at(-1)],
      left = n.name.at(-1) === 'l' ? 1 : -1,
      pole = elbowPole(n),
      lean = (axis, deg, side) => {
        spine.forEach(j => spin(j, qaxis(axis, deg / spine.length)));
        if (clav && side) spin(clav, qaxis(side, Math.min(14, 0.8 * deg)));
      },
      saved = () => {
        const L = [...spine, clav, upper, fore, n].filter(Boolean),
          q = L.map(j => S[j.i].q ?? figE(j, S[j.i].a));
        return () => {
          L.forEach((j, k) => (S[j.i].q = q[k]));
          fk((spine[0] ?? upper).i);
        };
      },
      // Lage der Hand am Gegenstand. Wie sie zum Unterarm steht, zeigt sich erst, wenn der Arm dorthin greift.
      goal = () => {
        if (carry && h.fixed) return clingPose(h, { W: nodes.map((_, i) => W(i)), p: F.p }, M.scale);
        // Eine Kugel darf beim Ablegen liegen, wie es der Hand passt
        const roll = key === 'put' && h.n.geo?.kind === 'ball';
        if (carry && h.flat)
          return levelPose(h, { p: P(by.hips.i), W: W(by.hips.i) }, t - h.t0, h.t1 - t, M.scale);
        if (carry && !roll) return carryPose(h, on, M.scale, P(upper.i));
        const back = saved();
        nudge(n, h.grip.tip, roll ? h.to : add(P(h.n.i), qrot(W(h.n.i), h.grip.mid)), 1, false, pole);
        const pose = gripPose(M, h, F, roll && h.to);
        back();
        return pose;
      };
    const approach = h.route ? 1 - sm(from, from + (until - from) * 0.6, t) : 0;
    if (approach && h.route.yaw) lean([0, 1, 0], -left * h.route.yaw * approach * w);
    if (t <= until + 1e-6 || !h[key]) {
      const back = saved(),
        far = q => dist(P(upper.i), q.p) - 0.97 * arm;
      let q = goal(),
        deg = 0,
        axis,
        side;
      if (far(q) > 0 && spine.length) {
        const a = P(spine[0].i);
        axis = norm(cross(sub(P(upper.i), a), sub(q.p, a)));
        if (clav) side = norm(cross(sub(P(upper.i), P(clav.i)), sub(q.p, P(clav.i))));
        let lo = 0,
          hi = h.place ? 62 : 42;
        for (let k = 0; k < 9; k++) {
          deg = k ? (lo + hi) / 2 : hi;
          lean(axis, deg, side);
          const g = goal(),
            short = far(g);
          back();
          if (short > 0) lo = deg;
          else hi = deg;
          if (!k && short > 0) break;
        }
        deg = hi;
        lean(axis, deg, side);
        q = goal();
      }
      h[key] = {
        q: qnorm(qmul(q.X, qinv(F.X[n.i]))),
        move: sub(q.p, P(n.i)),
        t,
        spot: P(n.i),
        pace:
          h[key] && t - h[key].t > 1e-6 && t - h[key].t < 0.1
            ? mul(sub(P(n.i), h[key].spot), 1 / (t - h[key].t))
            : null,
        arc: q.arc ?? h[key]?.arc ?? h.way?.arc,
        axis,
        side,
        deg,
      };
      back();
    }
    const before = wristOf(n);
    // Nach dem Loslassen zählt der zuletzt nötige Umweg und klingt aus
    let { q, move, pace, arc, axis, side, deg } = h[key];
    if (deg) lean(axis, deg * w, side);
    // Abstand halten beim Hinreichen und nach dem Abstellen. Mit dem Gegenstand in der Hand geht es zuerst nach oben
    const up = v => [0, v * M.scale, 0],
      chest = F.X[clav?.parent ?? upper.parent],
      // Beim Griff quer vor den Körper muss der Arm seitlich ausweichen, bevor er sinkt.
      across = h.grip?.opposed && h.carry ? -left * qrot(qinv(chest), move)[0] : 0,
      outward = clamp((h.place ? 1 : 0.6) * across, 0.05 * M.scale, (h.place ? 0.6 : 0.35) * arm),
      ahead = qrot(chest, [left * outward, 0, 0.12 * M.scale]),
      way = key === 'put' && t < from ? up(0.1) : t <= from || frees ? arc : up(0.06);
    if (frees && t > until) {
      // Erst weg vom Gegenstand, dann zum Körper und zuletzt nach unten, damit die Hand nicht durch Tisch oder Geländer sinkt
      move = add(move, mul(add(way, up(0.05)), smooth(clamp((t - until) / 0.25, 0, 1))));
      if (!h.fixed) move = add(move, mul([ahead[0], 0, ahead[2]], 4 * (1 - w)));
      move = [move[0] * w, move[1] / Math.sqrt(w), move[2] * w];
      if (h.route) {
        const retreat = qrot(F.X[by.hips.i], [h.crossBody ? left * 0.24 : 0, 0, -0.13]);
        move = add(move, mul(add(retreat, [0, 0.22, 0]), M.scale * (1 - w)));
      }
    } else if (w < 1) {
      // Ein kleiner Umweg braucht keinen Bogen, sonst hebt sich die Hand vor oder nach dem Zugreifen noch einmal
      const arch =
        t > from
          ? sm(0.05 * M.scale, 0.25 * M.scale, len(move))
          : sm(0.03 * M.scale, 0.15 * M.scale, len(move));
      move = add(move, mul(way, 4 * (1 - w) * arch));
      if (approach) {
        const detour = qrot(chest, [left * h.route.side, 0, -0.045]);
        move = add(move, mul(add(detour, [0, h.route.lift, 0]), 4 * M.scale * (1 - w)));
      }
    }
    if (!frees && pace && t > until) {
      // Das Ding lag eben noch still: Die Hand nimmt das Tempo der Bewegung erst nach und nach auf
      const u = clamp((t - until) / 0.25, 0, 1);
      move = add(move, mul(pace, (-(t - until) * (1 - u) * (1 - u)) / w));
    }
    const width = approach ? lerp(0.45, h.route.width, approach) : 0.45;
    const miss = placeHand(n, q, move, w, h, before, key === 'way', width);
    if (rec && w === 1 && t < until + 1e-6 && miss > 0.003)
      note('REACH', n.name, t, miss, { d: mul(norm(move), miss) });
  }
  // Am hängenden Arm sinkt die Spitze der Waffe nach vorn unten
  const droop = (g, u) => {
    for (const w of M.held) {
      let X = QI;
      for (const n of [...'hips spine spine1 spine2 clav arm elbow'.split(' ')].map(
        k => by[k] ?? by[k + '.' + w.hand],
      ))
        if (n) X = qmul(X, figE(n, S[n.i].a));
      const down = qrot(X, [0, 1, 0])[1],
        a = S[by['hand.' + w.hand].i].a;
      const kind = clip.gait.kind,
        t = u * clip.dur,
        end = Math.max(clip.dur - 0.3, lerp(gait.impact ?? 0, clip.dur, 0.6)),
        // Schnelle Aktionen: am Anfang und Ende hängt die Waffe, dazwischen führt die Hand sie
        quick = /^(strike|hit|block|dodge|cast|jump)$/.test(kind),
        free = quick
          ? Math.max(1 - smooth(clamp(t / 0.2, 0, 1)), smooth(clamp((t - end) / (clip.dur - end), 0, 1)))
          : smooth(clamp((down - 0.3) / 0.68, 0, 1)),
        arm = S[by['arm.' + w.hand].i].a;
      a[0] -= 28 * free;
      arm[1] += clip.gait.opt.word === 'kick' ? 14 - 8 * free : 6 * free; // Abstand zum Bein
      if (!gait.act) arm[0] *= 1 - 0.35 * free; // mit Last schwingt der Arm weniger
    }
  };
  const smooth = v => v * v * (3 - 2 * v);
  const knuckles = n => {
    const c = n.name.at(-1),
      L = ['index1.', 'middle1.'].map(f => by[f + c]).filter(Boolean);
    return L.length
      ? sub(
          mul(
            L.reduce((s, f) => add(s, f.rest), [0, 0, 0]),
            1 / L.length,
          ),
          n.rest,
        )
      : qrot(qinv(n.M), [0, -0.085 * M.scale, 0]);
  };
  // Blick: der Kopf dreht zuerst, Hals und Brust folgen und nehmen einen Teil der Drehung ab
  const TORSO = M.beast ? [] : ['spine', 'spine1', 'spine2'].filter(k => by[k]),
    NECK = nodes.filter(n => n.fig && /^neck\d?$/.test(n.name)).map(n => n.name);
  function lookAt(T, t, rec) {
    const head = by.head,
      angles = v => [Math.atan2(v[0], v[2]) / D, Math.asin(clamp(v[1] / (len(v) || 1), -1, 1)) / D],
      wrapped = a => ((((a + 180) % 360) + 360) % 360) - 180,
      ahead = [0, 0, 1],
      [now, up] = angles(qrot(F.X[head.i], ahead)),
      [front] = angles(qrot(F.X[by.hips.i], ahead)),
      eyes = P(head.i),
      goals = T.goals,
      fade = T.fade ?? 0.5,
      aim = goals.map(q => {
        const [yaw, pitch] = q.at ? angles(sub(q.at(), eyes)) : [front + q.v.deg[0], q.v.deg[1] ?? up],
          side = wrapped(yaw - front),
          most = M.beast ? 80 : 105;
        if (rec && t >= q.t0 && t <= q.t1 && Math.abs(side) > most + 3)
          note('AIM', 'head', t, Math.abs(side) - most);
        // Haben die Augen ein eigenes Ziel, dreht der Kopf nur so weit, wie sie es nicht allein schaffen
        const part = v => (T.eyes && M.face !== null ? v * clamp(0.25 + Math.abs(v) / 75, 0.25, 0.85) : v);
        return [part(front + clamp(side, -most, most) - now), part(clamp(pitch, -50, 50) - up)];
      }),
      // Anteil jedes Ziels zur Zeit t; folgt das nächste bald, geht der Blick direkt hinüber
      shares = t =>
        goals.map((q, i) => {
          const a = goals[i - 1],
            b = goals[i + 1],
            near = (x, y) => y.t0 - x.t1 < 2 * fade,
            rise = a && near(a, q) ? sm(a.t1, q.t0, t) : q.t0 > 0 ? sm(q.t0 - fade, q.t0, t) : 1,
            fall =
              b && near(q, b)
                ? 1 - sm(q.t1, b.t0, t)
                : q.t1 < clip.dur - 1e-6
                  ? 1 - sm(q.t1, q.t1 + fade, t)
                  : 1;
          return Math.min(rise, fall);
        }),
      sum = late => {
        const w = shares(t - late);
        return [0, 1].map(k => aim.reduce((s, a, i) => s + w[i] * a[k], 0));
      },
      turn = (n, a, b) => {
        if (Math.abs(a) + Math.abs(b) < 1e-4) return;
        const level = yawQ(now + a),
          Q = qmul(qaxis(qrot(level, [1, 0, 0]), -b), yawQ(a));
        S[n.i].q = qnorm(qmul(qinv(F.X[n.parent]), qmul(Q, F.X[n.i])));
        // Der Blick, den die Automatik dazugibt, verdreht den Hals nicht weiter als er kann
        if (T.auto && n.lim)
          S[n.i].q = figE(
            n,
            nearLimits(n, figAngles(n, S[n.i].q)).map((v, k) => clamp(v, ...n.lim[k])),
          );
        S[n.i].edited = true;
        fk(n.i);
      },
      late = 0.2 * fade,
      chest = sum(late),
      body = 0.28 * (T.body ?? 1),
      [yaw, pitch] = sum(0),
      // was die Brust noch nicht gedreht hat, fehlt nur, bis sie nachkommt
      rest = NECK.length ? 0.4 : 0;
    for (const k of TORSO) turn(by[k], (chest[0] * body) / TORSO.length, 0);
    for (const k of NECK)
      turn(by[k], (yaw * (TORSO.length ? 1 - body : 1) * rest) / NECK.length, (pitch * rest) / NECK.length);
    turn(head, yaw * (TORSO.length ? 1 - body : 1) * (1 - rest), pitch * (1 - rest));
  }
  // Nahe am Boden bleibt die Sohle waagerecht, soweit das Fußgelenk reicht. Wer den Fuß selbst dreht, behält seine Drehung.
  const turned = new Set(
    tracks.flatMap(T => (/^(key|expr)$/.test(T.type) ? (T.nodes ?? []) : [])).map(n => n?.name),
  );
  function levelSole(n, target) {
    if (turned.has(n.name)) return;
    const w = 1 - sm(0.12 * M.scale, 0.4 * M.scale, target[1] - n.rest[1]);
    if (w <= 0) return;
    const ahead = qrot(F.X[by.hips.i], [0, 0, 1]),
      flat = qmul(qinv(F.X[n.parent]), yawQ(Math.atan2(ahead[0], ahead[2]) / D)),
      // Beugung bleibt ungekürzt wie bei `plant`: Sonst kippt in tiefer Hocke die Sohle in den Boden, und LIMIT nennt die Ursache nicht
      a = figAngles(n, flat).map((v, k) => (k ? clamp(v, ...n.lim[k]) : v));
    S[n.i].q = slerp(S[n.i].q ?? figE(n, S[n.i].a), figE(n, a), w);
    fk(n.i);
  }
  const boxIK = clip.bodyIK && get(clip.bodyIK.part, clip.bodyIK.ln);
  if (
    boxIK &&
    (!clip.motion ||
      M.beast ||
      !by.hips ||
      !by.head ||
      boxIK.geo?.kind !== 'box' ||
      !boxIK.sdf ||
      ['l', 'r'].some(
        c =>
          !by['leg.' + c] ||
          !by['knee.' + c] ||
          !by['foot.' + c] ||
          !tracks.some(T => T.type === 'ik' && !T.soft && !T.palm && !T.fist && T.n?.name === 'hand.' + c),
      ))
  )
    err(clip.bodyIK.ln, 'bodyik requires a biped motion, a box and ik hand.l and hand.r');
  const releaseIK = boxIK && clip.drops.find(d => d.n === boxIK)?.t;
  const frame = (t, rec) => {
    F = { W: [], p: [], X: [] };
    const u = clip.loop ? (t / clip.dur) % 1 : Math.min(t / clip.dur, 1),
      scope = name =>
        name === 't'
          ? t
          : name === 'u'
            ? t / clip.dur
            : name === 'dur'
              ? clip.dur
              : (() => {
                  const n = by[name];
                  if (!n) throw new RigError(`expression: "${name}" does not exist`);
                  return S[n.i].v ?? 0;
                })();
    let g;
    const source = motion?.pose(t);
    if (source) nodes.forEach((n, i) => source[i] && (S[i] = { a: [0, 0, 0], ...source[i] }));
    else if (M.figure)
      for (const n of nodes)
        if (n.fig)
          S[n.i] = {
            a: n.name.startsWith('arm.')
              ? [2, 9, 6]
              : n.name.startsWith('elbow.')
                ? [8, 0, 0]
                : n.X0
                  ? [...n.a0]
                  : [0, 0, 0],
            d: [0, 0, 0],
            q: null,
          };
    if (gait) {
      g = gait.pose(u);
      for (const [k, a] of Object.entries(g.angles))
        if (by[k])
          S[by[k].i].a = g.air > 0 && by[k].lim ? a.map((v, j) => clamp(v, ...by[k].lim[j])) : [...a];
      if (M.held.length) droop(g, u);
      if (gait.lag) {
        // Die Masse der Waffe zieht am Handgelenk
        const h = by['hand.' + (clip.gait.opt.hand ?? 'r')],
          a = figAngles(h, qmul(gait.lag(u * clip.dur), figE(h, S[h.i].a)));
        S[h.i].a = a.map((v, j) => clamp(v, ...h.lim[j]));
      }
      S[by.hips.i].d = [g.hipX, g.hipY + hipBase * (1 - (g.air ?? 0)), g.hipZ ?? 0];
      for (const [k, d] of Object.entries(g.shift ?? {}))
        S[(by[k] ?? by[k.replace('clav', 'arm')]).i].d = [...d];
    }
    if (by['eye.l']) {
      const v = Math.max(lids(t), sm(0.25, 0.9, g?.nod ?? 0), gait?.falls || g?.limp ? sm(0.62, 0.85, u) : 0);
      for (const c of 'lr') S[by['eye.' + c].i].a = [96 * v, 0, 0];
    }
    if (M.beast?.wings)
      for (const c of 'lr') {
        const T = tracks.find(T => T.fold === c),
          f = T ? clamp(T.f(t)[0], 0, 1) : g ? (g.fold?.[c] ?? g.fold) : 1;
        if (f != null) 
          for (const [k, a] of Object.entries(foldAngles(f))) if (by[k + '.' + c]) S[by[k + '.' + c].i].a = [...a];
      }
    // Auf einer fertigen Bewegung hält plant die Füße dort, wo der Clip sie hat
    const steps = {};
    if (source && tracks.some(T => T.type === 'plant')) {
      fk();
      for (const c of 'lr') {
        const i = by['foot.' + c].i;
        steps['foot.' + c] = { p: add(P(i), motion.feet?.[c](t) ?? [0, 0, 0]), X: F.X[i] };
      }
    }
    const grip = {},
      part = {};
    for (const T of tracks) {
      if (T.fold) continue;
      if (T.grip) {
        grip[T.grip] = T.f(t)[0];
        if (T.much) part[T.grip] = T.much(t)[0];
        continue;
      }
      if (T.type === 'key') for (const n of T.nodes) setCh(n, T.ch, T.f(t), T.plus, T.ln);
      if (T.type === 'expr') {
        const v = T.f(scope);
        if (!Number.isFinite(v)) err(T.ln, `expression is not a number at t=${t.toFixed(2)}`);
        for (const n of T.nodes) setCh(n, T.ch, [v / T.nodes.length], T.plus, T.ln);
      }
    }
    if (motion && clip.guard) for (const g of clip.guard) g.apply(t);
    clip.arms?.(t, setCh, motion && S);
    if (clip.climb?.apply) clip.climb.apply(t, setCh);
    if (clip.blow?.apply) clip.blow.apply(t);
    for (const [i, f] of wob)
      if (motion) S[i].q = qmul(S[i].q, figE(nodes[i], f(t)));
      else if (!S[i].q) S[i].a = add(S[i].a, f(t));
    if (march) {
      const m = march.body(clip.loop ? (t / clip.dur) % 1 : t / clip.dur),
        s = S[march.b.i];
      if (!tracks.some(T => T.nodes?.includes(march.b))) {
        s.d = [0, 0, 0];
        s.a = [0, 0, 0];
      }
      s.d = add(add(s.d, m.d), [0, 0, march.go(t)]);
      s.a = add(s.a, m.a);
    }
    if (rec)
      nodes.forEach((n, i) => {
        const s = S[i];
        if (!n.lim) return;
        if (s.v !== undefined) {
          const c = clamp(s.v, ...n.lim[0]);
          if (Math.abs(c - s.v) > 1e-4) {
            note('LIMIT', n.name, t, Math.abs(s.v - c), {
              v: s.v,
              lim: n.lim[0],
              u: n.joint === 'slide' ? 'm' : '°',
            });
            s.v = c;
          }
        } else
          s.a.forEach((v, k) => {
            const c = clamp(v, ...n.lim[k]);
            if (Math.abs(c - v) > 0.01) {
              note(
                'LIMIT',
                n.name + '.' + (n.fig ? ['flex', 'abd', 'twist'] : ['x', 'y', 'z'])[k],
                t,
                Math.abs(c - v),
                { v, lim: n.lim[k], u: '°' },
              );
              s.a[k] = c;
            }
          });
      });
    for (const c of 'lr') {
      const v = grip[c] ?? g?.grip?.[c],
        held = M.held.find(w => w.hand === c);
      if (held && grip[c] === undefined) {
        // In den eigenen Clips der Datei und in einer Posentabelle hält die Hand ihre Waffe schon
        if (clip.over?.blows || (held.root.inFile && clip.motion && !clip.motion.foreign)) continue;
        for (const n of fingers[c]) S[n.i].q = fingerTurn(n, held.fingers);
        continue;
      }
      if (v !== undefined)
        for (const n of fingers[c]) {
          const q = qaxis(n.finger.axis, lerp(n.finger.lo, n.finger.hi, clamp(v, 0, 1))),
            w = part[c] ?? 1;
          S[n.i].q = w >= 1 ? q : slerp(S[n.i].q ?? [0, 0, 0, 1], q, Math.max(0, w));
        }
    }
    fk();
    if (motion?.feet)
      for (const c of 'lr') {
        const n = by['foot.' + c],
          o = motion.feet[c](t),
          k = nodes[n.parent],
          a = nodes[k.parent],
          L = dist(a.rest, k.rest) + dist(k.rest, n.rest),
          far = dist(P(a.i), P(n.i)) / L;
        // Kurz vor der vollen Streckung gibt die Verschiebung weich nach, sonst schnappt das Knie in einem Bild durch
        let to = add(P(n.i), o);
        const want = dist(P(a.i), to) / L,
          most = 0.975,
          soft = want > most ? most + (1 - most) * (1 - Math.exp((most - want) / (1 - most))) : want;
        if (want > Math.max(far, soft)) to = add(P(a.i), mul(sub(to, P(a.i)), Math.max(far, soft) / want));
        nudge(n, [0, 0, 0], to, 1, true);
      }
    for (const T of tracks) if (T.type === 'look') lookAt(T, t, rec);
    if (g && gait.act) settle(g);
    if (g && !(g.air >= 1))
      for (const [k, c] of LEGS) {
        const air = (k === 'foot' ? g.feet : g.hands)[c].air ?? g.air ?? 0;
        if (air >= 1) continue;
        const ids = air > 0 ? CHAIN[k].map(x => by[x + '.' + c].i) : [],
          old = ids.map(i => figE(nodes[i], S[i].a)),
          miss = setFoot(g, c, k);
        if (air > 0) {
          ids.forEach((i, j) => {
            S[i].q = slerp(S[i].q ?? figE(nodes[i], S[i].a), old[j], air);
          });
          fk(ids[0]);
        }
        if (rec && miss > 0.003 && !gait.falls && !(air > 0)) note('REACH', k + '.' + c, t, miss);
      }
    if (g && M.beast) {
      const w = 1 - Math.min(1, 3 * Math.max(g.lie ?? 0, g.belly ?? 0));
      if (w > 0) for (const [k, c] of LEGS) clearFlank(k, c, w);
    }
    if (g?.belly > 0)
      for (const c of 'lr')
        for (const [k, ch] of [
          ['foot', ['leg', 'knee']],
          ['hand', ['arm', 'elbow']],
        ])
          for (let i = 0; i < 3; i++) {
            const y = lowest(ch.map(x => by[x + '.' + c])),
              j = ((ch[0] === 'arm' && by['clav.' + c]) || by[ch[0] + '.' + c]).i;
            if (y > -0.003) break;
            S[j].d = add(S[j].d ?? [0, 0, 0], [0, -1.05 * y, 0]);
            fk(j);
            setFoot(g, c, k);
          } // Schulter und Huefte weichen nach oben aus
    if (g?.nod > 0) {
      const N = GR.necks.filter(n => by[n] && n !== 'head'),
        L = [by.head, by.jaw, by[N.at(-1)]].filter(Boolean),
        a0 = N.map(n => S[by[n].i].a[0]),
        h0 = S[by.head.i].a[0],
        set = m => {
          N.forEach((n, j) => {
            S[by[n].i].a[0] = a0[j] + ((m * 1.5) / N.length) * (1 - (j / N.length) * 0.7);
          });
          S[by.head.i].a[0] = h0 - m * 0.82;
          fk(by[N[0]].i);
        };
      let lo = 0,
        hi = 80;
      for (let i = 0; i < 14; i++) {
        const m = (lo + hi) / 2;
        set(m);
        if (lowest(L) > 0.012 * M.scale) lo = m;
        else hi = m;
      }
      set(lo * g.nod);
    } // Kopf ablegen
    if (g?.limp > 0 && M.beast?.wings)
      for (const c of 'lr') {
        const W0 = S[by['wing.' + c].i],
          W1 = S[by['wing1.' + c].i],
          L = nodes.filter(n => /^(wing1|fin)/.test(n.name) && n.name.endsWith(c)),
          a0 = W0.a[1],
          b0 = W1.a[1],
          set = v => {
            W0.a[1] = a0 - v;
            W1.a[1] = b0 - v * 0.25;
            fk(by['wing.' + c].i);
          };
        let lo = 0,
          hi = 110;
        for (let i = 0; i < 12; i++) {
          const m = (lo + hi) / 2;
          set(m);
          if (lowest(L) > 0.012 * M.scale) lo = m;
          else hi = m;
        }
        set(lo * g.limp);
      } // schlaffe Fluegel sinken auf den Boden
    if (g && (gait.falls || gait.jump) && M.beast && g.air > 0) {
      const y = lowest(gait.falls ? [...limbs, ...trunk] : limbs);
      if (y < 0 || gait.falls) {
        S[by.hips.i].d[1] -= y < 0 ? y : y * Math.min(1, g.air * 1.5);
        fk(by.hips.i);
      }
    } // wer faellt, behaelt Bodenkontakt: der Rumpf sinkt so schnell, wie die Beine nachgeben
    const body = boxIK && bodyConstraints(M, F, boxIK, t <= (releaseIK ?? Infinity));
    if (body) {
      const s = M.scale,
        hip = by.hips,
        planted = tracks.some(T => T.type === 'plant');
      // Bring the torso back over the feet as the hands let go.
      if (planted && releaseIK != null && steps['foot.l'] && steps['foot.r']) {
        const support = mix(steps['foot.l'].p, steps['foot.r'].p, 0.5);
        const centre = mix(P(hip.i), P(by.head.i), 0.32);
        const back =
          clamp(centre[2] - support[2] - 0.1 * s, 0, 0.14 * s) *
            sm(-0.12, 0.14, t - releaseIK) *
            (1 - sm(0.45, 0.9, t - releaseIK)) +
          0.04 * s * sm(0, 0.35 * s, 0.68 * s - P(hip.i)[1]);
        if (back > 0) {
          S[hip.i].d = add(S[hip.i].d ?? [0, 0, 0], [0, 0, -back]);
          S[hip.i].edited = true;
          fk(hip.i);
        }
      }
      // Lower the pelvis only as much as needed for both planted ankles.
      let lower = 0;
      for (const c of 'lr') {
        const foot = by['foot.' + c],
          knee = nodes[foot.parent],
          leg = nodes[knee.parent];
        const goal = steps[foot.name]?.p;
        if (!planted || !goal) continue;
        const length = dist(leg.rest, knee.rest) + dist(knee.rest, foot.rest);
        lower = Math.max(lower, dist(P(leg.i), goal) - 0.999 * length);
      }
      if (lower > 0) {
        S[hip.i].d = add(S[hip.i].d ?? [0, 0, 0], [0, -Math.min(0.06 * s, lower * 1.1), 0]);
        S[hip.i].edited = true;
        fk(hip.i);
      }
      const spine = ['spine', 'spine1', 'spine2'].map(k => by[k]).filter(Boolean);
      const lack =
        clamp(0.21 - body.gap(P(by.head.i)) / s, 0, 0.18) *
        (releaseIK == null ? 1 : 1 - sm(-0.1, 0, t - releaseIK));
      if (lack > 0) for (const j of spine) spin(j, qaxis(body.right, (-110 * lack) / spine.length));
    }
    for (const T of tracks) {
      if (T.type === 'plant')
        for (const n of T.nodes) {
          const own = steps[n.name],
            miss = own
              ? footTo(
                  n.name.at(-1),
                  own.p,
                  own.X,
                  undefined,
                  body
                    ? add(
                        qrot(own.X, [0, 0, 1]),
                        mul(
                          body.right,
                          (n.name.endsWith('l') ? -1 : 1) *
                            0.28 *
                            sm(0, 0.4 * M.scale, 0.65 * M.scale - P(by.hips.i)[1]),
                        ),
                      )
                    : undefined,
                )
              : footTo(n.name.at(-1), n.rest, QI, 0, undefined, n.name.slice(0, -2));
          if (body && own) for (const i of [n.i, n.parent, nodes[n.parent].parent]) S[i].edited = true;
          if (rec && miss > 0.003) note('REACH', n.name, t, miss);
        }
      if (T.type === 'ik' && T.n.blade) leadTip(T, t, rec);
      else if (T.type === 'ik' && !T.soft && !T.off) {
        const target = T.f(t);
        if (T.n.fig) {
          if (!/^(hand|foot)\./.test(T.n.name))
            err(
              T.ln,
              `ik moves ${M.beast ? 'hand.* and foot.* (not paw, toe)' : 'palm.*, hand.* and foot.*'} of a body`,
            );
          const fd = T.fade ?? 0.25;
          const w = Math.min(
            T.t0 > 0 ? clamp((t - T.t0 + fd) / fd, 0, 1) : 1,
            T.t1 < clip.dur - 1e-6 ? clamp((T.t1 + fd - t) / fd, 0, 1) : 1,
          );
          if (w <= 0) continue;
          if (motion && !(T.palm && (T.face || T.lock))) {
            const hand = T.n.name[0] === 'h',
              left = T.n.name.endsWith('l') ? 1 : -1,
              tip = !hand
                ? [0, 0, 0]
                : T.fist
                  ? knuckles(T.n)
                  : T.palm
                    ? qrot(qinv(T.n.M), [-0.016 * left * M.scale, -0.085 * M.scale, 0])
                    : [0, 0, 0],
              miss = T.top
                ? layHand(T.n, target, w * w * (3 - 2 * w), elbowPole(T.n, 0.7, 1))
                : nudge(
                    T.n,
                    tip,
                    target,
                    w * w * (3 - 2 * w),
                    !hand,
                    T.pole && Object.assign(() => T.pole, { firm: w * w * (3 - 2 * w) }),
                    1,
                    hand && !T.palm && !T.fist && !T.pole ? body : undefined,
                  );
            if (rec && w === 1 && miss > 0.003)
              note('REACH', T.end.ref, t, miss, {
                d: sub(target, add(P(T.n.i), qrot(W(T.n.i), tip))),
              });
            continue;
          }
          const left = T.n.name.endsWith('l') ? 1 : -1,
            X = F.X[nodes[nodes[T.n.parent].parent].parent],
            pole = T.pole ?? qrot(X, T.n.name[0] === 'h' ? [left * 0.45, -0.8, -0.5] : [0, 0, 1]);
          const ids = [nodes[T.n.parent].parent, T.n.parent, T.n.i],
            old = ids.map(i => S[i].q ?? figE(nodes[i], S[i].a)); // alte Haltung zum Ueberblenden
          const face = T.palm
              ? T.face
                ? norm(T.face)
                : sideOf(T, t)
              : T.face
                ? err(T.ln, 'face needs palm.l or palm.r')
                : null,
            miss = T.palm ? palmTo(T.n, target, pole, face, T.held) : limb(T.n.i, target, pole),
            ww = w * w * (3 - 2 * w);
          if (T.n.name[0] === 'f' && !M.beast) levelSole(T.n, target);
          if (T.lock && t >= T.t0 - 1e-6) T.held ??= F.X[T.n.i]; // ab dem Zugreifen bleibt die Hand, wie sie ist
          if (ww < 1) {
            ids.forEach((i, k) => {
              const q = S[i].q ?? figE(nodes[i], S[i].a);
              if (k === 1) {
                const x = figAngles(nodes[i], old[k]),
                  y = figAngles(nodes[i], q);
                S[i].q = figE(
                  nodes[i],
                  x.map((v, j) => lerp(v, y[j], ww)),
                );
              } else S[i].q = slerp(old[k], q, ww);
            }); // Scharniergelenke je Achse mischen, sonst knicken sie seitlich aus
            fk(ids[0]);
          }
          if (rec && w === 1 && miss > 0.003)
            note('REACH', T.palm ? 'palm' + T.n.name.slice(4) : T.n.name, t, miss, {
              d: sub(
                target,
                add(
                  P(T.n.i),
                  T.palm ? qrot(F.X[T.n.i], [-0.016 * left * M.scale, -0.085 * M.scale, 0]) : [0, 0, 0],
                ),
              ),
            });
        } else if (t >= T.t0 - 1e-9 && t <= T.t1 + 1e-9) {
          const continuous = rec && T.continuous;
          if (continuous && T.ring) {
            const seed = T.ring[Math.round((t * N) / clip.dur) % N];
            T.cycleIds.forEach((i, j) => (S[i].v = seed[j]));
            fk(T.cycleIds.at(-1));
          } else if (continuous && T.previous && t > 0) {
            for (const [i, v] of T.previous) S[i].v = v;
            if (T.previous.length) fk(T.previous.at(-1)[0]);
          }
          const r = chainIK(T, target, T.aim);
          if (continuous && !T.ring) {
            T.previous = [];
            for (let i = T.n.i; i >= 0 && i !== march.b.i; i = nodes[i].parent)
              if (['hinge', 'slide'].includes(nodes[i].joint)) T.previous.push([i, S[i].v]);
          }
          if (rec && r.miss > 0.003)
            note('REACH', T.n.name, t, r.miss, { d: sub(target, add(P(T.n.i), qrot(W(T.n.i), T.tip))) });
          if (rec && r.aim > (T.march ? 9 : 2)) note('AIM', T.n.name, t, r.aim);
        }
      }
    }
    // Beim Klettern ist der Weg der Arme schon ausgerechnet und geglättet
    for (const c of Object.values(clip.climb?.ways ?? {})) {
      if (c.far(t)) continue;
      const u = c.at(t),
        k = Math.min(c.Q.length - 2, Math.floor(u));
      c.ids.forEach((i, j) => {
        const p = nodes[i].parent;
        S[i].q = qmul(
          qmul(qinv(F.X[p]), W(p)),
          qmul(slerp(c.Q[k][j], c.Q[k + 1][j], u - k), qinv(nodes[i].M)),
        );
        S[i].edited = true;
        fk(i);
      });
    }
    for (const h of reaches) if (!h.idle) reachHand(h, t, rec);
    for (const h of pairs) if (!h.idle) liftHands(h, t, rec);
    if (pins.length) solvePins();
    if (rec)
      nodes.forEach((n, i) => {
        const q = S[i].q;
        if (motion && !S[i].edited) return; // unveränderte Quelle nicht bewerten
        if (n.fig && n.lim && (q || /^(foot|hand)\./.test(n.name))) {
          const a = q ? nearLimits(n, figAngles(n, q)) : S[i].a,
            gim = Math.abs(a[1]) > 80;
          a.forEach((v, k) => {
            if (gim && k !== 1) return;
            const c = clamp(v, ...n.lim[k]);
            // Was schon die Quelle überdehnt, zählt nur, wenn die Änderung es verschlimmert
            if (source) {
              const v0 = nearLimits(n, figAngles(n, source[i].q))[k];
              if (Math.abs(v - c) < Math.abs(v0 - clamp(v0, ...n.lim[k])) + (motion.raw ? 15 : 5)) return;
            }
            if (Math.abs(v - c) > 1.5)
              note('LIMIT', n.name + '.' + ['flex', 'abd', 'twist'][k], t, Math.abs(v - c), {
                v,
                lim: n.lim[k],
                u: '°',
                ik: true,
              });
          });
        }
      });
    if (rec)
      for (const h of clip.holds) {
        // Greifen: Lage relativ zum Halter einfrieren, danach liegen lassen
        const i = h.n.i,
          k = h.h.i;
        if (t >= h.t0 - 1e-6 && t <= h.t1 + 1e-6) {
          if (!h.rel && !clip.holds.some(o => o !== h && o.n === h.n && o.t0 < h.t0)) {
            S[i].world = null;
            fk(i);
            const y = liftOver(nodes, h.n, h.h, W, P);
            if (y) {
              S[i].world = { W: W(i), p: add(P(i), [0, y, 0]) };
              fk(i);
            }
          }
          h.d0 ??= [...S[i].d];
          h.rel ??= { W: qmul(qinv(W(k)), W(i)), p: qrot(qinv(W(k)), sub(P(i), P(k))) };
          h.start ??= { W: W(i), p: P(i) };
          h.d = [...S[i].d];
          S[i].world = { W: qmul(W(k), h.rel.W), p: add(P(k), qrot(W(k), h.rel.p)) };
          fk(i);
        } else if (!h.rel && t > h.t0 - 1.5 && !clip.holds.some(o => o !== h && o.n === h.n && o.t0 < h.t0)) {
          S[i].world = null;
          fk(i);
          const y = liftOver(nodes, h.n, h.h, W, P);
          if (y) {
            S[i].world = { W: W(i), p: add(P(i), [0, y, 0]) };
            fk(i);
          }
        } else if (
          t > h.t1 &&
          h.rel &&
          !clip.holds.some(o => o !== h && o.n === h.n && t >= o.t0 - 1e-6 && o.t0 > h.t1)
        ) {
          const w = (h.end ??= S[i].world);
          S[i].world = { W: w.W, p: add(w.p, sub(S[i].d, h.d)) };
          fk(i);
        } // Schluessel nach dem Loslassen zaehlen ab dort
      }
    solveRams(t, rec);
    solveSofts(t, rec, scope);
    return { W: F.W, p: F.p, S: S.map(s => ({ v: s.v })) };
  };
  let lowest0 = 0;
  const fitHips = () => {
    // Hueftoehe: so hoch, dass kein Bein je ueberstreckt
    let lo = 1e9;
    const probe = gait.fit ? 120 : gait.act ? 1 : 120;
    hipBase = 0;
    for (let k = 0; k < probe; k++) {
      const g = (gait.fit ?? gait.pose)(k / probe);
      F = { W: [], p: [], X: [] };
      for (const n of nodes)
        if (n.fig)
          S[n.i] = {
            a: [...(g.angles[n.name] ?? [0, 0, 0])],
            d:
              n.name === 'hips'
                ? [g.hipX, g.hipY, g.hipZ ?? 0]
                : [...(g.shift?.[by['clav.l'] ? n.name : n.name.replace('arm', 'clav')] ?? [0, 0, 0])],
            q: null,
          };
      fk();
      if (!(g.air > 0))
        for (const [k, c] of LEGS) {
          if ((k === 'foot' ? g.feet : g.hands)[c].air > 0) continue;
          const [A, K, T] = CHAIN[k].map(x => by[x + '.' + c]),
            L = (dist(A.rest, K.rest) + dist(K.rest, T.rest)) * (M.beast ? 0.975 : (gait.reach ?? 0.99)),
            d = sub((k === 'foot' ? g.feet : g.hands)[c].p, P(A.i));
          lo = Math.min(lo, d[1] + Math.sqrt(Math.max(0, L * L - d[0] ** 2 - d[2] ** 2)));
        }
    }
    if (lo > 1e8) lo = 0;
    lowest0 = lo;
    hipBase = (M.beast ? Math.min(lo, 0) : lo) - (gait.drop ?? 0);
  };
  if (gait) {
    fitHips();
    if (M.beast && gait.speed && clip.gait.opt.speed == null)
      for (
        let r = 0.94;
        lowest0 <
          -(gait.sink ?? (clip.gait.kind === 'gallop' && !M.beast.hoof && !by.tail5 ? 0.08 : 0.045)) *
            M.scale && r > 0.4;
        r *= 0.94
      ) {
        gait = makeGait0(r);
        fitHips();
      } // Schritt kuerzen, statt in die Knie zu gehen
    if (gait.stride && lowest0 < -(M.beast ? 0.13 : 0.2) * M.scale) {
      const g0 = gait,
        h0 = hipBase,
        l0 = lowest0;
      let r = 1,
        ok = 0;
      while (!ok && r > 0.3) {
        r *= 0.95;
        gait = slower(r);
        if (gait.speed) gait = { ...gait };
        const v = g0.speed;
        fitHips();
        ok = lowest0 >= -(M.beast ? 0.13 : 0.2) * M.scale ? v * r : 0;
        if (!M.beast) gait = g0;
      }
      gait = g0;
      hipBase = h0;
      lowest0 = l0;
      note('STRIDE', 'gait', 0, gait.stride, { ok, T: ok && gait.speed ? (clip.dur * ok) / gait.speed : 0 });
    }
  }
  if (clip.motion) {
    const n = N,
      body = nodes.filter(m => m.fig && !/^(foot|toe)\./.test(m.name)),
      sunk = [],
      all = () =>
        Array.from({ length: n + 1 }, (_, i) => {
          const t = (i / n) * clip.dur;
          if (motion.moved && !motion.lift) {
            // Angehoben wird, was die Übertragung zu tief setzt, nicht was eine Zeile absichtlich senkt
            const own = motion.pose(t);
            nodes.forEach((_, k) => own[k] && (S[k] = { a: [0, 0, 0], ...own[k] }));
            F = { W: [], p: [], X: [] };
            fk();
            sunk.push(Math.max(0, -lowest(body)));
          }
          return frame(t, false);
        });
    let F0 = all();
    if (Math.max(0, ...sunk) > 0.004 * M.scale) {
      motion.lift = liftCurve(sunk, clip.dur, clip.loop);
      F0 = all();
    }
    const T0 = F0.map((_, i) => (i / n) * clip.dur);
    Object.assign(
      motion,
      {
        raw: !tracks.length && !clip.guard?.length && !clip.blow && !clip.climb && !clip.pace && !wob.length,
      },
      steadyFeet(
        M,
        F0,
        T0,
        i => (motion.time(T0[i + 1]) - motion.time(T0[i])) / (T0[i + 1] - T0[i]),
        clip.climb?.shift,
      ),
    );
    if (
      !clip.motion.steady ||
      (clip.motion.steady === 'walks' && !motion.walks) ||
      (clip.motion.steady === 'ground' && !motion.onGround && !clip.climb?.shift)
    )
      motion.feet = null;
    // Über ein niedrigeres Hindernis sinkt der Körper beim Anlauf ein wenig: Dann hebt steady die Füße auf den Boden
    else if (!motion.onGround && !clip.climb?.shift) {
      motion.feet = null;
      note('STEADY', clip.motion.name, 0, 0); // nur ein Hinweis, die übrigen Clips der Datei laufen weiter
    }
    // Wie weit steady einen Fuß verschiebt; viel heißt, dass der Clip selbst nicht stimmt
    if (motion.feet)
      motion.fixed = ['l', 'r']
        .flatMap(c =>
          T0.map(t => {
            const d = motion.feet[c](t);
            return { foot: 'foot.' + c, t, v: Math.hypot(d[0], d[2]) };
          }),
        )
        .reduce((a, b) => (b.v > a.v ? b : a));
  }
  let strike = null;
  if (
    gait?.fix ||
    (clip.gait?.kind === 'strike' &&
      !M.beast &&
      clip.gait.opt.word !== 'kick' &&
      (clip.gait.opt.at || clip.gait.opt.impact || M.held.some(w => w.hand === (clip.gait.opt.hand ?? 'r'))))
  )
    try {
      strike = makeStrike({
        M,
        clip,
        by,
        nodes,
        build: o => two({ ...clip.gait.opt, ...o }),
        start: g => {
          gait = g;
          fitHips();
        },
        frame,
        get,
        err,
      });
      gait = strike.gait;
    } catch (e) {
      if (e instanceof RigError) throw e;
      throw new RigError(`clip ${clip.name}: ${e.message}`);
    }
  clip.arms = null;
  clip.wide = false;
  // Aufgestützte Hände legt erst makeClear fest
  for (const T of tracks) if (T.top) T.off = true;
  // Auch eigene Bewegungen auf einer fremden Figur mit breitem Körper, solange die Hände nichts anderes zu tun haben
  const idleHands =
    M.external &&
    !M.beast &&
    clip.gait &&
    clip.gait.kind !== 'strike' &&
    !clip.pairs?.length &&
    !clip.grips?.length &&
    !tracks.some(T => T.type === 'ik' && !/^(foot|toe|head)/.test(T.n?.name ?? ''));
  if ((motion && clip.motion?.foreign && !clip.plain) || idleHands || clip.over?.blows)
    guardArms({
      M,
      clip,
      by,
      nodes,
      frame,
      keyed: tracks.some(T => T.nodes?.some(n => /^(clav|arm|elbow|hand)/.test(n.name))),
    });
  if (clip.climb?.shift) {
    makeClear({ M, clip, by, nodes, frame, tracks });
    // Der Körper steht jetzt anders, also noch einmal ansehen, welcher Fuß wann steht
    if (motion.feet) {
      motion.feet = null;
      const T0 = Array.from({ length: N + 1 }, (_, i) => (i / N) * clip.dur),
        F0 = T0.map(t => frame(t, false));
      motion.feet = steadyFeet(
        M,
        F0,
        T0,
        i => (motion.time(T0[i + 1]) - motion.time(T0[i])) / (T0[i + 1] - T0[i]),
        clip.climb.shift,
      ).feet;
      // Mit anderen Füßen stecken die Beine vielleicht wieder im Hindernis. Noch einmal ausweichen, aber nur, wenn es besser wird
      const c = clip.climb,
        rests = tracks.filter(T => T.top),
        old = { extra: c.extra, left: c.left, ways: c.ways, hands: { ...c.hands } },
        was = rests.map(T => ({ ...T })),
        before = climbFlaws({ M, clip, by, nodes, frame });
      makeClear({ M, clip, by, nodes, frame, tracks });
      if (climbFlaws({ M, clip, by, nodes, frame }) > before - 0.03) {
        Object.assign(c, old);
        rests.forEach((T, i) => Object.assign(T, was[i]));
      }
    }
  }
  if (motion && M.held.length && !clip.plain) guardWeapon({ M, clip, by, nodes, frame, setCh });
  if (clip.blow) {
    strike = makeBlow({ M, clip, by, nodes, frame, get, err, setCh });
    if (motion && M.held.length && !clip.plain) guardWeapon({ M, clip, by, nodes, frame, setCh, late: true });
  }
  const chain = tracks.some(T => T.type === 'ik' && !T.n.fig && !T.soft);
  for (const h of [...clip.holds, ...grips])
    h.rel = h.end = h.way = h.put = h.cling = h.carry = h.flat = h.start = h.from = h.base = null;
  // Wie weit das Handgelenk am Anfang und Ende mithelfen muss, damit die Spitze den Punkt erreicht
  for (const T of tracks) {
    if (T.type !== 'ik' || !T.n?.blade || T.stab || T.aim || T.here || T.live) continue;
    T.wrist = T.last = null;
    T.wrist = [T.t0, T.t1].map(t => {
      T.last = null;
      frame(t, false);
      return T.last?.x.slice(-2) ?? [0, 0];
    });
    T.last = null;
  }
  for (const T of tracks) {
    if (T.stab && !T.n.blade)
      err(T.ln, 'stab needs the tip of a weapon: weapon SWORD hand.r, then stab SWORD.tip ...');
    if (!T.here && !T.stab) continue;
    T.home = T.dir = T.last = null;
    const f = frame(T.t0, false),
      { hand, axis } = T.n.blade;
    T.home = f.p[T.n.i];
    T.dir = qrot(f.W[by['hand.' + hand].i], axis);
  }
  for (const T of tracks) {
    if (T.lock && !T.palm) err(T.ln, 'lock needs palm.l or palm.r');
    if (!T.lock) continue;
    T.held = null;
    frame(T.t0, false); // Haltung im Augenblick des Zugreifens
  }
  // Bleibt die Figur beim Tragen stehen, führt der Arm den Gegenstand den ganzen Weg. Sonst nimmt sie ihn in ihrer eigenen Bewegung mit.
  // Dazu ohne Eingriff messen, wann die Hand dem Gegenstand von selbst am nächsten kommt.
  for (const h of reaches) {
    h.idle = true;
    const at = t => frame(clamp(t, 0, clip.dur), false),
      gap = t => {
        const f = at(t),
          k = h.h.i;
        return dist(add(f.p[k], qrot(f.W[k], h.grip.tip)), add(f.p[h.n.i], qrot(f.W[h.n.i], h.grip.mid)));
      };
    slideGrip(M, h, at(h.t0));
    h.off = gap(h.t0);
    h.best = { t: h.t0, d: h.off };
    if (h.off > 0.2 * M.scale)
      for (let t = Math.max(0, h.t0 - 1.5); t < Math.min(clip.dur, h.t0 + 1.5); t += 1 / 15) {
        const d = gap(t);
        if (d < h.best.d - 1e-4) h.best = { t, d };
      }
    const [a, b] = [h.t0, h.t1].map(t => at(t).p[by.hips.i]);
    const stays = dist(a, b) < 0.35 * M.scale;
    h.carry = !!h.to && stays;
    // Der Gegenhalt ist fürs Umsetzen im Stand geplant. Wer mit dem Ding losgeht oder es am hängenden Arm trägt, greift wie bisher:
    // Sonst knickt das Handgelenk beim Abstellen, und das Ding steht weiter vor der Hand und streift das Bein
    if (!h.carry) h.grip.opposed = null;
    h.place = null;
    h.route = null;
    if (h.grip.opposed) {
      const f = at(h.t0),
        // Gehalten bis zum Ende oder in der Luft weitergereicht: Dann bleibt es in der verlangten Höhe
        kept =
          h.t1 > clip.dur - 0.05 ||
          clip.holds.some(o => o !== h && o.n === h.n && o.t1 > h.t1 && o.t0 > h.t0 && o.t0 < h.t1 + 0.1);
      h.place = planPlacement(M, h, f, f.p[nodes[h.h.parent].parent], kept);
      const local = qrot(qinv(qmul(f.W[by.hips.i], qinv(by.hips.M))), sub(f.p[h.n.i], f.p[by.hips.i]));
      h.crossBody = local[0] * h.grip.opposed.side < 0;
    }
    h.flat = !h.fixed && !h.carry && staysLevel(h, at(h.t0).W[h.n.i], M.scale);
    h.idle = false;
    turnGrip(h);
  }
  for (const h of pairs) prepareLift(h);
  const twice = chain && tracks.some(T => T.type === 'expr'); // Formeln sollen die ik-Gelenke desselben Bildes sehen
  for (const c of M.softs) c.mem = {};
  if (chain) for (let k = 0; k < 3; k++) frame(0, false); // Startlage einschwingen
  for (const h of clip.holds) {
    h.rel = h.end = h.way = h.put = h.cling = h.start = h.from = h.base = null;
    // Die Planung eines späteren Griffs hat Bilder nach dem Loslassen gerechnet: Für den Weg hin zählt wieder die Haltung beim Zugreifen
    if (h.seized) h.wrist = h.seized;
    S[h.n.i].world = null;
  }
  for (const c of M.softs) c.mem = {};
  if (clip.loop && tracks.some(T => T.soft && (T.type === 'ik' || T.type === 'wrap')))
    for (let i = 0; i < N; i++) frame((i / N) * clip.dur, false); // Vorlauf, damit der Bogen an der Naht passt
  const times = [],
    frames = [];
  // Preview the unclosed trajectory once. Only redundant, position-only
  // chains need a periodic joint preference. The final IK still solves
  // the actual foot target (including root travel) at every sample.
  // Don't advance stateful non-march constraints or overwrite authored
  // joint curves during the preview.
  const periodic =
    march && !M.softs.length && !clip.holds.length && !pairs.length && tracks.every(T => T.continuous)
      ? tracks.filter(T => T.cycleIds)
      : [];
  if (periodic.length) {
    const saved = S.map(s => ({ ...s }));
    const raw = periodic.map(() => []);
    for (let k = 0; k <= N; k++) {
      const sample = frame((k / N) * clip.dur, false);
      periodic.forEach((T, j) => raw[j].push(T.cycleIds.map(i => sample.S[i].v)));
    }
    saved.forEach((s, i) => (S[i] = s));
    periodic.forEach(
      (T, j) =>
        (T.ring = cyclicSeeds(
          raw[j],
          T.cycleIds.map(i => nodes[i].lim?.[0]),
        )),
    );
  }
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * clip.dur;
    times.push(t);
    if (twice) frame(t, false);
    frames.push(frame(t, true));
  }
  const turnBy = (f, a, o) => {
    const q = yawQ(a);
    for (const n of nodes)
      if (n.fig || figRoot(nodes, n) || [...clip.holds, ...pairs].some(h => h.n === n)) {
        f.W[n.i] = qnorm(qmul(q, f.W[n.i]));
        f.p[n.i] = add(qrot(q, f.p[n.i]), o);
      }
  };
  if (gait?.heading)
    frames.forEach((f, i) => turnBy(f, gait.heading(i / N), swing(gait.pivot ?? 0, gait.heading(i / N)))); // erst drehen, dann schwingen Umhang und Schweif nach
  for (const { c, G, hold } of hang)
    if (c.soft > 0 && !clip.over) {
      // Nachschwingen ueber den ganzen Clip
      const Q = sway(G, hold, clip.dur / N, clip.loop, c.soft, Math.max(...c.lim), c),
        t = by[c.name + '.tip'].i,
        first = c.nodes[0],
        ids = new Set([...c.nodes.map(n => n.i), t]);
      for (let i = t + 1; i < nodes.length; i++) if (ids.has(nodes[i].parent)) ids.add(i);
      frames.forEach((f, k) => {
        const old = { W: [...f.W], p: [...f.p] },
          Wp = first.parent < 0 ? QI : f.W[first.parent],
          q = orient(Q[k], Wp, c.dirs);
        c.nodes.forEach((n, j) => {
          f.W[n.i] = q[j];
          f.p[n.i] = Q[k][j];
        });
        f.W[t] = q.at(-1);
        f.p[t] = Q[k].at(-1);
        const ride = (i, h) => {
          const v = qmul(f.W[h], qinv(old.W[h]));
          f.W[i] = qmul(v, old.W[i]);
          f.p[i] = add(f.p[h], qrot(v, sub(old.p[i], old.p[h])));
        };
        for (const i of ids) if (i > t) ride(i, nodes[i].parent);
        for (const h of clip.holds)
          if (ids.has(h.h.i)) {
            if (times[k] >= h.t0 - 1e-6 && times[k] <= h.t1 + 1e-6) ride(h.n.i, h.h.i);
            else if (times[k] > h.t1 && k) {
              f.W[h.n.i] = frames[k - 1].W[h.n.i];
              f.p[h.n.i] = frames[k - 1].p[h.n.i];
            }
          }
      });
    }
  for (const l of clip.loose) {
    // lose Teile: haengen an einer Feder oder pendeln frei und nehmen ihre Kinder mit
    const n = l.n,
      c = n.samples?.length
        ? mul(
            n.samples.reduce((a, s) => add(a, s.p), [0, 0, 0]),
            1 / n.samples.length,
          )
        : [0, -0.1, 0],
      far = (n.samples ?? []).reduce((a, s) => (len(s.p) > len(a) ? s.p : a), c),
      dir = qrot(n.R, len(c) > 0.15 * len(far) ? c : far),
      R = Math.max(0.02, len(far)),
      u = mul(norm(dir), R),
      kids = new Set([n.i]);
    for (let i = n.i + 1; i < nodes.length; i++) if (kids.has(nodes[i].parent)) kids.add(i);
    const G = frames.map(f => [f.p[n.i], add(f.p[n.i], l.hang ? [0, -R, 0] : qrot(f.W[n.i], u))]),
      Q = sway(
        G,
        null,
        clip.dur / N,
        clip.loop,
        l.soft,
        180,
        null,
        l.hang ? Math.sqrt(9.81 / (0.75 * R)) / (0.6 + 0.8 * l.soft) : undefined,
        l.hang ? 0.1 : 0.22,
      );
    frames.forEach((f, k) => {
      const old = { W: [...f.W], p: [...f.p] },
        Wp = f.W[n.parent];
      let W;
      const d = norm(sub(Q[k][1], Q[k][0]));
      if (n.joint === 'hinge') {
        const ax = qrot(Wp, n.axis),
          flat = v => sub(v, mul(ax, dot(v, ax))),
          a = flat(qrot(Wp, u)),
          b = flat(d);
        let v = Math.atan2(dot(cross(a, b), ax), dot(a, b)) / D;
        if (n.lim) v = clamp(v, ...n.lim[0]);
        W = qmul(Wp, qaxis(n.axis, v));
        f.S[n.i].v = v;
      } else W = qmul(qfromto(norm(qrot(f.W[n.i], u)), d), f.W[n.i]);
      const v = qmul(W, qinv(old.W[n.i]));
      for (const i of kids) {
        f.W[i] = qmul(v, old.W[i]);
        f.p[i] = add(f.p[n.i], qrot(v, sub(old.p[i], old.p[n.i])));
      }
    });
  }
  if (M.beast?.tailTip && !clip.over) {
    // Rute und Schweif schwingen nach
    const T = GR.tail.map(n => by[n]),
      m = T.length - 1,
      end = sub(M.beast.tailTip, T[m].rest),
      dirs = T.map((n, i) => norm(sub(T[i + 1]?.rest ?? M.beast.tailTip, n.rest))),
      G = frames.map(f => [...T.map(n => f.p[n.i]), add(f.p[T[m].i], qrot(f.W[T[m].i], end))]),
      wild = gait?.jump || gait?.falls,
      bend = Math.max(
        30,
        ...G[0]
          .slice(2)
          .map(
            (p, i) =>
              14 +
              Math.acos(clamp(dot(norm(sub(p, G[0][i + 1])), norm(sub(G[0][i + 1], G[0][i]))), -1, 1)) / D,
          ),
      ),
      off = frames.map(f => mul(sub(f.p[by.hips.i], frames[0].p[by.hips.i]), wild ? 0.7 : 0)), // Spruenge und Stuerze reissen den Schweif nicht mit voller Wucht mit
      Q = sway(
        G.map((q, k) => q.map(p => sub(p, off[k]))),
        null,
        clip.dur / N,
        clip.loop,
        M.beast.loose *
          (gait?.jump ? 0.05 : wild ? 0.1 : clip.gait?.kind === 'gallop' && T.length < 5 ? 0.35 : 1),
        wild ? bend : Math.max(40, bend - 10),
      ).map((q, k) => q.map(p => add(p, off[k])));
    if (M.ground) {
      // der Schweif legt sich auf den Boden, statt hindurchzugehen
      const rad = (n, at) =>
          Math.max(
            ...(n.segs ?? []).map(q =>
              len(sub(q.a, at)) < 0.02 * M.scale ? q.ra : len(sub(q.b, at)) < 0.02 * M.scale ? q.rb : 0,
            ),
            0.01 * M.scale,
          ),
        R = G[0].map(
          (_, j) =>
            1.06 *
            (j > m
              ? Math.max(
                  rad(T[m], end),
                  ...(T[m].segs ?? []).map(q => len(sub(q.b, mul(dirs[m], dot(q.b, dirs[m])))) + q.rb),
                )
              : Math.max(rad(T[j], [0, 0, 0]), j ? rad(T[j - 1], sub(T[j].rest, T[j - 1].rest)) : 0)),
        ),
        Ls = G[0].slice(1).map((p, j) => dist(p, G[0][j]));
      for (const [fi, q] of Q.entries()) {
        let lifted = false;
        const bk = qrot(frames[fi].W[by.hips.i], [0, 0, -1]),
          bh = Math.hypot(bk[0], bk[2]) || 1;
        /* haengt ein Glied senkrecht, legt es sich nach hinten */ for (let j = 1; j < q.length; j++) {
          const L = Ls[j - 1],
            near = clamp((R[j] + 0.6 * L - q[j][1]) / (0.6 * L), 0, 1);
          if (!lifted && !near) continue;
          const a = q[j - 1],
            d = sub(q[j], a),
            y0 = lerp(q[j][1], Math.min(q[j][1], a[1]), near) - a[1],
            g =
              near *
              Math.max(0, 0.45 * L - (d[0] * bk[0] + d[2] * bk[2]) / bh) *
              (1 - clamp((Math.abs(d[0] * bk[2] - d[2] * bk[0]) / bh / L - 0.25) / 0.4, 0, 1)),
            dx = d[0] + (bk[0] / bh) * g,
            dz = d[2] + (bk[2] / bh) * g,
            h = Math.hypot(dx, dz) || 1e-6,
            v = clamp(Math.max(R[j] - a[1], (y0 * L) / Math.hypot(h, y0)), -L * 0.995, L * 0.995),
            w = Math.sqrt(L * L - v * v);
          q[j] = [a[0] + (dx / h) * w, a[1] + v, a[2] + (dz / h) * w];
          lifted = true;
        }
      }
    }
    frames.forEach((f, k) => {
      const q = orient(Q[k], f.W[T[0].parent], dirs);
      T.forEach((n, j) => {
        f.W[n.i] = q[j];
        f.p[n.i] = Q[k][j];
      });
    });
  }
  for (const h of clip.holds) seat(nodes, h, frames, times);
  const hands = clip.climb
    ? {}
    : shapeFingers(
        M,
        clip,
        frames,
        times,
        tracks.filter(T => T.grip),
        gait?.pose(0).grip,
      );
  graspFingers(M, clip, frames, times);
  const drops = clip.drops
    .map(d => fall(M, nodes, d.n, frames, times, d.t, d.h, d.thrown && (t => speedAt(d.thrown, t))))
    .filter(Boolean);
  if (gait?.spin && clip.gait.opt.travel)
    frames.forEach((f, i) => {
      const w = arc(0, gait.speed, gait.spin, times[i]);
      turnBy(f, w.a, w.p);
    });
  else if (gait && clip.gait.opt.travel)
    frames.forEach((f, i) => {
      const z = gait.speed * times[i],
        x = (gait.side ?? 0) * times[i];
      nodes.forEach((n, k) => {
        if (n.fig || figRoot(nodes, n)) f.p[k] = add(f.p[k], [x, 0, z]);
      });
    });
  if (clip.motion?.travel) {
    if (!motion.walks)
      err(clip.motion.ln, `motion ${clip.motion.name} does not walk on the spot, remove travel`);
    frames.forEach((f, i) => {
      for (const n of nodes) if (n.fig || figRoot(nodes, n)) f.p[n.i] = add(f.p[n.i], motion.way[i]);
    });
  }
  for (let k = 0; k < frames.length; k++)
    for (const n of nodes)
      if (![...frames[k].W[n.i], ...frames[k].p[n.i]].every(Number.isFinite))
        throw new RigError(
          `clip ${clip.name}: ${n.name} has no valid position at t=${times[k].toFixed(2)} (a bug in animscribe, please report the file)`,
        ); // nie stillschweigend kaputte Werte ausgeben
  return {
    name: clip.name,
    dur: clip.dur,
    loop: clip.loop,
    clip,
    times,
    frames,
    notes,
    gait,
    march,
    drops,
    ...(strike && {
      strike: { ...strike.report(frames, times), ...(clip.blow && { own: clip.blow.own ?? [0, 0, 0] }) },
    }),
    ...(clip.motion && {
      // Wie schnell sich die Gelenke schon in der Quelle drehen, Bild für Bild
      step: (() => {
        const L = times.map(t => motion.pose(t)),
          turn = (a, b) => (a?.q && b?.q ? qang(a.q, b.q) : 0);
        return L.slice(1).map((s, k) => nodes.map((_, i) => turn(L[k][i], s[i])));
      })(),
      motion: {
        name: clip.motion.name,
        speed: motion.speed,
        raw: motion.raw,
        fixed: motion.fixed,
        stride: clip.motion.travel ? 0 : motion.speed * clip.dur,
      },
      ...(motion.walks && !clip.motion.travel && { belt: motion.belt, beltX: motion.beltX }),
    }),
    ...(clip.runs && !clip.motion && !gait && { belt: times.map(() => clip.runs), beltX: times.map(() => 0) }),
    spin: gait?.spin && !clip.gait.opt.travel ? gait.spin : 0,
    move: clip.motion
      ? motion.walks && !clip.motion.travel
        ? motion.speed
        : 0
      : gait && !clip.gait.opt.travel
        ? gait.speed
        : march && !clip.march.opt.travel
          ? march.speed
          : (clip.runs ?? 0),
    restPose,
    hands,
  };
}
const figRoot = (nodes, n) => {
  while (n.parent >= 0) n = nodes[n.parent];
  return !!n.fig;
};
export { heelOf };
// Bisherige Direktimporte aus solve.js bleiben gültig.
export { build, rgb } from './model.js';
export { restAnchor, gearFit, figAngles, worldAnchor } from './joints.js';
