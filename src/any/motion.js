import { add, sub, dist, dot, qrot, qinv } from '../math.js';
import { nearest, toRest } from './things.js';

const mm = x => (1000 * x).toFixed(1) + 'mm';
const positive = s => /^(?:\d*\.)?\d+$/.test(s) && Number.isFinite(+s) && +s > 0;
const peak = a => Math.max(...a);
const width = a => peak(a) - Math.min(...a);

// All predicates operate on sampled poses, including when a GLB has no source rows.
export function motion(B, S, e, { good, fail, lost, sample }) {
  const [, verb, ...args] = e.a;
  const [a, b, n] = args,
    F = S.frames,
    T = S.times;
  const chain = key => {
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
          return fail(from + ' enters ' + to + ' by ' + mm(q.deep) + ' at ' + T[q.i].toFixed(2) + 's');
        const hit = q.d <= 0.003;
        if (hit && !active) starts.push(q.i);
        if (hit) active = true;
        if (q.d > 0.006) active = false;
        hits.push(hit);
      }
      const gap = Math.min(...samples.map(q => q.d));
      if (!starts.length)
        return fail(from + ' never reaches ' + to + ', closest ' + mm(gap) + ' (limit 3mm)');
      events.push({ starts, hits, active, gap });
    }
    const times = events.map(x => x.starts.map(i => T[i].toFixed(2)).join(',')).join(' / ') + 's';
    if (verb === 'touch') return good('closest ' + mm(events[0].gap));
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
  if (verb === 'unresolved')
    return {
      ok: false,
      open: true,
      line: 'NOT CHECKED intent: ambiguous request. Declare explicit expect motion goals instead.',
    };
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
      'tip beyond ideal minimum gap by ' + mm(best) + ' (2% length allowed)',
    );
  }
  if (verb === 'excursion' && args.length === 2 && positive(b) && chain(a)) {
    const points = local(a),
      far = peak(points.map(p => dist(p, points[0])));
    return verdict(far >= +b / 100, 'body-relative excursion ' + mm(far));
  }
  if (verb === 'return' && args.length === 2 && positive(b)) {
    const p = path(a),
      d = dist(p[0], p.at(-1));
    if (peak(p.map(v => dist(v, p[0]))) <= +b / 100) return fail('never left the return radius');
    return verdict(d <= +b / 100, 'end offset ' + mm(d));
  }
  if (['rise', 'fall', 'forward'].includes(verb) && args.length === 2 && positive(b)) {
    const p = path(a),
      axis = verb === 'forward' ? B.fwd : [0, verb === 'rise' ? 1 : -1, 0];
    const value = peak(p.map(v => dot(sub(v, p[0]), axis)));
    return verdict(value >= +b / 100, 'maximum displacement ' + mm(value));
  }
  return fail(
    'unknown motion or arguments: touch, taps, sequence, together, wave, opposed, reach, excursion, return, rise, fall, forward',
  );
}
