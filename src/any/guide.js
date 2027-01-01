import { add, dist, dot, qrot, sub, mix } from '../math.js';
import { reachTo } from './reach.js';
import { nearest } from './things.js';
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
    pool = [...new Set([...arms, ...head, ...all.filter(c => !c.sub && !c.ground && c.joints.length > 1)])],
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
        return (pool.length ? pool : all.filter(c => !c.sub && !c.ground)).map(c => ({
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
    'nature body ' + (d.nature ?? 'organic'),
    'poses',
    ...d.rows,
    d.expect,
  ].filter(Boolean);

// Den Auftrag versteht, wer ihn liest. Hier steht nur, in welchen Worten er sich messen lässt, mit den Namen dieses Körpers
export function goalForms(B, name) {
  const free = Object.values(B.chains)
      .filter(c => !c.sub && !c.ground && c.joints.length > 1)
      .sort((a, b) => b.len - a.len),
    n = name ?? free[0]?.name;
  const left = free.find(c => c.name.endsWith('.l') && B.chains[c.name.slice(0, -1) + 'r']),
    right = left && B.chains[left.name.slice(0, -1) + 'r'],
    two = Object.keys(B.things)
      .filter(k => /^[\w.-]+$/.test(k))
      .slice(0, 2),
    far = (c, k) => dist(c.tip, mix(B.things[k].lo, B.things[k].hi, 0.5)),
    [a, b] = two,
    own = b && left && far(left, a) + far(right, b) > far(left, b) + far(right, a) ? [b, a] : two;
  const motion = [
      n && a && `touch ${n}.tip ${a}`,
      n && b && `sequence ${n}.tip ${a} ${b}`,
      b && left && `together ${left.name}.tip:${own[0]} ${right.name}.tip:${own[1]}`,
      n && a && `reach ${n} ${a} (as near as it gets)`,
      n && `taps ${n}.tip ${a ?? 'floor'} 2`,
      left && `taps ${left.name}.tip ${right.name}.tip 2`,
      left && `opposed ${left.name} ${right.name}`,
      free.length > 2 &&
        `wave ${free
          .slice(0, 3)
          .map(c => c.name)
          .join(' ')}`,
      'rise|fall|forward body 20',
      n && `excursion ${n} 10`,
      `return ${n ?? 'body'} 4`,
    ],
    plain = [
      (n || a) && `${n ?? 'figure'} clear ${a ?? 'floor'} 2cm (not touching)`,
      B.legs.length && 'legs planted',
      'figure still last .3',
    ];
  return [
    'Goals: one expect line under the rows for each thing the request asks for, nothing more. check and the exported file measure them. Forms:',
    'expect motion ' + motion.filter(Boolean).join(' | '),
    'expect ' + plain.filter(Boolean).join(' | '),
  ];
}

export function bodyGuide(B, model, want) {
  const C = B.chains,
    chains = Object.values(C),
    legs = B.legs.length;
  const pair = pairUp(B, want),
    thing = pair.thing;
  const hints = [];
  let draft;
  if (thing) {
    const { lo, hi } = B.things[thing],
      center = mix(lo, hi, 0.5),
      touch = (c, k, side = 0) => {
        const n = c.name,
          root = B.J[c.joints[0]].rest,
          rows = ['0 rest'],
          tentacle = /^tentacle/i.test(n),
          walk = legs && !tentacle,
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
          nature: tentacle ? 'fluid' : 'organic',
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
          : (legs ? [0.8, 0.6] : [0.8]).map(k => touch(c, k)),
      ),
    );
    if (draft) {
      const n = draft.c.name;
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
          `Nearest object chosen. Also there: ${pair.rest.slice(0, 8).join(' ')}. Another one meant? animscribe guide ${model} ${pair.rest[0]}`,
        );
      hints.push(
        '.to=OBJECT.top targets the upper surface. .tip=X,Y,Z offsets the resting tip in cm. To test absolute height in metres: expect ' +
          n +
          '.y >.2 end',
      );
    }
  }
  if (!draft) {
    const rows = ['0 rest'];
    if (!B.lies && !legs && B.lo[1] > 0.02) {
      const down = Math.max(1, cm(0.5 * B.lo[1]));
      rows.push('2 body=0,-' + down + ',0', '3 hold');
      hints.push(
        'Floating body: body=LEFT,UP,FORWARD offsets in cm. Repeat the offset or hold to stay there. at=LEFT,FORWARD has no height.',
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
      const leg = chains.find(c => /^leg\d*\.l$/.test(c.name));
      if (leg) hints.push('Single leg lift: ' + leg.name + '=0,30 then rest.');
      if (C.head) hints.push('Look left head=40,0 or right head=-40,0.');
      if (legs === 2)
        hints.push(
          'Jump poses: body=0,-12,0 crouch, body=0,20,0 at=0,20 airborne, at=0,40 land, body=0,-10,0 absorb, rest.',
        );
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
        if (far.size > 2)
          hints.push(
            'Without at= its tip gets forward to at most ' +
              [...far].map(([y, z]) => `Z ${z} at height ${y}`).join(', ') +
              '.',
          );
      } else rows.push('1 body=0,-2,0', '2 rest');
    }
    draft ??= firstClean(B, [{ rows }]);
  }
  if (legs)
    for (const c of chains.filter(c => !c.ground && c.joints.length >= 2 && !c.sub)) {
      if (c.name.endsWith('.l') && C[c.name.slice(0, -1) + 'r'])
        hints.push(
          `${c.name} and its partner use mirrored angles: ${c.name}r=20,0 swings apart/together. Opposite signs swing to the same side.`,
        );
      if (!c.side && c.tip[1] - B.floor < 0.5 * c.len) {
        const [x, , z] = B.coords(c.tip).map(cm);
        hints.push(
          `Floor target: ${c.name}.to=${x},0,${z} with expect ${c.name}.tip touches floor T (replace T by seconds). Foot checks do not prove tip contact.`,
        );
      }
    }
  if (legs)
    hints.push(
      'at=LEFT,FORWARD walks automatically. For in-place waves at speed in cm/s replace the clip with:\nclip Cycle 1 loop\ngo walk speed 30\nposes\n0 rest\n1 rest',
    );
  if (!legs) {
    for (const c of chains.filter(c => c.name.endsWith('.l') && C[c.name.slice(0, -1) + 'r']).slice(0, 3))
      hints.push(
        c.name +
          ' rest tip ' +
          B.coords(c.tip).map(cm) +
          ' cm. Use separate .l.to=X,Y,Z and .r.to=X,Y,Z targets for a paired strike.',
      );
  }
  return [
    'Save f.rig beside the model.',
    '```',
    ...clipOf(model, draft),
    '```',
    draft.bad?.length && `This draft is not clean yet: ${draft.bad[0]}`,
    'Adapt times and distances. Repeat from clip for variants. nature body organic heavy or organic playful, mech for motors, fluid for tentacles.',
    'Seconds, cm, degrees. X left Y up Z forward. CHAIN=SIDE,UP bends it. Only at and face persist. hold repeats a pose.',
    ...hints,
    ...goalForms(B, draft.c?.name),
    'animscribe check f.rig — FIX correct issues, REVIEW decide, READY stop editing. Style is optional.',
    'animscribe export f.rig --keep --verify -o out.glb',
  ]
    .filter(Boolean)
    .join('\n');
}
