import { add, dist, dot, qrot, sub, mix } from '../math.js';
import { reachTo } from './reach.js';
import { nearest, topGap } from './things.js';
import { parseBody } from './parse.js';
import { reportOf, solveClip } from './tools.js';

const cm = x => Math.round(100 * x);
// How far forward the resting body gets this tip at a given height, by the same solver the clip uses
function farthest(B, c, high) {
  const f = { p: B.J.map(j => j.rest), W: B.J.map(() => [0, 0, 0, 1]) },
    o = B.coords(f.p[c.joints[0]]),
    W = reachTo(B, c, f, B.point([o[0], high, o[2] + 2 * c.len]), { low: B.floor });
  let p = f.p[c.joints[0]];
  c.joints.forEach((j, k) => {
    const next = c.joints[k + 1] === undefined ? c.tip : B.J[c.joints[k + 1]].rest;
    p = add(p, qrot(W[k], sub(next, B.J[j].rest)));
  });
  return B.coords(p);
}
// Effectors and the object they can touch, nearest tip first. Floors, walls and other scenery larger than the body only
// when nothing else is there
function pairUp(B, want) {
  const all = Object.values(B.chains),
    arms = all.filter(c => /^(tentacle|arm|trunk)/i.test(c.name)),
    head = B.chains.head ? [B.chains.head] : [],
    pool = [...new Set([...arms, ...head, ...all.filter(c => !c.ground && c.joints.length > 1)])].filter(
      c => c.len > 0,
    ),
    names = Object.keys(B.things).filter(n => /^[\w.-]+$/.test(n)),
    big = n => Math.max(...B.things[n].hi.map((v, k) => v - B.things[n].lo[k])) > B.size,
    small = names.filter(n => !big(n));
  if (want && !names.includes(want))
    throw new Error(
      `no object "${want}" in the file, there ${names.length ? `are: ${names.join(' ')}` : 'is none'}`,
    );
  const pairs = (want ? [want] : small.length ? small : names)
      .flatMap(n => {
        const { lo, hi } = B.things[n],
          mid = mix(lo, hi, 0.5);
        return (pool.length ? pool : all.filter(c => !c.ground && c.len > 0)).map(c => ({
          n,
          c,
          d: dist(c.tip, [mid[0], hi[1], mid[2]]),
        }));
      })
      .sort((a, b) => a.d - b.d),
    thing = pairs[0]?.n;
  return {
    thing,
    chains: pairs.filter(q => q.n === thing).map(q => q.c),
    rest: names.filter(n => n !== thing),
  };
}
// A draft that fails its own check costs every agent a round. Try each one as the clip it will become and keep the first clean one
function firstClean(B, drafts) {
  let best;
  for (const d of drafts) {
    let bad;
    try {
      const spec = parseBody(clipOf('x.glb', d).join('\n')),
        r = reportOf(B, solveClip(B, spec, spec.clips[0]));
      bad = [...r.problems, ...r.info.filter(s => s.startsWith('MOTION '))];
    } catch (e) {
      bad = [e.message];
    }
    if (!best || bad.length < best.bad.length) best = { ...d, bad };
    if (!bad.length) break;
  }
  return best;
}
const clipOf = (model, d) =>
  [
    'creature from ' + model,
    'clip Motion auto',
    d.nature && d.nature !== 'organic' && 'nature body ' + d.nature,
    'poses',
    ...d.rows,
    d.line,
    d.expect,
  ].filter(Boolean);
// Viele gleiche Glieder, durchgezählt ohne links und rechts: row1 bis row7, limb1 bis limb5, tentacle1 bis tentacle8
const many = B => {
  const L = Object.values(B.chains).filter(c => !c.sub && !c.ground && !c.side && /^[a-z]+\d+$/.test(c.name)),
    stem = c => c.name.replace(/\d+$/, ''),
    best = [...new Set(L.map(stem))]
      .map(s => L.filter(c => stem(c) === s))
      .sort((a, b) => b.length - a.length)[0];
  return best?.length >= 4
    ? { stem: stem(best[0]), n: best.length, row: !!best[0].set && best[0].mid }
    : null;
};

// Den Auftrag versteht, wer ihn liest. Hier steht nur, in welchen Worten er sich messen lässt, mit den Namen dieses Körpers
export function goalForms(B, name, target) {
  const free = Object.values(B.chains)
      .filter(c => !c.sub && !c.ground && c.joints.length > 1)
      .sort((a, b) => b.len - a.len),
    n = name ?? free[0]?.name;
  const left = free.find(c => c.name.endsWith('.l') && B.chains[c.name.slice(0, -1) + 'r']),
    right = left && B.chains[left.name.slice(0, -1) + 'r'],
    two = Object.keys(B.things)
      .filter(k => /^[\w.-]+$/.test(k))
      .sort((a, b) => Number(b === target) - Number(a === target))
      .slice(0, 2),
    far = (c, k) => dist(c.tip, mix(B.things[k].lo, B.things[k].hi, 0.5)),
    [a, b] = two,
    lot = many(B),
    own = b && left && far(left, a) + far(right, b) > far(left, b) + far(right, a) ? [b, a] : two;
  const motion = [
      n && a && `touch ${n}.tip ${a}`,
      n && b && `sequence ${n}.tip ${a} ${b}`,
      b && left && `together ${left.name}.tip:${own[0]} ${right.name}.tip:${own[1]}`,
      n && a && `taps ${n}.tip ${a} 2`,
      !a && left && `opposed ${left.name} ${right.name}`,
      !a &&
        (lot
          ? `wave ${Array.from({ length: lot.n }, (_, k) => lot.stem + (lot.n - k)).join(' ')}`
          : free.length > 2 &&
            `wave ${free
              .slice(0, 3)
              .map(c => c.name)
              .join(' ')}`),
      'rise|fall|forward body 20',
      !a && n && `excursion ${n} 10`,
      `return ${n ?? 'body'} 4`,
    ],
    up = B.legs.find(c => c.name === name),
    // Wer ein Bein hebt, prüft die anderen
    stand = up
      ? [
          ...new Set(
            B.legs
              .filter(c => c !== up)
              .map(c =>
                c.name.replace(/\.[lr]$/, '') === up.name.replace(/\.[lr]$/, '')
                  ? c.name
                  : c.name.replace(/\.[lr]$/, '.lr'),
              ),
          ),
        ].map(k => k + ' planted')
      : [B.legs.length && 'legs planted'],
    plain = [a && (b || !up) && `figure clear ${b ?? a} 1cm`, ...stand, 'figure still last .3'];
  return [
    'Add one expect per goal (cm). Use chain names for motion, .tip for contacts.' +
      (a ? ' Avoid = clear.' : ''),
    'expect motion ' + motion.filter(Boolean).join(' | '),
    'expect ' + plain.filter(Boolean).join(' | '),
  ];
}

// Two places on top of a thing, left and right of its middle, that the chain can stroke between
function strokeOver(B, T, n, draft, k) {
  if (k < 0) return null;
  const side = Math.abs(B.left[0]) >= Math.abs(B.left[2]) ? 0 : 2,
    place = u => {
      const p = mix(T.lo, T.hi, 0.5);
      p[side] = T.lo[side] + u * (T.hi[side] - T.lo[side]);
      p[1] = T.hi[1];
      const gap = topGap(T, p);
      p[1] -= gap;
      return Number.isFinite(gap) ? `${n}.to=${B.coords(p).map(cm)}` : null;
    },
    t = parseFloat(draft.rows[k]);
  for (const u of [0.25, 0.35]) {
    const [from, to] = [place(u), place(1 - u)];
    if (!from || !to || (1 - 2 * u) * (T.hi[side] - T.lo[side]) < 0.02) continue;
    const rows = [...draft.rows.slice(0, k), `${t} ${from}`, `${t + 1} ${to}`, `${t + 2} rest`],
      expect = `expect ${n}.tip touches ${T.name} 0.3cm ${t}-${t + 1}`;
    if (!firstClean(B, [{ ...draft, rows, expect, bad: undefined }]).bad.length) return { from, to };
  }
  return null;
}

// The foot nearest to a low thing, set on top of it while the others stand
function legOn(B, thing) {
  const { lo, hi } = B.things[thing],
    mid = mix(lo, hi, 0.5),
    flat = c => Math.hypot(c.foot[0] - mid[0], c.foot[2] - mid[2]),
    c = B.legs.filter(c => c.kind === 'leg' && c.side).sort((a, b) => flat(a) - flat(b))[0];
  if (!c || B.legs.length < 3 || hi[1] - B.floor > 0.55 * c.len || flat(c) > 0.8 * c.len) return null;
  const n = c.name,
    d = firstClean(
      B,
      [1, 1.5].map(t => ({
        c,
        rows: [
          '0 rest',
          `${t} ${n}.to=${thing}.top`,
          `${t + 0.8} hold`,
          `${t + 1.8} rest`,
          `${t + 2.2} hold`,
        ],
        expect: `expect ${n}.tip touches ${thing} ${t}-${t + 0.8}`,
      })),
    );
  return d.bad.length ? null : d;
}

// Without a wish the nearest object is the target. Is it only in the way, its draft fails: then the next one that works
export function bodyGuide(B, model, want) {
  const first = page(B, model, want);
  if (want || !first.bad) return first.text;
  for (const other of first.rest.slice(0, 3)) {
    const p = page(B, model, other);
    if (!p.bad) return p.text;
  }
  return first.text;
}

function page(B, model, want) {
  const C = B.chains,
    chains = Object.values(C),
    legs = B.legs.length;
  const pair = pairUp(B, want),
    thing = pair.thing;
  const hints = [],
    lot = many(B);
  let draft;
  if (lot) {
    const all = lot.stem + 's',
      // Wer schon nach oben steht, neigt sich mit der zweiten Zahl nach außen
      way = B.chains[lot.stem + 1].along[1] > 0.8 ? 'outward' : 'up';
    hints.push(
      `One after the other: wave ${lot.stem}${lot.n}..1 35 ${lot.row ? 'side' : 'up'} each .25 0.5-4 = each swings there and back once, ${lot.stem}${lot.n} first (${lot.stem}1..${lot.n} = the other way, -35 = ${lot.row ? 'right' : way === 'up' ? 'down' : 'inward'} first). It needs no rows. All together: 1 ${all}=${lot.row ? '30,0 (to its left; second number: back)' : `0,30 (second number: ${way})`}.`,
    );
  }
  if (thing) {
    const { lo, hi } = B.things[thing],
      center = mix(lo, hi, 0.5),
      touch = (c, k, side = 0, still = 'mech') => {
        const n = c.name,
          root = B.J[c.joints[0]].rest,
          rows = ['0 rest'],
          tentacle = /^tentacle/i.test(n),
          walk = legs && !tentacle && k !== 0,
          t = walk ? 2 : 1,
          lift = cm(Math.max(0.2, hi[1] - c.tip[1] + 0.14));
        if (walk && dist(center, root) > 0.85 * c.len) {
          const d = sub(center, root),
            reach = Math.sqrt(Math.max(0, c.len ** 2 - (hi[1] - root[1]) ** 2));
          rows.push('1.5 at=' + [dot(d, B.left), dot(d, B.fwd) - k * reach].map(cm));
        }
        if (tentacle) rows.push('.55 ' + n + '.tip=' + side + ',' + Math.round(0.75 * lift) + ',0');
        rows.push(
          t + ' ' + n + '.to=' + thing + '.top',
          t + 0.3 + ' hold',
          t + 1 + ' ' + (tentacle ? n + '.tip=0,' + lift + ',0' : walk ? n + '=0,45' : 'rest'),
        );
        return {
          c,
          nature: tentacle ? 'fluid' : k === 0 ? still : 'organic',
          rows,
          expect: 'expect ' + n + '.tip touches ' + thing + ' ' + t + '-' + (t + 0.3),
        };
      };
    // Left and right, or many tentacles: one of each kind is enough to try
    const kinds = new Set(),
      some = pair.chains.filter(c => {
        const k = c.name.replace(/\d*(\.[lr])?$/, '');
        return !kinds.has(k) && kinds.add(k);
      });
    draft = firstClean(
      B,
      some.flatMap(c =>
        /^tentacle/i.test(c.name)
          ? [0, cm(0.21 * c.len), -cm(0.21 * c.len)].map(x => touch(c, 0.8, x))
          : [
              // A living body keeps its softness where it manages the reach with it
              ...(legs && !B.rigid ? [touch(c, 0, 0, 'organic')] : []),
              ...(legs ? [0, 0.8, 0.6] : [0.8]).map(k => touch(c, k)),
            ],
      ),
    );
    // A support with long ground rails may not be able to step cleanly.
    // Try the accessible face before showing a failed walking example.
    if (draft?.bad.length && legs) {
      const c = draft.c,
        p = nearest(B.things[thing], B.J[c.joints[0]].rest);
      const stationary = firstClean(
        B,
        [0.9, 0.75, 0.5].map(k => {
          const q = B.coords([p[0], lo[1] + k * (hi[1] - lo[1]), p[2]]).map(cm);
          return {
            c,
            rows: ['0 rest', '1 ' + c.name + '.to=' + q, '1.3 hold', '2 rest'],
            expect: 'expect motion touch ' + c.name + '.tip ' + thing,
          };
        }),
      );
      if (!stationary.bad.length) draft = stationary;
    }
    // Ein Huf auf einem Kasten: Was niedrig vor einem Fuß steht, erreicht das Bein am besten
    const step = legOn(B, thing);
    if (step && (!draft || (draft.bad.length && draft.c.kind === 'spine'))) draft = step;
    else if (step)
      hints.push(
        `A foot on it: ${step.rows.slice(1, 3).join(' | ')} (lifts over the edge by itself) and ${step.expect}`,
      );
    if (draft) {
      const left = pair.chains.find(c => c.name.endsWith('.l') && C[c.name.slice(0, -1) + 'r']);
      if (left)
        hints.push(
          'Together: ' +
            left.name +
            'r.to=' +
            thing +
            '.top splits simultaneous hits across the top. Count each: expect motion taps ' +
            left.name +
            '.tip ' +
            thing +
            ' 1',
        );
      const n = draft.c.name;
      // Nobody has to write the arc over a round thing by hand. Shown only with two rows this body really manages
      const contact = draft.rows.findIndex(r => r.includes(`${n}.to=${thing}`)),
        stroke = draft.bad.length ? null : strokeOver(B, B.things[thing], n, draft, contact);
      if (stroke)
        hints.push(
          `Stroke: ${stroke.from} then ${stroke.to} and expect ${n}.tip touches ${thing} 0.5cm T-T. Two rows on the surface are enough, the tip follows it in between.`,
        );
      if (!legs && draft.bad.length) {
        const c = draft.c,
          base = B.J[c.joints[0]].rest,
          p = nearest(B.things[thing], base);
        const d = dist(p, base);
        if (d > c.len) {
          const target = B.coords(mix(base, p, (0.998 * c.len) / d)).map(v => +(100 * v).toFixed(1));
          hints.push(
            `Fixed base: ${thing} is beyond chain length by ${cm(d - c.len)} cm (tip center). For an attempt only: ${n}.to=${target}. This does not promise contact. Keep any required touch expectation.`,
          );
        }
      }
      if (pair.rest.length)
        hints.push(
          'Also there: ' + pair.rest.slice(0, 8).join(' ') + '. Switch: guide ' + model + ' ' + pair.rest[0],
        );
    }
  }
  if (!draft) {
    const rows = ['0 rest'];
    if (lot?.row && !legs) {
      const order = Array.from({ length: lot.n }, (_, k) => lot.stem + (lot.n - k)),
        end = +(3 + 0.25 * lot.n).toFixed(1);
      draft = firstClean(
        B,
        [35, 25, 15].map(deg => ({
          rows: ['0 rest', end + 0.5 + ' rest'],
          line: `wave ${lot.stem}${lot.n}..1 ${deg} side each .25 0.5-${end}`,
          expect: 'expect motion wave ' + order.join(' '),
        })),
      );
      hints.shift();
      hints.push(
        `wave = one after the other, each swings to its left, then right, then rests, ${lot.stem}${lot.n} first (${lot.stem}1..${lot.n} = other end first, -35 = right first). It needs no rows. All together: 1 ${lot.stem}s=30,0 (to its left; second number: back).`,
      );
    } else if (lot?.stem === 'limb' && !legs) {
      draft = firstClean(
        B,
        (C[lot.stem + 1].along[1] > 0.8 ? [35, 20, 10] : [45, 30, 20, 10, -20]).map(deg => ({
          rows: ['0 rest', `1.5 limbs=0,${deg}`, '2 hold', '3.5 rest'],
        })),
      );
    } else if (!B.lies && !legs && B.lo[1] > 0.02) {
      const down = Math.max(1, cm(0.5 * B.lo[1]));
      rows.push('2 body=0,-' + down + ',0', '3 hold');
      hints.push(
        'Path: at=LEFT,FORWARD in the scene with face=DEG (+ left) along it, height body=0,UP,0. body offsets turn with face. Repeat or hold.',
      );
    } else if (C['wing.l'] && C['wing.r']) {
      rows[0] = '0 wing.lr=-65,12';
      rows.push('1 wing.lr=0,20' + (C.head ? ' head=0,-20' : ''), '1.5 hold', '2.5 wing.lr=-65,12');
      hints.push('.lr mirrors both sides. Rest wings may already be spread.');
    } else if (C.jaw && C.head) {
      rows.push('.6 head=0,20', '1 head=0,20 jaw=0,-18', '1.4 head=0,20', '2 rest');
    } else if (legs) {
      // Small bodies take small steps: the first way and time that this body manages
      draft = firstClean(
        B,
        [
          [1.6, 50],
          [2.4, 50],
          [1.6, 25],
          [2.4, 25],
          [3.2, 25],
        ].map(([t, z]) => ({ rows: ['0 rest', `${t} at=0,${z}`, `${+(t + 0.4).toFixed(1)} hold`] })),
      );
      const leg = chains.find(c => c.kind === 'leg' && !c.side) ?? B.legs[0];
      if (leg?.name)
        hints.push('Lift: ' + leg.name + '.tip=0,20,0 then rest. Check rise ' + leg.name + ' 15.');
    } else {
      const c = C.spine ?? chains[0];
      if (c) {
        const base = B.coords(B.J[c.joints[0]].rest),
          tip = B.coords(c.tip);
        const target = mix(base, tip, 0.65);
        target[1] += 0.28 * c.len;
        rows.push('1 ' + c.name + '.to=' + target.map(cm), '1.4 hold', '2.5 rest');
        hints.push(
          c.name +
            ' rest base ' +
            base.map(cm) +
            ' tip ' +
            tip.map(cm) +
            ' length ' +
            cm(c.len) +
            ' cm. .to=X,Y,Z is absolute scene position, not displacement.',
        );
        // The limits belong here: found by check, they cost a round
        const far = new Map(
          [0.1, 0.2, 0.35]
            .map(k => farthest(B, c, base[1] + k * c.len))
            .map(p => [cm(p[1]), Math.floor(100 * p[2])]),
        );
        if (chains.length === 1 && far.size > 2)
          hints.push(
            'Without at= its tip gets forward to at most ' +
              [...far].map(([y, z]) => `Z ${z} at height ${y}`).join(', ') +
              '.',
          );
      } else rows.push('1 body=0,-2,0', '2 rest');
    }
    draft ??= firstClean(B, [{ rows }]);
  }
  if (legs) {
    hints.push('at=LEFT,FORWARD walks.');
    if (B.legs.includes(draft.c)) {
      const s = draft.c.side === 'l' ? -4 : 4;
      hints.push(
        `Shift the weight off ${draft.c.name} with body=${s},0,-4 (left, up, forward) in its row, the feet stay. Not with at=, that makes steps.`,
      );
    }
    const free = chains.filter(c => !c.ground && c.joints.length >= 2 && !c.sub);
    const left = free.find(c => c.name.endsWith('.l') && C[c.name.slice(0, -1) + 'r']);
    if (left) hints.push(left.name + ' pair: mirrored angles. Opposite signs swing together sideways.');
    for (const low of free.filter(c => !c.side && c.tip[1] - B.floor < 0.5 * c.len))
      hints.push('For floor contact: expect ' + low.name + '.tip touches floor 1');
  }
  const text = [
    'Example f.rig',
    '```',
    ...clipOf(model, draft),
    '```',
    draft.bad?.length && `This draft is not clean yet: ${draft.bad[0]}`,
    'Seconds, cm, degrees. X left Y up Z forward. CHAIN=SIDE,UP or .to=X,Y,Z absolute, .tip=X,Y,Z offset. hold repeats. Time +.5 = after the row before, ~ = as long as it needs.',
    ...hints,
    ...goalForms(B, draft.c?.name, thing),
    'check f.rig — READY stop, FIX revise (fix f.rig tries the edits after ->), REVIEW decide.',
    'export f.rig --keep --verify -o out.glb',
  ]
    .filter(Boolean)
    .join('\n');
  return { text, bad: !!draft.bad?.length, rest: pair.rest };
}
