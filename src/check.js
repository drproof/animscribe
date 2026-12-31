import { beside, ducksBeside, leftHead } from './touch.js';
import { cures } from './cure.js';
import { measureContacts } from './contacts.js';
import { contactPhases } from './phases.js';
// Pruefungen mit einzeiliger Rueckmeldung pro Befund (Englisch, damit sie wenig Tokens kostet)
import { cross, dot, norm, add, sub, qmul, qinv, qrot, dist, len, clamp, qang, mul } from './math.js';
import { roundCone } from './shapes.js';
import { MASS as HMASS } from './figure.js';
import { BMASS } from './knowledge.js';
import { fit } from './drop.js';
import { feel } from './feel.js';
import { worldAnchor, gearFit } from './joints.js';
import { expectations, inBody, inPart, inThing, lowest } from './expect.js';
import { jerkLines, unrest, unrestLine, stretchLines, leftBehind } from './compare.js';
import { readMotion } from './motion.js';
import { carriedLines } from './carried.js';
import { gripLines } from './grip.js';
import { revisionLines, habitLines } from './revise.js';
import { bendLines, hoverLines, clapLine, stepLine } from './bends.js';
import { joltLine } from './jolts.js';
import { faceReport } from './face/clip.js';
import { fingerReport } from './fingers.js';
import { blowLine, blowTimes, faceLine, headLine, waveLine, wristLine } from './lively.js';

// Sieben Bilder zwischen t0 und t1 und das schlimmste: genug, um am Netz nachzumessen
const few = (T, t0, t1, worst) => {
  const at = T.flatMap((t, i) => (t >= t0 && t <= t1 ? [i] : []));
  return [
    ...new Set([
      ...[0, 1, 2, 3, 4, 5, 6].map(k => at[Math.round((k / 6) * (at.length - 1))]),
      T.indexOf(worst),
    ]),
  ];
};

const r2 = v => String(+v.toFixed(2)),
  cm = v => +(v * 100).toFixed(1) + 'cm';
// Wie schlimm sind die Befunde zusammen: daneben zählt mehr als gestreift, tief darin und weit überdreht mehr als knapp
export const badness = problems =>
  problems.reduce((a, l) => {
    if (/^(MISS|CLOSE)/.test(l)) return a + 12;
    // Was die Aufgabe verlangt, geht vor. Langes Schweben sieht schlimmer aus als eine kurze Berührung.
    if (/^NO /.test(l)) return a + 8;
    if (/^FLOATS over/.test(l)) return a + 2 + 12 * +(/for ([\d.]+)s/.exec(l)?.[1] ?? 0.5);
    if (/^HIT/.test(l)) return a + 1 + +(/deepest ([\d.]+)/.exec(l)?.[1] ?? 5);
    const over = /^LIMIT .* wants (-?\d+)°, m(?:ax|in) (-?\d+)°/.exec(l);
    return a + 1 + (over ? Math.min(6, Math.abs(over[1] - over[2]) / 10) : 0);
  }, 0);
export function check(M, S) {
  let phases = contactPhases([], []);
  const { nodes } = M,
    out = [],
    info = [],
    clip = S.clip,
    nT = S.times;
  // --- Gelenkgrenzen, Reichweite
  const grp = new Map();
  for (const n of S.notes) {
    const k = n.k + n.n;
    const g = grp.get(k) ?? { ...n, t0: n.t, t1: n.t };
    if (n.v > g.v) {
      g.v = n.v;
      g.x = n.x;
      g.t = n.t;
    }
    g.t1 = n.t;
    grp.set(k, g);
  }
  for (const g of grp.values()) {
    const tt = `t=${r2(g.t0)}-${r2(g.t1)}`;
    if (g.k === 'LIMIT' && g.x.ik && /^foot/.test(g.n)) g.hint = '; hips too low or too far forward';
    if (g.k === 'LIMIT') {
      const lo = g.x.v < g.x.lim[0],
        f = v => (g.x.u === 'm' ? cm(v) : Math.round(v) + '°');
      out.push(
        `LIMIT ${g.n} ${tt} wants ${f(g.x.v)}, ${lo ? 'min' : 'max'} ${f(lo ? g.x.lim[0] : g.x.lim[1])}${g.x.ik ? (g.hint ?? '') + ' (ik, not clamped)' : ', clamped'}`,
      );
    }
    if (g.k === 'REACH')
      out.push(
        `REACH ${g.n} ${tt} misses target by ${cm(g.v)} at ${r2(g.t)}${M.beast && /^(foot|hand)/.test(g.n) ? ': lower hips.y or bend less' : /^(palm|hand)/.test(g.n) ? ', arm fully stretched: move shoulder' : ''}${g.x?.d ? ` by ${g.x.d.map(r2).join(',')}` : ''}`,
      );
    if (g.k === 'RAM')
      out.push(
        `RAM ${g.n} ${tt} ${g.x.long ? 'pulled apart' : 'pushed too short'}: length ${cm(g.x.L)}, works from ${cm(g.x.lo)} to ${cm(g.x.hi)}; move its mounts`,
      );
    if (g.k === 'WRAP')
      out.push(
        `WRAP ${g.n} ${tt} is too short: only ${r2(g.x.fit)} turns fit at ${r2(g.t)}; longer tentacle, thinner part or closer`,
      );
    if (g.k === 'AIM') out.push(`AIM ${g.n} ${tt} off by ${Math.round(g.v)}°`);
    if (g.k === 'STRIDE')
      out.push(
        `STRIDE ${r2(g.v)}m too long for these legs: ${g.x.ok ? `speed ${r2(g.x.ok)} at this length, or same speed in ${r2(g.x.T)}s` : 'shorten clip or lower speed'}`,
      );
  }
  // --- Durchdringung
  const body = nodes.filter(n => n.samples?.length && !n.hung),
    adj = (a, b) => {
      const up = n => {
        const r = [];
        let i = n.i,
          d = 0;
        while (i >= 0) {
          r.push([i, d]);
          i = nodes[i].parent;
          d++;
        }
        return r;
      };
      const A = up(a),
        B = new Map(up(b));
      for (const [i, d] of A) if (B.has(i)) return d + B.get(i);
      return 99;
    };
  const root = n => {
    while (n.joint === 'fixed' && n.parent >= 0) n = nodes[n.parent];
    return n.i;
  };
  for (const n of body) {
    n.R_ = Math.max(
      n.reach ?? 0,
      ...(n.hide ?? []).map(s => len(sub(add(s.p, s.n.rest), n.rest))),
      ...n.samples.map(s => len(s.p) + s.r),
    );
    if (!n.sdf)
      n.sdf = p => {
        let d = 1e9;
        for (const q of n.segs) d = Math.min(d, roundCone(p, q.a, q.b, q.ra, q.rb));
        return d;
      };
  }
  const pose = f => nodes.map((n, i) => ({ q: qmul(f.W[i], n.R), p: f.p[i] }));
  for (const c of 'lr')
    if (M.by['arm.' + c]?.fig && M.by['elbow.' + c])
      M.by['arm.' + c].upper = dist(M.by['arm.' + c].rest, M.by['elbow.' + c].rest);
  const armpit = (a, b) => a.upper && /^(spine\d?|head|neck1?)$/.test(b.name);
  const depth1 = (G, A, B, a, b) => {
    if (armpit(b, a)) return [0]; // zählt nur von der Seite des Arms
    // Der genaue Umfang gilt nur für die eigenen Arme, sonst schneiden sich ein Schenkel und die Mauer daneben nur scheinbar
    const f = (b.fig && a.fig && /^(arm|elbow|hand)/.test(a.name) && b.shell) || b.sdf;
    let m = 0,
      at = null;
    for (const s of (b.fig && a.hide) || a.samples) {
      // An der Achsel liegt der Oberarm immer am Rumpf
      if (armpit(a, b) && Math.hypot(...s.p) < 0.5 * a.upper) continue;
      const w = s.n ? add(G[s.n.i].p, qrot(G[s.n.i].q, s.p)) : add(A.p, qrot(A.q, s.p));
      if (dist(w, B.p) > b.R_ + s.r) continue;
      const d = s.r - f(qrot(qinv(B.q), sub(w, B.p)));
      if (d > m) {
        m = d;
        at = w;
      }
    }
    return [m, at];
  };
  const depth = (G, a, b) => {
    const A = G[a.i],
      B = G[b.i];
    if (dist(A.p, B.p) > a.R_ + b.R_) return [0];
    const x = depth1(G, A, B, a, b),
      y = depth1(G, B, A, b, a);
    return x[0] > y[0] ? x : y;
  };
  const G0 = pose(S.restPose);
  // Waffe und Ziel desselben Schlags duerfen sich beruehren
  const strikes = S.strikes ?? (S.strike ? [S.strike] : []),
    struck = (a, b) =>
      strikes.some(({ weapon, target }) =>
        [
          [a, b],
          [b, a],
        ].some(([x, y]) => target?.includes(y) && (weapon ? weapon.tree.includes(x) : /^hand/.test(x.name))),
      );
  const okp = new Set(M.ok.flatMap(([a, b]) => [a + '|' + b, b + '|' + a])),
    pairs = [];
  for (let i = 0; i < body.length; i++)
    for (let j = i + 1; j < body.length; j++) {
      const a = body[i],
        b = body[j];
      if (
        a.fig &&
        b.fig &&
        /^(wing|fin)/.test(a.name) &&
        /^(wing|fin)/.test(b.name) &&
        a.name.at(-1) === b.name.at(-1)
      )
        continue;
      if (S.clip.climb?.misfit && [a, b].some(n => S.clip.climb.tree.includes(n))) continue;
      if (okp.has(a.name + '|' + b.name) || okp.has(a.name + '|*') || okp.has(b.name + '|*')) continue;
      if (
        (a.soft && b.soft && a.soft === b.soft && Math.abs(a.i - b.i) < 5) ||
        (a.soft && b.i === nodes[M.softs.find(c => c.name === a.soft).nodes[0].i].parent && adj(a, b) < 4) ||
        (b.soft && a.i === M.softs.find(c => c.name === b.soft).nodes[0].parent && adj(a, b) < 4)
      )
        continue;
      const d = adj(a, b);
      if (a.fig || b.fig ? d <= 2 : d <= 1 || root(a) === root(b)) continue;
      if (a.skinned && b.skinned && d <= 2) continue;
      if (strikes.some(k => k.mode === 'through' && struck(a, b))) continue;
      const ra = root(a),
        rb = root(b),
        jo =
          (nodes[ra].parent >= 0 && root(nodes[nodes[ra].parent]) === rb) ||
          (nodes[rb].parent >= 0 && root(nodes[nodes[rb].parent]) === ra);
      if ((jo || d <= 3) && !a.fig && !b.fig && depth(G0, a, b)[0] > 0.002) continue;
      pairs.push([a, b]);
    }
  const G = S.frames.map(pose),
    blow = 0.02 * (M.scale ?? 1),
    core = /^(hips|spine\d?|clav\.\w|neck1?|tail\d)$/,
    // In einer Szene gilt, was für den einzelnen Clip gilt
    over =
      S.clip.climb ??
      (S.clip.chain?.L ?? [])
        .map(l => (M.all ?? M.clips).find(c => c.name === l.n)?.climb)
        .find(c => c && !c.misfit),
    tol = (a, b) =>
      over && !over.misfit && [a, b].some(n => over.tree.includes(n))
        ? // Becken und Beine lehnen sich an, Füße stoßen sich ab
          ([a, b].some(n => /^(foot|toe)/.test(n.name)) ? 0.05 : 0.035) * Math.max(1, M.scale)
        : M.beast && a.fig && b.fig && core.test(a.name) !== core.test(b.name)
          ? (M.beast.flat ? 0.22 : 0.16) * M.scale
          : M.beast && core.test(a.name) && core.test(b.name)
            ? (M.beast.flat ? 0.05 : 0.042) * M.scale
            : a.soft || b.soft
              ? 0.25 * Math.max(...[a, b].filter(n => n.soft).map(n => n.segs[0].ra))
              : a.fig || b.fig
                ? M.external
                  ? 0.03
                  : 0.012
                : struck(a, b)
                  ? blow
                  : 0.002,
    brush = (a, b) =>
      M.beast &&
      a.fig &&
      b.fig &&
      /^(paw|hand)/.test(a.name) !== /^(paw|hand)/.test(b.name) &&
      [a, b].every(n => /^(paw|hand|toe|foot)/.test(n.name))
        ? 0.045 * M.scale
        : 0,
    hits = [],
    wide = [],
    restHits = [],
    restOverlaps = [];
  // Trägt man etwas mit beiden Händen, liegen auch die Unterarme an
  const touch = (h, a, b) => h.n === a && (h.h === b || (h.both && b.i === h.h.parent));
  const truth = {},
    known = {};
  for (const [a, b] of pairs) {
    const r0 = depth(G0, a, b)[0];
    if (r0 > tol(a, b) && !(a.fig && b.fig) && !(a.skinned && b.skinned)) {
      restHits.push(`${a.name}/${b.name} ${cm(r0)}`);
      restOverlaps.push({ a: a.name, b: b.name, depth: r0 });
    }
    let best = 0,
      at,
      t0 = null,
      t1,
      tb,
      always = '';
    G.forEach((g, i) => {
      const held = clip.holds.some(
        h => ((h.n === a && h.h === b) || (h.n === b && h.h === a)) && nT[i] >= h.t0 && nT[i] <= h.t1,
      );
      if (held) return;
      const [d, w] = depth(g, a, b);
      // Kurz vor dem Zugreifen und nach dem Loslassen liegt die Hand noch am Gegenstand
      if (
        d < 0.03 * M.scale &&
        [...clip.holds, ...(clip.grips ?? [])].some(
          h => h.fingers && (touch(h, a, b) || touch(h, b, a)) && nT[i] > h.t0 - 0.25 && nT[i] < h.t1 + 0.25,
        )
      )
        return;
      if (d - r0 > Math.max(tol(a, b), brush(a, b))) {
        t0 ??= nT[i];
        t1 = nT[i];
        if (d - r0 > best) {
          best = d - r0;
          at = w;
          tb = nT[i];
        }
      }
    });
    // Die Körperform für die schnelle Suche ist grob. Ob der Arm wirklich im Körper steckt, entscheidet das Netz.
    const limb = [a, b].find(n => /^(elbow|hand)\.[lr]$/.test(n.name)),
      trunk = [a, b].find(n => /^(hips|spine\d?|neck1?|head|leg\.[lr])$/.test(n.name));
    if (best && M.external && !M.beast && a.fig && b.fig) {
      const key = limb && trunk ? limb.name : `${a.name}/${b.name}`,
        real = (truth[key] ??= limb && trunk ? inBody(M, S, limb.name) : inPart(M, S, a.name, b.name));
      if (real) {
        best = 0;
        for (const i of few(nT, t0, t1, tb)) {
          const d = (known[key + i] ??= real(S.frames[i]));
          if (d > best) {
            best = d;
            tb = nT[i];
          }
        }
        if (best <= tol(a, b)) best = 0;
        // Steckt der Arm vom ersten bis zum letzten Bild etwa gleich tief, ist das Kleidung oder ein breiter Körper
        if (best && M.bare && t0 <= nT[0] + 0.1 && t1 >= nT.at(-1) - 0.1) {
          const all = Array.from({ length: 13 }, (_, k) => Math.round((k / 12) * (nT.length - 1))),
            least = Math.min(...all.map(i => (known[key + i] ??= real(S.frames[i]))));
          if (best - least < 0.03 * M.scale) {
            wide.push([best, `${a.name}/${b.name}`]);
            best = 0;
          } else if (least > 0.01 * M.scale) always = ` (${cm(least)} of it all the time)`;
        }
      }
    }
    // Liegt die Hand mit Absicht am Körper, drückt sie dort etwas hinein
    if (
      best &&
      best < 0.07 * M.scale &&
      (S.touch ?? []).some(q => {
        const arm = [a, b].find(n => n.name === q.limb || n.name === `elbow.${q.side}`),
          on = arm === a ? b : a;
        return arm && beside(q.to).test(on.name) && tb >= q.t0 - 0.1 && tb <= q.t1 + 0.1;
      })
    )
      best = 0;
    // Wer sich im Knien auf den Boden stützt, drückt Brust und Oberarm leicht gegen den Schenkel
    if (
      best &&
      best < 0.025 * M.scale &&
      [a, b].some(n => /^leg\./.test(n.name)) &&
      [a, b].some(n => /^(spine\d?|arm\.|clav\.)/.test(n.name)) &&
      (S.touch ?? []).some(q => /^hand/.test(q.limb) && q.to === 'floor' && tb >= q.t0 && tb <= q.t1)
    )
      best = 0;
    // Auch am Boxsack oder Tisch zählt in einer fertigen Datei das Netz, nicht die grobe Körperform
    if (best && M.bare && a.fig !== b.fig) {
      const real = a.fig ? inThing(M, a.name, b.name) : inThing(M, b.name, a.name),
        D = real ? few(nT, t0, t1, tb).map(i => [real(S.frames[i]), nT[i]]) : [];
      if (D.length && D.every(([d]) => d !== null)) {
        [best, tb] = D.reduce((x, y) => (y[0] > x[0] ? y : x));
        if (best <= tol(a, b)) best = 0;
      }
    }
    // Auch ein fester Abstand hält den Oberarm an einem breiten Körper beim Stehen und Gehen nicht ganz frei. Das liegt an der Figur, nicht am Text
    if (
      best &&
      clip.wide &&
      [a, b].some(n => /^arm\./.test(n.name)) &&
      [a, b].some(n => /^(hips|spine\d?|leg)/.test(n.name))
    )
      wide.push([best, `${a.name}/${b.name}`]);
    else if (best)
      hits.push([
        best,
        `HIT ${a.name}/${b.name} t=${r2(t0)}-${r2(t1)} deepest ${cm(best)}${always} at ${r2(tb)} near ${at.map(r2).join(',')}`,
      ]);
  }
  hits.sort((a, b) => b[0] - a[0]);
  // Steckt ein Arm im Rumpf, genügt eine Zeile je Armstück: Das Netz sagt für Becken, Bauch und Brust dasselbe
  const said = new Set();
  for (const [, l] of hits) {
    const m =
        M.bare &&
        /^HIT (?:(?:hips|spine\d?)\/((?:arm|elbow|hand)\.[lr])|((?:arm|elbow|hand)\.[lr])\/(?:hips|spine\d?)) /.exec(
          l,
        ),
      k = m && (m[1] ?? m[2]);
    if (k && said.has(k)) continue;
    if (k) said.add(k);
    out.push(l);
  }
  if (wide.length) {
    const [d, w] = wide.sort((a, b) => b[0] - a[0])[0];
    info.push(
      M.bare
        ? `${w} overlap by ${cm(d)} in every frame alike: clothing or a wide body, not the motion`
        : `${w} touch by ${cm(d)}: the body is wide there, nothing to fix`,
    );
  }
  if (restHits.length && !M.bare)
    info.push(
      `rest overlap ${restHits.slice(0, 6).join('; ')}${restHits.length > 6 ? ` +${restHits.length - 6}` : ''} (fine for joints)`,
    );
  // --- Boden, Rutschen, Gleichgewicht
  const low = (g, n) => {
    let y = 1e9;
    for (const s of n.hull ?? n.samples) y = Math.min(y, g[n.i].p[1] + qrot(g[n.i].q, s.p)[1] - s.r);
    return y;
  };
  if (M.ground)
    for (const n of body) {
      const r0 = Math.min(0, low(G0, n));
      let m = 0,
        t0 = null,
        t1,
        tb;
      G.forEach((g, i) => {
        const y = low(g, n) - r0;
        if (
          y <
          -(n.fig && M.external
            ? 0.012 * Math.max(0.7, Math.min(1, M.scale))
            : n.fig || S.march?.feet.some(q => q.f === n)
              ? 0.008
              : 0.002)
        ) {
          t0 ??= nT[i];
          t1 = nT[i];
          if (y < m) {
            m = y;
            tb = nT[i];
          }
        }
      });
      // Im Zweifel entscheidet die Haut: Zehen ohne eigenen Knochen und dicke Sohlen sind in der groben Körperform nur geschätzt
      if (m < 0 && n.fig && M.external && !M.beast) {
        const real = lowest(M, n.name);
        if (real) {
          const rest = Math.min(0, real(S.restPose));
          m = 0;
          for (const i of few(nT, t0, t1, tb)) {
            const y = real(S.frames[i]) - rest;
            if (y < m) [m, tb] = [y, nT[i]];
          }
          if (m > -0.012 * Math.max(0.7, Math.min(1, M.scale))) m = 0;
        }
      }
      if (m < 0) out.push(`FLOOR ${n.name} t=${r2(t0)}-${r2(t1)} sinks ${cm(-m)} at ${r2(tb)}`);
    }
  // Finger haben keinen eigenen Körper für die Berührung, hier zählen ihre Gelenke und Spitzen
  if (M.ground)
    for (const c of 'lr') {
      const L = nodes
        .filter(n => n.finger?.c === c)
        .map(n => {
          const kid = nodes.find(m => m.finger && m.parent === n.i),
            tip = kid ? sub(kid.rest, n.rest) : mul(sub(n.rest, nodes[n.parent].rest), 0.85);
          return { i: n.i, tip, r: n.thick ?? 0.006 * M.scale };
        });
      let deep = 0.015 * M.scale,
        at = null,
        t0,
        t1;
      if (L.length)
        S.frames.forEach((f, k) => {
          const y = -Math.min(...L.map(({ i, tip, r }) => f.p[i][1] + qrot(f.W[i], tip)[1] - r));
          if (y < 0.015 * M.scale) return;
          t0 ??= nT[k];
          t1 = nT[k];
          if (y > deep || at === null) {
            deep = y;
            at = nT[k];
          }
        });
      if (at !== null)
        out.push(
          `FLOOR fingers.${c} t=${r2(t0)}-${r2(t1)} sink ${cm(deep)} at ${r2(at)}: raise hand.${c}, or close them with grip.${c}`,
        );
    }
  // Punkte, an denen der Körper auf festen Teilen aufliegt: Stuhl, Bett, Tisch; wer liegt oder kriecht, liegt auf dem Boden
  const own = n => {
      while (n.parent >= 0 && !n.fig) n = nodes[n.parent];
      return n.fig || clip.holds.some(h => h.n === n);
    },
    props = body.filter(n => !n.fig && !n.soft && !own(n)),
    trunk = body.filter(n => n.fig && !/^(foot|toe|paw|knee|head|finger|thumb)/.test(n.name)),
    // Ein Schienbein trägt nur, wenn die Figur darauf kniet
    kneeling = g =>
      body.filter(n => n.fig && /^knee\./.test(n.name) && !M.beast && g[n.i].p[1] < 0.13 * M.scale),
    onFloor = g =>
      [...trunk, ...kneeling(g)].flatMap(a =>
        a.samples
          .map(s => ({ w: add(g[a.i].p, qrot(g[a.i].q, s.p)), r: s.r }))
          .filter(({ w, r }) => w[1] - r < 0.03)
          .map(({ w }) => [w[0], w[2]]),
      ),
    borne = g =>
      props.flatMap(b =>
        trunk.flatMap(a =>
          dist(g[a.i].p, g[b.i].p) > a.R_ + b.R_ + 0.03
            ? []
            : a.samples
                .map(s => ({ w: add(g[a.i].p, qrot(g[a.i].q, s.p)), r: s.r }))
                .filter(({ w, r }) => b.sdf(qrot(qinv(g[b.i].q), sub(w, g[b.i].p))) - r < 0.03)
                .map(({ w }) => [w[0], w[2]]),
        ),
      );
  if (S.notes.some(n => n.k === 'STEADY'))
    info.push(
      `steady has nothing to hold: motion ${clip.motion.name} is not on the ground, it plays as recorded`,
    );
  const fix = S.motion?.fixed;
  if (fix?.v > 0.16 * M.scale)
    out.push(
      `STEADY moves ${fix.foot} by ${cm(fix.v)} at ${r2(fix.t)}: the feet of motion ${S.motion.name} do not fit its body path; ${S.motion.name && clip.motion.steady === true ? 'take steady off, or ' : ''}cut or replace the clip`,
    );
  if (M.by.hips?.fig) {
    const h = M.by.hips,
      H = h.rest[1],
      go = S.frames.map((f, i) =>
        i ? Math.hypot(...[0, 2].map(k => f.p[h.i][k] - S.frames[i - 1].p[h.i][k])) : 0,
      ),
      // Sprung: ein Bild weit weg, davor und danach ruhig
      jump = go.findIndex((d, i) => d > 0.08 * H && d > 4 * Math.max(go[i - 1] ?? 0, go[i + 1] ?? 0));
    if (jump > 0)
      out.push(
        `JUMP the whole body skips ${cm(go[jump])} within one frame at ${r2(nT[jump])}: the clips meet at different places`,
      );
    // Rutschen auf dem Sitz: das Becken bleibt gleich hoch, liegt auf und wandert trotzdem
    let from = 0,
      slip = 0,
      at = 0;
    for (let i = 1; i < G.length; i++) {
      const y = k => S.frames[k].p[h.i][1];
      if (y(i) > 0.8 * H || Math.abs(y(i) - y(from)) > 0.025 * H || i === jump) {
        from = i;
        continue;
      }
      const d = Math.hypot(...[0, 2].map(k => S.frames[i].p[h.i][k] - S.frames[from].p[h.i][k]));
      if (d > Math.max(slip, 0.1 * H) && borne(G[i]).length && borne(G[from]).length) {
        slip = d;
        at = nT[i];
      }
    }
    if (slip)
      out.push(
        `SLIDE hips slip ${cm(slip)} across the seat until ${r2(at)}: seated clips start and end in different places`,
      );
  }
  const MASS = M.beast ? BMASS : HMASS,
    feet = body.filter(n => (M.beast ? /^(toe|paw)\./ : /^(foot|toe)\./).test(n.name));
  if (feet.length && M.ground && M.by.hips) {
    const {
      feet: contactFeet,
      grounded,
      meanSpeed,
      speedLimit,
      skidDuration,
      skidFrameTime,
      skidFoot,
    } = measureContacts(M, S);
    phases = contactPhases(
      nT,
      contactFeet.map(e => [e.join('.'), grounded[e.join('.')]]),
      S.loop,
    );
    if (!S.gait?.falls && !S.gait?.collapse && (meanSpeed > speedLimit || skidDuration > 0.07))
      out.push(
        `SLIDE foot soles avg ${cm(meanSpeed)}/s${skidDuration > 0.07 ? `, ${skidFoot} skids ${r2(skidDuration)}s until ${r2(skidFrameTime)}` : ''}`,
      );
    const iv = a => {
      const r = [];
      a.forEach((v, i) => {
        if (S.loop && S.gait && i === a.length - 1 && !a[i - 1]) return;
        if (v && !a[i - 1]) r.push([i, i]);
        if (v) r.at(-1)[1] = i;
      });
      return r.map(([x, y]) => r2(nT[x]) + '-' + r2(nT[y])).join(',') || 'none';
    };
    info.push(
      `contact ${contactFeet.map(([e, sd]) => (M.beast ? e + '.' + sd : sd.toUpperCase()) + ' ' + iv(grounded[e + '.' + sd])).join(' ')}${G.every((_, i) => contactFeet.some(e => grounded[e.join('.')][i])) ? ', always grounded' : ''}; sole slide avg ${cm(meanSpeed)}/s (limit ${Math.round(speedLimit * 100)})`,
    );
    for (const m of clip.moved ?? [])
      info.push(
        S.clip.poses
          ? `kept ${m.n} out of the body by up to ${Math.round(m.deg)}° at ${r2(m.t)}`
          : `${m.n} turned ${Math.round(m.deg)}° away from the recording at ${r2(m.t)} to keep it out of the body: if the pose matters there, take another clip (${'`motion NAME*`'} compares them)`,
      );
    if (S.gait?.info && !S.strike) info.push(S.gait.info);
    if (clip.chain && M.by.hips) {
      const i = M.by.hips.i,
        a = S.frames[0].p[i],
        b = S.frames.at(-1).p[i];
      info.push(
        `hips world x,z (m) ${r2(a[0])},${r2(a[2])} -> ${r2(b[0])},${r2(b[2])}; net ${r2(Math.hypot(b[0] - a[0], b[2] - a[2]))}m`,
      );
    }
    const later = S.strike && M.all?.find(c => c.chain?.L.some(l => l.n === S.name));
    for (const k of strikes)
      if (later && k.mode && k.gap > 0.02)
        info.push(`aims at ${k.name} from where chain ${later.name} puts the figure`);
      else strikeLines(k, out, info);
    // Steht das Ziel falsch, sind weitere Beruehrungen mit ihm nur die Folge
    if (out.some(l => /^(MISS|CLOSE)/.test(l)))
      for (const n of strikes.flatMap(k => k.target ?? []))
        for (let i = out.length; i--;)
          if (out[i].startsWith('HIT ') && out[i].split(' ')[1].split('/').includes(n.name)) out.splice(i, 1);
    if (S.gait && !S.gait.info) {
      const hy = S.frames.map(f => f.p[M.by.hips.i][1]);
      info.push(
        `speed ${r2(Math.abs(S.gait.speed || S.gait.side || 0))}m/s${S.gait.speed < 0 ? ' backward' : S.gait.side ? ` to its ${S.gait.side > 0 ? 'left' : 'right'}` : ''}, ${clip.gait.opt.travel ? 'hips travel' : 'in place, would travel'} ${r2(S.gait.stride)}m per loop${S.gait.spin ? `, turns ${r2(Math.abs(S.gait.spin))} degrees/s to its ${S.gait.spin > 0 ? 'left' : 'right'} (circle radius ${r2(S.gait.radius)}m)` : ''}, ${M.beast ? r2((S.gait.cycles ?? 1) / S.dur) + ' strides/s' : Math.round((120 * (S.gait.cycles ?? 1)) / S.dur) + ' steps/min'}, hips bob ${cm(Math.max(...hy) - Math.min(...hy))}`,
      );
    } else if (S.motion?.stride)
      info.push(
        `speed ${r2(Math.abs(S.motion.speed))}m/s${S.motion.speed < 0 ? ' backward' : ''}, in place, would travel ${r2(Math.abs(S.motion.stride))}m per loop`,
      );
    else if (!S.gait || S.gait.balance) {
      let worst = 0,
        wt,
        wd;
      const lean = []; // je Bild: wie weit der Schwerpunkt neben den Füßen liegt, wo er ist und welche Füße tragen
      G.forEach((g, i) => {
        let c = [0, 0, 0],
          ms = 0;
        for (const n of body) {
          const m = MASS[n.name.split('.')[0]];
          if (!n.fig || !m) continue;
          const mid = mul(
            n.samples.reduce((a, s) => add(a, s.p), [0, 0, 0]),
            1 / n.samples.length,
          );
          c = add(c, mul(add(g[n.i].p, qrot(g[n.i].q, mid)), m));
          ms += m;
        }
        c = mul(c, 1 / ms);
        const under = feet.map(n => n.samples.some(s => add(g[n.i].p, qrot(g[n.i].q, s.p))[1] - s.r < 0.02));
        const P = feet
          .flatMap(n => n.samples.map(s => [add(g[n.i].p, qrot(g[n.i].q, s.p)), s.r]))
          .filter(([w, r]) => w[1] - r < 0.02)
          .flatMap(([w, r]) => [
            [w[0] - r, w[2]],
            [w[0] + r, w[2]],
            [w[0], w[2] + r],
            [w[0], w[2] - r],
          ]);
        let seated = false,
          [d, dir] = P.length ? outside(P, [c[0], c[2]]) : [0, ''];
        if (d > 0.02) {
          // Wer sitzt, sich anlehnt oder aufstützt, wird auch dort getragen
          const rest = [...borne(g), ...onFloor(g)];
          seated = rest.length > 0;
          if (rest.length) [d, dir] = outside([...P, ...rest], [c[0], c[2]]);
        }
        lean.push({ d, dir, c, under, seated, air: !P.length, t: nT[i] });
      });
      // Auf der Stelle zieht der Boden unter der Figur durch, dann zählt sein Tempo mit
      const ground = i =>
          S.belt ? Math.abs(S.belt[i] ?? 0) : S.gait && !clip.gait?.opt.travel ? Math.abs(S.gait.speed || 0) : 0,
        // Echter Flug: kein Fuß am Boden, und der Schwerpunkt steigt oder fällt. Wer nur schwebt oder mit baumelnden Beinen sitzt, fliegt nicht
        flies = lean.map(() => false),
        fast = 1.2 * Math.sqrt(M.scale);
      for (let i = 0; i < lean.length; i++) {
        if (!lean[i].air) continue;
        let k = i;
        while (lean[k + 1]?.air) k++;
        const y = lean.slice(Math.max(0, i - 1), k + 2).map(q => q.c[1]);
        if (Math.max(...y) - Math.min(...y) > 0.015 * M.scale || ground(i) > fast) flies.fill(true, i, k + 1);
        i = k;
      }
      const flightNear = (a, b) =>
        lean.some((q, j) => flies[j] && [0, S.loop ? S.dur : 0, S.loop ? -S.dur : 0].some(o => q.t + o > a - 0.3 && q.t + o < b + 0.3));
      let moving = null;
      // Gehen ist aufgefangenes Fallen: liegt der Schwerpunkt nur kurz daneben und setzt dann ein Fuß neu auf, ist alles in Ordnung
      for (let i = 0; i < lean.length; i++) {
        if (lean[i].d <= 0.02) continue;
        let k = i;
        while (k + 1 < lean.length && lean[k + 1].d > 0.02) k++;
        const run = lean.slice(i, k + 1),
          time = lean[k].t - lean[i].t,
          next = lean[k + 1],
          a = lean[i - 1] ?? lean[i],
          b = next ?? lean[k],
          speed = Math.hypot(b.c[0] - a.c[0], b.c[2] - a.c[2]) / (b.t - a.t || 1) + ground(i),
          swaps = run.some(q => q.under.some((on, j) => on !== run[0].under[j])),
          // aufgefangen: ein Fuß setzt neu auf, oder es geht auf den Sitz oder gerade von ihm hoch
          step =
            next?.seated ||
            lean[i - 1]?.seated ||
            next?.under.some((on, j) => on && run.some(q => !q.under[j])),
          // Absprung und Landung: Kurz vor und nach einem Flug muss niemand über seinen Füßen stehen
          stride = (time < 0.8 && (step || speed > 0.4 || flightNear(run[0].t, run.at(-1).t))) || (speed > fast && swaps);
        if (stride) {
          for (const q of run) if (q.d > (moving?.d ?? 0.1 * M.scale)) moving = q;
        } else
          for (const q of run)
            if (q.d > worst) {
              worst = q.d;
              wt = q.t;
              wd = q.dir;
            }
        i = k;
      }
      const sits =
        M.by.hips &&
        G[nT.indexOf(wt)]?.[M.by.hips.i].p[1] < 0.75 * M.by.hips.rest[1] &&
        /back/.test(wd) &&
        !props.length;
      // In einer fertigen Bewegung ist das kein Fehler: Sie ist so aufgenommen, meist lehnt oder sitzt dort jemand
      if (worst > 0.02 && !sits && S.motion && !clip.tracks.some(T => /^(hips|spine|leg)/.test(T.node ?? '')))
        info.push(
          `mass ${cm(worst)} outside feet at ${r2(wt)} (${wd}), as recorded: fine in a fast move, else it leans or sits on something that is missing here`,
        );
      else if (worst > 0.02)
        out.push(
          `BALANCE mass ${cm(worst)} outside feet at ${r2(wt)} (${wd}); ${sits ? (M.bare ? 'sitting? name the seat with --part' : 'sitting? put a part under the hips') : 'fine if a fast move, else shift hips'}`,
        );
      else if (moving && (flies.some(Boolean) || ground(0) > fast))
        info.push(
          `balance in motion: mass up to ${cm(moving.d)} outside ${feet.filter((_, j) => moving.under[j]).map(n => n.name).join(' ') || 'the feet'} at ${r2(moving.t)}${flies.some(Boolean) ? `, in the air ${flown(flies, nT)}` : ''}: right while it runs or jumps, the next foot catches it`,
        );
      else info.push('balance ok');
    }
  }
  if (clip.gait && !S.gait?.falls) {
    // Schluessel, die der fertige Baustein gleich wieder ueberschreibt
    const RE = M.beast ? /^(leg|knee|foot|toe|arm|elbow|hand|paw)\./ : /^(leg|knee|foot|toe)\./,
      dead = [
        ...new Set(
          clip.tracks
            .filter(T => T.type === 'key' && RE.test(T.node))
            .map(T => T.node.replace(/\.[lr]$/, '')),
        ),
      ];
    if (dead.length && !S.gait?.jump)
      info.push(
        `no effect on planted limbs: ${dead.join(' ')} keys (\`${clip.gait.kind}\` places them; use its options or \`ik foot.l ...\`)`,
      );
  }
  if (clip.runs)
    info.push(`speed ${r2(clip.runs)}m/s, in place, would travel ${r2(clip.runs * S.dur)}m per loop`);
  if (S.march) {
    if (S.march.plan) info.push('workspace: ' + S.march.plan + ' foot placement, stride preserved');
    const tracks = S.march.feet.map(({ f, S: sole }) => [
      f.name,
      G.map(g => f.samples.some(s => add(g[f.i].p, qrot(g[f.i].q, s.p))[1] - s.r <= sole[1] + 0.01)),
    ]);
    phases = contactPhases(nT, tracks, S.loop);
    info.push(
      `speed ${r2(S.march.speed)}m/s, ${clip.march.opt.travel ? 'travels' : 'in place, would travel'} ${r2(S.march.stride)}m per loop; plants ${S.march.feet.map(q => `${q.f.name} ${r2((q.ph * S.dur) / (clip.march.opt.cycles ?? 1))}`).join(' ')}`,
    );
  }
  // --- Lose Teile: schweben sie ohne Beruehrung?
  for (const n of body)
    if (n.joint === 'free' && n.parent < 0) {
      const v = S.frames.map((f, i) =>
        i ? dist(f.p[n.i], S.frames[i - 1].p[n.i]) / (nT[i] - nT[i - 1]) : 0,
      );
      if (Math.max(...v) < 0.05 && !M.ground) continue;
      const gap = i => {
        let m = M.ground ? low(G[i], n) : 9;
        const h = clip.holds.find(
          h => h.n === n && h.fingers && nT[i] >= h.t0 - 1e-6 && nT[i] <= h.t1 + 1e-6,
        );
        if (h && h.palmGap < 0.03 * M.scale) return 0;
        for (const o of body) {
          if (o === n || m < 0.012) continue;
          const A = G[i][n.i],
            B = G[i][o.i];
          if (dist(A.p, B.p) - n.R_ - o.R_ > m) continue;
          for (const [a, b, q, r] of [
            [n, o, A, B],
            [o, n, B, A],
          ])
            for (const s of a.samples)
              m = Math.min(m, b.sdf(qrot(qinv(r.q), sub(add(q.p, qrot(q.q, s.p)), r.p))) - s.r);
        }
        return m;
      };
      const D = S.drops.find(d => d.n === n);
      if (D)
        info.push(
          D.land
            ? `${n.name} dropped at ${r2(D.t0)}s, touches at ${r2(D.land)}s, ends on ${D.on} at ${D.p.map(r2).join()}`
            : `${n.name} dropped at ${r2(D.t0)}s, still falling at the end`,
        );
      // Freier Flug: fällt mit der Erdbeschleunigung und behält sein Tempo nach vorn
      const flies = i =>
        M.bare &&
        [i - 1, i, i + 1].some(k => {
          const [A, B, C] = [k - 1, k, k + 1].map(j => S.frames[j]?.p[n.i]);
          if (!A || !B || !C) return false;
          const h = (nT[k + 1] - nT[k - 1]) / 2,
            a = [0, 1, 2].map(j => (A[j] + C[j] - 2 * B[j]) / (h * h));
          return Math.abs(a[1] + 9.81) < 3.5 && Math.hypot(a[0], a[2]) < 3.5;
        });
      let t0 = null,
        t1,
        g = 0,
        fly0 = null,
        fly1;
      v.forEach((x, i) => {
        if (x < 0.05 || (D && nT[i] > D.t0 - 1e-6)) return;
        if (flies(i)) {
          fly0 ??= nT[i];
          fly1 = nT[i];
          return;
        }
        const d = gap(i);
        if (d > 0.02) {
          t0 ??= nT[i];
          t1 = nT[i];
          g = Math.max(g, d);
        }
      });
      if (fly0 !== null) info.push(`${n.name} flies freely t=${r2(fly0)}-${r2(fly1)}`);
      if (t0 !== null)
        out.push(`LOOSE ${n.name} moves untouched t=${r2(t0)}-${r2(t1)}, nearest part up to ${cm(g)} away`);
      const e = gap(G.length - 1);
      if (e > 0.012)
        out.push(
          `FLOATS ${n.name} ends ${cm(e)} from any support${M.bare ? ': name what it stands on with --part' : ''}`,
        );
    }
  // --- Zahnraeder: Uebersetzung und Zahnstellung
  const gears = nodes.filter(n => n.geo?.kind === 'gear');
  for (let i = 0; i < gears.length; i++)
    for (let j = i + 1; j < gears.length; j++) {
      const a = gears[i],
        b = gears[j],
        [ra, ha, ta] = a.geo.dims,
        [rb, hb, tb] = b.geo.dims,
        ctr = (n, f) => add(f.p[n.i], qrot(f.W[n.i], qrot(n.R, n.geo.off))),
        dir = (n, f, d) => qrot(f.W[n.i], qrot(n.R, d)),
        f0 = S.frames[0];
      const d0 = sub(ctr(b, f0), ctr(a, f0)),
        ax = dir(a, f0, a.geo.zdir),
        h = Math.abs(dot(d0, ax)),
        D = Math.hypot(...sub(d0, mul(ax, dot(d0, ax)))),
        m = (Math.PI * ra) / ta;
      if (
        Math.abs(dot(ax, dir(b, f0, b.geo.zdir))) < 0.99 ||
        h > (ha + hb) / 2 ||
        Math.abs(D - ra - rb) > m
      ) {
        if (a.meshes === b || b.meshes === a)
          out.push(
            `GEAR ${a.name}/${b.name} do not touch: centers ${cm(D)} apart, need ${cm(ra + rb)}, same axis and depth`,
          );
        continue;
      }
      if (Math.abs(ra / ta - rb / tb) > (0.02 * ra) / ta) {
        out.push(`GEAR ${a.name}/${b.name} teeth differ in size: radius/teeth must match`);
        continue;
      }
      if (Math.abs(D - ra - rb) > 0.15 * m)
        out.push(`GEAR ${a.name}/${b.name} centers ${cm(D)} apart, need ${cm(ra + rb)}`);
      let w = 0,
        w0,
        wt;
      S.frames.forEach((f, k) => {
        const { e } = gearFit(a, b, f);
        if (k === 0) w0 = e;
        if (Math.abs(e) > Math.abs(w)) {
          w = e;
          wt = nT[k];
        }
      });
      if (Math.abs(w0) > 0.06)
        out.push(`GEAR ${a.name}/${b.name} teeth collide: turn ${b.name} by ${r2((-w0 * 360) / tb)}° (rot)`);
      else if (Math.abs(w) > 0.06)
        out.push(`GEAR ${a.name}/${b.name} drift out of mesh at ${r2(wt)}: speeds must be -${ta}/${tb}`);
      else info.push(`gears ${a.name}/${b.name} mesh ok`);
    }
  // --- Deckungsgleiche Flaechen verschiedener Farbe flimmern in jeder Engine
  const same = [],
    flats = nodes
      .filter(n => n.geo?.mesh && !n.skinned)
      .map(n => {
        const m = n.geo.mesh,
          P = m.pos.map(p => add(n.rest, qrot(n.R, p))),
          F = new Map();
        for (const t of m.idx) {
          const v = t.map(i => P[i]),
            c = cross(sub(v[1], v[0]), sub(v[2], v[0])),
            A = len(c) / 2;
          if (A < 1e-9) continue;
          const u = mul(c, 0.5 / A),
            k = [...u.map(x => Math.round(x * 200)), Math.round(dot(u, v[0]) * 2e3)].join();
          if (!F.has(k)) F.set(k, { u, d: dot(u, v[0]), A: 0, T: [] });
          const f = F.get(k);
          f.A += A;
          f.T.push(v);
        }
        return { n, F: [...F.values()].filter(f => f.A > 1e-5) };
      });
  const inTri = (p, [a, b, c], u) => {
      const e = (x, y) => dot(cross(sub(y, x), sub(p, x)), u) > 1e-9;
      return e(a, b) && e(b, c) && e(c, a);
    },
    pts = f =>
      f.T.flatMap(([a, b, c]) =>
        [
          [1, 1, 1],
          [4, 1, 1],
          [1, 4, 1],
          [1, 1, 4],
          [2, 2, 1],
          [1, 2, 2],
          [2, 1, 2],
        ].map(([x, y, z]) => mul(add(add(mul(a, x), mul(b, y)), mul(c, z)), 1 / (x + y + z))),
      );
  for (let i = 0; i < flats.length; i++)
    for (let j = i + 1; j < flats.length; j++) {
      const a = flats[i],
        b = flats[j];
      if (dist(a.n.rest, b.n.rest) > (a.n.R_ ?? 9) + (b.n.R_ ?? 9)) continue;
      if (
        a.F.some(f =>
          b.F.some(
            g =>
              dot(f.u, g.u) > 0.9999 &&
              Math.abs(f.d - g.d) < 2e-4 &&
              (pts(f).some(p => g.T.some(t => inTri(p, t, g.u))) ||
                pts(g).some(p => f.T.some(t => inTri(p, t, f.u)))),
          ),
        )
      )
        (a.n.mat !== b.n.mat ? out : okp.has(a.n.name + '|' + b.n.name) ? [] : same).push(
          a.n.mat === b.n.mat
            ? `${a.n.name}/${b.n.name}`
            : `FLICKER ${a.n.name}/${b.n.name} share a surface (${(f => ['x', 'y', 'z'].map((c, i) => (Math.abs(f.u[i]) > 0.99 ? `${c}=${r2(f.d * f.u[i])}` : '')).join('') || `normal ${f.u.map(r2).join()}`)(a.F.find(f => b.F.some(g => dot(f.u, g.u) > 0.9999 && Math.abs(f.d - g.d) < 2e-4)))}): move or resize one by .001`,
        );
    }
  if (same.length)
    info.push(
      `same-color shared surfaces, spots in ray tracers only: ${same.slice(0, 6).join('; ')}${same.length > 6 ? ` +${same.length - 6}` : ''}`,
    );
  // --- Naht, Spruenge, Kopplungen
  const a = S.frames[0],
    b = S.frames.at(-1);
  let w = 0,
    wn,
    wp = 0,
    wpn;
  if (S.loop) {
    nodes.forEach((n, i) => {
      const d = qang(a.W[i], b.W[i]),
        e = clip.gait?.opt.travel || clip.march?.opt.travel || S.gait?.forward ? 0 : dist(a.p[i], b.p[i]);
      if (S.gait?.spin && clip.gait.opt.travel) return;
      if (d > w) {
        w = d;
        wn = n;
      }
      if (e > wp) {
        wp = e;
        wpn = n;
      }
    });
    if (w > 1.5) out.push(`LOOP ${wn.name} jumps ${Math.round(w)}° at the seam`);
    else if (wp > 0.005) out.push(`LOOP ${wpn.name} jumps ${cm(wp)} at the seam`);
  }
  const thrown = clip.pairs.find(h => h.throws);
  const guided = clip.holds.filter(h => h.reach); // `grab` mit einer Hand
  const fast =
    12 *
    (M.beast
      ? Math.min(1.7, Math.max(1, Math.sqrt(0.7 / M.scale))) * (S.gait?.jump || S.gait?.quick ? 2 : 1)
      : S.gait?.quick
        ? 1.6
        : 1);
  const legs = !M.beast && clip.gait?.kind === 'jump';
  const push = legs
    ? 36 * clamp(Math.sqrt(0.9 / nodes.find(n => n.name === 'leg.l').rest[1]), 1, 1.5)
    : fast * (M.beast && S.gait?.jump ? 1.5 : 1);
  let jw = 0,
    jn,
    jt,
    tw = false; // kleine Tiere bewegen sich schneller, beim Aufkommen gibt ein Bein schlagartig nach, kurze Beine strecken sich beim Absprung in zwei Bildern
  nodes.forEach((n, i) => {
    if (n.hinge) return;
    const lw = f => (n.parent < 0 ? f.W[i] : qmul(qinv(f.W[n.parent]), f.W[i])),
      st = [];
    for (let k = 1; k < S.frames.length; k++) st.push(qang(lw(S.frames[k - 1]), lw(S.frames[k])));
    st.forEach((v, k) => {
      if (S.own && v <= 1.15 * S.own[i]) return;
      // Was die Quelle an dieser Stelle fast genauso schnell dreht, ist ihr eigenes Tempo
      if (S.step && v <= 1.25 * Math.max(...[-2, -1, 0, 1, 2].map(d => S.step[k + d]?.[i] ?? 0))) return;
      if (
        v >
          ((M.beast && S.gait?.jump
            ? /^(leg|knee|foot|toe|arm|elbow|hand|paw)\./
            : /^(leg|knee|foot|toe)\./
          ).test(n.name)
            ? push
            : fast *
              (S.strike && /^(hand|elbow)/.test(n.name) && Math.abs(nT[k] - S.strike.t) < 0.2 ? 1.6 : 1) *
              (thrown &&
              /^(hand|elbow|arm)/.test(n.name) &&
              nT[k] > thrown.tw - 0.05 &&
              nT[k] < thrown.t1 + 0.3
                ? 1.6
                : 1)) &&
        v > 3 * Math.max(st[k - 1] ?? (S.loop ? st.at(-1) : 0), st[k + 1] ?? (S.loop ? st[0] : 0)) &&
        v > jw
      ) {
        jw = v;
        jn = n;
        jt = nT[k];
      }
    });
  });
  if (jw && jn.soft) {
    const f = S.frames,
      k = f.findIndex((_, i) => nT[i] === jt),
      d = i => {
        const kid = nodes.find(m => m.parent === jn.i) ?? jn;
        return norm(sub(f[i].p[kid.i], f[i].p[jn.i]));
      };
    tw = dot(d(k), d(Math.min(k + 1, f.length - 1))) > 0.995;
  }
  // Eine unveränderte Bewegung aus einer Datei darf so schnell sein, wie sie ist
  if (jw && (!S.motion?.raw || clip.arms || guided.length || clip.grips.length))
    out.push(
      `JUMP ${jn.name} ${Math.round(jw)}° in one frame at ${r2(jt)}${jn.soft && tw ? ' (twist about its length)' : ''}`,
    );
  // Umschlagende Gelenke, die schon in der fremden Aufnahme stecken: Reparieren ging nicht, also sagen
  if (S.motion && clip.motion.foreign && !jw) {
    let bad = null;
    nodes.forEach((n, i) => {
      if (!n.fig || n.finger || n.virtual || n.parent < 0) return;
      const lw = f => qmul(qinv(f.W[n.parent]), f.W[i]),
        st = S.frames.slice(1).map((f, k) => qang(lw(S.frames[k]), lw(f)));
      st.forEach((v, k) => {
        if (v > 60 && v > 1.6 * Math.max(st[k - 2] ?? 0, st[k + 2] ?? 0) && !(v <= bad?.v))
          bad = { v, n, t: nT[k + 1] };
      });
    });
    if (bad)
      out.push(
        `JUMP ${bad.n.name} ${Math.round(bad.v)}° in one frame at ${r2(bad.t)}, already in the recording: take another clip`,
      );
  }
  // In einer fertigen Datei springt ein Gelenk in einem einzigen Bild um, davor und danach ist es ruhig. Die Hand bleibt dabei oft am Ort, dann sieht es kein anderer Befund
  if (M.bare) {
    let bad = null;
    nodes.forEach((n, i) => {
      if (!n.fig || n.finger || n.virtual || n.parent < 0) return;
      const lw = f => qmul(qinv(f.W[n.parent]), f.W[i]),
        st = S.frames.slice(1).map((f, k) => qang(lw(S.frames[k]), lw(f)));
      st.forEach((v, k) => {
        if (v > 45 && v > 7 * Math.max(1, st[k - 1] ?? 0, st[k + 1] ?? 0) && !(v <= (bad?.v ?? 0) + 2))
          bad = { v, n, a: nT[k], b: nT[k + 1] };
      });
    });
    if (bad)
      out.push(
        `JUMP ${bad.n.name} flips ${Math.round(bad.v)}° between ${r2(bad.a)} and ${r2(bad.b)}, calm before and after: spread the turn over .2s or keep the angle on one side`,
      );
  }
  // Ein Ding, das die Hände führen, ändert sein Tempo nicht von einem Bild aufs nächste
  const carried = new Map(),
    arm = nodes.filter(n => /^(arm|elbow)\./.test(n.name)).map(n => n.i);
  for (const h of [...clip.pairs, ...guided]) {
    const i = M.by[h.part]?.i,
      F = S.frames,
      // Tempowechsel zwischen zwei Bildern
      kick = k =>
        k < 1 || k > F.length - 2 ? 0 : len(sub(add(F[k + 1].p[i], F[k - 1].p[i]), mul(F[k].p[i], 2)));
    if (i == null) continue;
    for (let k = 1; k < F.length - 1; k++) {
      if (nT[k] < h.t0 - 0.05 || nT[k] > h.t1 + (h.to ? 0.05 : -0.05)) continue;
      if (h.throws && nT[k] > h.tw - 0.05) continue; // hier soll es schnell werden
      // Einen Ruck, den die Quelle selbst im Arm hat, macht das Ding mit
      if (
        S.step &&
        arm.some(j =>
          [-1, 0, 1].some(d => Math.abs((S.step[k + d]?.[j] ?? 0) - (S.step[k + d - 1]?.[j] ?? 0)) > 4),
        )
      )
        continue;
      const v = kick(k),
        calm = Math.max(...[-5, -4, -3, 3, 4, 5].map(d => kick(k + d)));
      if (v > 0.025 * M.scale && v > 2.5 * calm && v > (carried.get(h.part)?.v ?? 0))
        carried.set(h.part, { v, t: nT[k] });
    }
  }
  for (const [part, { v, t }] of carried)
    out.push(`JUMP ${part} jerks by ${cm(v)} within one frame at ${r2(t)} while it is carried`);
  for (const c of M.softs)
    if (clip.tracks.some(T => (T.type === 'wrap' || T.type === 'ik') && (T.node ?? T.end?.ref) === c.name))
      info.push(`${c.name} is ${r2(c.L)}m long`);
  for (const p of clip.pins) {
    let m = 0,
      tm;
    for (const e of [p.a, p.b]) if (!M.by[e.ref]) throw new Error(`line ${p.ln}: "${e.ref}" does not exist`);
    S.frames.forEach((f, i) => {
      const d = dist(
        worldAnchor(M.by[p.a.ref], f, p.a.anchor, p.a.off),
        worldAnchor(M.by[p.b.ref], f, p.b.anchor, p.b.off),
      );
      if (d > m) {
        m = d;
        tm = nT[i];
      }
    });
    if (m > 0.002) out.push(`PIN ${p.a.ref}/${p.b.ref} apart ${cm(m)} at ${r2(tm)}`);
    else info.push(`pin ${p.a.ref}/${p.b.ref} ok`);
  }
  if (clip.motion?.sized)
    info.push(
      `plays ${r2(clip.motion.tempo)}x as fast as recorded, for this body size (\`motion ... tempo 1\` = as recorded)`,
    );
  if (clip.climb) climbLines(M, S, out, info);
  for (const h of clip.pairs ?? []) {
    if (h.throws) {
      throwLines(M, S, h, out, info);
      continue;
    }
    info.push(
      `both hands take ${h.part} at ${r2(h.t0)}${h.to ? ` and set it down at ${r2(h.t1)}` : ' and keep it'}${h.own ? ', it stays between the hands of the clip' : ''}`,
    );
  }
  // Was der Griff von sich aus geändert hat: auf die Ablage gesenkt, zur Hand gedreht
  const put = h => {
    const L = [];
    if (!h.place) return '';
    if (h.to[1] - h.place.p[1] > 0.005) L.push(`lowered ${cm(h.to[1] - h.place.p[1])} onto ${h.place.support}`);
    if (Math.abs(h.place.turn) >= 5) L.push(`turned ${Math.round(Math.abs(h.place.turn))}°`);
    return L.length ? `, ${L.join(' and ')}` : '';
  };
  for (const h of [...clip.holds, ...(clip.grips ?? [])]) {
    if (!h.fingers || h.both) continue;
    const s = M.scale;
    if (h.grip.r > 0.075 * s)
      out.push(
        `GRIP ${h.part} is ${cm(2 * h.grip.r)} thick, too much for one hand: up to ${cm(0.15 * s)}, or carry it with both palms`,
      );
    // An einem festen Griff führt grab die Hand die ganze Zeit, da zählt der Weg dorthin nicht
    else if (
      !h.fixed &&
      h.best?.d < 0.45 * s &&
      (h.best.d < 0.6 * h.off || (h.way?.deg > 30 && h.best.d < h.off - 0.05 * s))
    )
      out.push(
        `GRIP ${h.by} is ${cm(h.off)} from ${h.part} at ${r2(h.t0)}, but only ${cm(h.best.d)} at ${r2(h.best.t)}: grab it from ${r2(h.best.t)} on`,
      );
    else if ((h.palmGap > 0.03 * s || h.palmGap < -0.02 * s) && h.reach)
      continue; // grab kommt nicht hin, das steht schon bei REACH
    else if (h.palmGap > 0.03 * s || h.palmGap < -0.02 * s)
      out.push(
        `GRIP ${h.part} is ${cm(Math.abs(h.palmGap))} ${h.palmGap > 0 ? 'away from' : 'inside'} the palm of ${h.by} at ${r2(h.t0)}: \`grab ${h.by} ${h.part} ${r2(h.t0)}-${r2(h.t1)}\` instead of \`hold\` brings the hand to it`,
      );
    else
      info.push(
        `${h.by} closes around ${h.part} at ${r2(h.t0)}${h.t1 < nT.at(-1) - 0.05 ? `, lets go at ${r2(h.t1)}` : ''}${put(h)}`,
      );
  }
  for (const l of gripLines(M, S, out)) {
    out.push(l);
    // Dann stimmt auch „closes around“ nicht
    const part = /^GRIP (\S+) is carried/.exec(l)?.[1],
      i = part ? info.findIndex(q => q.includes(` closes around ${part} at `)) : -1;
    if (i >= 0) info.splice(i, 1);
  }
  for (const h of clip.holds)
    if (h.fingers) continue;
    else if (out.some(l => l.startsWith(`HIT ${h.by}/${h.part}`) || l.startsWith(`HIT ${h.part}/${h.by}`))) {
      // kleinste waagrechte Verschiebung suchen, bei der die Last hineinpasst
      const k = Math.max(
          0,
          nT.findIndex(t => t >= h.t0 - 1e-6),
        ),
        f = S.frames[k],
        P0 = restAt(h, S),
        fits = d =>
          fit(
            nodes,
            h.n,
            h.h,
            i => f.W[i],
            i => (i === h.n.i ? sub(P0, d) : f.p[i]),
          );
      let go = null;
      for (let s = 0.01; s < 0.26 && !go; s += 0.01)
        for (const d of [
          [0, 0, s],
          [0, 0, -s],
          [s, 0, 0],
          [-s, 0, 0],
        ])
          if (!go && fits(d)) go = d;
      out.push(
        `HOLD ${h.part} does not fit into ${h.by} at ${r2(h.t0)}: ${go ? `move ${h.by} by ${go.map(r2).join()} there` : `make ${h.by} larger or come from another side`}`,
      );
    }
  const seen = new Map(),
    lr = l => l.replace(/\.[lr]\b/g, '.lr'),
    key = l => lr(l).replace(/-?\d+(\.\d+)?/g, '#');
  for (const l of [...out]) {
    if (!/\.[lr]\b/.test(l)) continue;
    const k = key(l);
    if (seen.has(k)) {
      const o = seen.get(k);
      out[out.indexOf(o)] = lr(o);
      out.splice(out.indexOf(l), 1);
      seen.delete(k);
    } else seen.set(k, l);
  }
  {
    // Tentakel: je Kette nur der schlimmste Befund einer Art statt einer Zeile pro Glied
    const worst = new Map();
    for (const l of [...out]) {
      const k = l
        .replace(
          /^(\w+) (\S+)/,
          (_, a, b) =>
            a +
            ' ' +
            b
              .split('/')
              .map(
                x =>
                  M.softs.find(
                    c => x.startsWith(c.name + '.') || x.startsWith(c.name.replace(/\.[lr]$/, '.lr') + '.'),
                  )?.name ?? x,
              )
              .join('/'),
        )
        .split(' ')
        .slice(0, 2)
        .join(' ');
      if (!M.softs.length || !/^(HIT|FLOOR|LIMIT|JUMP|LOOP)/.test(l)) continue;
      const v = parseFloat(/(?:deepest|sinks|wants|jumps) (-?[\d.]+)/.exec(l)?.[1] ?? 0),
        o = worst.get(k);
      if (!o) worst.set(k, { l, v });
      else {
        out.splice(out.indexOf(v > o.v ? o.l : l), 1);
        if (v > o.v) worst.set(k, { l, v });
      }
    }
  }
  if (S.ended)
    info.push(
      `runs into ${S.ended.to === 'stand' ? 'a stand' : S.ended.to} from ${r2(S.ended.at)}s, the last frame is the first of ${S.ended.to === 'stand' ? '`idle`' : S.ended.to}`,
    );
  if (S.chose)
    info.push(
      `chose \`strike ${S.chose.word}\` at height ${r2(S.chose.y)}: write a kind yourself to change it${S.chose.room ? `; ${S.chose.part} stands too near for a full strike, move it ${r2(S.chose.room)}m further away` : ''}`,
    );
  if (M.bare) {
    out.push(...leftBehind(M, clip.motion.name), ...stretchLines(M, clip.motion.name));
    const J = jerkLines(M, S, M.like, blowTimes(M, S));
    out.push(...J.out);
    info.push(...J.hints);
    const { at, dur } = readMotion(M.external, clip.motion.name);
    info.push(
      unrestLine(
        unrest(t => at(t).p, dur, M.scale),
        M.like,
      ),
    );
    out.push(...bendLines(M, S), ...hoverLines(M, S));
    const own = carriedLines(M, S);
    out.push(...own.out);
    info.push(...own.info);
    const clap = clapLine(M, S);
    if (clap) info.push(clap);
    const steps = stepLine(M, S);
    if (steps) info.push(steps);
    const face = faceLine(M, clip);
    if (face) info.push(face);
    info.push(...revisionLines(M, clip.motion.name, M.before), ...habitLines(M, clip.motion.name));
  }
  // Wie weit Rücken, Hand und Fuß eines Menschen abknicken, zählt schon in der Tabelle: Jedes Gelenk für sich kann in seinen
  // Grenzen bleiben und der Rücken aus Beugen und Drehen zusammen doch weiter gehen, als ein Mensch kommt. Das fand vorher erst
  // `export --verify` an der fertigen Datei
  else if (M.by.hips && !M.beast) out.push(...bendLines(M, S));
  // Was nicht falsch ist, aber steif aussieht
  if (M.bare || clip.poses)
    for (const l of [blowLine(M, S), wristLine(M, S), headLine(M, S), waveLine(clip)]) if (l) info.push(l);
  // Eine freie Hand, deren geschriebener Weg durch den eigenen Körper führt, geht außen herum. Das ist richtig, sieht aber nach
  // einem Schlenker aus und zeigte sich bisher nur als Tempo
  for (const q of S.detour ?? [])
    info.push(
      `TIP DETOUR hand.${q.side} leaves its written way by ${cm(q.far)} at ${r2(q.t)} (t=${r2(q.a)}-${r2(q.b)}) to stay out of ${q.part}: it swings around. Write it a free place, or the part it rests on (\`hand.${q.side}=knee.${q.side}\`)`,
    );
  if (S.face) info.push(...faceReport(M, S));
  if (M.by.hips) info.push(...fingerReport(M, clip, S));
  if (clip.poses) {
    const l = joltLine(M, S, blowTimes(M, S));
    if (l) info.push(l);
    const fast = tempoLine(M, S);
    if (fast) info.push(fast);
  }
  const small = M.bare ? [] : minor(M, S, out);
  if (small.length)
    info.push(
      `${out.length ? '' : 'usable as it is; '}small marks of the automatic line, no need to fix: ${small.slice(0, 5).join('; ')}${small.length > 5 ? ` +${small.length - 5}` : ''}`,
    );
  const first = /^(LEFT|STRETCH|MISS|CLOSE|REACH|RAM|PIN|STRIDE)/;
  out.sort((a, b) => first.test(b) - first.test(a)); // Ursachen vor Folgen
  // Hinweise zum Bewegungsgefühl helfen, wo jemand Kurven schreibt. An einer Aufnahme kann er damit nichts ändern.
  const written = !clip.motion?.foreign || clip.tracks.some(T => T.type === 'key' && T.ln !== clip.ln),
    tips = written
      ? feel(M, S)
          .filter(l => {
            const m = /^NO WINDUP hand\.[lr].*? at ([\d.]+)/.exec(l);
            return (
              !m ||
              !(clip.poses?.rows ?? clip.intentRows)?.some(
                r =>
                  r.t >= +m[1] - 0.05 &&
                  r.t - Number(m[1]) < 0.3 &&
                  r.words?.some(w => ['cover', 'recoil'].includes(w.word)),
              )
            );
          })
          .filter(l => !(M.bare || clip.poses) || !/^NO WINDUP foot/.test(l))
          // Wer Ruhe verlangt, bekommt keinen Hinweis, dass sich nichts bewegt
          .filter(l => !/^FROZEN/.test(l) || !(clip.expect ?? []).some(e => e.verb === 'still'))
          .map(l => (M.bare ? spoken(l) : l))
      : [];
  if (S.gait?.says) {
    const i = info.findIndex(l => l.startsWith('speed'));
    if (i >= 0) info[i] += `, ${S.gait.says}`;
  }
  if (S.clip.poses) out.push(...wristLine(M, S, true));
  // Eine Zeile, die nur eine Haltung der Datei nennt, trifft sie genau. Sonst springt die Figur beim Wechsel in den nächsten Clip
  for (const q of S.off ?? []) {
    if (q.deg > 3) out.push(`POSE row ${r2(q.t)} misses ${q.name} by ${Math.round(q.deg)}° at ${q.joint}`);
    else if (q.legs > 12)
      info.push(
        `TIP STANCE in row ${r2(q.t)} the feet stand where they stood before, not as in ${q.name} (legs up to ${Math.round(q.legs)}° off): two \`step\` lines there bring them into place`,
      );
  }
  // Die Hand lag in der Vorlage am Kopf, jetzt nicht mehr
  for (const q of leftHead(M, S))
    out.unshift(
      `LOST ${q.limb} rests on the head from ${r2(q.a)} to ${r2(q.b)} in the motion, here it is up to ${cm(q.most)} away at ${r2(q.at)}`,
    );
  // Eine Hand, die ihren Platz in der Posentabelle nicht erreicht
  for (const q of S.touch ?? [])
    if (q.palm > 0.015 * M.scale && !(q.short > 0.02 * M.scale))
      out.unshift(
        `REACH ${q.limb} rests on its fingers at ${r2(q.a)}, the palm stays ${cm(q.palm)} above ${q.to}`,
      );
  for (const q of S.touch ?? [])
    if (q.short > (q.body ? 0.035 : 0.02) * M.scale && !q.auto)
      out.unshift(
        `REACH ${q.limb} stays ${cm(q.short)} short of ${q.to} at ${r2(q.a)}, ${q.body ? 'the arm is stretched' : 'the body already leans as far as it can'}`,
      );
    else if (q.miss?.d > 0.06 * M.scale && !q.auto)
      out.unshift(
        `REACH ${q.limb} stays ${cm(q.miss.d)} short of ${q.to} at ${r2(q.a)}-${r2(q.b)}, worst at ${r2(q.miss.t)}`,
      );
    else if (q.keep && ducksBeside(M, S, q))
      info.push(
        `TIP ${q.limb} lies beside the head as in the motion (${r2(q.a)}-${r2(q.b)}); to shelter the head write ${q.limb}=head.top in the ducking rows`,
      );
  // Antworten auf `expect` stehen zuerst, eine Zeile je Forderung
  const asked = expectations(M, S),
    missed = asked.filter(a => !a.ok).map(a => a.line),
    answers = asked.length
      ? [
          `EXPECT ${asked.length - missed.length} of ${asked.length} met, measured on the visible mesh`,
          ...asked.map(a => '  ' + a.line),
        ]
      : [];
  const cure = cures(M, S, out.slice(0, 12), asked),
    withCure = l => {
      const q = cure.find(q => q.line === l);
      return q ? `${l} -> ${q.say}` : l;
    };
  if (cure.length) answers.forEach((l, i) => (answers[i] = i ? '  ' + withCure(l.slice(2)) : l));
  out.unshift(...missed);
  const rest = out.slice(missed.length).map(withCure);
  if (cure.some(q => q.edits.length))
    info.unshift('`animscribe fix FILE.rig` tries every change behind -> for you and keeps what helps');
  return {
    problems: out,
    phases,
    cures: cure,
    expected: asked,
    restOverlaps,
    info,
    tips,
    text: `${out.length ? out.length + ' ISSUE' + (out.length > 1 ? 'S' : '') : 'OK'} ${S.name} ${r2(S.dur)}s${S.loop ? ' loop' : ''}\n${[...answers, ...rest.slice(0, 12), ...(rest.length > 12 ? [`+${rest.length - 12} more, often caused by the first ones`] : []), ...info, ...tips.map(l => 'TIP ' + l)].map(l => '  ' + l).join('\n')}`,
  };
}
// Wie schnell es wird: In Blindvergleichen gefiel meist die Fassung mit dem höheren Spitzentempo. Die Zahl sagt, ob eine Geste müde wirkt
function tempoLine(M, S) {
  const F = S.frames,
    T = S.times,
    top = k => {
      const n = M.by[k];
      if (!n || F.length < 4) return null;
      let best = { v: 0, t: 0 };
      for (let i = 1; i + 1 < F.length; i++) {
        const v = dist(F[i + 1].p[n.i], F[i - 1].p[n.i]) / (T[i + 1] - T[i - 1]);
        if (v > best.v) best = { v, t: T[i] };
      }
      return { k, ...best };
    },
    of = L =>
      L.map(top)
        .filter(Boolean)
        .sort((a, b) => b.v - a.v)[0],
    parts = [of(['hand.l', 'hand.r']), of(['foot.l', 'foot.r']), of(['hips'])].filter(
      q => q && q.v > 0.3 * M.scale,
    );
  return parts.length
    ? `fastest: ${parts.map((q, i) => `${q.k} ${String(+q.v.toFixed(1))}m/s${i ? '' : ` at ${r2(q.t)}`}`).join(', ')}`
    : null;
}
// Wer seine Bewegung selbst schreibt, kennt die Sprache von animscribe nicht: Tipps ohne Befehle daraus
const spoken = l =>
  l
    .replace(/, or add `natural 1`/, '')
    .replace('add `natural 1` or let chest and head drift 1-2°', 'let chest and head drift 1-2° (breathing)')
    .replace(
      /: hold it with `\+(\S+) (\S+):0 (\S+):(-?\d+) (\S+):0`.*/,
      ': turn $1 by $4° against it at $3, 0 at $2 and $5',
    )
    .replace(/of \+hips\.z or \.x and a turn of hips\.twist/, 'of hips along z or x and a turn of the hips')
    .replace('use smooth keys (drop lin) so it eases', 'ease it');

// Was eine fertige Zeile (grab hands, throw, strike, over) selbst verursacht und was man nicht sieht: Gelenke ein paar Grad über der
// Grenze, Arme und Beine, die sich in der Hocke leicht drücken. Das nimmt minor aus der Liste der Befunde heraus.
function minor(M, S, out) {
  const { clip } = S,
    s = Math.max(0.7, Math.min(1.2, M.scale)),
    // In einer chain gilt dasselbe für die Clips, aus denen sie besteht
    kin = [
      clip,
      ...(clip.chain?.L ?? []).map(l => (M.all ?? M.clips).find(c => c.name === l.n)).filter(Boolean),
    ],
    holds = kin.flatMap(c => [...(c.holds ?? []), ...(c.grips ?? [])]),
    climb = kin.find(c => c.climb)?.climb,
    auto = holds.some(h => h.both) || kin.some(c => c.blow) || climb || S.strike;
  if (!auto) return [];
  // Was der Mensch oder Agent selbst bewegt, beurteilt weiter die ganze Prüfung
  const own = new Set(
      kin
        .flatMap(c => c.tracks ?? [])
        .filter(T => T.type === 'key' && T.ln !== clip.ln && T.ch !== 'grip')
        .flatMap(T => T.nodes?.map(n => n.name.replace(/[.\d].*$/, '')) ?? []),
    ),
    small = [];
  for (let i = 0; i < out.length; i++) {
    const l = out[i],
      [kind, what] = l.split(' '),
      names = (what ?? '').split('/').map(x => x.replace(/[.\d].*$/, ''));
    if (names.some(x => own.has(x))) continue;
    let text = null;
    if (kind === 'LIMIT') {
      const [, v, k, lim] = /wants (-?[\d.]+)°, (min|max) (-?[\d.]+)°/.exec(l) ?? [],
        over = k === 'max' ? v - lim : lim - v,
        // Hocke und gebeugter Rücken haben bei weichem Gewebe mehr Spiel als die übrigen Gelenke
        room = /^leg[\w.]*\.flex/.test(what) ? 22 : /^(knee|spine)[\w.]*\.flex/.test(what) ? 18 : 12;
      if (v !== undefined && over <= room) text = `${what} ${Math.round(over)}° over`;
    } else if (kind === 'HIT') {
      const d = +(/deepest ([\d.]+)cm/.exec(l)?.[1] ?? 99) / 100,
        body = names.every(x => /^(leg|knee|foot|arm|elbow|hand|spine|hips|clav|toe|neck|head)$/.test(x)),
        squat = names.every(x => /^(leg|knee|spine|hips|foot)$/.test(x)),
        held = holds.some(h => what.includes(h.part ?? h.n?.name)) || (climb && what.includes(climb.part)),
        arm = names.some(x => /^(arm|elbow|hand)$/.test(x));
      if (d <= (body ? (squat ? 0.06 : 0.04) : held && arm ? 0.045 : 0) * s) text = `${what} ${cm(d)}`;
    } else if (kind === 'REACH' && /^hand/.test(what)) {
      const d = +(/by ([\d.]+)cm/.exec(l)?.[1] ?? 99) / 100;
      if (d <= 0.025 * s) text = `${what} ${cm(d)} short`;
    } else if (kind === 'REACH' && /^foot/.test(what)) {
      // Der Standfuß hebt sich einen Zentimeter, weil das Bein gestreckt ist
      const d = +(/by ([\d.]+)cm/.exec(l)?.[1] ?? 99) / 100;
      if (d <= 0.012 * s) text = `${what} ${cm(d)} off its spot`;
    } else if (kind === 'FLOOR' && /^fingers/.test(what)) {
      const d = +(/sinks? ([\d.]+)cm/.exec(l)?.[1] ?? 99) / 100;
      if (d <= 0.025 * s) text = `${what} ${cm(d)} in the floor`;
    } else if (kind === 'FLOOR' && /^(foot|toe)/.test(what)) {
      const d = +(/sinks? ([\d.]+)cm/.exec(l)?.[1] ?? 99) / 100;
      if (d <= 0.015 * s) text = `${what} ${cm(d)} in the floor`;
    } else if (kind === 'SLIDE' && climb) {
      // Beim Antreten und Landen gleitet ein Fuß kurz
      const m = /(\S+) skids ([\d.]+)s until ([\d.]+)/.exec(l);
      if (m && +m[2] <= 0.2) text = `${m[1]} glides ${m[2]}s until ${m[3]}`;
    }
    if (!text) continue;
    small.push(text);
    out.splice(i--, 1);
  }
  return small;
}
const restAt = (h, S) => add(h.n.rest, h.d0 ?? [0, 0, 0]);
// Treffer in einer Zeile: was, wann, wie schnell, wohin, oder wie weit daneben
function throwLines(M, S, h, out, info) {
  const d = S.drops.find(d => d.n === h.n),
    hit = d?.groundHit,
    ball = v => v.map(r2).join(),
    { goal } = h,
    // Aufkommen am Ziel: die erste Berührung mit Boden oder Ziel
    where = h.aim?.ref,
    low = h.n.rest[1],
    // Das Ziel ist die Stelle, an der es liegen bleibt
    end = S.frames.at(-1).p[h.n.i],
    off = goal && hit && Math.hypot(end[0] - goal[0], end[2] - goal[2]);
  info.push(
    `throws ${h.part}: hands take it at ${r2(h.t0)}, wind up until ${r2(h.tw)}, let go at ${r2(h.t1)} with ${r2(h.speed)}m/s ${h.over ? 'over the head' : 'from the chest'}${h.refused ? ` (the arms do not get ${h.part} over the head)` : ''}`,
  );
  if (h.speed > h.limit)
    out.push(
      `MISS ${h.part} needs ${r2(h.speed)}m/s, two hands reach about ${r2(h.limit)}: move the target closer or say \`power ${r2(h.limit)}\``,
    );
  const way = d?.obstruction,
    own = way && M.by[way.part]?.fig;
  if (way && way.part !== where && !(own && way.t > h.t1 + 0.3) && (!hit || way.t < hit.t))
    out.push(`MISS ${h.part} hits ${way.part} at ${r2(way.t)}${goal ? ` on its way to ${ball(goal)}` : ''}`);
  else if (where) {
    if (way || d?.on === where) info.push(`${h.part} meets ${where} at ${r2(way?.t ?? d.land)}`);
    else out.push(`MISS ${h.part} does not touch ${where}${hit ? `, it lands at ${ball(hit.p)}` : ''}`);
  } else if (goal && off > 0.05 && Math.abs(goal[1] - low) < 0.02)
    out.push(`MISS ${h.part} ends ${cm(off)} from ${ball(goal)}`);
  else if (hit) info.push(`${h.part} lands at ${ball(hit.p)} at ${r2(hit.t)}, comes to rest at ${ball(end)}`);
  if (Math.abs(h.turn) > 60)
    out.push(
      `MISS the target of ${h.part} is ${Math.round(Math.abs(h.turn))}° to the ${h.turn > 0 ? 'left' : 'right'}, the body turns 60° at most: turn the figure first`,
    );
}
function climbLines(M, S, out, info) {
  const c = S.clip.climb,
    s = M.scale,
    m = S.clip.motion.name,
    z = c.k === 2 ? 'z' : 'x';
  if (c.misfit === 'far')
    return out.push(
      `MISS ${c.part} stands ${r2(c.at)}m from the hips, motion ${m} needs ${r2(0.65 * c.wants.far)}..${r2(1.5 * c.wants.far)}m to run up (best ${r2(c.wants.far)}): move ${c.part} in ${z}, or take another motion`,
    );
  if (c.misfit)
    return out.push(
      `MISS ${c.part} is ${r2(c.top)}m high, motion ${m} gets over about ${r2(c.wants.high)}m: take another motion or change the height`,
    );
  const holds = Object.entries(c.hands).flatMap(([h, L]) => L.map(w => `${h} ${r2(w.t0)}-${r2(w.t1)}`));
  info.push(
    `climbs over ${c.part}${holds.length ? `, hands on top: ${holds.join(', ')}` : ' without leaning on it'}${Math.abs(c.ratio - 1) > 0.25 ? `; run-up ${c.ratio > 1 ? 'stretched' : 'shortened'} to ${r2(c.ratio)}x, most natural with ${c.part} ${r2(c.wants.far)}m from the hips` : ''}`,
  );
  // Ohne jeden Halt darf der Körper nur kurz sein, sonst schwebt er
  let since = null,
    worst = null;
  const hipY = t => {
      const i = S.times.findIndex(x => x >= t - 1e-6);
      return S.frames[i < 0 ? S.frames.length - 1 : i].p[M.by.hips.i][1];
    },
    // Im Flug fällt der Körper: der Bogen über der Sehne gehört zur Zeit in der Luft. Fehlt er, hängt der Körper.
    hangs = (a, b) =>
      hipY((a + b) / 2) - (hipY(a) + hipY(b)) / 2 < 0.3 * 9.81 * ((b - a) ** 2 / 8) &&
      b - a > 0.55 * Math.sqrt(s);
  S.frames.forEach((f, i) => {
    const t = S.times[i],
      held =
        Object.values(c.hands).some(L => L.some(w => t >= w.t0 - 0.05 && t <= w.t1 + 0.05)) ||
        M.nodes.some(
          n =>
            n.fig &&
            n.samples?.some(q => {
              const p = add(f.p[n.i], qrot(qmul(f.W[n.i], n.R), q.p)),
                a = dot(p, c.face);
              return (
                p[1] - q.r < 0.03 * s ||
                (p[1] - q.r < c.top + 0.035 * s &&
                  a + q.r > c.near - 0.035 * s &&
                  a - q.r < c.far + 0.035 * s)
              );
            }),
        );
    if (held) since = null;
    else since ??= t;
    if (since !== null && t - since > (worst?.d ?? 0)) worst = { d: t - since, t: since };
  });
  if (
    worst?.d > Math.sqrt((2 * c.top) / 9.81) + 0.2 * Math.sqrt(s) ||
    (worst && hangs(worst.t, worst.t + worst.d))
  )
    out.push(
      `FLOATS over ${c.part} for ${r2(worst.d)}s from ${r2(worst.t)} without touching it: a different motion, or \`pace\` faster there`,
    );
}
function strikeLines(k, out, info) {
  const who = k.weapon?.part ?? 'fist',
    [x, y, z] = k.way,
    way = [
      y < -0.35 && 'down',
      y > 0.35 && 'up',
      z > 0.35 && 'forward',
      x > 0.35 && 'to its left',
      x < -0.35 && 'to its right',
    ]
      .filter(Boolean)
      .join(' and '),
    swing = `${k.speed.toFixed(1)}m/s ${way}`;
  if (k.weapon) {
    const l = `${who} in hand.${k.weapon.hand}: ${r2(k.weapon.mass)}kg, reaches ${r2(k.weapon.reach)}m past the hand`;
    if (!info.includes(l)) info.push(l);
  }
  if (!k.mode)
    return info.push(`impact at ${r2(k.t)}s${k.own ? ` at ${k.p.map(r2).join()}` : ''}, ${who} ${swing}`);
  const up = v => r2(Math.ceil(v * 20 - 1e-6) / 20) + 'm';
  if (k.gap > 0.02) {
    const [dx, dy, dz] = k.need,
      way = [
        Math.abs(dz) > 0.03 && `${up(Math.abs(dz) + 0.02)} ${dz > 0 ? 'closer' : 'further away'}`,
        Math.abs(dx) > 0.05 && `${up(Math.abs(dx))} to its ${dx > 0 ? 'right' : 'left'}`,
        Math.abs(dy) > 0.05 && `${up(Math.abs(dy))} ${dy > 0 ? 'lower' : 'higher'}`,
      ].filter(Boolean);
    // Bei einem fertigen Clip steht fest, wohin er schlägt
    const own = k.own && k.part && k.part.rest.map((v, i) => r2(v + k.own[i])).join();
    out.push(
      `MISS ${k.name} by ${cm(k.gap)} at ${r2(k.t)} with ${who}: move the target ${way.join(' and ') || 'a little closer'}${own ? `; this motion hits best with ${k.name} at ${own}` : ''}`,
    );
  } else if (k.gap < -0.02)
    out.push(
      `CLOSE ${k.name} is too near for ${who} (${cm(-k.gap)} deep at ${r2(k.t)}): move the target ${up(0.1 - k.gap)} further away`,
    );
  else if (k.short)
    out.push(
      `CLOSE ${k.name} at ${r2(k.t)}: ${who} lands with ${k.shaft}, not its head: move the target ${up(k.short)} further away`,
    );
  else if (k.crowded)
    out.push(
      `CLOSE ${k.name} at ${r2(k.t)}: ${who} hits, but the arm runs into the own leg (${cm(k.crowded)}): move the target ${up(k.crowded + 0.08)} further away`,
    );
  else
    info.push(
      `hits ${k.name} at ${r2(k.t)}s with ${who}, ${swing}, ${{ stop: 'then stops', bounce: 'then bounces off', through: 'then swings through' }[k.mode]}`,
    );
}
// Zeiten, in denen etwas gilt, als Text
function flown(on, T) {
  const L = [];
  on.forEach((v, i) => {
    if (v && !on[i - 1]) L.push([T[i], T[i]]);
    if (v) L.at(-1)[1] = T[i];
  });
  return L.slice(0, 3)
    .map(([a, b]) => (a === b ? r2(a) : `${r2(a)}-${r2(b)}`))
    .join(', ');
}

function outside(P, c) {
  // Abstand ausserhalb der konvexen Huelle, 0 wenn innen
  P = [...P].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]),
    half = Q => {
      const h = [];
      for (const p of Q) {
        while (h.length > 1 && cr(h.at(-2), h.at(-1), p) <= 0) h.pop();
        h.push(p);
      }
      h.pop();
      return h;
    };
  const H = [...half(P), ...half([...P].reverse())];
  let inside = true,
    best = 1e9,
    q;
  H.forEach((a, i) => {
    const b = H[(i + 1) % H.length];
    if (cr(a, b, c) < 0) inside = false;
    const e = [b[0] - a[0], b[1] - a[1]],
      t = Math.max(
        0,
        Math.min(1, ((c[0] - a[0]) * e[0] + (c[1] - a[1]) * e[1]) / (e[0] ** 2 + e[1] ** 2 || 1)),
      ),
      p = [a[0] + e[0] * t, a[1] + e[1] * t],
      d = Math.hypot(c[0] - p[0], c[1] - p[1]);
    if (d < best) {
      best = d;
      q = p;
    }
  });
  if (inside) return [0, ''];
  const dx = c[0] - q[0],
    dz = c[1] - q[1];
  return [best, Math.abs(dz) > Math.abs(dx) ? (dz > 0 ? 'front' : 'back') : dx > 0 ? 'left' : 'right'];
}
// Knapper Lagebericht zu einem Zeitpunkt
export function look(M, S, times, names) {
  const r3 = v => String(+v.toFixed(3));
  return (
    `${S.name} (x = figure's left, y up, z front; nearest frame at ${S.clip.fps} fps)\n` +
    times
      .map(t => {
        const i = Math.round(Math.max(0, Math.min(1, t / S.dur)) * (S.frames.length - 1)),
          f = S.frames[i];
        return (
          `t=${r3(S.times[i])}\n` +
          M.nodes
            .filter(n => !names.length || names.includes(n.name))
            .map(
              n =>
                `  ${n.name} ${f.p[n.i].map(r3).join(',')}${f.S[n.i].v !== undefined && n.joint !== 'fixed' ? ` ${n.joint} ${r3(f.S[n.i].v)}` : ''}`,
            )
            .join('\n')
        );
      })
      .join('\n')
  );
}
