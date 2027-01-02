import { add, sub, dist, dot, qrot, qinv } from '../math.js';
import { nearest, toRest } from './things.js';

const cm = x => `${+(100 * x).toFixed(1)}cm`,
  // Gaps and contacts are judged by 3 mm, so they need the second digit
  fine = x => `${+(100 * x).toFixed(2)}cm`,
  r1 = x => +x.toFixed(1);
const positive = s => /^(?:\d*\.)?\d+$/.test(s) && Number.isFinite(+s) && +s > 0;
const peak = a => Math.max(...a);
const width = a => peak(a) - Math.min(...a);

// The edit that leads a tip onto a thing it misses, in the row nearest to where it comes closest.
// alone: not where the rows around it place the same tip as well, there it strokes along something. inIt: it is too deep, not too far
export function onto(B, S, who, what, t, alone = false, inIt = false) {
  const key = who.replace(/\.tip$/, ''),
    c = B.chains[key] ?? B.chains[B.alias[key]];
  if (!c || c.ground || !B.things[what]) return '';
  const names = [key, c.name].flatMap(k => ['', '.to', '.tip'].map(e => k + e)),
    r = (S.rows ?? [])
      .filter(r => r.ln && !r.hold && names.some(k => r.v?.[k]))
      .reduce((a, b) => (a && Math.abs(a.t - t) <= Math.abs(b.t - t) ? a : b), null);
  if (!r) return '';
  // Already sent there, by name or by its own places along it, and still short: the body comes nearer
  const sent = r.on?.some(o => o.k === c.name + '.to' && o.v.replace(/\.top$/, '') === what),
    L = S.rows.filter(r => !r.hold),
    k = L.indexOf(r),
    stroke = alone && [L[k - 1], L[k + 1]].some(q => q?.v?.[c.name + '.to']);
  if (sent || stroke) {
    if (inIt || !r.v[c.name + '.to']) return '';
    const f =
        S.frames[
          Math.max(
            0,
            S.times.findIndex(x => x >= t - 1e-6),
          )
        ],
      tip = add(f.p[c.joints.at(-1)], qrot(f.W[c.joints.at(-1)], sub(c.tip, B.J[c.joints.at(-1)].rest))),
      d = qrot(
        qinv(f.G?.q ?? [0, 0, 0, 1]),
        sub(nearest(B.things[what], toRest(B.things[what], f, tip)), f.p[c.joints[0]]),
      ),
      flat = Math.hypot(d[0], d[2]),
      by = 5 * B.size;
    if (!B.legs.length || B.rigid || r.v.body || flat < 1e-3) return '';
    return ` -> \`body=${[(by * dot(d, B.left)) / flat, d[1] < 0 ? -by : 0, (by * dot(d, B.fwd)) / flat]
      .map(Math.round)
      .map(v => v || 0)
      .join(',')}\` in row ${+r.t.toFixed(2)}`;
  }
  return ` -> \`${key}.to=${what}\` in row ${+r.t.toFixed(2)}`;
}

// All predicates operate on sampled poses, including when a GLB has no source rows.
export function motion(B, S, e, { good, fail, lost, sample }) {
  const [, verb, ...args] = e.a;
  const [a, b, n] = args,
    F = S.frames,
    T = S.times;
  const chain = key => {
    key = key?.replace(/\.tip$/, '');
    const c = B.chains[key] ?? B.chains[B.alias[key]];
    return c?.joints?.length ? c : null;
  };
  const point = (f, key) => {
    if (key === 'body') return f.p[B.body];
    const c = chain(key),
      j = c.joints.at(-1);
    return add(f.p[j], qrot(f.W[j], sub(c.tip, B.J[j].rest)));
  };
  const path = key => F.map(f => point(f, key));
  const local = key => F.map(f => qrot(qinv(f.W[B.body]), sub(point(f, key), f.p[B.body])));
  const verdict = (ok, msg) => (ok ? good(msg) : fail(msg));
  const at = i => +T[i].toFixed(2);
  // The edit that would bring what is missing, in the row whose pose frame i shows
  const more = (key, i, side, missing) => {
    const rows = (S.rows ?? []).filter(r => r.ln && !r.hold && ['', '.to', '.tip'].some(k => r.v?.[key + k])),
      r = rows.reduce((a, b) => (a && Math.abs(a.t - T[i]) <= Math.abs(b.t - T[i]) ? a : b), null);
    if (!r) return '';
    const by = 115 * missing,
      up = side === 'fall' ? -by : by,
      place = ['.to', '.tip'].map(k => key + k).find(k => r.v[k]) ?? (key === 'body' ? key : null);
    let v;
    if (place) {
      v = [0, 1, 2].map(k => r.v[place][k] ?? 0);
      v[side === 'forward' ? 2 : 1] += up;
      if (place === 'body') v.push(...r.v.body.slice(3));
    } else {
      if (side === 'forward') return '';
      v = [...r.v[key]];
      v[1] = (v[1] ?? 0) + Math.max(-60, Math.min(60, ((up / 100 / chain(key).len) * 180) / Math.PI));
    }
    return ` -> \`${place ?? key}=${v.map(r1).join(',')}\` in row ${+r.t.toFixed(2)}`;
  };
  const number = s => positive(s) && Number.isSafeInteger(+s);
  const missing = k => lost('unknown chain ' + k);
  if (['touch', 'taps', 'sequence', 'together'].includes(verb)) {
    const pairs =
      verb === 'taps' || verb === 'touch'
        ? [[a, b]]
        : verb === 'sequence'
          ? args.slice(1).map(k => [a, k])
          : args.map(k => k.split(':'));
    if (
      verb === 'touch'
        ? args.length !== 2
        : verb === 'taps'
          ? args.length !== 3 || !number(n)
          : pairs.length < 2 || pairs.some(p => p.length !== 2 || !p[0] || !p[1])
    )
      return fail('use taps CHAIN.tip TARGET COUNT, sequence CHAIN.tip A B or together A.tip:X B.tip:Y');
    const events = [];
    for (const [from, to] of pairs) {
      const samples = sample(from, to);
      if (!Array.isArray(samples)) return samples;
      // Enter at 3 mm; require an unambiguous lift before counting a new tap.
      let active = false;
      const starts = [],
        hits = [];
      for (const q of samples) {
        if (!Number.isFinite(q.d)) return fail('missing surface samples for ' + from);
        if (q.deep > 0.003)
          return fail(
            `${from} enters ${to} by ${fine(q.deep)} at ${at(q.i)}${onto(B, S, from, to, T[q.i], true, true)}`,
          );
        const hit = q.d <= 0.003;
        if (hit && !active) starts.push(q.i);
        if (hit) active = true;
        if (q.d > 0.006) active = false;
        hits.push(hit);
      }
      const gap = Math.min(...samples.map(q => q.d));
      if (!starts.length) {
        const t = at(samples.find(q => q.d === gap).i);
        return fail(
          `${from} never reaches ${to}, closest ${fine(gap)} at ${t} (limit 0.3cm)${onto(B, S, from, to, t)}`,
        );
      }
      events.push({ starts, hits, active, gap });
    }
    const times = events.map(x => x.starts.map(i => T[i].toFixed(2)).join(',')).join(' / ') + 's';
    if (verb === 'touch') return good('closest ' + fine(events[0].gap));
    if (verb === 'taps') {
      const { starts, hits, active } = events[0];
      if (hits[0] || active) return fail('a tap needs approach and release, start and finish clear');
      return verdict(starts.length === +n, starts.length + ' contacts at ' + times);
    }
    if (verb === 'sequence')
      return verdict(
        events.every((v, i) => !i || v.starts[0] > events[i - 1].hits.lastIndexOf(true)),
        'contact order ' + times,
      );
    const i = T.findIndex((_, i) => events.every(v => v.hits[i]));
    return verdict(
      i >= 0,
      i >= 0 ? 'simultaneous at ' + T[i].toFixed(2) + 's' : 'no shared contact frame, starts ' + times,
    );
  }
  if (verb === 'wave' || verb === 'ripple') {
    if (args.length < 3 || new Set(args).size !== args.length) return fail('use wave A B C ...');
    const starts = [];
    for (const k of args) {
      if (!chain(k)) return missing(k);
      const points = local(k),
        d = points.map(p => dist(p, points[0]));
      if (peak(d) < 0.05 * chain(k).len) return fail(k + ' hardly moves');
      starts.push(d.findIndex(x => x >= 0.25 * peak(d)));
    }
    return verdict(
      starts.every((s, i) => !i || s > starts[i - 1]) ||
        (verb === 'ripple' && starts.every((s, i) => !i || s < starts[i - 1])),
      'onsets ' + starts.map(i => T[i].toFixed(2)).join(', ') + 's',
    );
  }
  if (!a) return fail('missing motion subject');
  if (a !== 'body' && !chain(a)) return missing(a);
  if (verb === 'opposed' && args.length === 2) {
    if (!chain(b)) return missing(b);
    const swing = k => {
      const v = local(k).map(p => dot(p, B.left)),
        avg = v.reduce((x, y) => x + y, 0) / v.length;
      return v.map(x => x - avg);
    };
    const x = swing(a),
      y = swing(b);
    const product = (u, v) => u.reduce((s, p, i) => s + p * v[i], 0);
    if (
      a === 'body' ||
      [x, y].some(
        (v, i) =>
          width(v) < 0.05 * chain(i ? b : a).len ||
          !v.some(
            (p, j) =>
              p > Math.max(v[0], v.at(-1)) + 0.15 * width(v) ||
              p < Math.min(v[0], v.at(-1)) - 0.15 * width(v),
          ),
      )
    )
      return fail('need two lateral swings with a reversal');
    const corr = product(x, y) / Math.sqrt(product(x, x) * product(y, y));
    return verdict(
      corr <= -0.75,
      'body-relative lateral correlation ' + corr.toFixed(2) + ' (need <= -0.75)',
    );
  }
  if (verb === 'reach' && args.length === 2 && chain(a)) {
    const obj = B.things[b],
      c = chain(a);
    if (!obj) return lost('unknown target ' + b);
    const excess = F.map(f => {
      const root = toRest(obj, f, f.p[c.joints[0]]),
        tip = toRest(obj, f, point(f, a));
      return dist(tip, nearest(obj, tip)) - Math.max(0, dist(root, nearest(obj, root)) - c.len);
    });
    const best = Math.min(...excess);
    return verdict(
      best <= 0.02 * c.len,
      'tip beyond ideal minimum gap by ' + fine(best) + ' (2% length allowed)',
    );
  }
  if (verb === 'excursion' && args.length === 2 && positive(b) && chain(a)) {
    const points = local(a),
      far = peak(points.map(p => dist(p, points[0])));
    return far >= +b / 100
      ? good(`${cm(far)} away from its start, seen from the body`)
      : fail(`${cm(+b / 100 - far)} short, its tip gets ${cm(far)} away from its start, seen from the body`);
  }
  if (verb === 'return' && args.length === 2 && positive(b)) {
    const p = path(a),
      d = dist(p[0], p.at(-1));
    if (peak(p.map(v => dist(v, p[0]))) <= +b / 100) return fail('never left the return radius');
    return verdict(d <= +b / 100, `ends ${cm(d)} from where it began`);
  }
  if (['rise', 'fall', 'forward'].includes(verb) && args.length === 2 && positive(b)) {
    const p = path(a),
      axis = verb === 'forward' ? B.fwd : [0, verb === 'rise' ? 1 : -1, 0],
      way = p.map(v => dot(sub(v, p[0]), axis)),
      value = peak(way),
      i = way.indexOf(value),
      missing = +b / 100 - value;
    return missing <= 0
      ? good(`${cm(value)} at ${at(i)}`)
      : fail(
          `${cm(missing)} short, ${cm(value)} at ${at(i)}${more(a.replace(/\.tip$/, ''), i, verb, missing)}`,
        );
  }
  return fail(
    'unknown motion or arguments: touch, taps, sequence, together, wave, ripple, opposed, reach, excursion, return, rise, fall, forward',
  );
}
