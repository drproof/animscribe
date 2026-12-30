// Zu jedem Befund einer Posentabelle die fertige Zeile, die ihn behebt. `check` nennt sie, `fix f.rig` probiert sie aus und behält nur,
// was den Bericht wirklich besser macht. So muss niemand nach dem ersten Fehler von vorn anfangen oder selbst rechnen.
import { qaxis, qrot } from './math.js';
import { placeName } from './touch.js';

const r1 = v => String(+v.toFixed(1)),
  r2 = v => String(+v.toFixed(2)),
  num = (l, w) => +(new RegExp(`${w} (-?[\\d.]+)`).exec(l)?.[1] ?? NaN),
  OUT = { l: 1, r: -1 };

// [{ line, say, edits }]
export function cures(M, S, lines, asked) {
  const P = S.clip.poses;
  if (!P) return [];
  const rows = P.rows,
    over = !!S.clip.motion,
    near = t => rows.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a)),
    // Zeilen, die eine Zeitspanne halten: die letzte davor bis zur ersten danach
    span = (a, b) => {
      const i = Math.max(
          0,
          rows.findLastIndex(r => r.t <= a + 0.02),
        ),
        k = rows.findIndex(r => r.t >= b - 0.02);
      return rows.slice(i, (k < 0 ? rows.length - 1 : k) + 1);
    },
    T = L => `row${L.length > 1 ? 's' : ''} ${L.map(r => +r.t.toFixed(3)).join(', ')}`,
    // `hold` übernimmt einen Kontakt von selbst
    hold = (a, b, token) => {
      let L = span(a, b);
      if (a - L[0].t > 0.6 && L.length > 1) L = L.slice(1);
      const [, w, c, place = 'floor'] = /^(kneel|support|hand)\.([lr])(?:=(.+))?/.exec(token) ?? [],
        has = r => {
          const q = r.on?.[`${w === 'kneel' ? 'knee' : 'hand'}.${c}`];
          return q && !q.auto && (q.to === place || q.to.startsWith(place + '.'));
        },
        to = L.filter((r, i) => (!i || !r.hold) && !has(r));
      if (!to.length) return early(a, b, L);
      return { say: `write \`${token}\` in ${T(to)}`, edits: to.map(r => ({ ln: r.ln, token })) };
    },
    // Der Kontakt steht schon da, nur beginnt oder endet er zu spät: Wer ankommt, braucht seine Zeit davor
    early = (a, b, L) => {
      const last = L.at(-1),
        next = rows[rows.indexOf(last) + 1];
      if (next && last.t < b - 0.02)
        return { say: `hold it longer: a row \`${r2(b)} hold\` before row ${next.t}`, edits: [] };
      // In an auto-duration clip preserve the time available for the exit.
      if (
        last.hold &&
        next &&
        S.clip.autoDuration &&
        !over &&
        Math.abs(rows.at(-1).t - S.dur) < 1e-6 &&
        b >= last.t - 0.18
      ) {
        const tail = rows.slice(rows.indexOf(last));
        const shift = dt => tail.map(r => ({ ln: r.ln, time: +(r.t + dt).toFixed(4) }));
        return {
          say: 'try holding through ' + r2(last.t + 0.2) + ' and move following poses +.2s (longer clip)',
          edits: shift(0.2),
          more: [shift(0.1), shift(0.3)],
        };
      }
      return {
        say: 'check contact entry and exit around ' + T(L) + ' without shortening the requested interval',
        edits: [],
      };
    },
    add = (t, token) => {
      const r = near(t);
      return { say: `\`${token}\` in ${T([r])}`, edits: [{ ln: r.ln, token }] };
    },
    both = (...L) => ({
      say: L.map(q => q.say).join(' and '),
      edits: L.flatMap(q => q.edits),
    }),
    // Verschiebung im Raum in die Achsen der Zeile
    shift = (t, [x, y, z]) => {
      const d = qrot(qaxis([0, 1, 0], -(near(t).place?.face ?? 0)), [x, y, z]);
      return add(t, `hips+=${d.map(r1).join()}`);
    },
    noSteps = () => ({
      say: `your own \`step\` lines leave the feet behind the body: take them out, the steps then come by themselves`,
      edits: [{ drop: P.steps.map(q => q.ln) }],
    }),
    own = P.steps.length > 0;
  const window = e =>
    Array.isArray(e.when)
      ? e.when
      : typeof e.when === 'number'
        ? [e.when, e.when]
        : e.when === 'end'
          ? [S.dur, S.dur]
          : e.when === 'last'
            ? [S.dur - e.s, S.dur]
            : [0, e.when === 'first' ? e.s : S.dur];

  // Forderungen aus der Aufgabe
  function wanted({ e, line }) {
    const [a, b] = window(e),
      who = e.who?.[0] ?? '',
      [, limb, c] = /^(hand|palm|fist|knee|foot)\.([lr])$/.exec(who) ?? [];
    if (/the clip ends at/.test(line))
      return { say: 'the last row sets the length: give it a later time', edits: [] };
    if (e.verb === 'length') {
      const last = rows.at(-1),
        to = (Math.max(e.range[0], 0) + Math.min(e.range[1], e.range[0] * 1.3 || e.range[1])) / 2;
      return { say: `the last row sets the length: change its time ${last.t} to ${r1(to)}`, edits: [] };
    }
    const low = e.verb === 'value' && e.axis === 'low' && e.range[1] < 0.08 && e.range[1] > -1;
    if (limb === 'knee' && low && !over) return hold(a, b, `kneel.${c}`);
    if (/^(hand|palm|fist)$/.test(limb)) {
      if (low || (e.verb === 'tilt' && e.range[1] <= 30)) return hold(a, b, `support.${c}`);
      if (e.verb === 'touches' || e.verb === 'near') {
        const to = placeName(M, e.what?.at?.ref ?? e.what?.name);
        if (to) return hold(a, b, `hand.${c}=${to}${e.what?.at?.anchor ? '.' + e.what.at.anchor : ''}`);
      }
      if (e.verb === 'speed') {
        const now = +/: ([\d.]+)m\/s/.exec(line)?.[1],
          t = +(/ at ([\d.]+)/.exec(line)?.[1] ?? (a + b) / 2),
          k = rows.findIndex(r => r.t >= t);
        if (k > 0 && now > 0 && now < e.range[0]) {
          const long = rows[k].t - rows[k - 1].t,
            to = Math.max(0.12, (0.92 * long * now) / e.range[0]);
          return {
            say: `less time for the same way: row ${rows[k - 1].t} at ${+(rows[k].t - to).toFixed(2)}, or wind up further with \`windup:1.3\``,
            edits: [{ ln: rows[k - 1].ln, time: +(rows[k].t - to).toFixed(2) }],
          };
        }
        if (now > e.range[1]) return { say: 'give the rows around it more time', edits: [] };
      }
    }
    if (e.verb === 'value' && /^[xyz]$/.test(e.axis) && /^(hips|hand\.[lr])$/.test(who)) {
      const now = +/: (?:-?[\d.]+\.\.)?(-?[\d.]+)m/.exec(line)?.[1],
        [lo, hi] = e.range;
      if (Number.isFinite(now)) {
        const by = 100 * (now < lo ? lo - now : hi - now),
          d = [0, 0, 0];
        d['xyz'.indexOf(e.axis)] = by + Math.sign(by);
        const L = span(a, b);
        if (who === 'hips')
          return e.axis === 'y' ? both(...L.slice(0, 2).map(r => shift(r.t, d))) : wayOf(L, d);
        return add((a + b) / 2, `${who}+=${d.map(r1).join()}`);
      }
    }
    if (e.verb === 'still') {
      // Ruhe am Ende, aber die letzte Zeile steht am Ende: Der alte Rat (`hold` zur selben Zeit) gab zwei Zeilen mit einer Zeit.
      // Bei `auto` hängt `fix` stattdessen eine spätere Haltezeile an und rechnet nach
      const last = rows.at(-1),
        row = near(a);
      if (!over && S.clip.autoDuration && e.when === 'last' && Math.abs(last.t - b) < 1e-5 && !last.hold) {
        const until = Math.ceil((b + e.s + 0.35 - 1e-8) * 100) / 100;
        return {
          say: `add a row \`${until} hold\` after row ${last.t}: the clip gets that much longer`,
          edits: [{ ln: last.ln, after: `${until} hold` }],
        };
      }
      return {
        say:
          b - row.t > 0.05
            ? `repeat the pose: ${T([row])} as it is and \`hold\` at ${r1(b)}`
            : `finish the motion before ${r2(a)}s and leave the rest of the interval still`,
        edits: [],
      };
    }
    if (e.verb === 'stands')
      return { say: 'end with a row `stand` (with `at=` where the figure is then)', edits: [] };
    if (e.verb === 'planted')
      return {
        say: `${who} steps because \`at\` or \`face\` changes there: keep them the same from ${r1(a)} to ${r1(b)}`,
        edits: [],
      };
    return null;
  }
  // Ein anderer Ort der ganzen Figur: `at` in dieser und allen späteren Zeilen
  const wayOf = (L, d) => {
      const from = L[0],
        at = from.place?.at ?? [0, 0],
        to = [at[0] + d[0], at[1] + d[2]].map(v => Math.round(v));
      return { say: `\`at=${to}\` in ${T([from])}`, edits: [{ ln: from.ln, token: `at=${to}` }] };
    },
    late = l => num(l, 'at') || num(l, 'until');

  function found(l) {
    const [kind, what = ''] = l.split(' '),
      t = late(l),
      deep = num(l, 'deepest') || num(l, 'sinks?');
    if (kind === 'REACH') {
      const q = S.touch?.find(q => q.limb === what && Math.abs(q.a - t) < 0.02);
      // Eine Stelle am eigenen Körper kommt nicht näher, wenn die Figur woanders steht
      if (q?.body) {
        const to = /^(arm|shoulder)\.(.)/.exec(q.to);
        return to
          ? add(q.a, `${what}=elbow.${to[2]}`)
          : { say: 'bend `chest` toward it or choose a nearer place', edits: [] };
      }
      if (q?.gap) {
        const [x, y, z] = q.gap.map(v => 100 * v);
        if (Math.hypot(x, z) > 0.6 * Math.abs(y)) return wayOf([near(q.a)], [1.15 * x, 0, 1.15 * z]);
        return shift(q.a, [0, 1.2 * y, 0]);
      }
    }
    if (kind === 'FLOOR') {
      const [, part, sides] = /^(\w+?)\d?(?:\.(lr|l|r))?$/.exec(what) ?? [];
      if (/^(knee|leg)$/.test(part) && !over)
        return own && !/lr/.test(sides)
          ? both(add(t, `kneel.${sides}`))
          : add(t, sides === 'lr' ? 'kneel' : `kneel.${sides}`);
      if (/^(hand|fingers|elbow)$/.test(part))
        return both(...[...(sides ?? '')].map(c => add(t, `hand.${c}+=0,${r1(deep + 1.5)},0`)));
      if (/^(hips|spine)$/.test(part)) return shift(t, [0, deep + 1, 0]);
      if (/^(foot|toe)$/.test(part) && own) return noSteps();
    }
    if (kind === 'HIT') {
      const [a, b] = what.split('/'),
        arm = /^(hand|elbow|arm)\.(lr|l|r)$/,
        part = [a, b].find(n => M.by[n] && !M.by[n].fig && !M.by[n].finger),
        L = [a, b].map(n => arm.exec(n)).filter(Boolean);
      if (part && L.length) {
        const c = L[0][2].at(-1);
        return {
          ...both(add(t, `hand.${c}+=0,${r1(deep + 1.5)},0`)),
          say: `\`hand.${c}+=0,${r1(deep + 1.5)},0\` in ${T([near(t)])}, or \`hand.${c}=${part}\` if it shall lie on it`,
        };
      }
      if (L.length === 2) return add(t, `hand.${L[1][2].at(-1)}+=0,0,${r1(deep + 2)}`);
      if (L.length)
        return both(
          ...[...L[0][2]].map(c =>
            add(
              t,
              L[0][1] === 'hand' || /^(leg|knee)/.test(a + b)
                ? `hand.${c}+=${r1(OUT[c] * (deep + 2))},${/leg|knee/.test(what) ? r1(deep / 2) : 0},0`
                : `elbow.${c}=${OUT[c]},-.3,-.3`,
            ),
          ),
        );
      if (
        /^(spine|clav|neck|head|chest)/.test(a) !== /^(spine|clav|neck|head|chest)/.test(b) &&
        /leg|knee/.test(what)
      )
        return add(t, `chest+=0,${-Math.min(20, Math.round(4 + 2 * deep))}`);
      if (own && /leg|knee|foot|toe/.test(a) && /leg|knee|foot|toe/.test(b)) return noSteps();
    }
    if (kind === 'BALANCE') {
      if (own) return noSteps();
      const d = Math.min(20, num(l, 'mass').valueOf() || +/mass ([\d.]+)/.exec(l)?.[1]) + 1,
        way = { front: [0, 0, -d], back: [0, 0, d], left: [-d, 0, 0], right: [d, 0, 0] }[
          /\((\w+)\)/.exec(l)?.[1]
        ];
      return way && shift(t, way);
    }
    if (kind === 'SLIDE' && own) return noSteps();
    if (kind === 'POSE')
      return {
        say: 'a contact or `ik` line still pulls there: let it end .4s earlier, or give this row a later time',
        edits: [],
      };
    if (kind === 'LOST') {
      const [a, b] = [num(l, 'from'), num(l, 'to')],
        L = rows.filter(r => r.t >= a - 0.3 && r.t <= b + 0.3 && (r.v?.[what] || r.plus?.[what]));
      return {
        say: `leave out \`${what}\` in ${T(L)}: it then stays there by itself and out of the skin`,
        edits: L.map(r => ({ ln: r.ln, not: what })),
      };
    }
    if (kind === 'WRIST') {
      if (/ snaps /.test(l)) {
        const pull = S.clip.tracks.find(
          T =>
            T.type === 'ik' &&
            !M.by[T.end?.ref]?.fig &&
            t > T.k[0][0] - 0.6 &&
            t < T.k.at(-1)[0] + 0.6 &&
            // Die Waffe muss in dieser Hand liegen
            (n => {
              while (n && !n.fig) n = M.nodes[n.parent] ?? n.parent;
              return n?.name === what;
            })(M.by[T.end?.ref?.split('.')[0]]),
        );
        return {
          say: pull
            ? `the \`ik\` line ${pull.ln} turns the hand: ${pull.aim ? 'leave out its `aim`, or ' : ''}give it \`fade .4\``
            : `give the hand in ${T([near(t)])} a place closer to the rows around it, or .2s more time`,
          edits: [],
        };
      }
      const c = what.at(-1),
        r = near(t),
        // `fix` probiert die Richtungen der Reihe nach
        ways = [
          [0.6, -0.8, -0.3],
          [1, -0.2, 0.2],
          [1, 0.5, 0],
          [0.3, -1, 0.3],
        ].map(([x, y, z]) => `elbow.${c}=${r1(x * OUT[c])},${y},${z}`);
      return {
        say: `another direction for the elbow: \`${ways[0]}\` or \`${ways[1]}\` in ${T([r])}${r.v?.['hand.' + c] || r.plus?.['hand.' + c] ? `, or the hand in another place` : ''}`,
        edits: [{ ln: r.ln, token: ways[0] }],
        more: ways.slice(1).map(token => [{ ln: r.ln, token }]),
      };
    }
    if (kind === 'LIMIT') {
      const [, part, sides, ch] = /^(\w+?)\d?(?:\.(lr|l|r))?\.(\w+)$/.exec(what) ?? [],
        mid = (num(l, 't=').valueOf() || +/t=([\d.]+)/.exec(l)?.[1] + +/-([\d.]+) wants/.exec(l)?.[1]) / 2;
      if (/^(arm|elbow|hand)$/.test(part) && sides)
        return both(...[...sides].map(c => add(mid, `elbow.${c}=${0.6 * OUT[c]},-.8,-.3`)));
      if (part === 'spine')
        return add(mid, `chest+=${ch === 'flex' ? '0,-10' : ch === 'twist' ? '-10' : '0,0,-8'}`);
      if (part === 'knee' || part === 'leg') return shift(mid, [0, 6, 0]);
    }
    if (kind === 'JUMP') {
      const k = Math.max(
          1,
          rows.findIndex(r => r.t >= t),
        ),
        gap = rows[k].t - rows[k - 1].t;
      if (own && /^(foot|toe|leg|knee)/.test(what)) return noSteps();
      return {
        say: `rows ${rows[k - 1].t} and ${rows[k].t} are ${r1(100 * gap) / 100}s apart: give this change more time or a smaller way`,
        edits: [],
      };
    }
    return null;
  }
  const out = [];
  for (const q of asked) if (!q.ok) out.push({ line: q.line, ...wanted(q) });
  for (const l of lines) if (!/^NO /.test(l)) out.push({ line: l, ...found(l) });
  return out.filter(q => q.say);
}

// Eine Änderung in den Text der Datei eintragen
export function applyEdits(src, edits) {
  const L = src.split('\n'),
    gone = new Set();
  for (const q of edits) {
    if (q.drop) for (const n of q.drop) gone.add(n - 1);
    if (!q.ln) continue;
    // Eine neue Zeile hinter dieser
    if (q.after) {
      L[q.ln - 1] += '\n' + q.after;
      continue;
    }
    const [body, ...note] = L[q.ln - 1].split('#');
    let tok = body.trim().split(/\s+/);
    if (q.time !== undefined) tok[0] = String(q.time);
    if (q.token) tok = put(tok, q.token);
    if (q.not) tok = tok.filter(t => !t.startsWith(q.not + '=') && !t.startsWith(q.not + '+='));
    L[q.ln - 1] = tok.join(' ') + (note.length ? '  #' + note.join('#') : '');
  }
  return L.filter((_, i) => !gone.has(i)).join('\n');
}
function put(tok, x) {
  const plus = /^([a-z][\w.]*)\+=(.+)$/.exec(x),
    set = /^([a-z][\w.]*)=(.+)$/.exec(x),
    word = /^(kneel|support)(?:\.([lr]))?$/.exec(x),
    sum = (a, b) =>
      Array.from({ length: Math.max(a.length, b.length) }, (_, i) => r1((a[i] ?? 0) + (b[i] ?? 0))).join();
  if (plus) {
    const i = tok.findIndex(t => new RegExp(`^${plus[1].replace('.', '\\.')}\\+?=-?[\\d.]`).test(t));
    if (i < 0) return [...tok, x];
    const [k, v] = tok[i].split('='),
      now = v.split(',').map(Number),
      by = plus[2].split(',').map(Number);
    // Fehlende Zahlen einer kürzeren Liste bleiben, was sie waren
    if (!k.endsWith('+') && by.length > now.length) return [...tok, x];
    return tok.map((v, j) => (j === i ? `${k}=${sum(now, by)}` : v));
  }
  if (set) return [...tok.filter(t => !t.startsWith(set[1] + '=') && !t.startsWith(set[1] + '+=')), x];
  if (word) {
    const c = word[2] ?? '[lr]',
      limb = word[1] === 'kneel' ? 'knee' : 'hand';
    return [
      ...tok.filter(
        t =>
          !new RegExp(`^${limb}\\.${c}\\+?=`).test(t) &&
          t !== x &&
          !(limb === 'knee' && /^(stand|crouch|low)(:[\d.]+)?$/.test(t)),
      ),
      x,
    ];
  }
  return [...tok, x];
}
