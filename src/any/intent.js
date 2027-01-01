import { dist, dot, sub, mix } from '../math.js';
import { nearest } from './things.js';

// A deliberately small vocabulary. Bind requests to rest anatomy before solving,
// never to the resulting motion (which may have the wrong sign, order or count).
const fold = s => s.toLowerCase().replaceAll('ß', 'ss').normalize('NFD').replace(/\p{M}/gu, '');
const cm = p => p.map(x => Math.round(x * 1000) / 10);
export function derive(B, clip) {
  const t = fold(clip.intent),
    goals = new Set(),
    add = s => goals.add(s);
  const all = Object.values(B.chains).filter(c => !c.sub && !c.ground);
  const x = c => dot(c.tip, B.left);
  const byLength = [...all].sort((a, b) => b.len - a.len);
  const targets = Object.keys(B.things);
  const center = k => mix(B.things[k].lo, B.things[k].hi, 0.5);
  const count =
    Number(t.match(/(\d+)\s*(?:mal|times)/)?.[1]) ||
    (/zweimal|twice/.test(t) ? 2 : /dreimal|thrice/.test(t) ? 3 : 1);
  const length = t.match(/(\d+(?:[.,]\d+)?|einen?|one)\s*(cm|meter|metre|m)\b/);
  const amount = length ? (Number(length[1].replace(',', '.')) || 1) * (length[2] === 'cm' ? 1 : 100) : null;
  const pair = byLength.find(c => c.name.endsWith('.l') && B.chains[c.name.slice(0, -1) + 'r']);
  const first = byLength[0],
    name = first?.name;
  const uncertain = () => add('motion unresolved');
  const anchored = /verwurzelt|feststeh|rooted|fixed base/.test(t);
  if (anchored) {
    const end = clip.rows.at(-1)?.t;
    if (end > 0) add('body still 0-' + end);
    else uncertain();
  }
  if (/vorwarts|geradeaus|forward/.test(t)) {
    add('motion forward body ' + (amount ?? Math.max(1, Math.round(B.size * 25))));
    if (/stillstand|stop/.test(t)) add('figure still last .3');
  }
  if (/verbeug|\bbow\b/.test(t)) {
    const h = B.chains.head ?? first;
    if (h) {
      add('motion fall ' + h.name + ' ' + Math.max(1, Math.round(30 * h.len)));
      add('motion return ' + h.name + ' 5');
    }
    if (B.legs.length) add('legs planted');
  }
  if (/gegenlaufig|opposite|antiphase/.test(t)) {
    if (pair) add('motion opposed ' + pair.name + ' ' + pair.name.slice(0, -1) + 'r');
    else uncertain();
  }
  if (/welle|\bwave\b/.test(t) && all.length >= 3) {
    const order = [...all].sort((a, b) => x(a) - x(b));
    if (/von links|from left/.test(t)) order.reverse();
    add(
      'motion ' +
        (/von links|von rechts|from left|from right/.test(t) ? 'wave' : 'ripple') +
        ' ' +
        order.map(c => c.name).join(' '),
    );
  }
  const up = /aufsteig|steigt|ascend|rise/.test(t);
  if (up || /sink|absenk|descend/.test(t)) {
    add('motion ' + (up ? 'rise' : 'fall') + ' body ' + (amount ? amount * 0.99 : 10));
    if (/ausgangs|return|wieder zuruck/.test(t)) add('motion return body 2');
    if (/nachschwing|schwingen nach|trailing/.test(t))
      for (const c of all.filter(c => c.tip[1] < B.J[c.joints[0]].rest[1]))
        add('motion excursion ' + c.name + ' 4');
  }
  if (/boden|floor|ground/.test(t) && /tast|tipp|tap|beruhr/.test(t) && name) {
    add('motion taps ' + name + '.tip floor ' + count);
    if (B.legs.length && /stehen|stationary/.test(t)) add('legs planted');
  }
  if (/zusammenschlag|clap|strike together/.test(t)) {
    if (pair) add('motion taps ' + pair.name + '.tip ' + pair.name.slice(0, -1) + 'r.tip ' + count);
    else uncertain();
  }
  if (
    targets.length &&
    /beruhr|treffen|legt|setzt|tipp|erreich|nah wie|touch|tap|reach|simultaneous/.test(t)
  ) {
    const pos = k => (t.includes(fold(k)) ? t.indexOf(fold(k)) : t.indexOf(fold(k).replaceAll('ue', 'u')));
    const mentions = targets.filter(k => pos(k) >= 0).sort((a, b) => pos(a) - pos(b));
    const target = mentions.length === 1 ? mentions[0] : targets.length === 1 ? targets[0] : null;
    if (/gleichzeitig|simultaneous/.test(t)) {
      const pool = [...all],
        pairs = [];
      for (const k of targets) {
        pool.sort((a, b) => dist(a.tip, center(k)) - dist(b.tip, center(k)));
        if (pool.length) pairs.push(pool.shift().name + '.tip:' + k);
      }
      if (pairs.length === targets.length && pairs.length >= 2) {
        add('motion together ' + pairs.join(' '));
        for (const p of pairs) {
          const key = p.slice(0, p.indexOf('.tip:'));
          if (/zuruck|rebound/.test(t)) add('motion return ' + key + ' 5');
          if (/halt|hold/.test(t)) add(key + ' still last .2');
        }
      } else uncertain();
    } else if (targets.length >= 2 && /dann|danach|then/.test(t) && name) {
      const height = k => B.things[k].hi[1],
        size = k => dist(B.things[k].hi, B.things[k].lo);
      let order = mentions;
      if (/klein|small|gross|large/.test(t)) order = [...targets].sort((a, b) => size(a) - size(b));
      if (/hoch|hohe|high|niedrig/.test(t)) order = [...targets].sort((a, b) => height(b) - height(a));
      if (/(?:gross|large).*(?:klein|small)|(?:niedrig|low).*(?:hoch|hohe|high)/.test(t)) order.reverse();
      if (order.length >= 2) {
        add('motion sequence ' + name + '.tip ' + order.join(' '));
        if (/richtet|return/.test(t)) add('motion return ' + name + ' 5');
        if (/setzt|places/.test(t)) add(name + '.tip touches ' + order.at(-1) + ' 0.3cm end');
      } else uncertain();
    } else if (target && name) {
      if (/versucht|reichweitengrenze|nah wie|attempt|as close/.test(t)) {
        add('motion reach ' + name + ' ' + target);
        if (/verharr|hold/.test(t)) add(name + ' still last .4');
        if (/gibt nach|zuruck|return/.test(t)) add('motion return ' + name + ' 5');
      } else
        add(
          count > 1
            ? 'motion taps ' + name + '.tip ' + target + ' ' + count
            : 'motion touch ' + name + '.tip ' + target,
        );
    } else uncertain();
  }
  if (!goals.size || ([...goals].every(g => !g.startsWith('motion ')) && !/verbeug/.test(t))) uncertain();
  return [...goals];
}

// Candidate edits affect sampled poses only. Never change names, times or checks.
export function* variants(B, c) {
  const key = (r, name) =>
    Object.keys(r.v).find(
      k => (B.alias[k.split(/\.(?:tip|to)$/)[0]] ?? k.replace(/\.(tip|to)$/, '')) === name,
    );
  const edited = (label, fn) => {
    const rows = structuredClone(c.rows);
    rows.forEach((r, i) => fn(r, i, rows));
    return { label, clip: { ...c, rows } };
  };
  for (const {
    a: [prefix, verb, a, b, n],
  } of c.expect) {
    if (prefix !== 'motion') continue;
    if (verb === 'sequence' && !B.legs.length) {
      const name = a.replace(/\.tip$/, ''),
        chain = B.chains[name];
      if (!chain) continue;
      const stops = c.rows.flatMap((r, i) =>
        (r.on ?? [])
          .filter(o => o.k === name + '.to' && o.v.endsWith('.top'))
          .map(o => ({ i, obj: B.things[o.v.slice(0, -4)] })),
      );
      for (let j = 1; j < stops.length; j++) {
        const from = stops[j - 1],
          to = stops[j];
        if (!from.obj || !to.obj) continue;
        const mid = mix(mix(from.obj.lo, from.obj.hi, 0.5), mix(to.obj.lo, to.obj.hi, 0.5), 0.5);
        for (const lift of [0.1, 0.18, 0.25]) {
          mid[1] = Math.max(from.obj.hi[1], to.obj.hi[1]) + lift * chain.len;
          yield edited('raise transfer waypoint for ' + name, (r, i) => {
            if (i <= from.i || i >= to.i || r.hold) return;
            const k = key(r, name);
            if (k?.endsWith('.to') || k?.endsWith('.tip')) {
              delete r.v[k];
              r.v[name + '.to'] = cm(B.coords(mid));
            }
          });
        }
      }
    }
    if (verb === 'fall' || verb === 'rise') {
      if (a !== 'body') continue;
      const sign = verb === 'fall' ? -1 : 1;
      if (c.rows.some(r => r.at?.length === 3))
        yield edited('use vertical body offsets', r => {
          if (r.at?.length === 3) {
            r.v.body = r.at;
            delete r.at;
          }
        });
      const max = Math.max(...c.rows.map(r => Math.abs(r.v.body?.[1] ?? 0)));
      if (max > 0)
        yield edited('correct vertical direction and amplitude', r => {
          if (r.v.body?.length >= 2) r.v.body[1] = sign * Math.abs(r.v.body[1]) * Math.max(1, +b / max);
        });
    }
    if (verb === 'opposed')
      yield edited('mirror paired swing', r => {
        const l = key(r, a),
          q = key(r, b);
        if (l && q && !/\.(to|tip)$/.test(q)) r.v[q][0] = r.v[l][0];
      });
    if (verb === 'reach' || verb === 'touch') {
      const name = a.replace(/\.tip$/, ''),
        chain = B.chains[name],
        obj = B.things[b];
      if (!chain || !obj || B.legs.length) continue;
      const root = B.J[chain.joints[0]].rest,
        p = nearest(obj, root),
        d = dist(root, p);
      if (!d) continue;
      for (const off of verb === 'reach' ? [0.001, 0.005, 0.01] : [0.003, 0.002, 0.001, 0, -0.001]) {
        const goal = cm(B.coords(mix(root, p, Math.min(chain.len - 0.0005, d - off) / d)));
        const option = edited('project ' + name + ' toward ' + b + ' at ' + goal, r => {
          const direct = r.on?.find(
            x => x.v.replace(/\.top$/, '') === b && (B.alias[x.k.slice(0, -3)] ?? x.k.slice(0, -3)) === name,
          );
          const k = direct?.k ?? key(r, name);
          if (!k?.endsWith('.to')) return;
          if (direct) r.on = r.on.filter(x => x !== direct);
          r.v[k] = goal;
        });
        yield option;
        if (verb === 'touch' && d < chain.len && d > 0.96 * chain.len)
          for (const extension of [0.99, 0.995, 0.998])
            yield {
              label: option.label + ' extension ' + extension,
              clip: { ...option.clip, extension: { [name]: extension } },
            };
      }
    }
    if (verb === 'taps' && b === 'floor') {
      const name = a.replace(/\.tip$/, ''),
        chain = B.chains[name];
      if (!chain) continue;
      const [x, , z] = cm(B.coords(chain.tip));
      const ranked = c.rows
        .map((r, i) => {
          const k = key(r, name);
          return { i, k, h: k ? (r.v[k][1] ?? 0) : Infinity };
        })
        .filter(v => Number.isFinite(v.h))
        .sort((u, v) => u.h - v.h);
      const taps = [];
      for (const v of ranked) if (taps.length < +n && taps.every(w => Math.abs(w.i - v.i) > 1)) taps.push(v);
      if (taps.length === +n)
        yield edited('lower probe at ' + taps.map(v => c.rows[v.i].t), (r, i) => {
          const k = taps.find(v => v.i === i)?.k;
          if (!k) return;
          const goal = k.endsWith('.to') ? [r.v[k][0], 0, r.v[k][2]] : [x, 0, z];
          delete r.v[k];
          r.v[k.replace(/\.(to|tip)$/, '') + '.to'] = goal;
        });
    }
    if (verb === 'taps' && b.endsWith('.tip')) {
      const pair = r => [a, b].map(v => key(r, v.slice(0, -4)));
      const separation = r => {
        const [p, q] = pair(r);
        return p?.endsWith('.to') && q?.endsWith('.to') ? dist(r.v[p], r.v[q]) : Infinity;
      };
      const low = Math.min(...c.rows.map(separation));
      if (!Number.isFinite(low)) continue;
      const coarse = [0, 0.1, -0.1, -0.3, -0.6, -1, -1.2, -1.5, -2, 1, 2, 3, 4, 5];
      // A submillimetre offset can separate a clean tap from a collision
      // after quantization. Try smaller tip movements before large ones.
      for (const delta of coarse.flatMap(x => [x, x + 0.025, x + 0.05])) {
        if (low + 2 * delta < 0) continue;
        yield edited('adjust paired tip spacing by ' + delta * 2 + 'cm', r => {
          const d = separation(r);
          if (d > low + 0.5) return;
          const [p, q] = pair(r),
            u = r.v[p],
            v = r.v[q],
            dir = d ? sub(u, v).map(x => x / d) : [1, 0, 0];
          r.v[p] = u.map((x, j) => x + delta * dir[j]);
          r.v[q] = v.map((x, j) => x - delta * dir[j]);
        });
      }
    }
  }
}
