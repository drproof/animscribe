// Aus der Posentabelle werden Bilder: Körper, Ketten, Wellen, Schritte für jede Zahl von Beinen, Schlängeln, Schwimmen, Fliegen.
import {
  D,
  add,
  sub,
  mul,
  dot,
  cross,
  len,
  norm,
  dist,
  mix,
  lerp,
  clamp,
  slerp,
  qmul,
  qinv,
  qrot,
  qnorm,
  qaxis,
  qfromto,
} from '../math.js';
import { nature } from './nature.js';
import { curve, ease, smooth, hash } from './curves.js';
import { bring } from './bring.js';
import { reachTo } from './reach.js';
import { inside, nearest, placeOn, topGap, spreadTop, stuck } from './things.js';
import { capOf, skinned } from './skin.js';
import { buried, deep, evened, rollPath, turned, widen } from './roll.js';
import { sweep } from './sweep.js';
import { avoid } from './avoid.js';
import { keepClear, wishes } from './clear.js';
import { giveWay } from './yield.js';

const Y = [0, 1, 0],
  QI = [0, 0, 0, 1],
  FPS = 60;

// Welche Ketten ein Name meint: leg1.l, leg.lr, legs, leg*, wing
export function pick(B, name, fail) {
  const all = Object.values(B.chains);
  if (B.chains[name]) return [B.chains[name]];
  // Mehrere in der genannten Reihenfolge: `row6..1`, `head,tail`
  const run = /^([a-z]+)(\d+)\.\.(?:\1)?(\d+)(\.(?:l|r|lr))?$/.exec(name);
  if (run) {
    const [a, b] = [+run[2], +run[3]];
    return Array.from({ length: Math.min(200, Math.abs(b - a) + 1) }, (_, k) => a + (b < a ? -k : k)).flatMap(
      k => pick(B, run[1] + k + (run[4] ?? ''), fail),
    );
  }
  if (name.includes(',')) return [...new Set(name.split(',').flatMap(n => pick(B, n, fail)))];
  // Wer eine Rolle neu festlegt, darf den alten Namen weiter benutzen
  const old = (/\.lr$/.test(name) ? ['l', 'r'].map(s => name.slice(0, -2) + s) : [name])
    .map(n => B.chains[B.alias?.[n]])
    .filter(Boolean);
  if (old.length) return old;
  const [, stem, side] = /^(.*?)(?:\.(l|r|lr))?$/.exec(name),
    base = stem.replace(/s$/, ''),
    L = all.filter(c => {
      if (side && side !== 'lr' && c.side !== side) return false;
      const n = c.name.replace(/\.[lr]$/, '');
      return (
        n === stem ||
        (stem.endsWith('*') && n.startsWith(stem.slice(0, -1))) ||
        (!c.sub && (n === base || (n.startsWith(base) && /^\d+$/.test(n.slice(base.length)))))
      );
    });
  // Die Flügel eines Falters sehen aus wie Flossen: kurz, mit einem Knochen und zur Seite
  if (!L.length && base === 'wing')
    L.push(...wingsOf(B).filter(c => !side || side === 'lr' || c.side === side));
  if (!L.length)
    fail(`no chain "${name}", there are: ${all.map(c => c.name).join(' ')} (leg.lr = both, legs = all)`);
  return L;
}

// Womit ein Körper fliegt: seine Flügel, sonst die größten Flossen an den Seiten
function wingsOf(B) {
  const all = Object.values(B.chains).filter(c => !c.sub),
    own = all.filter(c => c.kind === 'wing');
  if (own.length) return own;
  const fins = all.filter(c => c.kind === 'fin' && c.side),
    most = Math.max(0, ...fins.map(c => c.len));
  return fins.filter(c => c.len > 0.6 * most);
}

// planDetours: um Dinge herum. yields: Der Körper macht seinen Beinen Platz, und freie Ketten halten den verlangten Abstand
export function moveBody(B, spec, clip, planDetours = true, yields = true) {
  const move = give => moveOnce(B, spec, clip, planDetours, yields, give);
  const S = move(null);
  return (yields ? giveWay(B, S, move, wishes(B, clip, S.times.at(-1), pick)) : S).finish();
}
function moveOnce(B, spec, clip, planDetours, yields, give) {
  const { J, fwd: F, left: X } = B,
    fail = (ln, m) => {
      throw new Error(`line ${ln}: ${m}`);
    },
    all = Object.values(B.chains),
    size = B.size;
  // Ohne Zeilen, aber mit einer Länge: Sie steht so lange oder geht so lange auf der Stelle
  if (!clip.rows.length && (clip.length || (clip.loop && clip.go)))
    clip = {
      ...clip,
      length: clip.length || 2,
      rows: [{ t: 0, v: {}, words: [], ln: clip.ln }],
    };
  if (!clip.rows.length) fail(clip.ln, `clip ${clip.name} has no rows: \`poses\`, then \`0 rest\` ...`);
  // Art und Charakter je Kette, das Letzte gilt
  const words = new Map(all.map(c => [c, []]));
  let bodyWords = [];
  for (const q of [...spec.natures, ...clip.natures]) {
    const who = q.who.length ? q.who : ['all'];
    for (const n of who) {
      if (n === 'all' || n === 'body') bodyWords = q.words;
      for (const c of n === 'all'
        ? all
        : n === 'body'
          ? all.filter(k => k.kind === 'spine')
          : pick(B, n, m => fail(q.ln, m)))
        words.set(c, q.words);
    }
  }
  const NB = nature(bodyWords),
    soft = c => (/^tentacle/.test(c.kind) ? ['fluid'] : []),
    NC = new Map(
      all.map(c => {
        const w = words.get(c),
          own = w.length ? w : bodyWords;
        return [c, nature(own.some(x => /^(mech|organic|fluid)/.test(x)) ? own : [...soft(c), ...own])];
      }),
    );
  const pivot = B.legs.length
      ? mul(
          B.legs.reduce((a, c) => add(a, J[c.joints[0]].rest), [0, 0, 0]),
          1 / B.legs.length,
        )
      : B.line.length > 1 && !J.some(j => j.trunk && j.i !== B.body)
        ? J[B.body].rest
        : mul(
            B.line.reduce((a, i) => add(a, J[i].rest), [0, 0, 0]),
            1 / B.line.length,
          ),
    c0 = [pivot[0], 0, pivot[2]];

  // `tentacle1.to=Kiste` wird zu Zahlen: der nächste Punkt des Dings, von da gesehen, wo der Körper in dieser Zeile steht
  const overs = new Set(),
    tops = [],
    // Welche Kette welches Ding berühren soll: Dort ist eine flache Berührung gewollt und kein Hindernis
    touches = new Map(),
    meet = (c, name) => {
      const it = B.things[name?.replace(/\.top$/, '')];
      if (it) touches.set(c, (touches.get(c) ?? new Set()).add(it));
    },
    grabs = [];
  for (const { a } of clip.expect ?? [])
    if (a?.[1] === 'touches' && B.things[a[2]])
      for (const c of pick(B, a[0].replace(/\.tip$/, ''), () => []) ?? []) meet(c, a[2]);
  if (clip.rows.some(r => r.on)) {
    let at = [0, 0],
      face = 0,
      // Geht die Kette in dieser Haltung durch ein anderes Ding als das, zu dem sie will?
      blocked = (c, f, W, p, name) => {
        const others = Object.values(B.things).filter(
            it =>
              it !== B.things[name] &&
              it.hi[1] > B.floor + 0.012 * size &&
              it.hi.every((v, k) => v > it.lo[k]),
          ),
          way = [f.p[c.joints[0]]];
        if (!others.length) return false;
        c.joints
          .slice(1)
          .forEach((j, k) => way.push(add(way[k], qrot(W[k], sub(J[j].rest, J[c.joints[k]].rest)))));
        way.push(p);
        return way
          .slice(1)
          .some((b, k) =>
            [0.15, 0.3, 0.45, 0.6, 0.75, 0.9].some(u => others.some(it => inside(it, mix(way[k], b, u)))),
          );
      },
      // A tip that stays on a surface from one row to the next keeps its spot, whoever joins or leaves
      resting = new Map();
    clip = {
      ...clip,
      rows: clip.rows.map(r => {
        const before = resting,
          moved = (r.at && `${r.at}` !== `${at}`) || (r.face && r.face[0] !== face);
        at = r.at ?? at;
        face = r.face?.[0] ?? face;
        resting = r.hold ? new Map(before) : new Map();
        if (!r.on) return r;
        const v = { ...r.v },
          q = qaxis(Y, face),
          o = add(add(c0, mul(X, (at[0] ?? 0) / 100)), mul(F, (at[1] ?? 0) / 100));
        const shared = new Map();
        if (r.hold) for (const [c, it] of before) shared.set(it.thing, [...(shared.get(it.thing) ?? []), it]);
        for (const { k, v: said } of r.on)
          for (const c of pick(B, k.slice(0, -3), m => fail(r.ln, m))) {
            let name = said;
            // Auf ein Ding kommt sie von außen, statt seitlich hindurchzufahren
            overs.add(c);
            meet(c, name);
            const root = J[c.joints[0]].rest,
              from = add(add(o, qrot(q, [root[0] - c0[0], 0, root[2] - c0[2]])), [0, root[1], 0]),
              // Ein Fuß greift mit seiner Sohle, sie liegt schon außen
              thick = c.ground && c.kind === 'leg' && /\.top$/.test(name) ? 0 : thickAt(B, c);
            let p = placeOn(B, name, from, thick);
            // Berührt wird das Ding dort, wo das letzte Glied herkommt, nicht dort, wo die Wurzel der Kette es sieht:
            // Eine Kette im Bogen kam sonst schräg an und steckte mit der Seite im Ding. Von dort her nähert sie sich auch
            if (p && !/\.top$/.test(name)) {
              const f = { p: J.map(j => add(o, qrot(q, sub(j.rest, c0)))), W: J.map(() => q) },
                e = c.joints.length - 1,
                far = sub(p, f.p[c.joints[0]]),
                arm = sub(c.tip, root),
                side = c.side === 'r' ? -1 : c.side || arm[2] * far[0] - arm[0] * far[2] >= 0 ? 1 : -1;
              let wrist = from,
                W;
              for (let n = 0; n < 3; n++) {
                W = reachTo(B, c, f, p, { side, low: B.floor, over: true });
                wrist = c.joints
                  .slice(1)
                  .reduce(
                    (a, j, k) => add(a, qrot(W[k], sub(J[j].rest, J[c.joints[k]].rest))),
                    f.p[c.joints[0]],
                  );
                const g = placeOn(B, name, e ? wrist : from, thick);
                if (dist(g, p) < 1e-4 * B.size) break;
                p = g;
              }
              const d = sub(wrist, p);
              // Steht von dort aus etwas anderes im Weg, kommt sie von oben, wenn dort frei ist
              if (B.things[name] && blocked(c, f, W, p, name)) {
                const q = placeOn(B, name + '.top', from, thick);
                if (
                  !blocked(c, f, reachTo(B, c, f, q, { side, low: B.floor, over: true, top: true }), q, name)
                )
                  [p, name] = [q, name + '.top'];
              }
              if (name === said && len(d) > 1e-6)
                grabs.push({
                  c,
                  p,
                  out: norm(add(norm(d), mul(Y, Math.max(0, d[1] / len(d))))),
                  thing: thick > 0 ? B.things[name] : null,
                });
            }
            if (!p)
              fail(
                r.ln,
                `${k}=${name}: no such thing in the file, there ${Object.keys(B.things).length ? `are: ${Object.keys(B.things).join(' ')}` : 'is none; use numbers X,Y,Z'}${Object.keys(B.things).some(n => name.startsWith(n)) ? '; only `.top` may follow a name, any other spot is X,Y,Z' : ''}`,
              );
            if (/\.top$/.test(name)) {
              const last = J[c.joints.at(-1)];
              const skin = last.skin.map(([m, i]) => {
                const mesh = B.meshes[m];
                return { p: mesh.pos[i], J: mesh.J[i], w: mesh.W[i] };
              });
              tops.push({ c, p, skin, thick, thing: B.things[name.slice(0, -4)] });
              const thing = B.things[name.slice(0, -4)];
              const was = before.get(c),
                stays = !moved && was?.thing === thing;
              if (stays) for (const k of [0, 1, 2]) p[k] = was.p[k];
              if (!shared.has(thing)) shared.set(thing, []);
              const L = shared.get(thing).filter(s => s.c !== c);
              L.push({ c, p, thick, from, rest: add(o, qrot(q, sub(c.tip, c0))), thing, stays });
              shared.set(thing, L);
            }
            v[c.name + '.to'] = B.coords(p).map(x => +(100 * x).toFixed(1));
          }
        for (const [thing, contacts] of shared) {
          spreadTop(thing, contacts);
          for (const s of contacts) {
            v[s.c.name + '.to'] = B.coords(s.p).map(x => +(100 * x).toFixed(1));
            resting.set(s.c, { ...s, stays: true });
          }
        }
        return { ...r, v };
      }),
    };
  }
  const wings = clip.go?.kind === 'fly' ? wingsOf(B) : all.filter(c => !c.sub && c.kind === 'wing'),
    style =
      clip.go?.kind ??
      (B.legs.length
        ? 'walk'
        : !B.lies && wings.length
          ? 'fly'
          : !B.lies || all.some(c => c.kind === 'fin')
            ? 'swim'
            : B.line.length >= 5
              ? 'slither'
              : 'glide');
  const rows = timed(B, clip, NB, fail, walkTime, reachTime, asideWay),
    dur = rows.at(-1).t;
  if (!(dur > 0)) fail(rows.at(-1).ln, 'the last row sets the length: give it a time above 0');
  const N = Math.max(2, Math.round(dur * FPS)),
    times = Array.from({ length: N + 1 }, (_, i) => (i / N) * dur),
    loop = clip.loop;

  // Endet der Clip mit `hold`, ist die Figur am Schluss wirklich ruhig: Atmen, Wellen und Nachziehen klingen vorher aus
  let last = rows.length - 1;
  while (last > 0 && rows[last].hold && !Object.keys(rows[last].v).length) last--;
  // Verlangt eine Zeile `still last S`, klingen sie so früh aus, soweit das `hold` reicht
  const rests = dur - rows[last].t,
    quiet = Math.max(
      0,
      ...(clip.expect ?? []).map(({ a }) => (a?.[1] === 'still' && a[2] === 'last' && +a[3] > 0 ? +a[3] : 0)),
    ),
    still =
      rests > 0.4 || (quiet && rests > quiet)
        ? dur - Math.max(Math.min(0.35, 0.4 * rests), quiet && Math.min(quiet + 0.03, rests - 0.05))
        : dur;
  // Auch das Nachschwingen nach der letzten Zeile endet dann dort
  if (quiet && still < dur && still > rows.at(-2).t + 0.1) rows.splice(-1, 0, { ...rows.at(-1), t: still });

  // Spalten zu Kurven
  const keyed = {},
    put = (k, r, i, v) => ((keyed[k] ??= rows.map(q => ({ t: q.t, hit: q.hit, v: null })))[i].v = v);
  // Vorn und hinten heißt an einem Rückgrat: Richtung Kopf, Richtung Schwanz
  const part = (c, p) =>
    p === '.front'
      ? dot(c.along, F) >= 0
        ? '.end'
        : '.base'
      : p === '.back'
        ? dot(c.along, F) >= 0
          ? '.base'
          : '.end'
        : (p ?? '');
  const val = (r, i) => {
    const out = {};
    for (const [k, v] of Object.entries(r.v)) {
      const m = /^(.*?)(\.(?:curl|tip|to|base|mid|end|front|back))?$/.exec(k);
      if (m[1] === 'body') out.body = v;
      else for (const c of pick(B, m[1], q => fail(r.ln, q))) out[c.name + part(c, m[2])] = v;
    }
    for (const { w, who, k } of r.words) {
      if (w === 'crouch' || w === 'rise') {
        // Wer flach liegt, duckt sich bis auf den Boden, nicht hinein
        const h =
          100 * (w === 'crouch' ? -Math.min(0.38 * B.tall, bellyOf(B, B.lies).clear) : 0.12 * B.tall) * k;
        out.body = [...(out.body ?? [])];
        for (let q = 0; q < 6; q++) out.body[q] ??= 0;
        out.body[1] += h;
      } else {
        const L = who
          ? pick(B, who, q => fail(r.ln, q))
          : all.filter(c => !c.sub && /^(wing|fin|tentacle|arm|tail)/.test(c.kind));
        for (const c of L) {
          if (w === 'curl') out[c.name + '.curl'] = [(out[c.name + '.curl']?.[0] ?? 0) + 180 * k];
          else
            out[c.name] = add3(
              out[c.name],
              c.mid
                ? [0, w === 'spread' ? 25 * k : -25 * k]
                : [w === 'spread' ? 10 * k : -75 * k, w === 'spread' ? 22 * k : -12 * k],
            );
        }
      }
    }
    void i;
    return out;
  };
  let prev = {},
    at = [0, 0],
    face = 0;
  const base = [];
  rows.forEach((r, i) => {
    const v = r.hold ? { ...prev, ...val(r, i) } : val(r, i);
    prev = v;
    for (const [k, x] of Object.entries(v)) put(k, r, i, x);
    at = r.at ? [r.at[0] ?? 0, r.at[1] ?? 0] : at;
    face = r.face ? r.face[0] : face;
    base.push({ t: r.t, at, face });
  });
  const chan = {};
  for (const [k, L] of Object.entries(keyed)) {
    const name = k.replace(/\.(curl|tip|to|base|mid|end)$/, ''),
      kind = k.slice(name.length + 1),
      n = Math.max(...L.map(q => q.v?.length ?? 0)),
      C = B.chains[name],
      // Ein Fuß holt nicht nach unten aus, dort ist der Boden
      own =
        name === 'body'
          ? NB
          : C.ground && (kind === 'tip' || kind === 'to')
            ? { ...NC.get(C), ant: 0, over: 0 }
            : NC.get(C),
      cmAxis = name === 'body' ? 3 : kind === 'tip' || kind === 'to' ? 3 : 0;
    const vs = Array.from({ length: n }, (_, q) => {
      const K = L.map((x, i) => {
        let v = x.v?.[q];
        // Ein Ort in der Welt hat keinen Ruhewert: davor und danach gilt der nächste genannte, das Gewicht blendet
        // Auch ein Bein, das sonst steht, geht aus dem Stand gleich auf seine Haltung zu
        if (v === undefined && (kind === 'to' || (C?.ground && !kind && C.kind !== 'tentacle')))
          v = (
            L.slice(i).find(o => o.v) ??
            L.slice(0, i)
              .reverse()
              .find(o => o.v)
          )?.v[q];
        return { t: x.t, hit: x.hit, v: v ?? 0 };
      });
      return curve(K, own, {
        big: q < cmAxis ? 6 * size : 12,
        plain: kind === 'to',
        arc: name === 'body' && q === 1 ? 12 * B.tall : 0,
        size,
        // Ein Bein, das auf dem Boden steht, schlägt auf den Boden: Es läuft nicht aus, sonst drückt es sich hinein
        impact: !!C?.ground,
        // Der Rumpf ist schwer: Vor dem Ducken oder Vorschnellen holt er höchstens mit gut einem halben g aus, in cm oder Grad je s²
        // Ein Glied ist leichter, an seiner Spitze sind es höchstens 3 g: Ein langer Flügel zuckt nicht wie ein kurzer Kopf
        most:
          name === 'body'
            ? q < 3
              ? 600
              : 700
            : kind === 'to'
              ? 0
              : kind === 'tip'
                ? 2900
                : 1700 / Math.max(0.05, len(sub(C.tip, J[C.joints[0]].rest))),
      });
    });
    const has = curve(
      L.map(x => ({ t: x.t, v: x.v ? 1 : 0 })),
      { ...own, kind: 'organic' },
      { plain: true },
    );
    chan[k] = { v: t => vs.map(f => f(t)), w: t => clamp(has(t), 0, 1) };
  }
  const calmN = { ...NB, ant: 0, over: 0 },
    go = [0, 1].map(q =>
      curve(
        base.map(b => ({ t: b.t, v: b.at[q] / 100 })),
        calmN,
        { plain: true, walk: true },
      ),
    ),
    facing = curve(
      base.map(b => ({ t: b.t, v: b.face })),
      calmN,
      { plain: true, walk: B.legs.length > 0 },
    ),
    // Gedreht wird im Sprung erst, wenn die Füße sich lösen: Am Boden hielten sie ihn fest oder rutschten mit
    whirls = [],
    turn = t => {
      const m = whirls.find(q => t > q.a && t < q.b);
      return facing(m ? m.a + (m.b - m.a) * clamp((t - m.from) / (m.to - m.from), 0, 1) : t);
    },
    ground = t => {
      const q = qaxis(Y, turn(t)),
        o = add(add(c0, mul(X, go[0](t))), mul(F, go[1](t)));
      return { q, o, put: p => add(o, qrot(q, [p[0] - c0[0], p[1], p[2] - c0[2]])) };
    };
  // Wann die Figur unterwegs ist
  const moves = [];
  for (let i = 1; i < base.length; i++) {
    const [p, q] = [base[i - 1], base[i]],
      d = Math.hypot(q.at[0] - p.at[0], q.at[1] - p.at[1]) / 100,
      a = Math.abs(q.face - p.face);
    if (d < 0.004 * size && a < 1) continue;
    const [side, slid] = [q.face - p.face, 0].map(turned =>
      asideWay(
        [0, 1].map(k => (q.at[k] - p.at[k]) / 100),
        (p.face + q.face) / 2,
        turned,
      ),
    );
    const last = moves.at(-1),
      // Auf der Stelle drehen ist ein eigener Gang: Da treten die Füße anders als unterwegs
      spins = a > 30 && d < 0.05 * size;
    if (last && Math.abs(last.b - p.t) < 1e-6 && last.spins === spins) {
      last.b = q.t;
      last.way += d;
      last.turn += a;
      last.aside += side;
      last.slid += slid;
    } else moves.push({ a: p.t, b: q.t, way: d, turn: a, aside: side, slid, spins });
  }
  // Kleine zittern schneller, aber nicht so schnell, dass zwischen den Bildern nur noch Zacken bleiben
  const shakes = hz1 => Math.min(7, hz1 / Math.sqrt(size));
  const bodyRows = chan.body?.v ?? (() => []),
    mates = NB.kind !== 'mech' && clip.life ? company() : null,
    // Zwischen zwei Bildern dazwischen, in der Schleife rundum
    mate = (k, q, t) => {
      const L = mates?.[k]?.[q];
      if (!L) return 0;
      const x = clamp(loop ? (((t % dur) + dur) % dur) / (dur / N) : t / (dur / N), 0, N),
        i = Math.min(N - 1, Math.floor(x));
      return L[i] + (L[i + 1] - L[i]) * (x - i);
    },
    // `shake body` und `wave body` an einem Rumpf ohne eigene Kette: Der ganze Körper rollt, dreht sich oder nickt hin und her
    sways = clip.lines
      .filter(
        q =>
          (q.type === 'shake' || q.type === 'wave') && q.who === 'body' && !B.chains.body && !B.chains.spine,
      )
      .map(q => ({
        k: { side: 3, up: 4, roll: 5 }[q.dir],
        amp: q.amp ?? (q.type === 'shake' ? 12 : 8),
        rate:
          q.rate ?? (q.type === 'shake' ? shakes(4.4 * NB.pace ** 0.5) : (1.2 * NB.pace) / Math.sqrt(size)),
        a: q.a ?? 0,
        b: q.b ?? dur,
      })),
    // Ein kurzer Satz, der zum Rennen zu schnell ist, wird ein flacher Sprung
    dashes = [],
    bodyKeys = t => {
      const v = bodyRows(t);
      if (!mates?.body && !sways.length && !dashes.length) return v;
      const out = Array.from({ length: 6 }, (_, q) => (v[q] ?? 0) + (mates?.body ? mate('body', q, t) : 0));
      for (const { a, b, top } of dashes) {
        const u = clamp((t - a) / (b - a), 0, 1);
        out[1] += 100 * top * 4 * u * (1 - u);
        // Davor geht er in die Knie, danach federt er ab, wenn die Zeilen ihn nicht schon tiefer schicken
        const x = t < a ? (a + 0.02 - t) / 0.28 : t > b ? (t - b + 0.02) / 0.28 : 0;
        if (x > 0 && x < 1 && !dashes.some(q => t > q.a && t < q.b))
          out[1] = Math.min(out[1], -11 * B.tall * Math.sin(Math.PI * x) ** 2);
      }
      for (const { k, amp, rate, a, b } of sways) {
        if (t <= a || t >= b) continue;
        const n = loop && a <= 0 && b >= dur ? Math.max(1, Math.round(rate * dur)) / dur : rate,
          ends = Math.min(0.3, 0.3 * (b - a)),
          soft =
            loop && a <= 0 && b >= dur
              ? 1
              : smooth(clamp((t - a) / ends, 0, 1)) * smooth(clamp((b - t) / ends, 0, 1));
        out[k] += amp * soft * Math.sin(2 * Math.PI * n * (t - a));
      }
      return out;
    },
    // So hoch springt der Körper, dass kein Bein mehr am Boden bleibt
    high = m => times.some(t => t > m.a && t < m.b && (bodyKeys(t)[1] ?? 0) / 100 > 0.22 * B.tall);
  for (const m of moves) {
    m.hop = B.legs.length && high(m);
    if (m.hop && m.turn > 20) {
      const up = times.filter(t => t > m.a && t < m.b && (bodyKeys(t)[1] ?? 0) / 100 > 0.12 * B.tall);
      whirls.push({
        a: m.a,
        b: m.b,
        from: mix1(up[0], m.a, 0.3),
        to: mix1(up.at(-1), m.b, 0.3),
      });
    }
    m.least = m.hop ? 0 : walkTime(m.way, m.turn, m.aside);
    // Ist die Zeit zu knapp zum Gehen, rennt sie, so sehr wie nötig
    if (/^(walk|trot)$/.test(style) && !clip.go?.rate && !clip.go?.stride && m.least > 1.03 * (m.b - m.a))
      for (const run of [0.25, 0.5, 0.75, 1]) {
        m.run = run;
        m.least = walkTime(m.way, m.turn, m.aside, run);
        if (m.least <= m.b - m.a) break;
      }
    const span = m.b - m.a;
    if (
      !m.hop &&
      m.least > 1.1 * span &&
      (m.turn < 45 || m.turn < 800 * span) &&
      m.way < Math.min(1.6 * size, 7 * Math.max(...B.legs.map(c => c.len))) &&
      span < (m.turn < 45 ? 0.5 : 0.8) + 0.2 * Math.sqrt(size) &&
      B.legs.length &&
      B.lies &&
      !loop &&
      !clip.go
    ) {
      // Im schnellen Drehen setzt er zwischendurch auf
      const high = n => (0.9 * 9.8 * ((0.76 * span) / n) ** 2) / 8,
        n = m.turn < 45 || high(1) < 0.7 * B.tall ? 1 : high(2) < 0.7 * B.tall ? 2 : 3,
        one = span / n,
        top = Math.max(high(n), 0.24 * B.tall);
      m.dash = Array.from({ length: n }, (_, k) => ({
        a: m.a + (k + 0.12) * one,
        b: m.a + (k + 0.88) * one,
        top,
      }));
      dashes.push(...m.dash);
      [m.hop, m.least, m.run] = [true, 0, 0];
    }
  }
  // `go walk speed 120`: auf der Stelle, für Spiele, die die Figur selbst verschieben
  let belt = null;
  // Ohne Tempo und ohne Weg in einer Schleife geht sie in dem Tempo, das ihren Beinen liegt
  const own = loop && !moves.length && clip.go && /^(walk|trot|run|hop|slither|swim)$/.test(style),
    tread = clip.go?.speed
      ? clip.go.speed / 100
      : own
        ? +(((style === 'run' ? 2.8 : 2.1) * size) / walkTime(3 * size)).toPrecision(2)
        : 0;
  const laid = B.lies && !tread;
  if (tread && !loop) fail(clip.go.ln, `speed is for a walk in place: \`clip ${clip.name} loop\``);
  if (tread && moves.length) fail(clip.go.ln, '`speed` keeps it in place: leave out `at` and `face`');
  // Eine Schleife endet, wo sie begann. Ein Weg, der nicht zurückführt, meint fast immer einen Gang auf der Stelle
  if (loop) {
    const [a, b] = [base[0], base.at(-1)],
      d = Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1]);
    if (d > size)
      fail(
        rows.at(-1).ln,
        `a loop ends where it began, this one ends ${Math.round(d)}cm away: for a walk in place write \`go ${style} speed ${Math.round(d / dur)}\` and leave out \`at\`, or come back with \`~ at=${a.at.map(x => +x.toFixed(1)).join()}\`, or leave out \`loop\``,
      );
  }
  const amount = t => {
      if (tread) return 1;
      // Wie sehr sie gerade unterwegs ist, 0 bis 1
      let v = 0;
      for (const m of moves) {
        if (m.still) continue;
        const r = Math.min(0.35, 0.3 * (m.b - m.a));
        v = Math.max(v, smooth(clamp((t - m.a) / r, 0, 1)) * smooth(clamp((m.b - t) / r, 0, 1)));
      }
      return v;
    },
    steps = plan(),
    root = Math.sqrt(size),
    edge = t => (loop ? 1 : smooth(clamp(t / 0.4, 0, 1)) * smooth(clamp((still - t) / 0.4, 0, 1))),
    // In einer Schleife muss jede Schwingung aufgehen
    hz = f => (loop ? Math.max(1, Math.round(f * dur)) / dur : f);

  // Ein Körper bewegt sich als Ganzes. Eine Zeile nennt den Kopf oder einen Flügel, und ohne das hier stünde der Rest wie eine Statue
  // daneben. Langsames geht der Rumpf mit, und zwar einen Augenblick voraus, denn von dort kommt die Kraft. Gegen Schnelles hält seine
  // Masse. Der Schwanz gleicht aus und kommt zuletzt, das Gewicht geht von dem weg, was gehoben wird. Was eine Zeile selbst nennt,
  // gehört ihr allein
  function company() {
    const own = new Set(Object.keys(keyed).map(k => k.replace(/\.(curl|tip|to|base|mid|end)$/, ''))),
      out = {},
      dt = dur / N,
      slowness = Math.sqrt(clamp(size, 0.2, 9)),
      mine = q => rows.some(r => r.v.body?.[q] !== undefined),
      add1 = (k, q, L, f) => {
        if (k === 'body' ? mine(q) : own.has(k)) return;
        const A = ((out[k] ??= [])[q] ??= times.map(() => 0));
        for (let i = 0; i <= N; i++) A[i] += f * clip.life * L[i];
      },
      at = i => (loop ? ((i % N) + N) % N : clamp(i, 0, N)),
      soft = (L, sec) => {
        const r = Math.max(1, Math.round((2.5 * sec) / dt)),
          w = Array.from({ length: 2 * r + 1 }, (_, k) => Math.exp(-0.5 * (((k - r) * dt) / sec) ** 2)),
          all = w.reduce((a, b) => a + b, 0);
        return L.map((_, i) => w.reduce((sum, x, k) => sum + x * L[at(i + k - r)], 0) / all);
      },
      // sec > 0: später als das, was die Zeile nennt. Am Anfang und Ende des Clips steht alles an seinem Platz
      late = (L, sec) => {
        const d = (sec * slowness) / dt;
        return L.map((_, i) => {
          const near = loop
              ? 1
              : Math.min(1, i / (3 * Math.abs(d) + 1e-9), (N - i) / (3 * Math.abs(d) + 1e-9)),
            x = i - d * near,
            k = Math.floor(x);
          return L[at(k)] + (L[at(k + 1)] - L[at(k)]) * (x - k);
        });
      },
      sum = (c, q) =>
        times.map(t =>
          ['', '.base', '.mid', '.end'].reduce((v, z) => v + (chan[c.name + z]?.v(t)[q] ?? 0), 0),
        ),
      // Langsam und schnell getrennt
      two = L => {
        const slow = soft(L, 0.13 * slowness);
        return { slow, fast: soft(L, 0.02).map((v, i) => clamp(v - slow[i], -60, 60)) };
      },
      cm = 100 * size,
      legs = B.legs.length > 1,
      alive1 = c => c && c.kind !== 'prop' && !c.ground && NC.get(c).kind !== 'mech',
      tails = all.filter(c => c.kind === 'tail' && c.mid && alive1(c)),
      heads = all.filter(c => c.kind === 'head' && c.mid && alive1(c) && !c.axis),
      spine = B.chains.spine;
    for (const c of heads.filter(c => own.has(c.name))) {
      const S = two(sum(c, 0)),
        U = two(sum(c, 1)),
        f = 1 / heads.length;
      if (alive1(spine)) {
        add1('spine', 0, late(S.slow, -0.05), 0.34 * f);
        add1('spine', 0, late(S.fast, 0.03), 0.22 * f);
        add1('spine', 1, late(U.slow, -0.05), 0.14 * f);
      }
      if (legs) {
        add1('body', 0, late(S.slow, -0.04), (-0.035 * cm * f) / 60);
        add1('body', 0, late(S.fast, 0.04), (-0.05 * cm * f) / 45);
        add1(
          'body',
          1,
          late(
            U.slow.map(v => Math.min(0, v)),
            -0.05,
          ),
          (0.03 * cm * f) / 55,
        );
        add1('body', 2, late(U.slow, -0.06), (-0.035 * cm * f) / 55);
        add1('body', 3, late(S.slow, -0.05), 0.1 * f);
        add1('body', 3, late(S.fast, 0.05), -0.14 * f);
        add1('body', 4, late(U.slow, -0.05), -0.12 * f);
        add1('body', 5, late(S.fast, 0.05), 0.17 * f);
        add1('body', 5, late(S.slow, -0.02), 0.05 * f);
      }
      for (const q of tails) {
        add1(
          q.name,
          0,
          late(S.slow, 0.12).map(v => 24 * Math.tanh(v / 60)),
          -f,
        );
        add1(q.name, 0, late(S.fast, 0.1), -0.6 * f);
        add1(q.name, 1, late(U.slow, 0.1), -0.22 * f);
      }
    }
    // Seitliche Glieder: Flügel, Flossen, Arme, eine gehobene Pfote. Eines allein zieht den Körper aus der Mitte
    for (const l of all.filter(c => c.side === 'l' && NC.get(c).kind !== 'mech' && c.kind !== 'prop')) {
      const r = B.chains[l.name.replace(/\.l$/, '.r')],
        has = [l, r].map(c => c && Object.keys(keyed).some(k => k.startsWith(c.name)));
      if (!r || !(has[0] || has[1])) continue;
      const lift = [l, r].map((c, i) =>
          !has[i]
            ? times.map(() => 0)
            : c.ground || c.kind === 'leg'
              ? times.map(t => clamp((chan[c.name + '.tip']?.v(t)[1] ?? 0) / (0.2 * cm), 0, 1.3))
              : sum(c, 1).map(v => clamp(v / 45, -1.3, 1.3) * Math.min(1, (2 * c.len) / size)),
        ),
        odd = soft(
          lift[0].map((v, i) => v - lift[1][i]),
          0.09 * slowness,
        ),
        both = two(lift[0].map((v, i) => (v + lift[1][i]) / 2)).fast,
        leg = l.ground || l.kind === 'leg';
      if (legs) {
        add1('body', 0, late(odd, -0.08), -0.03 * cm);
        add1('body', 5, late(odd, -0.03), leg ? 3 : 7);
        add1('body', 3, late(odd, -0.03), leg ? 0 : -4);
        if (!leg) add1('body', 1, late(both, 0.03), -0.05 * cm);
      }
      for (const q of tails) add1(q.name, 0, late(odd, 0.12), -9);
      if (!leg)
        for (const [i, c] of [
          [1, l],
          [0, r],
        ])
          if (!has[1 - i] && alive1(c)) {
            add1(c.name, 1, late(soft(lift[i], 0.08 * slowness), 0.1), 14);
            add1(c.name, 0, late(soft(lift[i], 0.08 * slowness), 0.1), 8);
          }
    }
    return out;
  }
  // So lang ist der längste Fuß von hinten nach vorn
  function soleOf(L) {
    return Math.max(
      ...L.map(c => {
        const Z = c.joints
          .flatMap(j => J[j].skin.map(([m, i]) => B.meshes[m].pos[i]))
          .filter(p => p[1] < B.floor + 0.08 * B.tall)
          .map(p => dot(p, F));
        return Z.length ? Math.max(...Z) - Math.min(...Z) : 0;
      }),
    );
  }
  // Kleinster Abstand zweier Beinreihen
  function apartRows(L) {
    const Z = [...new Set(L.map(c => Math.round(100 * dot(c.foot, F))))].sort((a, b) => a - b),
      gap = Z.slice(1)
        .map((z, k) => z - Z[k])
        .filter(d => d > 3 * size);
    return gap.length ? Math.min(...gap) / 100 : Infinity;
  }
  // Wie dick die Beine sind, wo sie aneinander vorbeigehen: vom Knie abwärts
  function fatOf(L) {
    return (fatOf.most ??= Math.max(
      ...L.map(c => {
        const ends = [...c.joints.slice(1).map(j => J[j].rest), c.tip];
        return Math.max(...c.joints.slice(1).map((j, k) => 2 * across(B, j, ends[k + 1])), 0);
      }),
    ));
  }
  // So viel von einem Bein schwingt: Ein sehr langer Fuß, der flach aufliegt, macht den Schritt nicht länger
  function swings([c]) {
    const sole = soleOf([c]);
    return sole > 0.4 * c.len ? Math.max(0.3 * c.len, c.len - sole) : c.len;
  }
  // Wie weit ein Schritt zur Seite sein darf: Kurze Beine, die schon schräg nach außen stehen, reichen da nicht weit
  function asideStep() {
    return (asideStep.most ??=
      Math.min(
        Infinity,
        ...B.legs
          .filter(c => c.side)
          .map(c => {
            const r = J[c.joints[0]].rest,
              d = sub(c.foot, r),
              whole = c.joints.reduce(
                (a, j, k) => a + dist(J[j].rest, k + 1 < c.joints.length ? J[c.joints[k + 1]].rest : c.foot),
                0,
              ),
              // Ein wenig gibt der Körper nach
              up = Math.hypot(d[1], dot(d, F)) - 0.04 * whole;
            return Math.sqrt(Math.max(0, whole ** 2 - up ** 2)) - Math.abs(dot(d, X));
          }),
      ) / 0.73);
  }
  // Der Weg zur Seite, den die Füße in einem Gang machen: der des Körpers und der durch das Drehen
  function asideWay(d, face, turned) {
    const row = Math.max(0, ...B.legs.map(c => Math.abs(dot(sub(c.foot, c0), F))));
    return Math.abs(d[0] * Math.cos(face * D) - d[1] * Math.sin(face * D)) + Math.abs(turned) * D * row;
  }
  // Wie viele Schritte es für einen Weg braucht und welches Bein wann dran ist
  // run = 0 bis 1: Wer rennt, steht kürzer und fliegt dazwischen. So werden die Schritte länger, als die Beine reichen
  function gait(way, T, far = way, aside = 0, turned = 0, run = style === 'run' ? 1 : 0) {
    const L = B.legs,
      rows = new Set(L.filter(c => c.ring === undefined).map(c => c.row)).size,
      most = 2.3 / Math.sqrt(Math.max(0.05, B.tall)) / (NB.kind === 'mech' ? 1.5 : 1),
      // Ein kleines Tier mit hohem Tempo trabt, sonst wären es zu viele hastige Schritte
      fast = (far / T) ** 2 / (9.8 * Math.max(0.05, B.tall)) > 0.08,
      soft = L.some(c => c.kind === 'tentacle'),
      trot = style === 'trot' || run > 0 || (rows === 2 && fast && !clip.go),
      // Reihen von Beinen kommen sich nicht in die Quere. Wer rennt, steht kürzer: Da dürfen die Schritte weiter werden
      gap = apartRows(L),
      wide = (rows > 2 ? 0.8 : 0.85) * (1 + 0.5 * run) * gap,
      // Lange Füße dicht hintereinander: Nachbarn im Gegentakt träten sich auf die Fersen, darum gehen die einer Seite fast zusammen
      close = rows > 1 && 2 * (0.92 * gap - soleOf(L)) < 0.6 * wide,
      // Im Schritt setzt der hintere Fuß dort auf, wo der vordere gerade noch steht: Da braucht es seine Länge als Abstand.
      // Nachbarn im Gegentakt kommen sich beim Anlaufen fast um einen ganzen Schritt näher, dazwischen müssen Fuß und Bein Platz haben
      room = Math.min(
        wide,
        rows === 2 && !trot && style !== 'hop'
          ? Math.max(0.5 * gap, gap - 1.2 * soleOf(L))
          : rows > 2 && !close && style !== 'hop'
            ? Math.max(0.3 * gap, Math.min(1.3 * (0.95 * gap - soleOf(L)), gap - fatOf(L)))
            : Infinity,
      ),
      long = clip.go?.stride
        ? clip.go.stride / 100
        : Math.min(
            room,
            (soft ? 0.55 : style === 'hop' ? 1.3 : trot && L.length > 2 ? 1 : trot ? 0.88 : 0.92) *
              Math.sqrt(B.tall * 0.95 * swings(L)) *
              clamp(NB.pace, 0.7, 1.15) *
              (1 + 0.8 * run),
          ),
      // Vom Stand in den Stand: Ein einziger großer Schritt je Bein wäre ein Satz
      // Nach dem Anlaufen ist er schneller als im Mittel, dort sind die Schritte am längsten
      top = far / (1 - clamp(0.4 / T, 0.1, 0.5)) + 1.9 * (way - far),
      want = Math.max(
        way > 0.55 * long ? 2 : 1,
        Math.ceil(aside / clamp(asideStep(), 0.3 * long, long) - 0.3),
        // Auf zwei Beinen dreht man sich nicht weiter als etwa ein Sechstel je Schritt, sonst verdrehen sie sich umeinander
        L.length < 3 ? Math.ceil(turned / 60 - 0.3) : 1,
        Math.ceil(way / long - 0.1),
        Math.ceil(top / (1.15 * long) - 0.3),
      ),
      cap = Math.max(1, Math.floor(most * T)),
      n = clip.go?.rate ? Math.max(1, Math.round(clip.go.rate * T)) : clamp(want, 1, cap),
      // Schwungphase: wer langsam und schwer geht, lässt mehr Beine stehen
      swing =
        style === 'hop'
          ? 0.5
          : run > 0
            ? mix1(0.45, 0.64, run)
            : L.length < 3
              ? 0.42
              : trot
                ? 0.45
                : rows >= 3
                  ? 0.42
                  : clamp(0.3 * NB.pace, 0.28, 0.34);
    L.filter(c => c.ring !== undefined).forEach((c, k) => (c.ix = k));
    const phase = (c, back) => {
      // Beim Hüpfen gehen alle zusammen, die hinteren einen Hauch später
      if (style === 'hop') return c.ring !== undefined ? 0 : 0.05 * c.row;
      if (c.ring !== undefined) return ((c.ix ?? 0) * (L.length % 2 ? 2 / L.length : 0.5)) % 1;
      const k = rows - 1 - c.row,
        side = c.side === 'r' ? 0.5 : 0;
      if (rows === 1) return side;
      if (close) return c.side ? side + 0.1 * (back ? k : c.row) : 0.25;
      if (rows === 2) return (side + k * (trot ? 0.5 : 0.25)) % 1;
      // Sechs und mehr Beine: benachbarte wechseln sich ab, bei sehr vielen läuft eine Welle nach vorn
      return (side + k * (rows > 4 ? 0.22 : 0.5)) % 1;
    };
    // Gehen die Beine einer Seite kurz nacheinander, setzen sie so auf, dass ihr Abstand bleibt: Die hinteren kämen sonst zu weit vor
    // Rückwärts, und im Drehen auf der Seite, die zurückgeht, fangen die hinteren an
    const lag = (c, back) =>
      close && style !== 'hop' && c.ring === undefined ? 0.1 * (back ? -1 : 1) * (c.row - (rows - 1) / 2) : 0;
    return { n, want, swing, phase, top, long, lag, close, cap };
  }
  // Wie lange ein Weg dauert, damit kein Bein hetzen muss
  function walkTime(way, turned = 0, aside = 0, run = style === 'run' ? 1 : 0) {
    if (!way && !turned) return 0;
    const L = B.legs,
      T0 =
        way /
        ((0.42 + 0.7 * run) * Math.sqrt(9.8 * Math.max(0.05, L.length ? B.tall : 0.25 * size)) * NB.pace);
    if (!L.length || !/^(walk|trot|run|hop)$/.test(style)) return T0;
    const all = way + turned * D * footReach(),
      // Ein Bein schwingt wie ein Pendel: lange Beine langsamer
      // und auch ein sehr kleines braucht ein paar Bilder dafür
      least = Math.max(
        0.14,
        (0.32 * Math.sqrt(Math.max(B.tall, 0.5 * L[0].len))) / clamp(NB.pace, 0.85, 1.25),
      );
    let T = Math.max(T0, 0.2);
    for (let k = 0; k < 140; k++) {
      const { n, want, swing, phase, top } = gait(all, T, way, aside, turned, run),
        ph = L.map(phase),
        P = T / (n - 1 + Math.max(...ph) - Math.min(...ph) + swing + (style === 'hop' ? 0.4 : 0));
      const quick =
        top / T / swing > (1.35 + 1.1 * run) * Math.sqrt(9.8 * B.tall) * clamp(NB.pace, 0.85, 1.2);
      if (!quick && P * swing >= least && (n >= want || clip.go?.rate)) break;
      T *= 1.05;
    }
    return T;
  }
  // Wie lange eine Kette bis zu einem Ort braucht: nach Weg und danach, wie weit sie sich dafür einrollt
  function reachTime(name, v, from, ln) {
    let T = 0;
    for (const c of pick(B, name.slice(0, -3), m => fail(ln, m))) {
      const root = J[c.joints[0]].rest,
        a = from ? spot(from) : c.tip,
        b = spot(v),
        curl = p => clamp(1 - dist(root, p) / c.len, 0, 1);
      T = Math.max(T, dist(a, b) / size / 0.9, 0.9 * Math.abs(curl(b) - curl(a)));
    }
    return (T * Math.sqrt(size)) / NB.pace;
  }
  function footReach() {
    return Math.max(...B.legs.map(c => len(sub([c.foot[0], 0, c.foot[2]], c0))));
  }
  // Schritte für jede Zahl von Beinen
  // So hoch geht ein Sprung, der so lange dauert
  function rise(t) {
    return Math.min(0.5 * B.tall, 0.85 * ((9.8 * t * t) / 8)) * clamp(NB.bounce, 0.7, 1.4);
  }
  // Wie sehr ein Fuß in einem Gang zur Seite geht oder sich dreht (w = 0 bis 1) und welche Seite dabei vorangeht
  // Ob ein Bein auf diesem Weg rückwärts geht, gesehen von der Figur aus
  function goesBack(c, m) {
    let along = 0;
    for (let k = 0; k < 16; k++) {
      const [a, b] = [k, k + 1].map(q => ground(m.a + ((m.b - m.a) * q) / 16));
      along += dot(sub(b.put(c.foot), a.put(c.foot)), qrot(a.q, F));
    }
    return along < 0;
  }
  function sideways(c, m, never) {
    if (never || !c.side) return { w: 0 };
    let lat = 0,
      along = 0;
    for (let k = 0; k < 16; k++) {
      const [a, b] = [k, k + 1].map(q => ground(m.a + ((m.b - m.a) * q) / 16)),
        d = sub(b.put(c.foot), a.put(c.foot));
      lat += dot(d, qrot(a.q, X));
      along += Math.abs(dot(d, qrot(a.q, F)));
    }
    const spin =
        (turn(m.b) - turn(m.a)) * D * 0.5 * Math.max(soleOf([c]), m.spins ? Math.abs(dot(c.foot, X)) : 0),
      cross = Math.abs(lat) + Math.abs(spin);
    return {
      w: m.spins ? 1 : smooth(clamp((cross / (cross + along + 1e-9) - 0.35) / 0.25, 0, 1)),
      lead: (Math.abs(lat) > Math.abs(spin) ? lat : spin) > 0 ? 'l' : 'r',
    };
  }
  // Kein Fuß setzt dem anderen seiner Reihe in den Weg: Wo eine Kurve ihn zu nah heranführt, kommt er so weit daneben auf,
  // dass die Beine frei bleiben. Der letzte Schritt steht, wo er soll
  function apart(out, L, mate, m) {
    const all = L.flatMap(c => out.get(c).map((q, i, S) => ({ c, q, last: i === S.length - 1 })))
        .filter(x => x.q.a >= m.a - 1e-6)
        .sort((a, b) => a.q.b - b.q.b),
      at = (c, t) => out.get(c).findLast(q => q.b <= t + 1e-6)?.to ?? c.foot;
    for (const { c, q, last } of all) {
      const k = mate(c);
      if (!k) continue;
      const side = qrot(q.q, mul(X, c.side === 'l' ? 1 : -1)),
        gap = Math.abs(dot(sub(c.foot, k.foot), X)),
        // Auch unterwegs geht er am stehenden vorbei, nicht durch ihn durch
        pass = () => {
          const from = at(c, q.a),
            by = at(k, (q.a + q.b) / 2),
            d = sub(q.to, from),
            s = dot(sub(by, from), d) / Math.max(1e-9, dot(d, d));
          if (s < 0.1 || s > 0.9) return;
          const lack = 0.7 * gap - dot(sub(add(from, mul(d, s)), by), side);
          if (lack > 0) q.around = mul(side, Math.min(lack / (4 * s * (1 - s)), 0.6 * gap));
        };
      if (last) {
        pass();
        continue;
      }
      const // Der andere Fuß steht dort oder kommt gleich dorthin, bevor dieser wieder geht
        next = out.get(c).find(s => s.a > q.b)?.a ?? m.b,
        near = [
          at(k, q.b),
          ...out
            .get(k)
            .filter(s => s.b > q.b && s.b < next && s.a < q.b)
            .map(s => s.to),
        ],
        lack = Math.max(...near.map(p => 0.75 * gap - dot(sub(q.to, p), side)));
      if (lack > 0) q.to = add(q.to, mul(side, Math.min(lack, 0.6 * gap)));
      pass();
    }
  }
  // Ist ein Stück des Wegs viel schneller als der Rest, zählt das schnelle: Nach dem Mittel bemessen wären die Schritte dort zu weit
  function enough(m, g) {
    const T = m.b - m.a,
      far = n => {
        const P = T / (n - 1 + 0.5 + g.swing),
          at = Array.from({ length: 4 * n + 1 }, (_, i) => ground(m.a + (T * i) / (4 * n))),
          k = Math.max(1, Math.round((4 * n * P) / T));
        return Math.max(
          0,
          ...B.legs.flatMap(c => at.slice(k).map((q, i) => dist(q.put(c.foot), at[i].put(c.foot)))),
        );
      };
    let n = g.n;
    while (n > 1 && n < g.cap && far(n) > 1.35 * g.long) n++;
    return n;
  }
  function plan() {
    const L = B.legs,
      out = new Map(L.map(c => [c, []])),
      own = clip.lines.filter(q => q.type === 'step');
    if (own.length) {
      for (const q of own)
        for (const c of pick(B, q.who, m => fail(q.ln, m))) {
          if (!c.ground) fail(q.ln, `${c.name} does not stand on the ground`);
          out.get(c).push({
            a: q.a,
            b: q.b,
            up: (q.up ?? 0) / 100 || null,
            to: q.to
              ? add(add(c.foot, mul(X, q.to[0] / 100)), mul(F, (q.to[1] ?? 0) / 100))
              : ground(q.b).put(c.foot),
            q: qaxis(Y, turn(q.b)),
          });
        }
      for (const S of out.values()) S.sort((a, b) => a.a - b.a);
      return out;
    }
    if (!L.length || !/^(walk|trot|run|hop)$/.test(style)) return out;
    const reach = footReach();
    if (tread) {
      const hurry = /^(walk|trot)$/.test(style) && !clip.go?.rate ? [0, 0.25, 0.5, 0.75, 1] : [undefined],
        // Ein Weg von vielen Schritten: So zählen Anlauf und Auslauf nicht mit
        long = Math.max(6 * B.tall, tread * dur),
        run = hurry.find(q => walkTime(long, 0, 0, q) <= (1.25 * long) / tread) ?? hurry.at(-1),
        g = gait(tread * dur, dur, undefined, 0, 0, run);
      belt = {
        ...g,
        run: run ?? (style === 'run' ? 1 : 0),
        rise: rise((dur / g.n) * g.swing),
        P: dur / g.n,
        long: (tread * dur) / g.n,
      };
      return out;
    }
    for (const m of moves) {
      if (m.hop) continue;
      const T = m.b - m.a,
        g = gait(m.way + m.turn * D * reach, T, m.way, m.aside, m.turn, m.run),
        { swing, long } = g,
        backs = new Map(L.map(c => [c, goesBack(c, m)])),
        [phase, lag] = [g.phase, g.lag].map(f => c => f(c, backs.get(c))),
        n = clip.stepCounts?.get(m.a) ?? (clip.go?.rate || m.run ? g.n : enough(m, g));
      // Ein paar Zentimeter geht niemand: Der Körper schiebt sich über die Füße, die stehen bleiben
      if (style !== 'hop' && m.way < Math.min(0.12 * long, 0.04 * size) && m.turn < 6) {
        m.still = true;
        continue;
      }
      const aside = new Map(L.map(c => [c, sideways(c, m, style === 'hop')])),
        // Im Kreis und zur Seite zählt jeder Schritt, sonst käme der andere Fuß nicht vorbei. Innen in einer Kurve nicht
        sidles = m.spins || m.slid > 0.5 * m.way,
        // Seitwärts und im Drehen geht das Bein voran, das auf dieser Seite steht, das andere schließt auf: So kreuzt sich nichts
        mate = c =>
          L.find(
            k => k !== c && k.row === c.row && k.side && c.side && k.side !== c.side && k.ring === undefined,
          ),
        swaps = c => {
          const k = mate(c),
            w = aside.get(c).w + (k ? aside.get(k).w : 0);
          return k && w > 0 && (c.side === aside.get(c).lead) !== phase(c) < phase(k);
        },
        // Gehen die Beine einer Seite fast zusammen, tauschen alle Reihen oder keine
        alone = g.close && !L.every(swaps),
        timed = c => phase(!alone && swaps(c) ? mate(c) : c),
        ph = L.map(timed),
        first = Math.min(...ph),
        last = Math.max(...ph) - first,
        // Vor dem ersten Sprung geht sie in die Knie
        lead = style === 'hop' ? 0.4 : 0,
        P = T / (n - 1 + last + swing + lead);
      m.P = P;
      m.phase = c => timed(c) - first;
      m.rise = rise(P * swing);
      m.n = n;
      L.forEach((c, i) => {
        const S = [],
          { w, lead: front } = aside.get(c),
          shift = mate(c) && !alone ? w * 0.25 * P * (c.side === front ? 1 : -1) : 0;
        for (let k = 0; k < n; k++) {
          const a = m.a + P * (k + ph[i] - first + lead),
            b = a + P * swing,
            when = k === n - 1 ? m.b : Math.min(m.b, b + P * ((1 - swing) / 2 - lag(c)) + shift);
          S.push({ a, b, up: null, to: ground(when).put(c.foot), q: qaxis(Y, turn(when)) });
        }
        // Winzige Schritte tippeln nur. Der Fuß wartet, bis sich ein Schritt lohnt: beim Anlaufen, beim Auslaufen und innen in einer Kurve.
        // Ans Ziel kommt er immer: Ist der letzte Schritt zu klein, geht schon der davor bis dorthin
        const keep = [],
          whole = S.map(q => ({ ...q })),
          start = out.get(c).at(-1)?.to ?? c.foot;
        let p = start;
        S.forEach((q, k) => {
          const last = k === n - 1,
            tiny = dist(q.to, p) < 0.3 * long,
            // Warten kann er nur, solange ihm der Körper bis zum nächsten Schritt nicht davonläuft
            waits = !last && dist(ground(S[k + 1].a).put(c.foot), p) < 0.5 * long;
          if (style === 'hop' || !tiny || (sidles && w > 0.5 && !last) || (last ? !keep.length : !waits)) {
            keep.push(q);
            p = q.to;
          } else if (last) {
            // Der längere Schritt bekommt auch länger Zeit: bis dorthin, wo der gesparte geendet hätte
            const w = keep.at(-1),
              from = keep.at(-2)?.to ?? out.get(c).at(-1)?.to ?? c.foot,
              longer = dist(q.to, from) / Math.max(1e-6, dist(w.to, from));
            Object.assign(w, { to: q.to, q: q.q, b: Math.min(q.b, w.a + (w.b - w.a) * Math.max(1, longer)) });
          }
        });
        // Zwei Schritte waren nötig, weil einer ein Satz wäre: Dann darf das Sparen nicht wieder einen daraus machen. Dazu kommt
        // der gesparte Schritt zurück, der den Weg am ehesten halbiert, und der letzte zu seiner eigenen Zeit
        const end = whole.at(-1);
        if (n > 1 && keep.length < 2 && dist(end.to, start) > Math.max(0.55 * long, 0.4 * c.len)) {
          const far = q => Math.max(dist(q.to, start), dist(end.to, q.to));
          keep.splice(
            0,
            9,
            whole.slice(0, -1).reduce((a, q) => (far(q) < far(a) ? q : a)),
            end,
          );
        }
        m.most = Math.max(m.most ?? 0, keep.length);
        out.get(c).push(...keep);
      });
      if (style !== 'hop') apart(out, L, mate, m);
    }
    return out;
  }
  // Wie sehr sie gerade rennt, 0 bis 1
  const runs = t =>
    (belt ? belt.run : (moves.find(m => t >= m.a && t <= m.b && m.P)?.run ?? (style === 'run' ? 1 : 0))) *
    amount(t);
  const hurry = belt ? belt.run : Math.max(style === 'run' ? 1 : 0, ...moves.map(m => m.run ?? 0));
  const lift = c =>
      clip.go?.lift
        ? clip.go.lift / 100
        : (1 + 0.5 * hurry) * 0.16 * Math.sqrt(Math.min(B.tall, c.len) * c.len) * NB.lift +
          (style === 'hop' ? (belt?.rise ?? moves.find(m => m.rise)?.rise ?? 0) : 0),
    // Erst hoch, dann nach vorn, sonst schleift er
    high1 = u =>
      NB.kind === 'mech'
        ? smooth(clamp(u / 0.25, 0, 1)) * smooth(clamp((1 - u) / 0.25, 0, 1))
        : // Er setzt weich auf, sonst schnappt ein gestrecktes Knie
          Math.sin(Math.PI * u ** 0.85) ** (2 + 0.5 * u),
    // Ab wann im Schwung der Fuß frei über dem Boden ist
    free = new Map(),
    clear = (c, h) => {
      const k = c.name + h.toFixed(4);
      if (!free.has(k)) {
        const low = Math.min(0.01 * size, 0.03 * c.len) * 1.3;
        let u = 0.05;
        while (u < 0.3 && h * high1(u) < low) u += 0.01;
        let e = 1;
        while (e > 0.75 && h * high1(e) < low) e -= 0.01;
        free.set(k, [u, 0.6 * e + 0.4]);
      }
      return free.get(k);
    },
    swung = (u, c, h) => {
      const [a, b] = clear(c, h);
      return NB.kind === 'mech'
        ? smooth(clamp((u - Math.max(0.2, a)) / (0.8 - Math.max(0.2, a)), 0, 1))
        : ease(clamp((u - a) / (b - a), 0, 1));
    },
    // Gefaltete Beine reichten im Flug noch bis zum Boden und schleiften darüber: Sie steigen mit dem Körper, vom Abheben bis zur
    // Landung, auch wenn der Weg erst oben beginnt
    folded = new Map(),
    aloft = (c, t) => {
      const above = x => (bodyKeys(x)[1] ?? 0) / 100 - 0.12 * B.tall;
      for (const m of moves) {
        // Im flachen Satz zieht er die Beine an, sonst schleiften sie über den Boden
        if (m.dash) {
          const d = m.dash.find(q => t > q.a && t < q.b),
            u = d ? (t - d.a) / (d.b - d.a) : 0;
          if (d) return 0.25 * c.len * Math.sin(Math.PI * u) ** 0.75;
          continue;
        }
        if (!m.hop || above(t) <= 0) continue;
        m.sky ??= (() => {
          const up = times.map(x => above(x) > 0),
            on = times.findIndex((x, i) => up[i] && x >= m.a && x <= m.b);
          let [a, b] = [on, on];
          while (up[a - 1]) a--;
          times.forEach((x, i) => up[i] && x <= m.b && (b = Math.max(b, i)));
          while (up[b + 1]) b++;
          return [times[a] ?? 0, times[b] ?? 0];
        })();
        if (t < m.sky[0] - 1e-6 || t > m.sky[1] + 1e-6) continue;
        if (!folded.has(c)) {
          const whole = c.joints.reduce(
            (s, j, n) => s + dist(J[j].rest, n + 1 < c.joints.length ? J[c.joints[n + 1]].rest : c.foot),
            0,
          );
          folded.set(c, clamp((whole - dist(J[c.joints[0]].rest, c.foot)) / (0.1 * B.tall) - 1, 0, 1));
        }
        return folded.get(c) * above(t);
      }
      return 0;
    },
    // Wo der Fuß steht oder gerade schwingt
    foot = (c, t) => {
      if (belt) {
        // Der Boden läuft unter ihr durch
        const x = (((t / belt.P - belt.phase(c)) % 1) + 1) % 1,
          half = 0.5 * belt.long * (1 - belt.swing),
          back = belt.lag(c) * belt.long,
          swings = x < belt.swing,
          u = swings ? x / belt.swing : 0,
          // Bis er frei ist und sobald er wieder aufsetzt, geht er mit dem Boden mit, auch im Schwung
          z = swings
            ? belt.long * (swung(u, c, lift(c)) - belt.swing * u) - half - back
            : half * (1 - (2 * (x - belt.swing)) / (1 - belt.swing)) - back,
          air = swings ? high1(u) : 0;
        return {
          p: add(add(c.foot, mul(F, z)), mul(Y, lift(c) * air)),
          q: QI,
          air,
          u,
          h: lift(c) * air,
          on: !swings,
        };
      }
      const S = steps.get(c);
      let p = c.foot,
        q = QI,
        air = 0,
        u = 0;
      for (const s of S) {
        if (t >= s.b) [p, q] = [s.to, s.q];
        else if (t > s.a) {
          u = (t - s.a) / (s.b - s.a);
          const up = s.up ?? lift(c),
            e = swung(u, c, up),
            // Nur wer vorwärts geht, rollt über die Zehen ab
            go = sub(s.to, p),
            roll = len(go) > 1e-6 ? clamp(dot(norm(go), qrot(s.q, F)), 0, 1) : 0;
          air = high1(u);
          return {
            p: add(
              s.around ? add(mix(p, s.to, e), mul(s.around, 4 * e * (1 - e))) : mix(p, s.to, e),
              mul(Y, up * air),
            ),
            q: slerp(q, s.q, e),
            air,
            u,
            h: up * air,
            roll,
            on: false,
          };
        } else break;
      }
      // Wer ohne Schritte woanders hinkommt, etwa im Sprung, landet dort
      const hop = [...moves].reverse().find(m => m.hop && t > m.a);
      if (hop && !S.some(s => s.a >= hop.a && t > s.a)) {
        // Erst wenn der Körper sich hebt, lösen sich die Füße. Kommt er unterwegs herunter, landen sie dort und bleiben stehen, bis er
        // wieder abhebt: Jeder Flug hat seinen Absprung und seine Landung. Vorher glitten sie vom ersten Absprung bis zur letzten
        // Landung durch und rutschten bei jedem Aufsetzen dazwischen über den Boden
        const flights = (hop.flights ??= (() => {
            if (hop.dash) return hop.dash.map(q => [q.a, q.b]);
            const R = [];
            for (const x of times) {
              if (x < hop.a || x > hop.b || (bodyKeys(x)[1] ?? 0) / 100 <= 0.12 * B.tall) continue;
              if (R.length && x - R.at(-1)[1] < 0.08) R.at(-1)[1] = x;
              else R.push([x, x]);
            }
            return R.length ? R : [[hop.a, hop.b]];
          })()),
          n = flights.findIndex(r => t <= r[1]),
          // Zwischen zwei Flügen stehen sie dort, wo der Körper in der Mitte dieser Zeit ist
          stand = k =>
            k <= 0 ? hop.a : k >= flights.length ? hop.b : (flights[k - 1][1] + flights[k][0]) / 2,
          [a, b] = n < 0 ? [stand(flights.length), stand(flights.length)] : [stand(n), stand(n + 1)],
          k = n < 0 ? 1 : smooth(clamp((t - flights[n][0]) / (flights[n][1] - flights[n][0] || 1), 0, 1));
        // Im Drehsprung gehen die Füße um den Körper herum, nicht geradeaus unter ihm durch
        q = qaxis(Y, mix1(turn(a), turn(b), k));
        p = add(mix(ground(a).put(c0), ground(b).put(c0), k), qrot(q, sub(c.foot, c0)));
      }
      p = add(p, mul(Y, aloft(c, t)));
      return { p, q, air, u, on: true };
    };

  // Der Winkel jeder Kette, auf ihre Knochen verteilt
  const dirs = new Map(
    all.map(c => {
      const d = c.along,
        out = c.mid || !c.side ? X : mul(X, c.side === 'l' ? 1 : -1),
        flat = Math.abs(d[1]) > 0.8,
        v1 = c.mid || (c.kind === 'spine' && !c.side) ? X : F,
        away = c.ring !== undefined ? norm(sub([c.tip[0], 0, c.tip[2]], c0)) : out,
        v2 = flat ? (c.mid ? mul(F, d[1] > 0 ? -1 : 1) : away) : Y,
        ax = v => {
          const a = cross(d, v);
          return len(a) > 0.05 ? norm(a) : norm(cross(d, Math.abs(d[0]) < 0.8 ? [1, 0, 0] : [0, 0, 1]));
        };
      // Bei einem Ring heißt die erste Zahl: gegen den Uhrzeigersinn herum
      if (c.axis) {
        const up = Math.abs(dot(c.axis, X)) < 0.9 ? mul(X, -1) : Y;
        return [c, { side: c.axis, up, twist: cross(c.axis, up) }];
      }
      return [c, { side: ax(c.ring !== undefined ? cross(Y, away) : v1), up: ax(v2), twist: d }];
    }),
  );
  const parts = c => {
      const n = c.joints.length;
      if (/^(leg|arm|wing|fin)$/.test(c.kind)) {
        const g = c.joints.map((_, k) => 0.42 ** k),
          s = g.reduce((a, b) => a + b, 0);
        return g.map(v => v / s);
      }
      return Array(n).fill(1 / n);
    },
    share = new Map(all.map(c => [c, parts(c)])),
    along = new Map(
      all.map(c => {
        let s = 0;
        return [c, c.joints.map((i, k) => (s += k ? dist(J[i].rest, J[c.joints[k - 1]].rest) : 0))];
      }),
    );
  // Wellen, die jemand schreibt, und die, die eine Art von selbst hat
  const waves = [];
  for (const line of clip.lines) {
    if (line.type === 'step') continue;
    let q = line;
    if (q.who === 'body' && !B.chains.body && q.type !== 'flap') {
      if (!B.chains.spine) continue;
      q = { ...q, who: 'spine' };
    }
    // `shake`: Ein Tier schüttelt nicht nur den Kopf. Er rollt und schlägt aus, die Drehung läuft durch den Rumpf bis in den Schwanz
    if (q.type === 'shake') {
      for (const c of pick(B, q.who, m => fail(q.ln, m))) {
        const rate = hz(q.rate ?? shakes(4.4 * NB.pace ** 0.5)),
          amp = q.amp ?? 40,
          [a, b] = [q.a ?? 0, q.b ?? dur],
          put = (c, dir, amp, phase) =>
            c &&
            NC.get(c).kind !== 'mech' &&
            waves.push({ c, type: 'wave', dir, amp, rate, waves: 0.15, phase, a, b, ends: false });
        put(c, 'roll', amp, 0);
        put(c, 'side', 0.45 * amp, 0.12);
        if (!c.mid) continue;
        if (c.kind !== 'spine') put(B.chains.spine, 'roll', 0.3 * amp, 0.16);
        for (const t of all.filter(k => k.kind === 'tail' && k !== c && !k.ground))
          put(t, 'side', 0.6 * amp, 0.34);
        for (const e of all.filter(k => /^ear/.test(k.name))) put(e, 'side', 0.5 * amp, 0.1);
      }
      continue;
    }
    const who = pick(B, q.who, m => fail(q.ln, m)),
      [from, to] = [q.a ?? 0, q.b ?? dur],
      // `each`: Eine Kette nach der anderen, jede mit demselben Schwung. Ohne `rate` ist das ein Hin und Her je Kette
      own = to - from - (q.each ?? 0) * (who.length - 1);
    if (q.each && own < 0.3)
      fail(
        q.ln,
        `${q.type}: ${who.length} chains ${q.each}s apart leave ${Math.max(0, own).toFixed(1)}s for each one, they need a longer time or a smaller \`each\``,
      );
    for (const [m, c] of who.entries()) {
      const n = NC.get(c),
        many = c.joints.length >= 5;
      if (q.each) {
        const a = from + m * q.each,
          rate = q.rate ?? 1 / own;
        waves.push({
          c,
          type: q.type,
          dir: q.dir,
          amp: q.amp ?? 30,
          rate,
          waves: q.waves ?? 0.1,
          phase: rate * a,
          a,
          b: a + own,
          ends: false,
        });
        continue;
      }
      waves.push({
        c,
        type: q.type,
        dir: q.dir,
        amp: q.amp ?? (q.type === 'flap' ? 38 : n.kind === 'fluid' ? 35 : 22),
        rate: hz(
          q.rate ?? (q.type === 'flap' ? 2.4 / Math.sqrt(Math.max(0.1, 2 * c.len)) : (n.freq * 0.6) / root),
        ),
        waves: q.waves ?? (many ? 1 : 0.3),
        a: q.a ?? 0,
        b: q.b ?? dur,
        ends: q.a === undefined && loop,
      });
    }
  }
  const speed = t => {
    if (tread) return tread;
    const h = 0.03,
      [a, b] = [Math.max(0, t - h), Math.min(dur, t + h)];
    return Math.hypot(go[0](b) - go[0](a), go[1](b) - go[1](a)) / (b - a);
  };
  if (style === 'fly' && (moves.length || clip.go) && !waves.some(w => w.type === 'flap'))
    for (const c of wings)
      waves.push({
        c,
        type: 'flap',
        dir: 'up',
        amp: clip.go?.amp ?? 38,
        rate: hz(clip.go?.rate ?? (2.4 * NB.pace ** 0.5) / Math.sqrt(Math.max(0.1, 2 * c.len))),
        waves: 0.3,
        a: 0,
        b: dur,
        ends: true,
      });
  for (const c of all) {
    const n = NC.get(c);
    if (!n.wave || !clip.life || waves.some(w => w.c === c) || (c.ground && c.kind === 'leg')) continue;
    waves.push({
      c,
      type: 'wave',
      dir: hash(c.name) > 0.5 || c.mid ? 'side' : 'up',
      amp: n.wave * 1.6 * clip.life,
      rate: hz((0.45 * n.pace) / root),
      waves: 0.9,
      a: 0,
      // Ohne eigene Zeile ist sie nur Leben in der Ruhe, und am Schluss soll es ruhig sein
      b: loop ? dur : still,
      ends: false,
      own: true,
    });
  }
  const fade = (w, t) => {
      const r = Math.min(0.35 / Math.max(0.3, w.rate), 0.4 * (w.b - w.a));
      return w.ends
        ? 1
        : loop && w.a <= 0 && w.b >= dur
          ? 1
          : smooth(clamp((t - w.a) / r, 0, 1)) * smooth(clamp((w.b - t) / r, 0, 1));
    },
    small = (c, t) => {
      // Atmen und kleine Regungen, je Kette anders
      const n = NC.get(c),
        k = n.idle * clip.life * edge(t);
      if (!k) return [0, 0, 0];
      const h = hash(c.name),
        a =
          { head: 1.6, tail: 4, tentacle: 4, wing: 1.2, fin: 6, arm: 1.2, spine: 0.7, bit: 2.5 }[c.kind] ?? 0,
        s = (f, p) => Math.sin(2 * Math.PI * (hz((f * n.pace ** 0.5) / root) * t + p));
      let x = [a * (0.7 * s(0.31, h) + 0.4 * s(0.53, 2.3 * h)), 0.6 * a * s(0.24, 0.3 + h), 0];
      if (n.twitch && /^(head|tail|bit)$/.test(c.kind))
        for (let q = 0; q < 2; q++) {
          // Kurzes Zucken in unregelmäßigen Abständen
          const P = 0.9 + 0.7 * q,
            m = Math.floor(t / P),
            z = hash(c.name + m + q),
            u = (t - (m + 0.6 * z) * P) / 0.16;
          if (u > 0 && u < 1) x[q] += n.twitch * (z > 0.5 ? 1 : -1) * Math.sin(Math.PI * u) ** 2;
        }
      if (c.kind === 'head' && n.tilt) x = [x[0], x[1], n.tilt * s(0.4, 0.1)];
      return x.map(v => v * k);
    };
  // Verzögerung entlang der Kette. Am Ende des Clips kommt alles an
  const late = (c, k, t) => {
    const n = NC.get(c),
      d = Math.min((n.lag * along.get(c)[k]) / root, n.kind === 'fluid' ? 0.6 : 0.22);
    return t - d * (loop ? 1 : smooth(clamp((still - t) / (3 * d + 0.12), 0, 1)));
  };
  const wrap = t => (loop ? ((t % dur) + dur) % dur : Math.max(0, t));

  // Nur ein Stück der Kette: Anfang, Mitte oder Ende
  function zone(z, n) {
    const mid = { base: 0.18, mid: 0.5, end: 0.82 }[z],
      g = Array.from(
        { length: n },
        (_, k) => Math.max(0, 1 - Math.abs((n > 1 ? (k + 0.5) / n : mid) - mid) / 0.26) + 1e-6,
      ),
      s = g.reduce((a, b) => a + b, 0);
    return g.map(v => v / s);
  }
  function bends(c, t) {
    const A = dirs.get(c),
      P = share.get(c),
      n = c.joints.length,
      keys = chan[c.name],
      curl = chan[c.name + '.curl'],
      nat = NC.get(c),
      calm = small(c, t),
      droop = c.kind === 'head' ? nat.droop * edge(t) : 0,
      mine = waves.filter(w => w.c === c),
      zones = ['base', 'mid', 'end']
        .filter(z => chan[c.name + '.' + z])
        .map(z => [chan[c.name + '.' + z], zone(z, n)]);
    return c.joints.map((_, k) => {
      if (c.kind === 'prop' || (c.axis && k !== c.pivot)) return QI;
      const tk = wrap(late(c, k, t)),
        v = keys ? keys.v(tk) : [];
      const shareAtJoint = c.axis ? 1 : P[k];
      let a = ((v[0] ?? 0) + calm[0] + mate(c.name, 0, tk)) * shareAtJoint,
        b = ((v[1] ?? 0) + calm[1] - droop + mate(c.name, 1, tk)) * shareAtJoint,
        tw = ((v[2] ?? 0) + calm[2]) * shareAtJoint;
      for (const [w, at] of zones) {
        const v = w.v(tk),
          g = at[k];
        a += (v[0] ?? 0) * g;
        b += (v[1] ?? 0) * g;
        tw += (v[2] ?? 0) * g;
      }
      if (curl) b += (curl.v(tk)[0] ?? 0) * ((0.6 + (0.8 * (k + 0.5)) / n) / n);
      for (const w of mine) {
        const f = fade(w, t);
        if (!f) continue;
        if (w.type === 'flap') {
          // Abschlag schneller als Aufschlag, die Spitze hinkt nach
          const x = 2 * Math.PI * (w.rate * t - (0.16 * k) / Math.max(1, n - 1)),
            y = Math.sin(x + 0.35 * Math.sin(x)),
            r = n > 1 ? ([0.62, 0.38][k] ?? 0.3) : 1;
          b += f * w.amp * y * r;
          // Beim Aufschlag hängt die Hand des Flügels nach und knickt ein, beim Abschlag ist er gestreckt
          if (k && NB.kind !== 'mech') b -= (f * 0.5 * w.amp * Math.max(0, Math.cos(x))) / (n - 1);
          a += f * 0.22 * w.amp * Math.cos(x) * (k ? 0.3 : 1);
        } else {
          const x = Math.sin(2 * Math.PI * (w.rate * t - (w.waves * k) / n - (w.phase ?? 0))),
            r = (w.amp * 2 * (0.5 + k / n)) / n;
          if (w.dir === 'roll') tw += f * r * x;
          else if (w.dir === 'side') a += f * r * x;
          else b += f * r * x;
        }
      }
      return qmul(qmul(qaxis(A.side, a), qaxis(A.up, b)), qaxis(A.twist, tw));
    });
  }

  // Schlängeln und Schwimmen: Die Mittellinie folgt einer Welle. Auf dem Boden steht sie fest im Raum, im Wasser läuft sie nach hinten
  const line = B.line,
    lineAt = (() => {
      const s = [0];
      for (let i = 1; i < line.length; i++) s.push(s[i - 1] + dist(J[line[i]].rest, J[line[i - 1]].rest));
      const o = s[Math.max(0, line.indexOf(B.body))];
      return new Map(line.map((i, k) => [i, s[k] - o]));
    })(),
    // Ein Gelenk dreht das Stück bis zum nächsten, vom Körper aus gesehen: nach vorn hin oder nach hinten hin
    piece = k => {
      const b = Math.max(0, line.indexOf(B.body)),
        a = k < b ? k - 1 : k;
      return a < 0
        ? [line[0], line[1]]
        : a >= line.length - 1
          ? [line.at(-2), line.at(-1)]
          : [line[a], line[a + 1]];
    },
    midAt = new Map(
      line.length > 1 ? line.map((j, k) => [j, (lineAt.get(piece(k)[0]) + lineAt.get(piece(k)[1])) / 2]) : [],
    ),
    long = line.length > 1 ? Math.abs(lineAt.get(line.at(-1)) - lineAt.get(line[0])) : size,
    waving = /^(slither|swim)$/.test(style) && (moves.length > 0 || tread > 0);
  // Die Welle setzt dort an, wo die Ruhehaltung schon eine hat
  const restWave = (() => {
    const P = line.map(i => [lineAt.get(i), B.off(J[i].rest)]),
      amp = (Math.max(...P.map(p => p[1])) - Math.min(...P.map(p => p[1]))) / 2;
    if (amp < 0.02 * long || line.length < 5) return null;
    let best = [Infinity];
    for (let w = 0.3; w <= 1.6; w += 0.05)
      for (let ph = 0; ph < 1; ph += 0.05) {
        const e = P.reduce(
          (a, [s, y]) => a + (y - amp * Math.sin(2 * Math.PI * ((s / long) * w + ph))) ** 2,
          0,
        );
        if (e < best[0]) best = [e, w, ph];
      }
    return { amp, waves: best[1], ph: best[2], err: Math.sqrt(best[0] / P.length) };
  })();
  const sl = {
    waves: clip.go?.waves ?? (style === 'slither' ? (restWave?.waves ?? 1.4) : 0.85),
    amp: clip.go?.amp ? Math.tan(clip.go.amp * D) : style === 'slither' ? 0.75 : 0.42,
    ph: restWave?.ph ?? 0,
  };
  // Winkel der Mittellinie an der Stelle s (m, + vorn) zur Zeit t
  const way = t => go[1](t) * 1,
    beat = hz(clip.go?.rate ?? (1.5 * NB.pace) / root),
    phase = [];
  if (waving) {
    let x = 0;
    times.forEach((t, i) => {
      // In der Schleife muss die Welle aufgehen
      if (tread) x = (Math.max(1, Math.round((tread * dur * sl.waves) / long)) * t) / dur;
      else if (i) x += (speed(t) * (times[i] - times[i - 1]) * sl.waves) / long;
      phase.push(style === 'slither' ? x : beat * t);
    });
  }
  const heading = (s, i) => {
    const t = times[i],
      on = amount(t);
    if (!on && !(style === 'swim')) return 0;
    const k = 2 * Math.PI * sl.waves,
      u = s / long;
    if (style === 'slither') {
      const x = k * u + 2 * Math.PI * (phase[i] + sl.ph),
        front = clamp((lineAt.get(line.at(-1)) - s) / (0.25 * long), 0.35, 1);
      return (on * front * Math.atan(sl.amp * Math.cos(x))) / D;
    }
    // Der Schwanz schlägt am weitesten, der Kopf fast nicht
    const back = clamp((lineAt.get(line.at(-1)) - s) / long, 0, 1);
    return (
      ((on *
        (0.12 + 0.88 * back ** 1.5) *
        Math.atan(1.3 * sl.amp * Math.sin(k * u + 2 * Math.PI * phase[i]))) /
        D) *
      (dur > 0 ? 1 : 0)
    );
  };

  // Ein Bild ohne Nachziehen
  const loads = B.legs.map(c => c);
  // Wie hoch der Bauch in Ruhe über dem Boden ist
  let room;
  const belly = () =>
    (room ??= (() => {
      const trunk = new Set([B.body, ...(B.chains.spine?.joints ?? [])]),
        ys = [...trunk].flatMap(j => J[j].skin.map(([m, i]) => B.meshes[m].pos[i][1]));
      return ys.length ? Math.max(0.02 * size, Math.min(...ys) - (B.floor ?? 0)) : B.tall;
    })());
  // Wie hoch die Unterseite des Rumpfs in einem Bild über dem Boden ist
  const bellyAt = f => {
    const H = bellyOf(B, laid);
    let y = Infinity;
    for (const o of H.L) for (const p of o.P) y = Math.min(y, f.p[o.j][1] + qrot(f.W[o.j], p)[1]);
    return y - (B.floor ?? 0) + H.deep;
  };
  // Wippen im Takt der Schritte. Folgen sie zu schnell aufeinander, trägt die Masse das nicht mit: Dann wippt er einmal je Doppelschritt
  const bobAt = t => {
    const m = belt ?? moves.find(q => q.P && t >= q.a - 1e-6 && t <= q.b + 1e-6);
    if (!m) return { k: 1, slow: 0 };
    m.bob ??= (() => {
      const many = new Set(loads.map(c => Math.round((((m.phase(c) % 1) + 1) % 1) * 12) % 12)).size,
        w = (2 * Math.PI * many) / m.P,
        A = 0.045 * B.tall * NB.bounce * (many > 2 ? 0.45 : 0.8),
        most = f => (0.4 * 9.8 * Math.max(0.6, NB.bounce)) / f ** 2,
        k = many > 2 ? clamp(most(w) / Math.max(1e-6, A), 0, 1) : 1;
      return { k, A2: many > 2 ? (1 - k) * Math.min(0.05 * B.tall * NB.bounce, most(w / many)) : 0 };
    })();
    return { k: m.bob.k, slow: -m.bob.A2 * Math.cos((2 * Math.PI * (t - (m.a ?? 0))) / m.P) };
  };
  // Der Takt der Schritte als weiche Welle um null: hoch, wo gerade ein Fuß schwingt. Ihm folgt, was lose am Körper hängt
  const beats = (() => {
    const soft = (L, sec) => {
        const r = Math.max(1, Math.round((2.5 * sec * N) / Math.max(1e-6, dur))),
          w = Array.from({ length: 2 * r + 1 }, (_, k) => Math.exp(-0.5 * (((k - r) * dur) / N / sec) ** 2)),
          all = w.reduce((a, b) => a + b, 0);
        return L.map((_, i) => w.reduce((sum, x, k) => sum + x * L[clamp(i + k - r, 0, N)], 0) / all);
      },
      raw = times.map(t => {
        let v = 0;
        for (const c of loads)
          for (const s of steps.get(c) ?? []) {
            const u = (t - s.a) / Math.max(1e-6, s.b - s.a);
            if (u > 0 && u < 1) v += Math.sin(Math.PI * u) ** 2;
          }
        return loads.length ? v : 0;
      }),
      now = soft(raw, 0.06),
      mean = soft(raw, 0.4);
    return now.map((v, i) => v - mean[i]);
  })();
  // Bei schnellen Schritten oder langen Gliedern wird das Wippen kleiner: Die Spitze soll schwingen, nicht flattern
  const sharp =
      (Math.max(1e-6, ...beats.slice(2).map((v, i) => Math.abs(v - 2 * beats[i + 1] + beats[i]))) /
        (dur / N)) *
      Math.min(1, N / dur / 60),
    calm = new Map(),
    gentle = (c, deg) => {
      if (!calm.has(c)) {
        const reach = len(sub(c.tip, J[c.joints[0]].rest));
        calm.set(c, (0.6 * Math.sqrt(B.size / 1.5)) / Math.max(1e-6, reach * sharp * (Math.PI / 180)));
      }
      return Math.min(1, calm.get(c) / Math.max(1e-6, Math.abs(deg)));
    };
  // Was der Gang dem Rumpf mitgibt: zur Seite auf die Beine, die stehen, und das Wippen. [seitlich, hoch] in m
  const gaitRaw = i => {
    const t = times[i],
      on = amount(t),
      feet = loads.map(c => ({ c, ...foot(c, t) }));
    let [dx, dy] = [0, 0];
    // Gehen: Der Körper verlagert sich auf die Beine, die stehen, und wippt
    if (feet.length && on > 0) {
      const { k: firm, slow } = bobAt(t),
        stand = feet.filter(f => f.on),
        mean = L =>
          mul(
            L.reduce((a, b) => add(a, b), [0, 0, 0]),
            1 / L.length,
          );
      if (stand.length && stand.length < feet.length) {
        const w = feet.map(f => 1 - 0.9 * f.air),
          sum = w.reduce((a, b) => a + b, 0),
          now = mul(
            feet.reduce((a, f, k) => add(a, mul(sub(f.c.foot, c0), w[k])), [0, 0, 0]),
            1 / sum,
          ),
          rest = mean(feet.map(f => sub(f.c.foot, c0)));
        dx +=
          on *
          0.35 *
          Math.min(1, 1.6 * firm) *
          NB.sway *
          dot(sub(now, rest), X) *
          (feet.length > 2 ? 0.6 : 0.45);
      }
      const air = feet.reduce((a, f) => a + f.air, 0) / feet.length;
      if (style === 'hop') {
        const m = moves.find(q => t >= q.a && t <= q.b && q.P),
          h = belt?.rise ?? m?.rise ?? 0;
        dy += on * (h * air - 0.1 * B.tall * NB.dip ** 0.5 * (1 - Math.min(1, 2 * air)));
      } else dy += on * (firm * 0.09 * B.tall * NB.bounce * (air - 0.25) + slow);
      // Wer geht, streckt die Beine nie ganz durch
      if (!moves.some(m => m.hop && t > m.a && t < m.b)) dy -= on * 0.045 * B.tall;
    }
    if (style !== 'hop' || on > 0) {
      // Beim Auftreten sackt ein schwerer Körper kurz ein
      for (const c of loads)
        for (const s of steps.get(c)) {
          const x = ((t - s.b) * (NB.freq * 2.2)) / root;
          if (x > 0 && x < 1)
            dy -=
              ((0.04 * B.tall * NB.dip * (NB.kind === 'mech' ? 0.4 : 1)) / Math.sqrt(loads.length / 2)) *
              Math.sin(Math.PI * x) ** 2 *
              Math.exp(-0.8 * x);
        }
    }
    return [dx, dy];
  };
  // Masse: Das Tempo ändert sich nur so schnell, wie cap es zulässt (Einheit je s²). Wo eine Bahn mehr verlangt, rundet sie sich,
  // der Rest bleibt, wie er ist. Zahlen oder Vektoren je Bild
  const eased = (S, cap) => {
    const vec = Array.isArray(S[0]),
      n = S.length,
      lim = cap * (dur / N) ** 2,
      at = (P, i) => P[loop ? ((i % N) + N) % N : clamp(i, 0, n - 1)];
    let P = S.map(v => (vec ? [...v] : [v]));
    for (let pass = 0; pass < 900; pass++) {
      const over = P.map((p, i) => {
        if (!loop && (i === 0 || i === n - 1)) return 0;
        const [a, b] = [at(P, i - 1), at(P, i + 1)];
        return (2 * Math.hypot(...p.map((x, k) => (a[k] + b[k]) / 2 - x))) / lim;
      });
      if (Math.max(...over) <= 1.03) break;
      P = P.map((p, i) => {
        if (!loop && (i === 0 || i === n - 1)) return p;
        const o = Math.max(over[i], 0.7 * (at(over, i - 1) ?? 0), 0.7 * (at(over, i + 1) ?? 0));
        if (o <= 1) return p;
        const [a, b] = [at(P, i - 1), at(P, i + 1)],
          k = 0.5 * Math.min(1, o - 0.9);
        return p.map((x, q) => x + k * ((a[q] + b[q]) / 2 - x));
      });
      if (loop) P[n - 1] = P[0];
    }
    return vec ? P : P.map(p => p[0]);
  };
  // Erdbeschleunigung für diesen Körper: Ein großer wirkt bei gleichen Zahlen träger, ein kleiner flinker
  const G1 = 9.8 * Math.sqrt(Math.max(B.hi[1] - B.lo[1], 0.6 * size)),
    quick = clamp(Math.sqrt(NB.freq / 1.9), 0.8, 1.25);
  let gaitAll;
  const gaitOff = i =>
    (gaitAll ??= (() => {
      const raw = times.map((_, k) => gaitRaw(k));
      if (NB.kind === 'mech' || !raw.some(v => v[0] || v[1])) return raw;
      // Kein Rumpf schwankt in jedem schnellen Schritt hin und her: zur Seite ein Drittel der Erdbeschleunigung, im Wippen die Hälfte
      const x = eased(
          raw.map(v => v[0]),
          0.3 * G1 * quick * Math.sqrt(clamp(NB.sway, 0.6, 1.6)),
        ),
        y =
          style === 'hop'
            ? raw.map(v => v[1])
            : eased(
                raw.map(v => v[1]),
                0.5 * G1 * quick * Math.sqrt(clamp(NB.bounce, 0.6, 1.8)),
              );
      return raw.map((_, k) => [x[k], y[k]]);
    })())[i];
  // Anfahren drückt nach hinten, Bremsen nach vorn: Grad nach vorn je Bild, weich wie alles, was der Gang dem Rumpf gibt
  let leanAll;
  const leanOff = i =>
    (leanAll ??= eased(
      times.map(t => {
        const h = 0.08,
          a = (go[1](Math.min(dur, t + h)) - 2 * go[1](t) + go[1](Math.max(0, t - h))) / h ** 2,
          // Ein langer flacher Körper darf dabei nicht mit dem Kopf in den Boden
          long = 0.5 * Math.abs(dot(sub(B.hi, B.lo), F)),
          most = B.lies ? Math.min(9, Math.atan((0.25 * B.tall) / long) / D) : 9;
        return clamp(a * 2.2 * (style === 'fly' || style === 'swim' ? 2 : 1), -most, most) * edge(t);
      }),
      // Im Hüpfen und Springen gehört das Nicken dazu, im Gehen bleibt es ruhig
      ((style === 'hop' || moves.some(m => m.hop) ? 1.2 : 0.5) * G1 * quick) / (0.35 * size) / D,
    ))[i];
  // Wie tief und wie hoch die Zeilen den Rumpf schicken
  const yEnds = [];
  const lowHigh = (k = 1) => {
      const y = (keyed.body ?? []).map(q => q.v?.[k] ?? 0);
      if (k === 1) y.push(...dashes.map(q => 100 * q.top));
      return (yEnds[k] ??= [Math.min(0, ...y), Math.max(0, ...y)]);
    },
    // Ein langer Körper auf vier Beinen senkt beim Ausholen im Nicken sonst die Hüfte bis in den Boden
    legsOut = Math.max(0, ...B.legs.map(c => Math.abs(dot(sub(c.foot, B.J[B.body].rest), F)))),
    nods = Math.atan((0.04 * B.tall) / Math.max(legsOut, 1e-6)) / D;
  let mass = null;
  const dot4 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const pose = (i, extra) => {
    const t = times[i],
      W = [],
      p = [],
      G = ground(t),
      v = bodyKeys(t),
      on = amount(t),
      feet = loads.map(c => ({ c, ...foot(c, t) }));
    let off = [(v[0] ?? 0) / 100, (v[1] ?? 0) / 100, (v[2] ?? 0) / 100],
      nod = v[4] ?? 0,
      rot = QI;
    // Holt er zum Sinken aus, hebt er nicht ab: Die Beine stehen in Ruhe fast gestreckt
    // Und wer tief sitzt, holt zum Aufstehen nicht noch tiefer aus
    if (B.legs.length && B.lies) {
      const [least, most] = lowHigh().map(y => y / 100),
        [back, front] = lowHigh(4);
      if (!most) nod = clamp(nod, back - nods, front + nods);
      if (!most) off[1] = Math.min(off[1], 0.01 * B.tall);
      if (!most && least < -0.1 * B.tall) off[1] = Math.max(off[1], least - 0.01 * B.tall);
    }
    rot = qmul(qmul(qaxis(Y, v[3] ?? 0), qaxis(X, nod)), qaxis(F, v[5] ?? 0));
    const y0 = off[1],
      walk = gaitOff(i);
    off[0] += walk[0];
    off[1] += walk[1];
    // Ein flacher Körper hat nach unten kaum Platz
    if (off[1] < y0) off[1] = y0 - 0.4 * belly() * Math.tanh((y0 - off[1]) / (0.4 * belly()));
    // Anfahren drückt nach hinten, Bremsen nach vorn
    if (moves.length && NB.kind !== 'mech' && style !== 'slither') rot = qmul(rot, qaxis(X, leanOff(i)));
    // Wer auf zwei Beinen rennt, legt sich nach vorn
    if (hurry && B.legs.length < 3) rot = qmul(rot, qaxis(X, 9 * runs(t)));
    if (style === 'fly' && waves.length) {
      const w = waves.find(q => q.type === 'flap');
      if (w) {
        const x = 2 * Math.PI * w.rate * t;
        off[1] +=
          -0.055 *
          w.c.len *
          Math.cos(x + 0.4) *
          fade(w, t) *
          (w.ends ? edge(t) : 1) *
          (NB.kind === 'mech' ? 0 : 1);
      }
    }
    if (style === 'roll' && moves.length)
      rot = qmul(qaxis(X, go[1](t) / Math.max(0.02, (B.hi[1] - B.lo[1]) / 2) / D), rot);
    // Atmen
    off[1] +=
      0.004 *
      B.tall *
      NB.idle *
      clip.life *
      edge(t) *
      Math.sin(2 * Math.PI * hz((0.28 * NB.pace) / root) * t);
    let Wb = qmul(G.q, rot),
      mid = add(
        G.put([pivot[0], pivot[1], pivot[2]]),
        qrot(G.q, add(add(mul(X, off[0]), mul(Y, off[1])), mul(F, off[2]))),
      );
    if (mass) [mid, Wb] = [mass.mid[i], mass.W[i]];
    const h0 = waving ? heading(midAt.get(B.body) ?? 0, i) : 0;
    p[B.body] = add(mid, qrot(Wb, sub(J[B.body].rest, pivot)));
    if (waving && style === 'slither') {
      // Seitlich dort, wo die Welle im Raum gerade ist
      const x = 2 * Math.PI * (phase[i] + sl.ph),
        a = (sl.amp * long) / (2 * Math.PI * sl.waves);
      p[B.body] = add(p[B.body], qrot(G.q, mul(X, on * a * (Math.sin(x) - Math.sin(2 * Math.PI * sl.ph)))));
    }
    const restYaw = new Map();
    if (waving && style === 'slither')
      // Unterwegs streckt sich die Ruhekrümmung, die Welle ersetzt sie
      line.forEach((j, k) => {
        const [o, q] = piece(k),
          d = sub(J[q].rest, J[o].rest);
        restYaw.set(j, (Math.atan2(dot(d, X), dot(d, F)) / D) * on);
      });
    W[B.body] = qmul(Wb, qaxis(Y, h0 - (restYaw.get(B.body) ?? 0)));
    let seen = h0 - (restYaw.get(B.body) ?? 0);
    const yaw = new Map([[B.body, seen]]);
    const L = extra ?? {};
    const local = new Map();
    for (const c of all) bends(c, t).forEach((q, k) => local.set(c.joints[k], q));
    // Beim Gehen schwingt der ganze Körper mit: Schultern gegen die Beine, Kopf ruhig nach vorn, Schwanz hinterher
    if (on > 0 && NB.kind !== 'mech' && feet.length && style !== 'hop') {
      const home = G.put(c0),
        z = s => {
          const L = feet.filter(f => f.c.side === s);
          return L.length
            ? L.reduce((a, f) => a + dot(qrot(qinv(G.q), sub(f.p, home)), F) - dot(sub(f.c.foot, c0), F), 0) /
                L.length
            : 0;
        },
        d = clamp((z('l') - z('r')) / (0.8 * B.tall), -1, 1) * on * NB.sway,
        up = (feet.reduce((a, f) => a + f.air, 0) / feet.length - 0.25) * on * NB.bounce;
      for (const [n, yaw, nod] of [
        ['spine', 5 * d, 0],
        ['head', -5 * d, 7 * up],
        ['tail', 11 * d, -5 * up],
      ]) {
        const c = B.chains[n];
        if (c && !c.ground)
          c.joints.forEach(j =>
            local.set(
              j,
              qmul(qmul(qaxis(Y, yaw / c.joints.length), qaxis(X, nod / c.joints.length)), local.get(j)),
            ),
          );
      }
    }
    // Was lose an der Seite hängt, wippt im Takt der Schritte mit: Flügel, Flossen, Arme. Was in der Mitte hängt, pendelt wie ein Schwanz.
    // Wie sehr, sagen `loose`, `playful` und die Art der Kette, nicht eine eigene Zeile
    if (on > 0 && NB.kind !== 'mech' && feet.length && style !== 'hop') {
      const loud = Math.min(1.8, Math.sqrt(NB.bounce)),
        beat = beats[i] * on * loud,
        home = G.put(c0),
        z = s => {
          const L = feet.filter(f => f.c.side === s);
          return L.length
            ? L.reduce((a, f) => a + dot(qrot(qinv(G.q), sub(f.p, home)), F) - dot(sub(f.c.foot, c0), F), 0) /
                L.length
            : 0;
        },
        d = clamp((z('l') - z('r')) / (0.8 * B.tall), -1, 1) * on * NB.sway;
      for (const c of all) {
        const nat = NC.get(c),
          A = dirs.get(c),
          P = share.get(c);
        if (c.ground || c.kind === 'prop' || c.kind === 'spine' || c.axis || !nat.drag || !A || !P) continue;
        if (['spine', 'head', 'tail'].includes(c.name)) continue;
        const k = Math.min(2.2, nat.drag),
          top = (c.mid ? 12 : 36) * k,
          [yaw, nod] = [c.mid ? 7 * d * k : 0, -top * beat * gentle(c, top * loud)];
        c.joints.forEach((j, i) =>
          local.set(j, qmul(qmul(qaxis(A.side, yaw * P[i]), qaxis(A.up, nod * P[i])), local.get(j))),
        );
      }
    }
    // Wer sich dreht, schaut zuerst hin und zieht den Schwanz nach
    if (NB.kind !== 'mech' && moves.some(m => m.turn > 5)) {
      const look = 0.28 * root,
        // Das erste Bild zeigt noch die Ruhe, sonst zuckte er beim Losdrehen
        since = loop ? 1 : smooth(clamp(t / (0.6 * look), 0, 1)),
        a = (turn(Math.min(dur, t + look)) - turn(t)) * since,
        b = turn(t) - turn(Math.max(0, t - look));
      for (const [n, x] of [
        ['head', clamp(a * 1.1, -50, 50)],
        ['spine', clamp(a * 0.4, -22, 22)],
        ['tail', clamp(b * 0.9, -55, 55)],
      ]) {
        const c = B.chains[n];
        if (c && (c.kind !== 'spine' || !Object.values(B.chains).every(k => k === c)))
          c.joints.forEach(j => local.set(j, qmul(qaxis(Y, x / c.joints.length), local.get(j))));
      }
    }
    const run = j => {
      const P = J[j].parent;
      if (P >= 0 && W[P]) {
        p[j] = add(p[P], qrot(W[P], sub(J[j].rest, J[P].rest)));
        let q = local.get(j) ?? QI;
        if (waving && lineAt.has(j)) {
          const h = heading(midAt.get(j), i) - (restYaw.get(j) ?? 0),
            from = yaw.get(P) ?? seen;
          yaw.set(j, h);
          q = qmul(qaxis(Y, h - from), q);
        }
        if (L[j]) q = qmul(L[j][i], q);
        W[j] = qmul(W[P], q);
      }
      for (const k of J[j].kids) run(k);
    };
    const above = [];
    for (let j = J[B.body].parent; j >= 0; j = J[j].parent) above.push(j);
    for (const j of above) {
      W[j] = QI;
      p[j] = J[j].rest;
    }
    run(B.body);
    J.forEach(j => {
      if (W[j.i]) return;
      // Lose Knochen neben dem Körper gehen mit ihm
      W[j.i] = j.parent >= 0 && W[j.parent] && !above.includes(j.parent) ? W[j.parent] : Wb;
      p[j.i] = add(mid, qrot(Wb, sub(j.rest, pivot)));
    });
    return { W, p, feet, G, off, mid, Wb, yRaw: y0 };
  };
  const again = (f, from) => {
    for (const k of J[from].kids) {
      const l = qmul(qinv(f.old[from]), f.old[k]);
      f.p[k] = add(f.p[from], qrot(f.W[from], sub(J[k].rest, J[from].rest)));
      f.W[k] = qmul(f.W[from], l);
      again(f, k);
    }
  };
  // Neue Drehungen für eine Kette, samt allem, was unterwegs an ihr hängt
  const bendAll = (f, c, W) => {
    f.old = [...f.W];
    c.joints.forEach((j, k) => {
      const P = J[j].parent;
      if (k) f.p[j] = add(f.p[P], qrot(f.W[P], sub(J[j].rest, J[P].rest)));
      f.W[j] = W[k];
    });
    c.joints.forEach((j, k) => {
      for (const q of J[j].kids) {
        if (q === c.joints[k + 1]) continue;
        f.p[q] = add(f.p[j], qrot(f.W[j], sub(J[q].rest, J[j].rest)));
        f.W[q] = qmul(f.W[j], qmul(qinv(f.old[j]), f.old[q]));
        again(f, q);
      }
    });
  };
  const tipOf = (f, c) => {
    const e = c.joints.at(-1);
    return add(f.p[e], qrot(f.W[e], sub(c.tip, J[e].rest)));
  };
  // Der Bogen geht im ganzen Clip zur selben Seite, sonst klappt er unterwegs um
  const bows = new Map(),
    sideOf = c => {
      if (!bows.has(c)) {
        const v = keyed[c.name + '.to']?.find(q => q.v)?.v;
        let s = c.side === 'r' ? -1 : 1;
        if (v && !c.side) {
          const d = sub(spot(v), J[c.joints[0]].rest),
            a = sub(c.tip, J[c.joints[0]].rest);
          s = a[2] * d[0] - a[0] * d[2] >= 0 ? 1 : -1;
        }
        bows.set(c, s);
      }
      return bows.get(c);
    };
  // Wie dick eine Kette an ihrer Spitze ist, halb. Wer nicht am Boden lebt, den hält er auch nicht auf
  const ends = new Map(),
    endOf = c => {
      if (!ends.has(c))
        ends.set(
          c,
          B.lies && !tread
            ? Math.max(0, Math.min(c.tip[1] - B.floor, across(B, c.joints.at(-1), c.tip)))
            : null,
        );
      return ends.get(c);
    };
  // Zwei Haltungen derselben Kette, Gelenk für Gelenk gemischt
  const between = (f, c, A, Z, w) => {
    const base = J[c.joints[0]].parent >= 0 ? f.W[J[c.joints[0]].parent] : QI,
      W = [];
    c.joints.forEach((_, k) => {
      const own = L => qmul(qinv(k ? L[k - 1] : base), L[k]);
      W[k] = qmul(k ? W[k - 1] : base, slerp(own(A), own(Z), w));
    });
    return W;
  };
  const rolls = new Map(),
    steeps = new Map();
  const reachFor = (f, i, c, want, w, skipTop = null) => {
    const r = endOf(c),
      e = c.joints.at(-1),
      W0 = [...f.W],
      p0 = [...f.p],
      solve = (goal, w) => {
        W0.forEach((q, k) => (f.W[k] = q));
        p0.forEach((q, k) => (f.p[k] = q));
        // Zu einem Ding führt der Weg von außen heran
        const via = overs.has(c) ? add(goal, mul(out, 0.6 * c.len * (1 - w))) : goal;
        const o = { side: sideOf(c), w, low: B.floor, over: overs.has(c) },
          bow = top < 1 ? reachTo(B, c, f, via, o) : null,
          plane = top > 0 ? reachTo(B, c, f, via, { ...o, top: true, hook: steeps.get(c)?.hook }) : null;
        bendAll(f, c, bow && plane ? between(f, c, bow, plane, top) : (bow ?? plane));
        // Steckte der Bogen in einem Ding, weicht er zur Seite aus, um die Linie zur Spitze
        const q = rolls.has(c) ? turned(f.p[c.joints[0]], tipOf(f, c), rolls.get(c)[i]) : null;
        if (q)
          bendAll(
            f,
            c,
            c.joints.map(j => qmul(q, f.W[j])),
          );
        return tipOf(f, c);
      },
      // Der Bogen von oben gilt am Ding ganz und läuft mit dem Abstand davon aus. Vorher galt er in einem Bild und im nächsten
      // nicht mehr, und die Kette klappte dort um
      top = tops.reduce(
        (a, g) => (g.c === c ? Math.max(a, 1 - smooth(clamp(dist(g.p, want) / (0.5 * c.len), 0, 1))) : a),
        steeps.get(c)?.on[i] ?? 0,
      ),
      grab = grabs.find(g => g.c === c && dist(g.p, want) < 2e-3),
      out = grab?.out ?? Y;
    let goal = want,
      low;
    // Unter den Boden greift niemand: Die Spitze geht so tief, wie ihre Haut es zulässt, und `check` sagt, was fehlt.
    // Zeigt sie auf den Boden, kommt sie bis an ihn heran, liegt sie, bleibt sie um ihre halbe Dicke darüber
    if (r !== null && want[1] - B.floor < r)
      for (let n = 0; n < 3; n++) {
        const end = solve(goal, 1),
          d = norm(sub(end, f.p[e]));
        low = B.floor + r * Math.sqrt(Math.max(0, 1 - d[1] ** 2));
        if (end[1] >= low - 1e-4) break;
        goal = [want[0], Math.max(goal[1], low), want[2]];
      }
    // Solve at full weight to measure the visible rim, even during approach.
    // Blend only the corrected target so changing speed cannot snap the wrist.
    const contact = tops
      .filter(g => g.c === c && g.thing !== skipTop && dist(g.p, want) < 0.25 * c.len)
      .sort((a, b) => dist(a.p, want) - dist(b.p, want))[0];
    if (contact && contact.thick && low === undefined) {
      const { thing, skin, thick, p } = contact;
      const blend = smooth(clamp(1 - dist(p, want) / (0.25 * c.len), 0, 1));
      let dy = 0;
      for (let n = 0; n < 3; n++) {
        const probe = add(p, mul(Y, dy));
        if (dist(solve(probe, 1), probe) > 0.005 * c.len) break;
        let gap = Infinity;
        for (const v of skin) gap = Math.min(gap, topGap(thing, skinned(B, f, v)));
        if (!Number.isFinite(gap) || Math.abs(gap - 0.001) < 0.00015) break;
        // thick ist ein Viertel der halben Dicke: Eine flach aufliegende Spitze braucht die ganze
        dy = clamp(dy + 0.001 - gap, -6 * thick, 6 * thick);
      }
      // Die Zeile trägt den Ort auf Millimeter gerundet, gemessen ist er genau
      const exact = sub(p, spot(B.coords(p).map(x => +(100 * x).toFixed(1))));
      goal = add(want, mul(add(exact, mul(Y, dy)), blend));
      want = goal;
    }
    // Von der Seite liegt sie mit der Haut an, nicht mit der geschätzten Dicke: Wer gerade darauf zeigt, bliebe sonst davor stehen
    else if (grab?.thing && low === undefined) {
      const q = nearest(grab.thing, grab.p),
        u = norm(sub(grab.p, q)),
        gap = () =>
          capOf(B, c).reduce((m, v) => {
            const x = skinned(B, f, v),
              d = dist(x, nearest(grab.thing, x));
            return Math.min(m, inside(grab.thing, x) ? -d : d);
          }, Infinity),
        most = 4 * dist(grab.p, q);
      let by = 0;
      for (let n = 0; n < 5; n++) {
        const probe = add(want, mul(u, by));
        if (dist(solve(probe, 1), probe) > 0.005 * c.len) {
          by = 0;
          break;
        }
        const d = gap();
        if (!Number.isFinite(d) || Math.abs(d - 0.001) < 0.0003) break;
        by = clamp(by + 0.001 - d, -most, most);
      }
      goal = add(want, mul(u, by));
      want = goal;
    }
    let end = solve(goal, w);
    // The blend can dip under the surface even if its endpoint is correct.
    // Probe the actual weighted pose during release as well as approach.
    if (contact?.thick && low === undefined && w > 0.1) {
      const gap = () =>
        contact.skin.reduce((d, v) => Math.min(d, topGap(contact.thing, skinned(B, f, v))), Infinity);
      let d = gap();
      for (let k = 0; k < 4 && d < 0.0005 && d > -6 * contact.thick; k++) {
        const next = add(goal, mul(Y, (0.001 - d) / w));
        const trial = solve(next, w),
          after = gap();
        if (after <= d || after > 0.004) {
          end = solve(goal, w);
          break;
        }
        goal = next;
        end = trial;
        d = after;
      }
    }
    (f.ends ??= []).push({ c, goal: want, w, miss: dist(end, want), low });
  };
  let frames = times.map((_, i) => pose(i));
  const short = [];
  // Der Rumpf hat Masse: Kein Schlag, kein Sprung und keine Zeile hält ihn in einem Bild an. Eine Maschine darf das
  if (NB.kind !== 'mech') {
    // Wer springt, stößt sich stärker ab, als die Schwere ihn hält, auch ein kleines Tier
    const leaps = B.legs.length && frames.some(f => f.yRaw > 0.22 * B.tall),
      cap = Math.max(1.6 * G1 * quick, leaps ? 16 : 0),
      raw = frames.map(f => f.Wb),
      turned = raw.map((q, i) => (i && dot4(q, raw[i - 1]) < 0 ? (raw[i] = q.map(v => -v)) : q)),
      mid = eased(
        frames.map(f => f.mid),
        cap,
      ),
      // Wer im Sprung herumwirbelt, zieht sich zusammen und dreht viel leichter an
      W = eased(turned, ((whirls.length ? 2.2 : 0.75) * cap) / (0.35 * size) / 2).map(q => {
        const l = Math.hypot(...q);
        return q.map(v => v / l);
      });
    if (frames.some((f, i) => dist(f.mid, mid[i]) > 1e-5 * size || Math.abs(dot4(f.Wb, W[i])) < 1 - 1e-9)) {
      // Wo er einer Zeile deshalb nicht folgen kann, sagt es `check`: wie weit er fehlt und wie viel Zeit ihm dafür fehlt
      const at = t => frames[Math.round((t / dur) * N)].mid;
      rows.forEach((r, k) => {
        const d = dist(at(r.t), mid[Math.round((r.t / dur) * N)]);
        // Bei einem Schlag gehört es dazu, dass der Rumpf später ankommt als das Glied
        if (!(r.t > 0 && r.t < dur && d > (r.hit ? 0.08 : 0.04) * size)) return;
        // Auf welcher Seite der Zeile die Zeit fehlt: dort, wo der Weg für seine Zeit am größten ist
        const need = (a, b) => dist(at(a.t), at(b.t)) / (b.t - a.t) ** 2,
          after = rows[k + 1] && need(r, rows[k + 1]) > 1.15 * need(rows[k - 1], r);
        short.push({ t: r.t, miss: d, more: Math.sqrt((2 * d) / cap), row: after ? rows[k + 1].t : r.t });
      });
      mass = { mid, W };
      frames = times.map((_, i) => pose(i));
    }
  }
  // Wo er einem Bein Platz macht
  if (give) {
    mass = {
      mid: frames.map((f, i) => add(f.mid, mul(Y, give.y * give.e[i]))),
      W: frames.map((f, i) => qmul(f.Wb, qaxis(X, give.pitch * give.e[i]))),
    };
    frames = times.map((_, i) => pose(i));
  }

  // Nachziehen: Was lose an der Figur hängt, folgt träge
  const extra = {};
  for (const c of all) {
    const n = NC.get(c);
    if (!n.drag || c.ground || c.kind === 'spine' || !clip.life) continue;
    const m = c.joints.length,
      pts = frames.map(f => [
        ...c.joints.map(j => f.p[j]),
        add(f.p[c.joints.at(-1)], qrot(f.W[c.joints.at(-1)], sub(c.tip, J[c.joints.at(-1)].rest))),
      ]);
    const X0 = pts.map(q => q.map(v => v));
    for (let k = 1; k <= m; k++) {
      const f = (2.6 * Math.sqrt(n.freq / 1.9)) / Math.sqrt(Math.max(0.12, c.len)) / (0.6 + 0.7 * (k / m)),
        w = 2 * Math.PI * f,
        z = clamp(n.damp + 0.15, 0.2, 1),
        dt = dur / N;
      let x = pts[0][k],
        vel = [0, 0, 0];
      // In einer Schleife läuft er sich ein, bis die Runde so endet, wie sie anfing. Ihr erstes Bild ist das letzte der Runde davor
      const rounds = loop ? 1 + Math.min(12, Math.ceil(5 / (z * w * dur))) : 1;
      for (let r = 0; r < rounds; r++)
        for (let i = r ? 1 : 0; i <= N; i++) {
          const g = pts[i][k],
            o = pts[Math.max(0, i - 1)][k],
            vg = mul(sub(g, o), i ? 1 / dt : 0);
          for (let q = 0; q < 4; q++) {
            const acc = add(mul(sub(g, x), w * w), mul(sub(mul(vg, 0.55), vel), 2 * z * w));
            vel = add(vel, mul(acc, dt / 4));
            x = add(x, mul(vel, dt / 4));
          }
          X0[i][k] = x;
        }
      if (loop) X0[0][k] = X0[N][k];
    }
    c.joints.forEach((j, k) => {
      const off = frames.map((_, i) => {
          const a = sub(pts[i][k + 1], pts[i][k]),
            b = sub(X0[i][k + 1], X0[i][k]);
          return len(a) < 1e-6 || len(b) < 1e-6 ? QI : qfromto(a, b);
        }),
        angs = off.map(q => (2 * Math.acos(clamp(Math.abs(q[3]), 0, 1))) / D),
        // Die Grenze gilt für den ganzen Ausschlag, nicht für jedes Bild: Sonst bliebe er an der Grenze stehen und klappte dann herum
        h = Math.max(1, Math.round((0.1 * N) / dur)),
        by = i => (loop ? ((i % N) + N) % N : clamp(i, 0, N)),
        peak = frames.map((_, i) => {
          let p = 0;
          for (let n = i - 2 * h; n <= i + 2 * h; n++) p = Math.max(p, angs[by(n)]);
          return p;
        }),
        wide = frames.map((_, i) => {
          let s = 0;
          for (let n = i - h; n <= i + h; n++) s += peak[by(n)];
          return s / (2 * h + 1);
        });
      extra[j] = frames.map((f, i) => {
        let q = off[i];
        const ang = angs[i],
          most = n.most / Math.sqrt(m),
          // Weich begrenzt
          to = wide[i] < 0.01 ? 0 : (ang * most * Math.tanh((n.drag * wide[i]) / most)) / wide[i],
          e = loop ? 1 : smooth(clamp((still - times[i]) / 0.35, 0, 1));
        if (ang < 0.01) return QI;
        q = slerp(QI, q[3] < 0 ? q.map(v => -v) : q, (to / ang) * e);
        const P = J[j].parent,
          R = P >= 0 ? f.W[P] : QI;
        return qmul(qmul(qinv(R), q), R);
      });
      // Jeder Knochen trägt nur bei, was sein Vorgänger nicht schon getan hat
      if (k) {
        const was = extra[c.joints[k - 1]].raw;
        extra[j].raw = extra[j];
        extra[j] = extra[j].map((q, i) => {
          const f = frames[i],
            P = J[j].parent,
            Q = J[P].parent,
            up = qmul(qmul(f.W[Q] ?? QI, was[i]), qinv(f.W[Q] ?? QI)),
            me = qmul(qmul(f.W[P], q), qinv(f.W[P]));
          return qmul(qmul(qinv(f.W[P]), qmul(qinv(up), me)), f.W[P]);
        });
        extra[j].raw = extra[j].raw ?? extra[j];
      } else extra[j].raw = extra[j];
    });
  }
  if (Object.keys(extra).length) {
    // raw hält die ungeteilten Drehungen, gerechnet wird mit den geteilten
    frames = times.map((_, i) => pose(i, extra));
  }

  // Beine: Fuß an seinem Platz, der Körper geht so weit hinunter, wie sie reichen
  // Die Bilder rundum. In einer Schleife geht es am Ende vorn weiter
  const around = (A, i, a, b) => {
    const L = [];
    for (let j = i - a; j <= i + b; j++)
      if (loop || (j >= 0 && j <= N)) L.push(A[loop ? ((j % N) + N) % N : j]);
    return L;
  };
  // Mittel über die Bilder rundum, zum Rand hin immer leichter: So ändert sich auch das Tempo weich
  const bell = (i, r, get, zero, plus, times1) => {
    let sum = zero,
      all = 0;
    for (let k = -r; k <= r; k++) {
      const j = i + k;
      if (!loop && (j < 0 || j > N)) continue;
      const w = Math.cos((Math.PI * k) / (2 * (r + 1))) ** 2;
      sum = plus(sum, times1(get(loop ? ((j % N) + N) % N : j), w));
      all += w;
    }
    return times1(sum, 1 / all);
  };
  const edge0 = t => (loop ? 1 : smooth(clamp(t / 0.15, 0, 1)) * smooth(clamp((dur - t) / 0.15, 0, 1)));
  const reach = new Map(B.legs.map(c => [c, legShape(B, c, F, X)]));
  // Der Rumpf geht nicht von selbst in den Boden: Neigt er sich, federt er im Gang oder landet er, hebt er sich so weit, dass seine
  // Unterseite aufliegt. Ein Kriecher drückte sonst bei jeder Neigung ein Ende hinein. Was die Zeilen mit ihrer eigenen Höhe
  // verlangen, bleibt, und `check` meldet es mit der Zahl, die es heilt
  if (laid && style !== 'fly' && style !== 'swim') {
    // So tief verlangen die Zeilen selbst den Rumpf: die Kurve, aber nicht tiefer als die Zeilen davor und danach. Was sie darüber
    // hinaus ausholt oder nachfedert, hat niemand verlangt
    const K = (keyed.body ?? []).map(q => ({ t: q.t, y: (q.v?.[1] ?? 0) / 100 })),
      asked = (t, y) => {
        const k = K.findIndex(q => q.t >= t),
          [a, b] = k < 0 ? [K.at(-1), K.at(-1)] : [K[Math.max(0, k - 1)], K[k]];
        return a ? clamp(y, Math.min(a.y, b.y), Math.max(a.y, b.y)) : 0;
      },
      { clear } = bellyOf(B, laid),
      up = frames.map((f, i) => Math.max(0, -bellyAt(f) - Math.max(0, -asked(times[i], f.yRaw) - clear)));
    if (up.some(v => v > 1e-5)) {
      const r = Math.round(0.1 * FPS),
        wide = up.map((_, i) => Math.max(...around(up, i, r, r)));
      frames.forEach((f, i) => {
        f.up = bell(
          i,
          r,
          j => wide[j],
          0,
          (a, b) => a + b,
          (a, w) => a * w,
        );
        if (f.up > 1e-5) f.p = f.p.map(q => add(q, [0, f.up, 0]));
      });
    }
  }
  // Kippt der Rumpf um, lösen sich die Füße, und die Beine gehen mit ihm. Er fällt, bis etwas an ihm auf dem Boden liegt.
  // Zur Seite kippt er früh. Nach vorn und hinten nur, wenn er dabei sinkt: Sonst verbeugt er sich oder bäumt sich auf
  const ramp = (v, a, b) => smooth(clamp((v - a) / (b - a), 0, 1)),
    falls = frames.map(f => {
      if (!B.legs.length || !laid) return { w: 0, g: 0 };
      const U = qrot(qinv(f.G.q), qrot(f.Wb, Y)),
        A = Math.acos(clamp(U[1], -1, 1)) / D,
        flat = Math.hypot(U[0], U[2]),
        side = flat > 1e-6 ? ramp(Math.abs(dot(U, X)) / flat, 0.4, 0.8) : 0,
        low = ramp(-f.yRaw / B.tall, 0.1, 0.35),
        on = 1 - ramp(f.yRaw / B.tall, 0, 0.1),
        // Nach hinten schießen die Füße vor, dafür brauchen sie mehr Zeit
        back = dot(U, F) < 0 ? 15 : 0,
        at = (a, b, c, d) =>
          on * Math.max(ramp(A, 95, 115), mix1(low * ramp(A, c - back, d - back), ramp(A, a, b), side));
      return { w: at(25, 55, 40, 70), g: at(50, 75, 60, 82) };
    }),
    topples = falls.some(x => x.w > 0);
  // Eine waagrechte Richtung, die nicht von den Füßen weg zeigt
  const toward = (v, way, l = len(v)) => {
    if (!way) return v;
    const a = dot(v, way);
    return add(v, mul(way, Math.max(Math.abs(a), 0.5 * l) - a));
  };
  if (topples) {
    const hull = hullOf(B),
      thick = new Map(B.legs.map(c => [c, across(B, c.joints.at(-1), c.tip)])),
      // Wie weit die Beine zur Seite ausladen, gemessen an ihrer Länge
      sprawl = Math.max(
        ...B.legs.map(c => {
          const v = sub(c.foot, J[c.joints[0]].rest);
          return len(v) * ramp(Math.abs(dot(v, X)) / (len(v) || 1), 0.3, 0.6);
        }),
      ),
      // Auf Hüfte und Schulter liegt er auch
      sides = all
        .filter(c => c.joints.length > 1 && /^(leg|arm|wing|tail)$/.test(c.kind))
        .map(c => [c.joints[0], 0.9 * across(B, c.joints[0], J[c.joints[1]].rest)]);
    const least = frames.map(() => -Infinity),
      sinks = frames.map((f, i) => {
        const { w, g } = falls[i];
        if (!w) return 0;
        f.tipped = w;
        f.lies = g;
        const down = qrot(f.Wb, [0, -1, 0]);
        f.feetward = Math.hypot(down[0], down[2]) > 1e-6 ? norm([down[0], 0, down[2]]) : null;
        const trunk = Math.min(...hull.map(([j, v]) => f.p[j][1] + qrot(f.W[j], v)[1]));
        let low = Math.min(...sides.map(([j, r]) => f.p[j][1] - r * g)),
          prop = Infinity;
        for (const x of f.feet) {
          const { c } = x,
            b = c.base >= 0 ? c.base : B.body,
            e = c.joints.at(-1),
            hip = f.p[c.joints[0]],
            // Locker, nicht durchgestreckt
            way = mul(sub(add(f.p[e], qrot(f.W[e], sub(c.foot, J[e].rest))), hip), 0.96),
            // Es legt sich dorthin, wo am Ende die Füße liegen
            flat = toward([way[0], 0, way[2]], f.feetward),
            // Liegt er schon fast, legt sich auch das Bein hin
            up = way[1] < 0 && len(flat) > 1e-6 ? slerp(QI, qfromto(way, flat), g) : QI,
            v = qrot(up, way),
            inv = qinv(f.W[b]),
            // Auf dem Bauch streckt sich der Fuß, statt mit den Zehen in den Boden zu zeigen
            toes = qaxis(qrot(f.Wb, X), 80 * g * clamp(-qrot(f.Wb, F)[1], 0, 1));
          x.limp = { v: qrot(inv, v), q: qmul(inv, qmul(qmul(up, toes), f.W[e])) };
          if (!reach.get(c).soft)
            prop = Math.min(
              prop,
              hip[1] + v[1] - (g * thick.get(c) * Math.hypot(v[0], v[2])) / (len(v) || 1),
            );
        }
        // Lockere Beine stemmen ihn nicht höher, als er steht. Über weit gespreizte rollt er hinweg
        low = Math.min(
          trunk,
          low,
          Math.max(prop, B.floor + f.p[B.body][1] - J[B.body].rest[1] - (1 - g) * sprawl),
        );
        least[i] = B.floor - trunk;
        return Math.max(least[i], (B.floor - low) * w);
      });
    // Er fällt weich in die neue Höhe, nicht von einem Bild zum nächsten
    const near = Math.round(0.05 * FPS);
    evened(widen(sinks, near, loop), near, loop).forEach((v, i) => {
      const f = frames[i],
        by = Math.max(least[i], mix1(sinks[i], v, falls[i].w));
      if (Math.abs(by) > 1e-6) f.p = f.p.map(q => add(q, [0, by, 0]));
    });
  }
  // Wer den Rumpf nur ein Stück hebt und oben hält, streckt sich und springt nicht: Für die Höhe wäre er längst wieder unten.
  // Die Füße bleiben dann stehen, und der Rumpf steigt so weit, wie die Beine reichen. Vorher schwebte er, und `check` meldete FLOATS
  if (B.legs.length && B.lies && style !== 'fly' && style !== 'swim') {
    const [lo, hi] = [0.02 * B.tall, 0.06 * B.tall];
    for (let a = 0; a <= N; a++) {
      if (frames[a].yRaw <= lo) continue;
      let b = a;
      while (b < N && frames[b + 1].yRaw > lo) b++;
      const run = frames.slice(a, b + 1),
        air = (run.filter(f => f.yRaw > hi).length * dur) / N,
        top = Math.max(...run.map(f => f.yRaw));
      // Kommt er dabei woanders hin oder gleich wieder herunter, ist es ein Sprung: Der geht so hoch, wie er für seine Dauer muss.
      // Sonst rutschten die Füße mit
      const goes = moves.some(
          m => m.hop && (m.way > 0.04 * size || m.turn > 20) && times[a] < m.b && times[b] > m.a,
        ),
        // Wer oben bleiben oder sich recken soll, springt nicht
        stays = rows.some(
          r => (r.hold || r.words?.some(w => w.w === 'rise')) && r.t > times[a] && r.t < times[b],
        ),
        peaks =
          top > 0.15 * B.tall &&
          !stays &&
          run.filter(f => f.yRaw > 0.85 * top).length < 0.55 * run.filter(f => f.yRaw > hi).length,
        high = k => {
          const long = (run.filter(f => k * f.yRaw > hi).length * dur) / N;
          return long < 0.2 || k * top >= (0.5 * 9.8 * long * long) / 8;
        };
      // Wer dabei woanders hin springt, hebt auf jeden Fall ab
      const most = goes ? 6 : 3;
      let k = goes || peaks ? 1 : most;
      while (k < most && !high(k)) k += 0.1;
      if (k > 1 && (k < most || goes))
        for (const f of run) {
          const more = (k - 1) * f.yRaw * smooth(clamp(f.yRaw / hi, 0, 1));
          f.yRaw += more;
          f.p = f.p.map(q => add(q, [0, more, 0]));
        }
      else if (
        k >= most &&
        air > 0.2 &&
        (top < (0.35 * 9.8 * air * air) / 8 || (stays && !goes && top < 0.22 * B.tall))
      )
        for (const f of run) [f.yRaw, f.tall] = [lo, true];
      a = b;
    }
  }
  // Kurz vor dem Abheben und kurz nach dem Aufsetzen ist der Fuß schon oder noch in der Luft. Zöge er den Rumpf dort herunter, bliebe von
  // einem kurzen Sprung nichts übrig
  const near = Math.round(0.05 * FPS);
  frames.forEach(
    (f, i) => (f.off = f.yRaw > 0 && around(frames, i, near, near).some(q => q.yRaw > 0.06 * B.tall)),
  );
  // Das untere Ende eines Beins, vom letzten Gelenk aus
  const rims = new Map(),
    rimOf = c => {
      if (!rims.has(c)) {
        const e = J[c.joints.at(-1)],
          all = e.skin.map(([m, n]) => B.meshes[m].pos[n]).filter(p => p[1] < B.floor + 0.1 * c.len),
          some = all.filter((_, n) => n % Math.ceil(all.length / 40) === 0);
        // Eine Kufe liegt der Länge nach auf und steht nie auf einem Rand
        rims.set(c, soleOf([c]) > 0.3 * c.len ? [] : some.map(p => sub(p, e.rest)));
      }
      return rims.get(c);
    };
  // Zwischen Stand und eigener Haltung hebt sich der Fuß zuerst und geht dann hinüber: Gemischte Winkel allein zogen ihn über den Boden
  const swingOver = (f, { c, goal, own, q, ...x }) => {
    const b = c.base >= 0 ? c.base : B.body,
      e = c.joints.at(-1);
    let P = b,
      at = f.p[b];
    for (const j of c.joints) {
      at = add(at, qrot(P === b ? f.W[b] : f.old[P], sub(J[j].rest, J[P].rest)));
      P = j;
    }
    const posed = add(at, qrot(f.old[e], sub(c.foot, J[e].rest))),
      u = clamp((own - 0.08) / 0.78, 0, 1),
      over = (u + smooth(u)) / 2,
      up =
        Math.max(0.06 * c.len, 0.8 * lift(c)) *
        smooth(clamp(own / 0.25, 0, 1)) *
        smooth(clamp((1 - own) / 0.5, 0, 1));
    return {
      ...x,
      c,
      q: slerp(q, f.old[e], over),
      goal: add(mix(goal, posed, over), mul(Y, up)),
      own: smooth(clamp((own - 0.75) / 0.25, 0, 1)),
    };
  };
  // Beim Umfallen dreht sich das Bein um seine Hüfte vom Standplatz zu seiner lockeren Haltung
  const letGo = (f, x) => {
    const { c, limp } = x,
      b = c.base >= 0 ? c.base : B.body,
      e = c.joints.at(-1),
      hip = add(f.p[b], qrot(f.W[b], sub(J[c.joints[0]].rest, J[b].rest))),
      from = sub(x.goal, hip),
      to = qrot(f.W[b], limp.v),
      way = qrot(slerp(QI, qfromto(from, to), f.tipped), from),
      goal = add(hip, mul(way, mix1(len(from), len(to), f.tipped) / (len(from) || 1))),
      q = slerp(x.q, qmul(f.W[b], limp.q), f.tipped),
      // Dreht sich der Fuß, hebt sich die Ferse so weit, dass die Zehen über dem Boden bleiben
      rim = reach.get(c).paw ? rimOf(c).map(v => sub(add(J[e].rest, v), c.foot)) : [],
      up = rim.length
        ? Math.max(
            0,
            (1 - f.tipped) * Math.min(...rim.map(v => v[1])) - Math.min(...rim.map(v => qrot(q, v)[1])),
          )
        : 0;
    goal[1] = Math.max(goal[1], mix1(c.foot[1], B.floor, f.tipped) + up);
    return { ...x, q, goal, air: (x.air || 0) * (1 - f.tipped) };
  };
  // Ein Bein mit dem Fuß an seinen Platz stellen
  const stand = (f, at) => {
    const x = f.tipped && at.limp ? letGo(f, at) : at,
      { c, goal, own } = x,
      R = reach.get(c);
    f.old = [...f.W];
    const over = own > 0 && own < 1 && B.lies ? swingOver(f, x) : null;
    if (over) R.solve(f, over.goal, over, over.own);
    else R.solve(f, goal, x, own);
    // Ein dickes Bein ohne Fußknochen steht schräg auf seinem Rand, nicht mit der Mitte: Sonst sänke der Rand in den Boden
    if (!R.paw && B.lies && own < 0.01) {
      const e = c.joints.at(-1),
        may = 0.7 * Math.min(0.01 * size, 0.03 * c.len);
      for (let n = 0, up = 0; n < 3; n++) {
        const low = rimOf(c).reduce((m, v) => Math.min(m, f.p[e][1] + qrot(f.W[e], v)[1]), Infinity),
          lack = (B.floor - may - low) * (1 - (f.tipped ?? 0));
        if (!(lack > 1e-4)) break;
        up += lack;
        R.solve(f, add(goal, mul(Y, up)), x, own);
      }
    }
    if (own > 0.01 && B.lies) {
      const e = c.joints.at(-1),
        now = add(f.p[e], qrot(f.W[e], sub(c.foot, J[e].rest)));
      const h = Math.max(0, now[1] - c.foot[1]),
        high = c.foot[1] + h + (x.brush > 1e-4 ? own * x.brush * Math.exp(-h / (2.5 * x.most)) : 0);
      if (now[1] < high - 1e-4) bendTo(J, { ...c, tip: c.foot }, f, [now[0], high, now[2]]);
      // Hinter dem Körper zeigen die Zehen nach unten: Das Bein zieht sie so weit an, dass sie nicht in den Boden stechen
      for (let n = 0; n < 2 && R.paw; n++) {
        const low = rimOf(c).reduce((m, v) => Math.min(m, f.p[e][1] + qrot(f.W[e], v)[1]), Infinity),
          at = add(f.p[e], qrot(f.W[e], sub(c.foot, J[e].rest)));
        if (low > B.floor - 1e-4) break;
        bendTo(J, { ...c, tip: c.foot }, f, [at[0], at[1] + B.floor - low, at[2]]);
      }
    }
    again(f, c.joints.at(-1));
  };
  if (B.legs.length) {
    // Steigt der Körper gleich über die Beine hinaus? Dann lösen sie sich schon vorher weich
    const near = Math.round(0.22 * FPS),
      soon = frames.map((_, i) =>
        Math.max(
          ...frames
            .slice(Math.max(0, i - (near >> 1)), i + near + 1)
            .map((f, k, L) => f.yRaw * (1 - 0.3 * Math.abs(k / L.length - 0.35))),
        ),
      );
    // Wie weit der Körper seinen Füßen je Bild schon ausweichen soll, ungeglättet, und wohin er ausgewichen ist
    const used = frames.map(() => 0),
      gone = frames.map(() => [0, 0, 0]);
    for (let round = 0; round < 3; round++) {
      const pull = frames.map((f, i) => {
        let [a, b] = [
          [0, 0],
          [0, 0],
        ];
        if (f.off) return [0, 0, 0];
        for (const { c, p, on } of f.feet) {
          const R = reach.get(c),
            own = Math.max(
              f.tipped ?? 0,
              ...['', '.tip', '.to'].map(k => chan[c.name + k]?.w(times[i]) ?? 0),
            );
          if (!on || own > 0.3 || R.soft) continue;
          const b0 = c.base >= 0 ? c.base : B.body,
            hip = add(f.p[b0], qrot(f.W[b0], sub(J[c.joints[0]].rest, J[b0].rest))),
            goal = R.goal(p, f.G.q),
            d = sub(goal, hip),
            side = Math.hypot(d[0], d[2]),
            // Ein gebeugtes Bein soll nicht ganz durchgestreckt stehen, ein starres steht immer so
            most = R.stiff
              ? 1.001 * Math.sqrt(Math.max(0, R.most ** 2 - Math.min(-d[1], R.most) ** 2))
              : Math.sqrt(Math.max(0.05, 0.94 - (Math.min(-d[1], 0.9 * R.most) / R.most) ** 2)) * R.most;
          if (side <= most) continue;
          // In jede Richtung zählt der Fuß, der am weitesten fehlt
          [0, 2].forEach((k, q) => {
            const v = (d[k] * (side - most)) / side;
            a[q] = Math.min(a[q], v);
            b[q] = Math.max(b[q], v);
          });
        }
        // Ziehen zwei Füße in verschiedene Richtungen, steht er in der Mitte. Ganz nachgegeben fehlte gleich darauf der andere weiter,
        // und der Rumpf schaukelte
        const [x, z] = [0, 1].map(q => (a[q] + b[q]) * (a[q] && b[q] ? 0.5 : 1));
        return [x, 0, z];
      });
      if (!pull.some(v => len(v) > 1e-3 * size)) break;
      {
        // Mehr als ein Stück weicht der Körper nicht aus. Das gilt schon vor dem Glätten und für das, was jedes Bild selbst verlangt,
        // nicht für den geglätteten Weg: Zogen erst die Füße der einen, gleich darauf die der anderen Seite weit über dieses Stück
        // hinaus, sprang der Rumpf sonst in einem Bild von einer Grenze zur anderen
        const r = Math.round(0.12 * FPS),
          most = 0.35 * B.tall,
          peak = [],
          near = pull.map((v, j) => {
            const l = len(v),
              go = Math.min(l, Math.max(0, most - used[j]));
            used[j] += go;
            return l > go ? mul(v, go / Math.max(l, 1e-9)) : v;
          }),
          big = j => around(near, j, r, r).reduce((a, v) => (len(v) > len(a) ? v : a), [0, 0, 0]),
          // Am Anfang und Ende steht er wie geschrieben. Braucht das Bein den Platz auch dort noch, bleibt er stehen, statt zurückzuzucken
          calls = [0, N].map(i => len(pull[i]) > 1e-3 * size),
          ends = i => (calls[+(i > N / 2)] ? 1 : edge0(times[i]));
        frames.forEach((f, i) => {
          // Erst auf den größten Wert der Umgebung, dann weich
          const v = mul(
            bell(i, r, j => (peak[j] ??= big(j)), [0, 0, 0], add, mul),
            ends(i),
          );
          if (len(v) < 1e-6) return;
          gone[i] = add(gone[i], v);
          f.moved = len(gone[i]);
          f.p = f.p.map(q => add(q, v));
        });
      }
    }
    // Auch dabei hat der Rumpf Masse
    if (gone.some(v => len(v) > 1e-6)) {
      const calm = eased(gone, 0.5 * 9.8 * Math.sqrt(Math.max(B.tall, 0.3)));
      frames.forEach((f, i) => {
        const v = sub(calm[i], gone[i]);
        if (len(v) < 1e-6) return;
        f.moved = len(calm[i]);
        f.p = f.p.map(q => add(q, v));
      });
    }
    // Dreht sich der Rumpf weiter, als die Füße reichen, und hilft auch Tiefergehen nicht, dreht er sich nur so weit, wie sie lassen
    {
      // Um die Mitte seiner Füße, dann hilft es vorn und hinten
      const mid = f =>
          mul(
            f.feet.reduce((a, x) => add(a, x.p), [0, 0, 0]),
            1 / Math.max(1, f.feet.length),
          ),
        lacks = (f, i, turn) => {
          const q = qaxis(Y, turn),
            o = mid(f);
          let most = 0;
          for (const { c, p, on } of f.feet) {
            const R = reach.get(c),
              own = Math.max(
                f.tipped ?? 0,
                ...['', '.tip', '.to'].map(k => chan[c.name + k]?.w(times[i]) ?? 0),
              );
            if (!on || own > 0.3 || R.soft || R.stiff) continue;
            const b = c.base >= 0 ? c.base : B.body,
              hip = add(f.p[b], qrot(f.W[b], sub(J[c.joints[0]].rest, J[b].rest))),
              d = sub(add(o, qrot(q, sub(hip, o))), R.goal(p, f.G.q)),
              low = Math.max(0, d[1] - 0.35 * B.tall);
            most = Math.max(most, Math.hypot(d[0], low, d[2]) - 0.97 * R.most);
          }
          return most;
        },
        turns = frames.map((f, i) => {
          if (f.off || f.yRaw > 0.1 * B.tall) return 0;
          let [best, at] = [lacks(f, i, 0), 0];
          if (best < 0.005 * size) return 0;
          for (let n = 1; n <= 20 && best > 0; n++)
            for (const a of [2 * n, -2 * n]) {
              const l = lacks(f, i, a);
              if (l < best - 1e-6) [best, at] = [l, a];
            }
          return at;
        });
      if (turns.some(Boolean)) {
        const r = Math.round(0.12 * FPS),
          peak = turns.map((_, i) =>
            around(turns, i, r, r).reduce((a, v) => (Math.abs(v) > Math.abs(a) ? v : a), 0),
          );
        frames.forEach((f, i) => {
          const a =
            bell(
              i,
              r,
              j => peak[j],
              0,
              (a, b) => a + b,
              (a, w) => a * w,
            ) * edge0(times[i]);
          if (Math.abs(a) < 0.01) return;
          const q = qaxis(Y, a),
            o = mid(f);
          f.p = f.p.map(p => add(o, qrot(q, sub(p, o))));
          f.W = f.W.map(w => qmul(q, w));
        });
      }
    }
    const need = frames.map((f, i) => {
      let y = 0;
      for (const { c, p, on } of f.feet) {
        const own = Math.max(f.tipped ?? 0, chan[c.name]?.w(times[i]) ?? 0);
        // Auch wer schwingt, zählt: Er setzt gleich auf
        if ((!on && style === 'hop') || own > 0.3 || reach.get(c).soft) continue;
        const R = reach.get(c),
          b = c.base >= 0 ? c.base : B.body,
          hip = add(f.p[b], qrot(f.W[b], sub(J[c.joints[0]].rest, J[b].rest))),
          goal = R.goal(p, f.G.q),
          d = sub(hip, goal),
          most = (R.stiff ? 1.001 : 0.985) * R.most,
          side = Math.hypot(d[0], d[2]);
        if (f.off) continue;
        const h = Math.sqrt(Math.max(0, most ** 2 - side ** 2));
        y = Math.max(y, Math.min(d[1] - h, 0.35 * B.tall));
      }
      return y;
    });
    // Wer sich streckt, bis die Beine gerade sind, kommt weich dort an
    const r = Math.round((frames.some(f => f.tall) ? 0.2 : 0.1) * FPS),
      top = need.map((_, i) => Math.max(...around(need, i, r, r))),
      soft = top.map(
        (_, i) =>
          // Im Flug hält ihn kein Bein mehr
          (1 - smooth(clamp(frames[i].yRaw / (0.25 * B.tall), 0, 1))) *
          bell(
            i,
            r,
            j => top[j],
            0,
            (a, b) => a + b,
            (a, w) => a * w,
          ),
      );
    // Den Beinen zuliebe geht der Rumpf nicht in den Boden: Liegt der Bauch auf, bleibt er liegen, und das Bein greift zu kurz.
    // Ein Kriecher mit langen Schritten drückte sonst sein Ende hinein. Zurückgenommen wird weich, über die Bilder rundum
    const cut = soft.map((v, i) => (v > 1e-5 ? Math.max(0, v - Math.max(0, bellyAt(frames[i]))) : 0));
    if (cut.some(v => v > 1e-5)) {
      const wide = cut.map((_, i) => Math.max(...around(cut, i, r, r)));
      soft.forEach((v, i) => {
        const back = bell(
          i,
          r,
          j => wide[j],
          0,
          (a, b) => a + b,
          (a, w) => a * w,
        );
        frames[i].kept = Math.min(v, back);
        soft[i] = v - frames[i].kept;
      });
    }
    // Auf einen Kasten steigt ein Fuß erst hoch und dann hinüber, und auf demselben Weg zurück. Die gerade Linie ginge durch die Kante.
    // Genommen wird der flachste Bogen, der frei ist. Ist schon die Linie frei, bleibt sie
    const arcs = new Map(),
      rise = (p, q, w, [k, h]) => {
        const g = mix(p, q, k ? w ** (1 + k) : w);
        g[1] = p[1] + (q[1] - p[1]) * (k ? 1 - (1 - w) ** (1 + k) : w) + h * hump(w);
        return g;
      },
      over = (c, to, p, q, w) => {
        if (w <= 0 || w >= 1) return mix(p, q, w);
        if (!arcs.has(c)) {
          const sole = J[c.joints.at(-1)].skin.map(([m, n]) => sub(B.meshes[m].pos[n], c.foot)),
            some = sole.filter((_, n) => n % Math.ceil(sole.length / 60) === 0),
            stands = Object.values(B.things).filter(it => it.hi[1] > B.floor + 0.012 * size),
            way = frames.flatMap((f, i) => {
              const w = to.w(times[i]),
                x = f.feet.find(x => x.c === c);
              return x && w > 0 && w < 1 ? [[x.p, spot(to.v(times[i])), w]] : [];
            }),
            free = arc =>
              way.every(([p, q, w]) => {
                const g = rise(p, q, w, arc);
                return some.every(v => stands.every(it => !stuck(it, add(g, v), 0.003 * size)));
              });
          const tries = [
            [0, 0],
            [0, 0.03],
            [0.5, 0.03],
            [1, 0.03],
            [1, 0.06],
            [2, 0.06],
            [3, 0.06],
            [3, 0.1],
          ];
          arcs.set(c, tries.map(([k, h]) => [k, h * size]).find(free) ?? [0, 0]);
        }
        return rise(p, q, w, arcs.get(c));
      };
    // Schwingt ein Bein in seiner eigenen Haltung schnell am Boden vorbei, etwa beim Tritt, zieht es den Fuß an, statt zu schleifen
    const brush = new Map();
    for (const c of B.legs) {
      if (!chan[c.name] || !B.lies) continue;
      const e = c.joints.at(-1),
        at = frames.map(f => add(f.p[e], qrot(f.W[e], sub(c.foot, J[e].rest)))),
        fast = at.map((p, i) => {
          const [a, b] = [at[Math.max(0, i - 1)], at[Math.min(N, i + 1)]];
          return smooth(
            clamp((Math.hypot(b[0] - a[0], b[2] - a[2]) * N) / dur / 2 / (1.2 * Math.sqrt(c.len)), 0, 1),
          );
        }),
        half = Math.round(0.06 * FPS);
      const most = Math.max(0.06 * c.len, 0.016 * size);
      brush.set(c, { most, L: evened(widen(fast, half, loop), half, loop).map(v => v * most) });
    }
    frames.forEach((f, i) => {
      if (soft[i] > 1e-5) f.p = f.p.map(q => sub(q, [0, soft[i], 0]));
      f.low = soft[i];
      for (const x of f.feet) {
        const { c } = x,
          R = reach.get(c),
          tip = chan[c.name + '.tip'],
          own = chan[c.name]?.w(times[i]) ?? 0;
        let goal = x.p;
        if (tip) {
          const v = tip.v(times[i]);
          goal = add(
            goal,
            qrot(
              f.G.q,
              add(add(mul(X, (v[0] ?? 0) / 100), mul(Y, (v[1] ?? 0) / 100)), mul(F, (v[2] ?? 0) / 100)),
            ),
          );
          x.free = tip.w(times[i]);
          // Auf dem Weg dorthin schleift er nicht über den Boden
          const far = Math.hypot(v[0] ?? 0, v[2] ?? 0) / 100;
          goal[1] += Math.min(0.7 * lift(c), far) * hump(x.free);
        }
        const to = chan[c.name + '.to'];
        if (to && !R.soft) {
          goal = over(c, to, goal, spot(to.v(times[i])), to.w(times[i]));
          x.free = Math.max(x.free ?? 0, to.w(times[i]));
        }
        // Zwischen Stand und eigener Haltung hebt er sich, statt zu schleifen
        if (R.soft) goal = add(goal, mul(Y, 0.8 * lift(c) * hump(own)));
        // Ausholen und Nachschwingen drücken keinen Fuß in den Boden
        if (goal[1] < c.foot[1]) goal = [goal[0], c.foot[1], goal[2]];
        // Ist der Rumpf tief, hebt sich der Fuß im Schritt nur so weit, wie sich das Bein falten kann
        if (!x.on && !tip && !to && R.least && !f.off) {
          const b = c.base >= 0 ? c.base : B.body,
            hip = add(f.p[b], qrot(f.W[b], sub(J[c.joints[0]].rest, J[b].rest))),
            at = R.goal(goal, x.q),
            flat = Math.hypot(at[0] - hip[0], at[2] - hip[2]);
          if (R.least > flat) {
            const over = at[1] - (hip[1] - Math.sqrt(R.least ** 2 - flat ** 2));
            if (over > 0)
              goal = [goal[0], Math.max(Math.min(goal[1], c.foot[1] + 0.1 * c.len), goal[1] - over), goal[2]];
          }
        }
        x.goal = goal;
        if (R.soft) {
          // Nie ganz ausgestreckt, sonst schnappt er
          goal = mix(goal, [f.p[c.joints[0]][0], goal[1], f.p[c.joints[0]][2]], 0.1 * amount(times[i]));
          // Ein Fangarm am Boden behält seine Haltung, nur die Spitze bleibt, wo sie liegt
          f.old = [...f.W];
          x.miss = bendTo(J, c, f, mix(goal, tipOf(f, c), Math.max(own, f.tipped ?? 0)), B.floor + R.thick);
          x.on &&= false;
          again(f, c.joints.at(-1));
          const w = to?.w(times[i]) ?? 0;
          if (w > 1e-4) reachFor(f, i, c, spot(to.v(times[i])), w);
          continue;
        }
        x.own = own;
        [x.brush, x.most] = [brush.get(c)?.L[i] ?? 0, brush.get(c)?.most];
        x.soft = smooth(clamp((soon[i] - 0.02 * B.tall) / (0.1 * B.tall), 0, 1));
        stand(f, x);
      }
    });
    // Weiter als ein Bein sich falten kann, und tiefer als sein Knie Platz hat, sinkt der Rumpf nicht. Bei mehreren Beinpaaren hebt
    // er sich nur an dem Ende, dem der Platz fehlt
    const along = c => dot(sub(J[c.joints[0]].rest, J[B.body].rest), F),
      ends = [Math.min(...B.legs.map(along)), Math.max(...B.legs.map(along))],
      far = ends[1] - ends[0] > 0.25 * size;
    if (B.lies)
      for (let round = 0; round < 3; round++) {
        const raise = [0, 1].map(front =>
          frames.map(f => {
            let up = 0;
            for (const x of f.feet) {
              const { c, goal, on, own } = x,
                R = reach.get(c);
              if (!goal || own > 0.01 || x.free || R.soft || R.stiff || f.tipped || f.off) continue;
              if (far && +(along(c) > (ends[0] + ends[1]) / 2) !== front) continue;
              const hip = f.p[c.joints[0]],
                to = R.goal(goal, x.q),
                flat = Math.hypot(to[0] - hip[0], to[2] - hip[2]);
              if (R.least > flat) up = Math.max(up, to[1] + Math.sqrt(R.least ** 2 - flat ** 2) - hip[1]);
              if (on) R.knees.forEach(([j, r]) => (up = Math.max(up, 1.3 * (B.floor + r - f.p[j][1]))));
            }
            return up;
          }),
        );
        if (Math.max(...raise.flat()) < 0.002 * B.tall) break;
        const half = Math.round(0.1 * FPS),
          [back, front] = raise.map(L => evened(widen(L, half, loop), half, loop));
        frames.forEach((f, i) => {
          if (Math.max(back[i], front[i]) < 1e-5) return;
          f.held = (f.held ?? 0) + Math.max(back[i], front[i]);
          const slope = far ? (back[i] - front[i]) / (ends[1] - ends[0]) : 0,
            q = qaxis(qrot(f.G.q, X), Math.atan(slope) / D),
            at = f.p[B.body],
            to = add(at, [0, back[i] + slope * ends[0], 0]);
          f.p = f.p.map(p => add(to, qrot(q, sub(p, at))));
          f.W = f.W.map(w => qmul(q, w));
          for (const x of f.feet) if (x.goal && !reach.get(x.c).soft) stand(f, x);
        });
      }
  }
  // Spitze einer anderen Kette an einen Punkt
  function spot(v) {
    return B.point(v.map(q => q / 100));
  }
  const reachAll = () => all.forEach(reachOut);
  const reachOut = c => {
    if (c.ground) return;
    const tip = chan[c.name + '.tip'],
      to = chan[c.name + '.to'],
      bump = (f, i) => {
        const v = tip.v(times[i]),
          by = add(add(mul(X, (v[0] ?? 0) / 100), mul(Y, (v[1] ?? 0) / 100)), mul(F, (v[2] ?? 0) / 100));
        if (len(by) > 1e-6) reachFor(f, i, c, add(tipOf(f, c), qrot(f.G.q, by)), 1);
      };
    if (!tip && !to) return;
    // Hängen Beine an der Kette, die greift, bleiben ihre Füße trotzdem stehen
    const carried = new Set(B.legs.filter(l => c.joints.includes(l.base) && !reach.get(l).soft)),
      keep = () => {
        if (carried.size)
          for (const f of frames) for (const x of f.feet ?? []) if (carried.has(x.c) && x.goal) stand(f, x);
      };
    const go = () => {
        if (tip) frames.forEach(bump);
        if (to) lead(c, to);
        keep();
      },
      start = carried.size ? snapshot() : null;
    go();
    if (!start) return;
    // Hebt der Weg dorthin die Schultern höher, als die Beine reichen, geht der Körper so weit hinunter, statt die Füße abzuheben
    const lack = frames.map(f =>
      Math.max(0, ...(f.feet ?? []).filter(x => x.on && !x.own && carried.has(x.c)).map(x => x.miss ?? 0)),
    );
    if (Math.max(...lack) < 0.003 * size) return;
    const half = Math.round(0.12 * FPS),
      sag = evened(widen(lack, half, loop), half, loop).map(v => Math.min(1.1 * v, 0.2 * B.tall));
    start();
    rolls.delete(c);
    steeps.delete(c);
    frames.forEach((f, i) => {
      if (sag[i] < 1e-5) return;
      f.p = f.p.map(q => sub(q, [0, sag[i], 0]));
      f.low = (f.low ?? 0) + sag[i];
      for (const x of f.feet ?? []) if (x.goal && !reach.get(x.c).soft) stand(f, x);
    });
    go();
  };
  // Reicht eine Hand oder ein Maul nicht bis ans Ziel, geht der Körper mit, und alle greifen noch einmal
  const pulls =
      B.legs.length && B.lies && !/^(fly|swim)$/.test(style)
        ? all.filter(c => !c.ground && chan[c.name + '.to'] && /^(arm|head|tentacle|wing)$/.test(c.kind))
        : [],
    plain = pulls.length ? snapshot() : null,
    lows = frames.map(f => f.low);
  reachAll();
  const brought = plain ? goAlong() : null;
  function goAlong() {
    const ends = frames.map(f => (f.ends ?? []).filter(x => pulls.includes(x.c))),
      most = c => Math.max(0, ...ends.flat().map(x => (x.c === c && x.w > 0.9 ? x.miss : 0))),
      hull = hullOf(B);
    let use = pulls.filter(c => ends.flat().some(x => x.c === c));
    if (!use.some(c => most(c) > 0.012 * size)) return null;
    const aims = ends.map(L => L.map(x => ({ ...x })));
    plain();
    // Auf zwei Beinen beugt sich auch der Rücken: Die Gelenke zwischen Becken und Schulter teilen sich die halbe Neigung
    const way = j => {
        const L = [];
        for (; j >= 0 && j !== B.body; j = J[j].parent) L.unshift(j);
        return L;
      },
      bends =
        B.legs.length === 2 && B.legs.every(c => !way(J[c.joints[0]].parent).length)
          ? use.map(c => way(J[c.joints[0]].parent)).reduce((a, L) => (L.length > a.length ? L : a), [])
          : [],
      part = [0, ...bends].map((_, k) => (bends.length ? 0.5 + (0.5 * k) / bends.length : 1)),
      behind = j => way(j).filter(k => bends.includes(k)),
      // Die Stücke vom Becken bis zu einem Punkt, der an Gelenk j hängt
      pieces = (f, j, p) => {
        const P = [f.p[B.body], ...behind(j).map(k => f.p[k]), p];
        return P.slice(1).map((q, k) => sub(q, P[k]));
      };
    const long = c =>
        c.joints.reduce(
          (a, j, k) => a + dist(J[j].rest, k + 1 < c.joints.length ? J[c.joints[k + 1]].rest : c.tip),
          0,
        ),
      solveAt = i => {
        const f = frames[i],
          L = aims[i].filter(x => use.includes(x.c) && x.w > 0.02);
        if (!L.length || f.off || f.tipped) return null;
        const feet = (f.feet ?? [])
            .filter(x => x.goal && !(x.own > 0.3) && !reach.get(x.c).soft)
            .map(x => {
              const R = reach.get(x.c);
              return {
                hip: pieces(f, J[x.c.joints[0]].parent, f.p[x.c.joints[0]]),
                goal: R.goal(x.goal, x.q),
                most: (R.stiff ? 1 : 0.975) * R.most,
                least: R.stiff ? R.most : Math.max(R.least, 0.3 * R.most, higher.get(x.c)?.[i] ?? 0),
              };
            }),
          goals = feet.map(x => x.goal),
          mid = goals.length ? mul(goals.reduce(add, [0, 0, 0]), 1 / goals.length) : f.p[B.body],
          wide = Math.max(0, ...goals.map(p => Math.hypot(p[0] - mid[0], p[2] - mid[2])));
        return {
          L,
          ...bring(
            f.p[B.body],
            L.map(x => ({
              from: pieces(f, J[x.c.joints[0]].parent, f.p[x.c.joints[0]]),
              goal: [x.goal[0], Math.max(x.goal[1], x.low ?? -Infinity), x.goal[2]],
              long: 0.96 * long(x.c),
            })),
            feet,
            hull.map(([j, v]) => pieces(f, j, add(f.p[j], qrot(f.W[j], v)))),
            {
              floor: B.floor,
              room: B.legs.length > 2 ? 0.5 * wide : 0.05 * size,
              size,
              part,
              most: bends.length ? 95 : 72,
            },
          ),
        };
      };
    const higher = new Map(),
      angle = (f, j) => {
        const q = qmul(qinv(f.W[J[j].parent]), f.W[j]);
        return (2 * Math.acos(clamp(Math.abs(q[3]), 0, 1))) / D;
      },
      loose = all
        .filter(
          c =>
            !c.ground &&
            !c.sub &&
            /^(arm|head|tail|wing|tentacle)$/.test(c.kind) &&
            !['', '.to', '.tip'].some(k => chan[c.name + k]) &&
            J[c.joints[0]].parent >= 0,
        )
        .map(c => [
          c.joints[0],
          -{ arm: 0.75, tentacle: 0.75, tail: 0.5, head: 0.35, wing: 0.2 }[c.kind] *
            part[behind(J[c.joints[0]].parent).length],
        ]);
    let S = frames.map((_, i) => solveAt(i));
    // Was auch so nicht zu erreichen ist, dafür verbiegt er sich nicht: Dann sagt `check`, wohin er gehen soll
    const lost = new Set(
      S.flatMap(s => (s ? s.L.filter((x, k) => x.w > 0.9 && s.left[k] > 0.02 * size).map(x => x.c) : [])),
    );
    if (lost.size) {
      use = use.filter(c => !lost.has(c));
      S = use.some(
        c => Math.max(0, ...aims.flat().map(x => (x.c === c && x.w > 0.9 ? x.miss : 0))) > 0.012 * size,
      )
        ? frames.map((_, i) => solveAt(i))
        : [];
    }
    let peak = null;
    for (let round = 0; round < 5 && S.some(Boolean); round++) {
      peak = null;
      const half = Math.round(0.07 * FPS),
        turnOf = q => {
          const s = q[3] < 0 ? -1 : 1,
            l = Math.hypot(q[0], q[1], q[2]);
          return l < 1e-9
            ? [0, 0, 0]
            : mul([q[0], q[1], q[2]], (s * 2 * Math.atan2(l, Math.abs(q[3]))) / l / D);
        },
        rows6 = S.map(s => {
          if (!s) return [0, 0, 0, 0, 0, 0];
          const w = Math.max(...s.L.map(x => x.w));
          return [...s.t, ...turnOf(s.q)].map(v => v * w);
        }),
        calm = [0, 1, 2, 3, 4, 5].map(k =>
          evened(
            rows6.map(r => r[k]),
            half,
            loop,
          ),
        );
      frames.forEach((f, i) => {
        const t = calm.slice(0, 3).map(L => L[i]),
          v = calm.slice(3).map(L => L[i]),
          a = len(v);
        if (len(t) < 1e-6 && a < 1e-3) return;
        const axis = mul(v, 1 / (a || 1)),
          q = qaxis(axis, part[0] * a),
          o = f.p[B.body];
        f.p = f.p.map(p => add(add(o, t), qrot(q, sub(p, o))));
        f.W = f.W.map(w => qmul(q, w));
        // Arme, Schwanz und Kopf ohne eigene Zeile hängen dabei weiter, statt starr mitzukippen
        for (const [j, much] of [...bends.map(j => [j, 0.5 / bends.length]), ...loose]) {
          f.old = [...f.W];
          f.W[j] = qmul(qaxis(axis, much * a), f.W[j]);
          again(f, j);
        }
        for (const x of f.feet ?? [])
          if (x.goal && !reach.get(x.c).soft) {
            // Greift eine Hand außen am Fuß vorbei, bleibt das Knie auf dieser Seite innen
            if (bends.length) {
              const out = mul(qrot(f.G.q, X), x.c.side === 'l' ? 1 : -1),
                past = S[i]?.L.some(
                  w =>
                    w.w > 0.02 && dot(sub(w.goal, x.goal), out) > -0.6 * Math.abs(dot(sub(x.c.foot, c0), X)),
                );
              x.splay =
                (x.c.side === 'l' ? -1 : 1) * (past ? -12 : 30) * smooth(clamp(-t[1] / (0.4 * B.tall), 0, 1));
            }
            stand(f, x);
          }
        const big = len(t) + 0.005 * a * size;
        if (!(peak?.big >= big))
          peak = { big, t: times[i], down: -t[1], go: Math.hypot(t[0], t[2]), lean: a };
      });
      // Ein Knie, das dabei in den Boden käme, hält die Hüfte oben
      let deep = 0;
      frames.forEach((f, i) => {
        for (const x of f.feet ?? []) {
          const R = reach.get(x.c);
          if (!x.goal || x.own > 0.3 || R.soft || R.stiff) continue;
          // Und weiter als eine Hüfte sich beugen lässt, geht er auch nicht hinunter
          const fold = Math.max(...x.c.joints.slice(0, 2).map(j => angle(f, j))) - 118,
            by = Math.max(0, ...R.knees.map(([j, r]) => B.floor + r - f.p[j][1]), 0.3 * fold * D * R.most);
          if (by < 0.002 * size) continue;
          deep = Math.max(deep, by);
          if (!higher.has(x.c))
            higher.set(
              x.c,
              frames.map(() => 0),
            );
          higher.get(x.c)[i] = dist(f.p[x.c.joints[0]], R.goal(x.goal, x.q)) + 1.3 * by;
        }
      });
      if (deep < 0.004 * size || round === 4) break;
      plain();
      S = frames.map((_, i) => solveAt(i));
    }
    frames.forEach((f, i) => (f.low = lows[i]));
    rolls.clear();
    steeps.clear();
    reachAll();
    return peak && { ...peak, who: use.map(c => c.name) };
  }
  // Alle Bilder, wie sie jetzt sind. Der Aufruf stellt sie wieder her
  function snapshot() {
    const kept = frames.map(f => ({ W: [...f.W], p: [...f.p], ends: f.ends && [...f.ends], old: f.old }));
    return () =>
      frames.forEach((f, i) => {
        const k = kept[i];
        [f.W, f.p, f.ends, f.old] = [[...k.W], [...k.p], k.ends && [...k.ends], k.old];
      });
  }
  // Die Spitze an ihren Ort, und der Arm dahinter um die Dinge herum
  function lead(c, to) {
    const back = snapshot(),
      near =
        c.joints.length > 2 && !B.rigid
          ? Object.values(B.things).filter(it => it.hi[1] > B.floor + 0.012 * size)
          : [];
    const bad = led => buried(B, c, near, frames, tipOf) + (led ?? []).reduce((n, s) => n + s.gave, 0),
      first = play(c, to);
    if (!near.length) return;
    const was = bad(first);
    if (was < 1e-3) return;
    // Erst der Arm, der nirgends nachgibt, zeigt, wo er ausweichen muss
    const deepOf = () => {
        back();
        play(c, to, true);
        return deep(B, c, near, frames, tipOf);
      },
      tryOut = () => {
        back();
        return bad(play(c, to));
      },
      plain = deepOf(),
      way = rollPath(B, c, near, { frames, times, tipOf, weight: i => to.w(times[i]), loop });
    let now = was;
    // Nur was wirklich hilft, bleibt
    if (way) {
      rolls.set(c, way);
      now = tryOut();
      if (now > 0.5 * was) rolls.delete(c);
    }
    // Hinter einer Kante hilft kein Schwenk, dort kommt das letzte Glied steil von oben
    if (now > 0.5 * was) {
      const half = Math.round(0.12 / (times[1] - times[0])),
        best = [1, 2, 3]
          .map(hook => {
            steeps.set(c, { hook, on: frames.map(() => 1) });
            const steep = deepOf();
            return { hook, steep, sum: steep.reduce((a, d, i) => a + Math.min(d, plain[i]), 0) };
          })
          .reduce((a, b) => (b.sum < 0.9 * a.sum ? b : a)),
        need = plain.map((d, i) => (d > best.steep[i] + 1e-5 ? 1 : 0)),
        on = evened(widen(need, half, loop), half, loop);
      steeps.set(c, { hook: best.hook, on });
      now = tryOut();
      if (now > 0.5 * was) {
        steeps.delete(c);
        tryOut();
      }
    }
  }
  function play(c, to, stiff) {
    const led = sweep(B, clip, c, keyed[c.name + '.to'], to, {
      frames,
      times,
      spot,
      tipOf,
      over: overs.has(c),
      stiff,
      thick: Math.max(across(B, c.joints.at(-1), c.tip), 2 * thickAt(B, c)),
      chains: n => (n === 'figure' ? [c] : (pick(B, n, () => []) ?? [])),
      // Solves one frame and hands back the way to undo it
      solve: (f, i, goal, w, thing) => {
        const W = [...f.W],
          p = [...f.p];
        reachFor(f, i, c, goal, w, thing);
        return () => {
          W.forEach((q, k) => (f.W[k] = q));
          p.forEach((q, k) => (f.p[k] = q));
          f.ends.pop();
        };
      },
    });
    for (const s of led ?? []) touches.set(c, (touches.get(c) ?? new Set()).add(s.thing));
    if (!led)
      frames.forEach((f, i) => {
        const w = to.w(times[i]);
        if (w > 1e-4) reachFor(f, i, c, spot(to.v(times[i])), w);
      });
    return led;
  }
  // Was auf den Boden trifft, legt sich darauf, statt darin zu verschwinden
  if (laid) {
    const lay = () => {
      const hit = new Set();
      for (const c of all) {
        const stands = c.ground && c.kind === 'leg';
        if ((stands && !topples) || c.sub) continue;
        const pts = [...c.joints.slice(1).map(j => J[j].rest), c.tip],
          thick = pts.map((p, k) => Math.max(0, Math.min(p[1] - B.floor, across(B, c.joints[k], p)))),
          full = stands ? pts.map((p, k) => across(B, c.joints[k], p)) : thick;
        for (const f of frames) {
          if (stands && !f.tipped) continue;
          // Fällt er auf den Schwanz, biegt der sich schon ab der Wurzel nach vorn und knickt nicht erst am Boden
          if (c.kind === 'tail' && f.tipped) {
            const d = norm(qrot(f.W[c.joints[0]], sub(pts[0], J[c.joints[0]].rest)));
            if (d[1] < 0) {
              f.old = [...f.W];
              f.W[c.joints[0]] = qmul(
                slerp(QI, qfromto(d, toward([d[0], 0, d[2]], f.feetward, 1)), 0.5 * f.tipped),
                f.W[c.joints[0]],
              );
              again(f, c.joints[0]);
              hit.add(c);
            }
          }
          c.joints.forEach((j, k) => {
            const o = f.p[j],
              v = sub(pts[k], J[j].rest),
              to = add(o, qrot(f.W[j], v)),
              l = len(v),
              r = stands ? mix1(thick[k], full[k], f.tipped) : thick[k],
              a = o[1] - B.floor,
              dy = l < 1e-6 ? 0 : (to[1] - o[1]) / l;
            // Ein Glied, das liegt, bleibt um seine halbe Dicke über dem Boden. Eines, das auf ihn zeigt, kommt mit dem Ende bis an ihn heran
            if (l < 1e-6 || to[1] - B.floor >= r * Math.sqrt(Math.max(0, 1 - dy * dy)) - 1e-5) return;
            const h = clamp(
                (-a * l + r * Math.sqrt(Math.max(0, l * l + r * r - a * a))) / (l * l + r * r),
                -1,
                1,
              ),
              side0 = [to[0] - o[0], 0, to[2] - o[2]],
              // Wer umgefallen ist, streckt den Kopf von den Füßen weg, den Schwanz zu ihnen hin
              flat =
                !f.tipped || !f.feetward || !/^(head|tail)$/.test(c.kind)
                  ? side0
                  : toward(side0, mul(f.feetward, c.kind === 'tail' ? 1 : -1), l),
              side = len(flat) > 1e-6 ? norm(flat) : F,
              go = add(mul(side, l * Math.sqrt(1 - h * h)), [0, l * h, 0]);
            f.old = [...f.W];
            f.W[j] = qmul(qfromto(sub(to, o), go), f.W[j]);
            again(f, j);
            hit.add(c);
          });
        }
      }
      return hit;
    };
    const before = frames.map(f => [...f.W]),
      was = frames.map(f => [...f.p]),
      hit = lay(),
      own = (W, j) => qmul(qinv(W[J[j].parent]), W[j]);
    // Sobald ein Glied den Boden berührt oder verlässt, klappte es in einem Bild um. Die Korrektur kommt und geht jetzt über die
    // Nachbarbilder, danach hebt ein zweiter Durchgang heraus, was dadurch wieder im Boden steckt
    for (const c of hit) {
      if (c.joints.some(j => J[j].parent < 0)) continue;
      const half = Math.max(1, Math.round((0.035 * N) / dur)),
        // In einer Schleife sind die Nachbarn des ersten Bildes die letzten
        by = i => (loop ? ((i % N) + N) % N : clamp(i, 0, N)),
        turn = c.joints.map(j => {
          const raw = frames.map((f, i) => qmul(own(f.W, j), qinv(own(before[i], j)))),
            size = raw.map(q => Math.abs(q[3])),
            // Erst gilt in jedem Bild die größte Korrektur aus seiner Nähe, dann wird gemittelt: So bleibt nach dem Glätten keiner im Boden
            wide = raw.map((_, i) => {
              let at = by(i);
              for (let k = i - 2 * half; k <= i + 2 * half; k++) if (size[by(k)] < size[at]) at = by(k);
              return raw[at];
            });
          let L = wide;
          for (let round = 0; round < 2; round++)
            L = L.map((q, i) => {
              const v = [0, 0, 0, 0];
              for (let k = i - half; k <= i + half; k++) {
                const x = L[by(k)],
                  sign = x[0] * q[0] + x[1] * q[1] + x[2] * q[2] + x[3] * q[3] < 0 ? -1 : 1;
                for (let n = 0; n < 4; n++) v[n] += sign * x[n];
              }
              return qnorm(v);
            });
          return L;
        });
      frames.forEach((f, i) => {
        c.joints.forEach((j, k) => {
          const P = J[j].parent;
          f.old = [...f.W];
          if (k) f.p[j] = add(f.p[P], qrot(f.W[P], sub(J[j].rest, J[P].rest)));
          f.W[j] = qmul(f.W[P], qmul(turn[k][i], own(before[i], j)));
          again(f, j);
        });
      });
    }
    if (hit.size) lay();
    // Hat sich dabei die Hüfte eines Beins bewegt, greift es noch einmal nach seinem Fuß. Es hinge sonst so gebeugt in der Luft, wie es
    // für den Rumpf im Boden gestanden hatte
    if (hit.size)
      frames.forEach((f, i) => {
        for (const x of f.feet ?? []) {
          const { c } = x,
            R = reach.get(c),
            b = c.base >= 0 ? c.base : B.body;
          if (!x.goal || R.soft || (x.own ?? 0) > 0.01) continue;
          if (dist(f.p[b], was[i][b]) < 1e-7 && Math.abs(dot4(f.W[b], before[i][b])) > 1 - 1e-12) continue;
          const kept = c.joints.map(j => f.W[j]);
          f.old = [...f.W];
          const to = f.tipped && x.limp ? letGo(f, x) : x;
          R.solve(f, to.goal, to, 0);
          // Reicht es auch gestreckt bei weitem nicht hinunter, bleibt es, wie es war, statt steif auf seinen Fuß zu zeigen
          const w = (1 - smooth(clamp(to.miss / (0.3 * R.most), 0, 1))) * (1 - (f.tipped ?? 0)),
            W = c.joints.map((j, k) => (w < 1 ? slerp(kept[k], f.W[j], w) : f.W[j]));
          c.joints.forEach((j, k) => (f.W[j] = kept[k]));
          bendAll(f, c, W);
        }
      });
  }
  const detours = planDetours ? avoid(B, frames, times, rows, all, bendAll, overs, touches, loop) : [];
  // Was nur am Ergebnis gemessen wird, erst wenn feststeht, wie viel Platz der Körper macht
  const finish = () => {
    const cleared = yields ? keepClear(B, clip, frames, times, bendAll, pick, loop) : [];
    // Der Boden hat manche Kette noch verschoben: Was ihr zum Ziel fehlt, misst `check` am fertigen Bild
    for (const f of frames) {
      const seen = new Set();
      for (const x of [...(f.ends ?? [])].reverse()) {
        if (!seen.has(x.c)) x.miss = dist(tipOf(f, x.c), x.goal);
        seen.add(x.c);
      }
    }
    for (const f of frames) {
      f.W = f.W.map(qnorm);
      delete f.old;
    }
    return {
      name: clip.name,
      detours,
      gave: give,
      cleared,
      touches,
      clip,
      dur,
      times,
      frames,
      loop,
      move: tread,
      closed: rows.at(-1).closes ? dur : 0,
      flaps: waves.filter(w => w.type === 'flap' && w.amp >= 12).map(w => [w.a, w.b]),
      style,
      moves,
      steps,
      rows,
      late: short,
      // Wo er sich strecken sollte und die Beine nicht weiter reichen: wann, und wie viel fehlt
      brought,
      held: frames.reduce(
        (a, f, i) => (f.tall && (f.low ?? 0) > (a?.by ?? 0.02 * size) ? { t: times[i], by: f.low } : a),
        null,
      ),
      ground,
      natures: { body: NB, chains: NC },
    };
  };
  return { frames, times, loop, walking: !!(tread || moves.length), finish };
}
// Die Hülle des Rumpfs als wenige Punkte je Knochen, in jede Richtung der äußerste
function hullOf(B) {
  return (B.hull ??= (() => {
    // Ein Hinterleib wie bei einer Spinne trägt mit, ein dünner Schwanz nicht
    const tail = c =>
        across(B, c.joints[0], c.joints.length > 1 ? B.J[c.joints[1]].rest : c.tip) >
        0.15 * (B.hi[1] - B.lo[1]),
      stop = new Set(
        Object.values(B.chains)
          .filter(c => !(c.kind === 'spine' || c.kind === 'head' || (c.kind === 'tail' && tail(c))))
          .flatMap(c => c.joints),
      ),
      dirs = [-1, 0, 1]
        .flatMap(x => [-1, 0, 1].flatMap(y => [-1, 0, 1].map(z => [x, y, z])))
        .filter(d => len(d) > 0),
      out = [],
      walk = i => {
        const P = B.J[i].skin.map(([m, n]) => sub(B.meshes[m].pos[n], B.J[i].rest));
        if (P.length)
          for (const v of new Set(dirs.map(d => P.reduce((a, q) => (dot(q, d) > dot(a, d) ? q : a)))))
            out.push([i, v]);
        for (const k of B.J[i].kids) if (!stop.has(k)) walk(k);
      };
    walk(B.body);
    return out;
  })());
}
// Wie dick die Haut am sichtbaren Ende einer Kette ist, ein Viertel: So weit bleibt die Spitze von dem weg, wonach sie greift.
// Sie kommt von dort, wo ihr letztes Glied steht, also fast gerade: Nah dran sieht man eine Berührung, mit Abstand nicht
function thickAt(B, c) {
  const j = B.J[c.joints.at(-1)],
    d = norm(sub(c.tip, j.rest)),
    P = j.skin.map(([m, i]) => sub(B.meshes[m].pos[i], c.tip)),
    end = P.filter(p => dot(p, d) > -0.12 * dist(c.tip, j.rest));
  return 0.25 * end.reduce((a, p) => Math.max(a, len(sub(p, mul(d, dot(p, d))))), 0);
}
// Die Unterseite des Rumpfs als wenige Punkte je Knochen: nach unten und schräg nach unten der jeweils äußerste. Rumpf ist der
// Rumpfknochen und was starr an ihm hängt, also ohne Kette dazwischen. Ein Knochen, der an einer Kette hängt, geht mit ihr, und wer am
// Boden steht oder liegt, dessen Ketten legen sich später selbst auf ihn, auch die Wirbelsäule.
// clear: so hoch liegt sie in Ruhe über dem Boden. deep: so tief steckt sie in Ruhe schon darin, das zählt nie als Fehler
function bellyOf(B, laid) {
  return ((B.belly ??= [])[+laid] ??= (() => {
    const stop = new Set(
        Object.values(B.chains)
          .filter(c => c.kind !== 'spine' || laid)
          .flatMap(c => c.joints),
      ),
      own = [],
      walk = i => {
        own.push(i);
        for (const k of B.J[i].kids) if (!stop.has(k)) walk(k);
      },
      dirs = [[0, -1, 0]];
    walk(B.body);
    for (const t of [0.35, 0.8, 1.25])
      for (let k = 0; k < 8; k++)
        dirs.push([
          Math.sin(t) * Math.cos((k * Math.PI) / 4),
          -Math.cos(t),
          Math.sin(t) * Math.sin((k * Math.PI) / 4),
        ]);
    const L = own
        .map(i => B.J[i])
        .filter(j => j.skin.length)
        .map(j => {
          const P = j.skin.map(([m, i]) => B.meshes[m].pos[i]),
            far = new Set(dirs.map(d => P.reduce((b, p, i) => (dot(p, d) > dot(P[b], d) ? i : b), 0)));
          return {
            j: j.i,
            P: [...far].map(i => sub(P[i], j.rest)),
            y: P.reduce((y, p) => Math.min(y, p[1]), Infinity),
          };
        }),
      low = Math.min(...L.map(o => o.y)) - (B.floor ?? 0);
    return { L, deep: Math.max(0, -low), clear: Math.max(0, low) };
  })());
}

// Wie dick ein Glied an seinem Ende ist, halb: quer zum Knochen gemessen, nicht nach seiner Höhe in der Ruhe.
// Ein schräg stehender Schwanz galt sonst als doppelt so dick und blieb über dem Boden hängen
function across(B, j, end) {
  const o = B.J[j].rest,
    v = sub(end, o),
    l = len(v);
  if (l < 1e-6) return 0;
  const d = mul(v, 1 / l),
    S = B.J[j].skin.map(([m, i]) => sub(B.meshes[m].pos[i], o)),
    E = S.filter(p => dot(p, d) > 0.5 * l),
    P = E.length > 2 ? E : S,
    wide = a => {
      let lo = Infinity,
        hi = -Infinity;
      for (const p of P) {
        const x = dot(p, a);
        lo = Math.min(lo, x);
        hi = Math.max(hi, x);
      }
      return P.length ? (hi - lo) / 2 : 0;
    },
    up = sub(Y, mul(d, d[1]));
  if (len(up) > 0.3) return wide(norm(up));
  const a = norm(cross(d, [0, 0, 1]));
  return Math.min(wide(a), wide(cross(d, a)));
}
const mix1 = (a, b, u) => a + (b - a) * u;
// Auf dem Weg von 0 nach 1 hebt sich ein Ende und kommt wieder herunter, früh am höchsten. An beiden Enden beginnt und endet es ohne
// Sprung und ohne Knick: Eine Schwelle davor ließ das Ende in einem Bild um ein Fünftel der Höhe springen
const hump = w => (w > 0 && w < 1 ? Math.sin(Math.PI * w ** (2 / 3)) : 0);
const add3 = (a, b) => [0, 1, 2].map(i => (a?.[i] ?? 0) + (b[i] ?? 0));

// Kette zu einem Punkt ziehen, ausgehend von der jetzigen Haltung (FABRIK). Gibt zurück, was fehlt
function bendTo(J, c, f, goal, low = -Infinity) {
  const e = c.joints.at(-1),
    P = [...c.joints.map(j => f.p[j]), add(f.p[e], qrot(f.W[e], sub(c.tip, J[e].rest)))],
    was = P.map(v => v),
    L = P.slice(1).map((v, k) => dist(v, P[k])),
    o = P[0];
  let loose = null,
    firm = 1;
  const down = Q => {
    // Die Längen von der Wurzel aus wieder herstellen
    Q[0] = o;
    for (let k = 1; k < Q.length; k++) {
      if (Q[k][1] < low) Q[k] = [Q[k][0], low, Q[k][2]];
      Q[k] = add(Q[k - 1], mul(norm(sub(Q[k], Q[k - 1])), L[k - 1]));
    }
    return Q;
  };
  if (P.length > 4) {
    // Ein langer Arm verteilt den Weg auf alle Knochen. Was er zu lang ist, wird eine Schlangenlinie
    const go = sub(goal, was.at(-1)),
      all = L.reduce((a, b) => a + b, 0);
    let sum = 0;
    const s = L.reduce((a, l) => [...a, (sum += l) / all], [0]),
      // Der Bogen geht zur Seite: Nach oben würde ein durchhängender Arm erst kürzer
      line = sub(goal, o),
      flat = [line[2], 0, -line[0]],
      side = len(flat) > 0.1 * all ? norm(flat) : [1, 0, 0],
      put = h =>
        was.map((p, k) =>
          add(
            add(p, mul(go, s[k] ** 1.3)),
            mul(side, h * Math.sin(Math.PI * s[k]) * (L.length < 9 ? 1 : 2 * Math.cos(Math.PI * s[k]))),
          ),
        ),
      size = Q => Q.slice(1).reduce((a, v, k) => a + dist(v, Q[k]), 0);
    let [lo, hi] = [0, 0.6 * all];
    if (size(put(0)) < all)
      for (let r = 0; r < 18; r++) {
        const h = (lo + hi) / 2;
        if (size(put(h)) < all) lo = h;
        else hi = h;
      }
    // Kurz vor ganz gestreckt wächst der Bogen schlagartig. Dort bleibt er flach, und die Spitze liegt ein wenig daneben
    firm = lo / (lo + 0.1 * all);
    loose = down(put(lo * firm));
    put(lo).forEach((p, k) => (P[k] = p));
  }
  for (let r = 0; r < 24; r++) {
    P[P.length - 1] = goal;
    for (let k = P.length - 2; k >= 0; k--) P[k] = add(P[k + 1], mul(norm(sub(P[k], P[k + 1])), L[k]));
    down(P);
    if (dist(P.at(-1), goal) < 1e-4) break;
  }
  if (loose) down(P.map((p, k) => mix(loose[k], p, firm))).forEach((p, k) => (P[k] = p));
  c.joints.forEach((j, k) => {
    f.p[j] = P[k];
    f.W[j] = qmul(qfromto(sub(was[k + 1], was[k]), sub(P[k + 1], P[k])), f.W[j]);
  });
  return dist(P.at(-1), goal);
}

// Ein Bein mit beliebig vielen Knochen: Es beugt sich so, wie es in der Ruhehaltung schon gebeugt ist
function legShape(B, c, F, X) {
  if (c.kind === 'tentacle') return { soft: true, thick: Math.max(0, c.tip[1] - B.floor) };
  const { J } = B,
    n = c.joints.length,
    // Das Fußgelenk: meist das letzte. Hat der Fuß eigene Zehenknochen, ist es das erste der Gelenke, die dicht über dem Boden liegen
    ankle = (() => {
      const low = k => J[c.joints[k]].rest[1] - B.floor,
        lies = k => {
          const a = J[c.joints[k]].rest;
          return Math.hypot(c.foot[0] - a[0], c.foot[2] - a[2]) > low(k);
        };
      let k = n - 1;
      while (k > 2 && low(k - 1) < 0.16 * low(0) && lies(k - 1)) k--;
      return k;
    })(),
    last = J[c.joints[ankle]].rest,
    // Hat es einen kurzen Fuß am Ende, bleibt der flach. Sonst reicht der letzte Knochen bis zum Boden
    // Auch ohne Knie, wenn der letzte Knochen lang am Boden liegt
    paw =
      (n >= 3 ||
        (n === 2 && Math.hypot(c.foot[0] - last[0], c.foot[2] - last[2]) > 2 * (last[1] - B.floor))) &&
      last[1] - B.floor < 0.32 * c.len &&
      dist(last, c.foot) < 0.4 * c.len,
    P = paw ? c.joints.slice(0, ankle + 1).map(j => J[j].rest) : [...c.joints.map(j => J[j].rest), c.foot],
    m = P.length - 1,
    bone = P.slice(1).map((v, k) => sub(v, P[k])),
    L = bone.map(len),
    chord = norm(sub(P[m], P[0])),
    out = mul(X, c.side === 'r' ? -1 : 1),
    away = c.ring !== undefined ? norm(sub([c.tip[0], 0, c.tip[2]], [P[0][0], 0, P[0][2]])) : out,
    flat = Math.hypot(chord[0], chord[2]),
    // Das Knie geht nach vorn, bei seitlich abstehenden Beinen nach oben
    pole = norm(add(mul(F, Math.max(0, 1 - 1.6 * flat)), mul([0, 1, 0], flat))),
    side = norm(cross(pole, chord)),
    ang = [],
    axis = [];
  for (let k = 1; k < m; k++) {
    const [a, b] = [norm(bone[k - 1]), norm(bone[k])],
      x = cross(a, b),
      w = Math.atan2(len(x), dot(a, b)) / D;
    axis.push(
      w > 6
        ? norm(x)
        : k > 1 && axis.length
          ? axis.at(-1)
          : len(side) > 0.1
            ? side
            : norm(cross(chord, away)),
    );
    ang.push(w > 6 ? w : 0);
  }
  // Wie weit der Fuß über sein Gelenk hinausragt
  const toe = Math.max(
    dist(last, c.foot),
    ...c.joints
      .slice(paw ? ankle : -1)
      .flatMap(j => J[j].skin)
      .map(([m, i]) => {
        const p = B.meshes[m].pos[i];
        return Math.hypot(p[0] - last[0], p[2] - last[2]);
      }),
  );
  const shape = th => {
      const R = [QI];
      let p = P[0];
      const at = [p];
      for (let k = 0; k < m; k++) {
        if (k) {
          const w = clamp(ang[k - 1] + th * Math.max(ang[k - 1], 14), 0, 155);
          R.push(qmul(R[k - 1], qaxis(axis[k - 1], w - ang[k - 1])));
        }
        p = add(p, qrot(R[k], bone[k]));
        at.push(p);
      }
      return { R, end: p, d: dist(p, P[0]) };
    },
    most = shape(-1).d,
    // Ein Bein aus einem einzigen Knochen kann sich nicht verkürzen: Steht der Fuß näher, als es lang ist, zeigte es durch den Boden.
    // Es setzt ihn auf seiner Höhe so weit hinaus, wie es reicht, und rutscht dabei lieber ein Stück. Das gilt auch in der Luft und
    // über der Hüfte, sonst spränge der Fuß, wenn er im Schritt an ihr vorbei steigt
    stiff = (f, b, inv, to, t) => {
      if (m > 1 || len(t) >= most) return t;
      const hip = add(f.p[b], qrot(f.W[b], sub(P[0], J[b].rest))),
        drop = hip[1] - to[1];
      if (Math.abs(drop) >= most) return t;
      // Die Richtung: zum Fuß hin, mit Zug dorthin, wohin das Bein in Ruhe zeigt. Steht die Hüfte fast über dem Fuß, drehte sich das
      // Bein sonst im Kreis um sie. Der Zug wächst mit dem, was zu nah ist: Reicht das Bein gerade, zieht nichts, und der Fuß springt
      // nicht, wenn die Regel beginnt oder endet
      const ring = Math.sqrt(most * most - drop * drop),
        way = qrot(f.W[b], [chord[0], 0, chord[2]]),
        home = len([way[0], 0, way[2]]) > 1e-6 ? norm([way[0], 0, way[2]]) : [0, 0, 0],
        near = clamp((most - len(t)) / (0.25 * most), 0, 1),
        aim = add([to[0] - hip[0], 0, to[2] - hip[2]], mul(home, 0.6 * ring * near)),
        put = add([hip[0], to[1], hip[2]], mul(len(aim) > 1e-9 ? norm(aim) : home, ring));
      return sub(qrot(inv, sub(put, f.p[b])), sub(P[0], J[b].rest));
    },
    solve = (f, goal, x, own) => {
      const b = c.base >= 0 ? c.base : B.body,
        inv = qinv(f.W[b]),
        to = R0(goal, x.q),
        t = stiff(f, b, inv, to, sub(qrot(inv, sub(to, f.p[b])), sub(P[0], J[b].rest))),
        far = len(t),
        // Beim Abspringen streckt es sich weich durch, statt am Anschlag zu schnappen
        from = 0.86 * most,
        rest = 0.138 * most,
        yields = far > from ? from + rest * (1 - Math.exp(-(far - from) / rest)) : far,
        d = clamp(mix1(far, yields, x.soft ?? 0), 0.12 * most, 0.998 * most);
      let lo = -1,
        hi = 12;
      if (m > 1)
        for (let r = 0; r < 26; r++) {
          const mid = (lo + hi) / 2;
          if (shape(mid).d > d) lo = mid;
          else hi = mid;
        }
      const S = shape((lo + hi) / 2),
        straight = qfromto(sub(S.end, P[0]), t),
        // Im tiefen Hocken gehen die Knie nach außen, die Füße bleiben stehen
        turn = x.splay ? qmul(qaxis(norm(t), x.splay), straight) : straight;
      x.miss = Math.max(0, far - 0.998 * most);
      x.hang = x.miss > 0.004 * B.size;
      c.joints.forEach((j, k) => {
        const par = J[j].parent;
        let W = k < m ? qmul(f.W[b], qmul(turn, S.R[k])) : null;
        if (paw && k >= ankle) {
          const hangs = clamp(x.miss / (0.3 * most), 0, 1),
            // Im Schwung zeigen die Zehen erst nach unten, dann nach vorn
            // Hebt er sich nur wenig, neigt er sich auch nur wenig, sonst schleift die Spitze
            dip = Math.min(26, Math.asin(clamp((0.55 * (x.h ?? 1)) / toe, 0, 1)) / D),
            roll = x.air ? (x.roll ?? 1) * Math.sin(2 * Math.PI * Math.min(1, 1.15 * x.u)) : 0,
            pitch = (roll > 0 ? dip : Math.min(dip, 26 * x.air)) * roll,
            stand = qmul(x.q, qaxis(X, pitch)),
            loose = qmul(f.W[b], qmul(turn, S.R[m - 1]));
          W = slerp(stand, loose, 0.6 * hangs);
        }
        const was = f.old[j];
        if (own > 0) W = slerp(W, was, own);
        f.p[j] = add(f.p[par], qrot(f.W[par], sub(J[j].rest, J[par].rest)));
        f.W[j] = W;
      });
    },
    // Wohin das Fußgelenk muss, damit die Sohle am Punkt steht
    R0 = (goal, q) => (paw ? sub(goal, qrot(q, sub(c.foot, last))) : goal);
  // Knie, die in Ruhe schon gebeugt sind, hält `shape` selbst vorher an
  const bends = ang.filter(a => a + 120 < 155);
  // Ein Bein aus einem einzigen Knochen kann sich nicht beugen: Es reicht genau so weit, wie es lang ist
  return {
    most,
    // So nah kommt der Fuß der Hüfte, bevor das Knie sich zu weit faltet
    least:
      m > 1
        ? Math.min(
            ...[0, 0.1, 0.2, 0.35, 0.5, 0.75, 1].map(
              u => shape(u * (bends.length ? 120 / Math.max(14, ...bends) : 120 / Math.max(...ang))).d,
            ),
          )
        : 0,
    knees: c.joints
      .slice(1, m)
      .map((j, k) => [j, Math.min(J[j].rest[1] - B.floor, 0.9 * across(B, c.joints[k], J[j].rest))]),
    solve,
    goal: R0,
    paw,
    stiff: m === 1,
  };
}

// `~` statt einer Zeit: Das Werkzeug wählt sie nach Größe, Weg und Charakter
function timed(B, clip, N, fail, walkTime, reachTime, asideWay) {
  const out = [],
    queue = [...clip.rows],
    // Was eine Zeile sagt, ohne Nullen
    says = r =>
      JSON.stringify([
        Object.entries(r.v)
          .map(([k, v]) => `${k}=${v.join()}`.replace(/(,-?0)+$/, ''))
          .filter(x => !x.endsWith('=0'))
          .sort(),
        (r.words ?? []).map(w => [w.w, w.who, w.k]),
      ]);
  let t = 0,
    was = { v: {}, at: [0, 0], face: 0 };
  for (const [nr, r] of queue.entries()) {
    const now = { ...r, at: r.at, face: r.face };
    if (r.t === null) {
      if (!out.length) fail(r.ln, 'the first row needs a time: 0');
    }
    if (r.plus !== undefined) now.t = +(t + r.plus).toFixed(3);
    else if (r.t === null) {
      const root = Math.sqrt(B.size),
        a = r.at ?? was.at,
        f = r.face?.[0] ?? was.face,
        turn = Math.abs(f - was.face);
      let need = Math.max(
        walkTime(
          Math.hypot(a[0] - was.at[0], a[1] - was.at[1]) / 100,
          turn,
          asideWay(
            [0, 1].map(k => (a[k] - was.at[k]) / 100),
            (f + was.face) / 2,
            f - was.face,
          ),
        ),
        turn / (95 * N.pace),
      );
      for (const k of new Set([...Object.keys(r.v), ...Object.keys(was.v)]))
        (r.v[k] ?? [0, 0, 0]).forEach((v, i) => {
          if (/\.to$/.test(k)) return;
          const d = Math.abs(v - (was.v[k]?.[i] ?? 0)),
            cm = (k === 'body' && i < 3) || /\.(tip|to)$/.test(k);
          need = Math.max(need, ((cm ? d / (100 * B.size) / 0.9 : d / 150) * root) / N.pace);
        });
      for (const [k, v] of Object.entries(r.v))
        if (/\.to$/.test(k)) need = Math.max(need, reachTime(k, v, was.v[k], r.ln));
      if (r.words.length) need = Math.max(need, (0.4 * root) / N.pace);
      // Ein Bein, das gerade noch stand oder gleich wieder steht, hebt den Fuß erst und geht dann hinüber
      const stood = new Set(B.legs.map(c => c.name));
      if ([...Object.keys(r.v), ...Object.keys(was.v)].some(k => stood.has(k) && !!r.v[k] !== !!was.v[k]))
        need = Math.max(need, Math.max(0.4 * root, 0.2) / N.pace);
      // Ein Sprung dauert so lange, wie das Steigen und Fallen aus dieser Höhe dauert, nicht so lange wie ein Gang über denselben Weg
      // Dazu kommt die Zeit, in der die Beine ihn aus der Hocke heraus schnell machen oder nachher abfangen
      const way = Math.hypot(a[0] - was.at[0], a[1] - was.at[1]) / 100,
        up = Math.max(...[r.v, was.v].map(v => (v.body?.[1] ?? 0) / 100)),
        deep =
          0.3 *
          B.tall *
          Math.max(
            0.3,
            ...[r, was].flatMap(q => (q.words ?? []).filter(w => w.w === 'crouch').map(w => w.k)),
          );
      // Auf der Stelle ist es ein Sprung, wenn er aus der Hocke kommt oder in sie fällt und oben nicht bleibt. Sonst streckt er sich nur
      const high = v => (v.body?.[1] ?? 0) / 100 > 0.22 * B.tall,
        low = q => (q.words ?? []).some(w => w.w === 'crouch') || (q.v.body?.[1] ?? 0) < 0,
        leaps = high(r.v)
          ? low(was) && !high(was.v) && !queue[nr + 1]?.hold
          : high(was.v) && low(r) && !was.held;
      now.t =
        B.legs.length && (way || turn || leaps) && up > 0.22 * B.tall
          ? +(
              t +
              Math.max(
                Math.sqrt((2 * up) / 9.8) + (2 * deep) / Math.sqrt(2 * 9.8 * up),
                // Schneller dreht sich auch ein kleines Tier nicht in der Luft
                turn / 420,
                way / (2.5 * Math.sqrt(9.8 * B.tall)),
                0.1,
              )
            ).toFixed(2)
          : +(t + Math.max(0.25 * root, need, 0.12)).toFixed(2);
    }
    if (out.length && now.t <= t) fail(r.ln, `row ${now.t} comes after ${t}: times must grow`);
    t = now.t;
    was = {
      ...(r.hold ? was : { v: r.v, words: r.words }),
      held: !!r.hold,
      at: r.at ?? was.at,
      face: r.face?.[0] ?? was.face,
    };
    out.push(now);
    if (r !== clip.rows.at(-1)) continue;
    // Eine Schleife endet mit der Zeile, mit der sie begann: Fehlt die, kommt sie von selbst dazu
    const first = clip.rows[0].t > 0 ? { v: {}, words: [] } : clip.rows[0],
      turned = was.face - (first.face?.[0] ?? 0);
    if (clip.loop && (says(was) !== says(first) || turned % 360))
      queue.push({
        v: first.v,
        words: first.words,
        face: turned % 360 ? [was.face - turned] : undefined,
        t: clip.length > t ? clip.length : null,
        ln: r.ln,
        closes: true,
      });
    else if (clip.length > t + 1e-6) queue.push({ v: {}, words: [], hold: true, t: clip.length, ln: r.ln });
  }
  if (out[0].t > 0) out.unshift({ t: 0, v: {}, words: [], ln: out[0].ln });
  return out;
}
