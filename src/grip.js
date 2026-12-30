// Trägt der Greifer wirklich? `hold` lässt ein Teil auch dann mitfahren, wenn die Backen offen sind. Hier wird nur an den Formen gemessen, ohne Kräfte
import { add, sub, mul, dot, len, norm, dist, qmul, qrot, qinv } from './math.js';
import { roundCone } from './shapes.js';

const r2 = v => String(+v.toFixed(2)),
  cm = v => +(v * 100).toFixed(1) + 'cm';
const field = n => n.sdf ?? (p => Math.min(...n.segs.map(q => roundCone(p, q.a, q.b, q.ra, q.rb))));
const solid = n => !n.fig && n.samples?.length && (n.sdf || n.segs?.length);

// 26 Richtungen im Raum
const WAYS = [];
for (const x of [-1, 0, 1])
  for (const y of [-1, 0, 1])
    for (const z of [-1, 0, 1]) if (x || y || z) WAYS.push(mul([x, y, z], 1 / Math.hypot(x, y, z)));

// Kleinster Abstand zweier Teile, das Teil n um go verschoben
function apart(n, k, f, go = [0, 0, 0]) {
  const Qn = qmul(f.W[n.i], n.R),
    Qk = qmul(f.W[k.i], k.R),
    pn = add(f.p[n.i], go),
    pk = f.p[k.i];
  let d = Infinity;
  for (const [a, Qa, pa, b, Qb, pb] of [
    [k, Qk, pk, n, Qn, pn],
    [n, Qn, pn, k, Qk, pk],
  ]) {
    const s = field(b),
      q = qinv(Qb);
    for (const x of a.samples) d = Math.min(d, s(qrot(q, sub(add(pa, qrot(Qa, x.p)), pb))) - x.r);
  }
  return d;
}

// In welche Richtungen sperrt das Teil k die Last n? Dorthin liefe sie beim Schieben am stärksten hinein
function blocked(n, k, d, f, way) {
  const L = WAYS.map(v => d - apart(n, k, f, mul(v, way))),
    most = Math.max(...L);
  return most < 0.6 * way ? [] : WAYS.filter((_, j) => L[j] > most - 0.02 * way);
}
// Gehalten: Etwas liegt darunter, oder zwei Seiten sperren gegeneinander
const firm = shut => shut.some(v => v[1] < -0.5) || shut.some(v => shut.some(w => dot(v, w) < -0.3));

const kin = (nodes, n, a) => {
  for (let k = n; k; k = k.parent >= 0 ? nodes[k.parent] : null) if (k === a) return true;
  return false;
};
const span = (T, bad) => `${r2(T[bad[0].i])}-${r2(T[bad.at(-1).i])}`;

// Bilder, in denen die Last in der Luft ist oder sich bewegt und noch nicht fallen gelassen wurde, höchstens etwa most davon
function carried(M, S, n, load, t0, t1, most) {
  const T = S.times,
    F = S.frames,
    drop = S.drops?.find(d => d.n === n)?.t0 ?? Infinity,
    all = [];
  F.forEach((f, i) => {
    if (!i || i === F.length - 1 || T[i - 1] < t0 - 1e-6 || T[i + 1] > Math.min(t1, drop) + 1e-6) return;
    const goes = len(sub(F[i + 1].p[n.i], F[i - 1].p[n.i])) > 0.02 * (T[i + 1] - T[i - 1]),
      low = Math.min(...load.flatMap(k => k.samples.map(x => add(f.p[k.i], qrot(qmul(f.W[k.i], k.R), x.p))[1] - x.r)));
    if (goes || (M.ground && low > 0.015)) all.push(i);
  });
  const step = Math.max(1, Math.round(all.length / most));
  return { list: all.filter((_, j) => j % step === 0), step };
}

// Fangarme: Ein Arm, der die Last nur an einer Seite berührt, trägt sie nicht. Saugnäpfe schon
function armLines(M, S, out, said) {
  const { nodes } = M,
    T = S.times,
    jobs = new Map();
  for (const t of S.clip.tracks)
    if (t.type === 'wrap') jobs.set(`${t.node}/${t.part}`, { arm: t.node, part: t.part, t0: 0, t1: S.dur, wrap: t });
  for (const h of S.clip.holds)
    if (h.h?.soft) {
      const c = M.softs.find(c => h.h.name.startsWith(c.name + '.'));
      if (c) jobs.set(`${c.name}/${h.part}`, { arm: c.name, part: h.part, t0: h.t0, t1: h.t1 });
    }
  for (const j of jobs.values()) {
    const n = M.by[j.part],
      arms = M.softs.filter(c => c.name === j.arm || c.name.replace(/\.[lr]$/, '.lr') === j.arm);
    if (!n || n.joint !== 'free' || n.parent >= 0 || !arms.length) continue;
    if (M.skins?.some(q => arms.some(c => q.name === c.name + '.suckers'))) continue;
    const load = nodes.filter(k => solid(k) && kin(nodes, k, n)),
      rest = nodes.filter(k => k.samples?.length && (k.sdf || k.segs?.length) && !load.includes(k)),
      mine = k => arms.some(c => k.name.startsWith(c.name + '.')),
      { list, step } = carried(M, S, n, load, j.t0, j.t1, 15),
      bad = [];
    if (!load.length) continue;
    for (const i of list) {
      const f = S.frames[i],
        on = [];
      for (const k of rest)
        for (const l of load) {
          if (dist(f.p[k.i], f.p[l.i]) > k.R_ + l.R_ + 0.05) continue;
          const d = apart(l, k, f);
          if (d < 0.012) on.push([l, k, d]);
        }
      const touched = on.some(([, k]) => mine(k));
      // Hat sie keiner berührt, meldet LOOSE das. Nur bei `hold` darf sie dabei auch nicht am Boden mitrutschen
      if (!touched && j.wrap) continue;
      const shut = [];
      if (!on.some(([l, k, d]) => (shut.push(...blocked(l, k, d, f, 0.02)), firm(shut)))) bad.push({ i, touched });
    }
    if (bad.length * step < 3 || (!bad.some(q => q.touched) && said.some(l => l.startsWith(`LOOSE ${j.part} `)))) continue;
    out.push(
      `HOLD ${j.part} is carried by ${j.arm} at ${span(T, bad)}, but ${j.arm} ${bad.some(q => q.touched) ? 'touches it on one side only' : 'does not touch it'}: ${j.wrap ? (j.wrap.hook ? 'wind further round, `turns .6` or more' : 'keep `wrap` at .6 turns or more until it is set down') : `\`grab ${j.arm} ${j.part} ${r2(j.t0)}-${r2(j.t1)}\` winds round it`}`,
    );
  }
}

// Hände: Eine Hand umschließt mit den Fingern oder trägt von unten, zwei Hände drücken von zwei Seiten
function handLines(M, S, out) {
  const { nodes } = M,
    T = S.times,
    s = M.scale,
    // Punkte einer Hand: die Handfläche und jedes Fingerglied mit seiner Dicke
    points = (f, c) => {
      const h = M.by['hand.' + c],
        L = (h.samples ?? []).map(x => ({ p: add(f.p[h.i], qrot(qmul(f.W[h.i], h.R ?? [0, 0, 0, 1]), x.p)), r: x.r }));
      for (const n of nodes) {
        if (n.finger?.c !== c) continue;
        const kid = nodes.find(k => k.finger && k.parent === n.i),
          end = kid ? f.p[kid.i] : add(f.p[n.i], qrot(qmul(f.W[n.i], qinv(n.M)), mul(sub(n.rest, nodes[n.parent].rest), 0.85)));
        for (const u of [0, 0.5, 1]) L.push({ p: add(f.p[n.i], mul(sub(end, f.p[n.i]), u)), r: n.thick ?? 0.006 * s });
      }
      return L;
    },
    feel = (load, f, c, tol) => {
      let d = Infinity;
      const from = [];
      for (const q of points(f, c))
        for (const k of load) {
          const Q = qmul(f.W[k.i], k.R),
            sd = field(k),
            p = qrot(qinv(Q), sub(q.p, f.p[k.i])),
            v = sd(p) - q.r;
          d = Math.min(d, v);
          if (v > tol) continue;
          const g = [0, 1, 2].map(a => {
            const e = [0, 0, 0];
            e[a] = 1e-4;
            return sd(add(p, e)) - sd(sub(p, e));
          });
          if (len(g) > 1e-7) from.push(qrot(Q, norm(g)));
        }
      return { d, from };
    };
  for (const h of [...S.clip.holds, ...(S.clip.pairs ?? [])]) {
    const both = h.both || S.clip.pairs?.includes(h),
      n = h.n ?? M.by[h.part];
    if (!n || (!both && (!h.fingers || h.grip?.r > 0.075 * s || h.palmGap > 0.03 * s || h.palmGap < -0.02 * s))) continue;
    const load = nodes.filter(k => solid(k) && kin(nodes, k, n)),
      sides = both ? ['l', 'r'] : [h.h.name.at(-1)],
      { list, step } = carried(M, S, n, load, h.t0, h.t1 ?? S.dur, both ? 30 : 8),
      bad = [];
    if (!load.length) continue;
    for (const i of list) {
      const L = sides.map(c => ({ c, ...feel(load, S.frames[i], c, 0.015 * s) })),
        off = L.filter(q => q.d > 0.03 * s);
      if (off.length || !firm(L.flatMap(q => q.from))) bad.push({ i, off });
    }
    if (bad.length * step < 3) continue;
    const gone = bad.find(q => q.off.length);
    out.push(
      gone
        ? `GRIP ${h.part} is carried at ${span(T, bad)}, but ${gone.off.map(q => `hand.${q.c} is ${cm(q.d)} away`).join(' and ')} at ${r2(T[gone.i])}: keep ${both ? 'both hands' : 'the hand'} at it until ${r2(h.t1 ?? S.dur)}, or let go earlier`
        : `GRIP ${h.part} is carried at ${span(T, bad)}, but ${both ? 'the hands do not press from two sides' : `the fingers of ${h.by} do not close round it and nothing carries it from below`}: ${both ? 'turn the body so that one hand is on each side' : `take it where it is narrower (up to about ${cm(0.06 * s)}), or with \`grab hands\``}`,
    );
  }
}

export function gripLines(M, S, said = []) {
  const out = [],
    { nodes } = M,
    T = S.times,
    F = S.frames,
    up = n => (n.parent >= 0 ? nodes[n.parent] : null),
    under = (n, a) => {
      for (let k = n; k; k = up(k)) if (k === a) return true;
      return false;
    };
  for (const h of S.clip.holds) {
    // Hände und Fangarme stehen in armLines und handLines
    if (h.fingers || h.reach || h.both || h.h.fig || h.h.soft) continue;
    let top = h.h;
    while (up(top) && !up(top).fig) top = up(top);
    const load = nodes.filter(n => solid(n) && under(n, h.n)),
      machine = nodes.filter(n => solid(n) && under(n, top) && !under(n, h.n)),
      moves = n => {
        for (let k = n; k && k !== h.h; k = up(k)) if (k.joint && k.joint !== 'fixed') return true;
        return false;
      },
      jaws = machine.filter(n => n !== h.h && under(n, h.h) && moves(n));
    if (!load.length || !machine.length) continue;
    const size = Math.min(...load.map(n => 2 * Math.max(...n.samples.map(s => len(s.p) + s.r)))),
      tol = Math.min(0.01, Math.max(0.003, 0.03 * size)),
      bad = [],
      // Bei langem Tragen reicht jedes zweite oder dritte Bild
      step = Math.max(1, Math.round((h.t1 - h.t0) / (T[1] - T[0]) / 30));
    F.forEach((f, i) => {
      if (i % step) return;
      if (T[i] < h.t0 - 1e-6 || T[i] > h.t1 + 1e-6) return;
      // Nur solange es getragen wird. Vor dem Anheben und nach dem Absetzen darf die Backe offen sein
      const a = F[Math.max(0, i - 1)],
        b = F[Math.min(F.length - 1, i + 1)],
        inside = T[Math.max(0, i - 1)] >= h.t0 - 1e-6 && T[Math.min(F.length - 1, i + 1)] <= h.t1 + 1e-6;
      if (!inside || len(sub(b.p[h.n.i], a.p[h.n.i])) < 0.02 * (T[i + 1] - T[i - 1])) return;
      const far = new Map(),
        on = [];
      for (const k of machine)
        for (const n of load) {
          const d = apart(n, k, f);
          far.set(k, Math.min(far.get(k) ?? Infinity, d));
          if (d < tol) on.push([n, k, d]);
        }
      // Ohne bewegliche Backen hält ein Magnet oder Sauger mit einer Berührung
      if (on.length && !jaws.length) return;
      const way = 2 * tol,
        shut = on.flatMap(([n, k, d]) => blocked(n, k, d, f, way));
      if (firm(shut)) return;
      bad.push({ i, far });
    });
    // Ein einzelnes Bild am Rand zählt nicht
    if (bad.length * step < 3) continue;
    const near = [...bad[0].far].filter(([k]) => (jaws.length ? jaws.includes(k) : true)).sort((x, y) => x[1] - y[1]),
      open = near.filter(([, d]) => d >= tol).slice(0, 3),
      when = span(T, bad);
    out.push(
      `HOLD ${h.part} rides along with ${h.by} at ${when}, but ${jaws.length ? 'nothing clamps it or carries it from below' : 'nothing touches it'}: ${open.map(([k, d]) => `${k.name} is ${cm(d)} away`).join(', ')} at ${r2(T[bad[0].i])}; ${jaws.length ? 'close them on two opposite sides before' : `bring ${h.by} to it before`} ${r2(h.t0)} and keep the contact until ${r2(h.t1)}`,
    );
  }
  armLines(M, S, out, said);
  handLines(M, S, out);
  return out;
}
