import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load, solveAll, tell, check } from '../src/index.js';
import { dist, qrot } from '../src/math.js';
const run = src => {
    const M = load(src),
      S = solveAll(M);
    return { M, S, R: S.map(s => check(M, s)) };
  },
  issues = r => r.R.flatMap(x => x.problems).join('\n');
test('Knie beugt nach hinten, Ellbogen nach vorn', () => {
  const r = run('figure\nclip c 1\nknee.l.flex 0-1:60\nelbow.l.flex 0-1:60'),
    p = n => r.S[0].frames[0].p[r.M.by[n].i];
  assert.ok(p('foot.l')[2] < p('knee.l')[2] - 0.2);
  assert.ok(p('hand.l')[2] > p('elbow.l')[2] + 0.15);
});
test('Rutschende Sohlen werden an der Haut gemessen', () => {
  assert.match(issues(run('figure\nclip c 1\nhips.z 0:0 1:.5')), /SLIDE foot soles avg/);
  assert.match(
    run('figure\nclip c 1.1 loop\ngait walk speed 1.3').R[0].text,
    /sole slide avg [0-6](\.\d)?cm/,
  );
});
test('Sprung folgt dem Fallgesetz und erreicht Hoehe und Weite', () => {
  const r = run('figure\nclip s 1.9\njump height .35 forward 1.2'),
    f = r.S[0].frames,
    h = r.M.by.hips.i,
    y = f.map(x => x.p[h][1]),
    t0 = r.S[0].times[1],
    k = y.indexOf(Math.max(...y));
  for (let i = k - 4; i < k + 4; i++)
    assert.ok(Math.abs((y[i + 1] - 2 * y[i] + y[i - 1]) / t0 ** 2 + 9.81) < 0.1);
  assert.ok(Math.abs(y[k] - y[0] - 0.35) < 0.02);
  assert.ok(Math.abs(f.at(-1).p[h][2] - f[0].p[h][2] - 1.2) < 1e-6);
  assert.throws(() => run('figure\nclip s .8\njump height .5'), /too short/);
});
test('Kleine Figur: Gang ohne Tempoangabe passt sich der Beinlaenge an', () =>
  assert.equal(issues(run('figure h .8\nclip g .9 loop\ngait walk\nclip r .6 loop\ngait run')), ''));
test('Aktionen: Angriff, Treffer, Betaeubung und Tod ohne Befund, in jeder Hand und mit Haltung', () => {
  const acts = [
    '1.2\nstrike overhead',
    '1.1\nstrike slash',
    '1\nstrike thrust',
    '1.1\nstrike slash hand l',
    '1.2\nstrike kick',
    '1.4\nstrike kick power 1.4 height 1.4 hand l',
    ...['front', 'back', 'left', 'right', 'up', 'down'].map(d => `.7\nhit ${d}`),
    '2.2 loop\nstun',
    '2.2\ndeath back',
  ];
  for (const st of ['', 'stance hunch 12 low .04 guard .6\n'])
    assert.equal(issues(run('figure\n' + st + acts.map((a, i) => `clip c${i} ${a}`).join('\n'))), '');
});
test('Tod: Koerper liegt am Ende auf dem Boden und bewegt sich nicht mehr', () => {
  for (const d of ['back', 'front']) {
    const M = load(`figure\nclip d 2.2\ndeath ${d}`),
      S = solveAll(M)[0],
      f = S.frames,
      h = M.by.hips.i;
    assert.ok(f.at(-1).p[h][1] < 0.2);
    assert.ok(f.at(-1).p[M.by.head.i][1] < 0.35);
    assert.ok(dist(f.at(-1).p[h], f.at(-4).p[h]) < 0.003);
  }
});
test('natural: Schleife bleibt geschlossen, plant bleibt exakt, cycles wiederholt den Schritt', () => {
  const r = run(
    'figure h 1.75\nclip a 4 loop\ngait walk cycles 4\nnatural\nclip b 2\narm.r.abd 0:9 .4:80 1.4:80 2:9\nplant foot.lr\nnatural',
  );
  assert.equal(issues(r), '');
  const S = r.S[0],
    h = r.M.by.head.i;
  const d = Math.hypot(...S.frames[0].W[h].map((v, i) => v - S.frames[30].W[h][i]));
  assert.ok(d > 1e-3, 'Zyklen unterscheiden sich');
  const f = r.M.by['foot.l'];
  for (const F of r.S[1].frames) assert.ok(Math.hypot(...F.p[f.i].map((v, i) => v - f.rest[i])) < 1e-3);
});
test('Mensch setzt sich, sitzt und steht auf: Naht passt, Haende bleiben auf den Beinen, jede Groesse und Haltung', () => {
  for (const f of ['h 1.2', 'h 1.8', 'h 2.4', 'h 1.8\nstance hunch 25 low .1']) {
    const M = load(
        `figure ${f}\nclip a 2\nsit\nclip b 6 loop\nsit stay look 1\nclip c 1.8\nsit back\nclip d 5 loop\nidle`,
      ),
      S = solveAll(M),
      P = (k, t) => S[k].frames.at(t).p,
      far = (a, b) => Math.max(...M.nodes.filter(n => n.fig).map(n => dist(a[n.i], b[n.i])));
    for (const x of S) assert.match(check(M, x).text, /^OK/, f + ' ' + x.name);
    assert.ok(far(P(0, -1), P(1, 0)) < 0.03 && far(P(1, 0), P(2, 0)) < 0.03, 'Nahtstellen ' + f);
    assert.ok(P(0, -1)[M.by.hips.i][1] < 0.7 * P(0, 0)[M.by.hips.i][1]);
  }
  assert.throws(() => run('figure h 1.8\nclip a 2\nsit seat 2'), /sit seat/);
});
test('Stolperstellen frischer Agenten: nackte Geschwindigkeit, Zahnrad ohne hinge, Ausblenden der ik, passende Schrittdauer', () => {
  assert.equal(issues(run('figure\nclip w 1 loop\ngait walk 1.3 travel')), '');
  const g = run(
    'ground off\npart Base box .02,.02,.02 at 0,0,-.2\npart C cyl .01,.02 at 0,0,-.05 axis z hinge z\npart A gear .04,.016,12 < C at 0,0,0 axis z\npart B gear .08,.016,24 < Base at .12,0,0 axis z meshes A\nclip c 4 loop\nC 0:0 4:720 lin',
  );
  assert.equal(issues(g), '');
  assert.ok(Math.abs(g.S[0].frames[30].S[g.M.by.B.i].v + g.S[0].frames[30].S[g.M.by.C.i].v / 2) < 0.01);
  const e = run(
    'figure\nclip c 3\nik hand.l 0:.35,1.3,.25 1:.35,1.3,.25 pole .5,-.8,-.6 fade .6\nelbow.l.flex 0:8',
  );
  assert.doesNotMatch(issues(e), /elbow\.l\.abd/);
  assert.match(
    issues(run('beast dog h .55\nclip w .9 loop\ngait walk speed 1')),
    /same speed in \.?0?\.\d+s/,
  );
});
test('Spielbewegungen: Schleichen, rueckwaerts, seitwaerts, Block, Ausweichen, Zauber, Aufheben ohne Befund', () => {
  const r = run(
    'figure\nclip a 1.4 loop\ngait sneak\nclip b 1.1 loop\ngait walk back travel\nclip c .7 loop\ngait run back\nclip d .8 loop\ngait strafe left travel\nclip e .8 loop\ngait strafe right\nclip f 1.2\nblock\nclip g .9\ndodge back\nclip h .9\ndodge left\nclip i .9\ndodge right\nclip j 1.8\ncast\nclip k 2.2\npickup\nclip l 2.2\npickup hand l',
  );
  assert.equal(issues(r), '');
  const h = r.M.by.hips.i,
    p = (i, t) => r.S[i].frames.at(t).p[h];
  assert.ok(p(1, -1)[2] < -0.9);
  assert.ok(p(3, -1)[0] > 0.45);
  assert.ok(Math.abs(p(6, -1)[2] - p(6, 0)[2] + 0.9) < 0.03);
  assert.ok(Math.abs(p(7, -1)[0] - 0.6) < 0.02 && Math.abs(p(8, -1)[0] + 0.6) < 0.02);
  const y = Math.min(...r.S[10].frames.map(f => f.p[r.M.by['hand.r'].i][1]));
  assert.ok(y < 0.26 && y > 0.1, 'Hand am Boden ' + y);
  assert.throws(() => run('figure\nclip a 1\ndodge back distance 2'), /dodge distance/);
  assert.throws(() => run('figure\nclip a 1\ngait strafe'), /left\|right/);
});
test('Aufheben mit breitem Stand: Knie bleiben ueber den Zehen', () => {
  for (const h of ['r', 'l'])
    assert.equal(
      run(`figure\nstance hunch 14 low .045 guard .7\nclip a 2\npickup hand ${h}`).R[0].problems.length,
      0,
    );
});
test('Textfeedback: Hinweise treffen Steifes und schweigen bei fertigen Bausteinen, tell erzaehlt die Bewegung', () => {
  const tips = (r, i = 0) => check(r.M, r.S[i]).tips.map(t => t.split(' ')[0] + ' ' + t.split(' ')[1]);
  const a = run(
    'figure h 1.8\nclip schlag 1\narm.r.flex 0:0 .3:0 .4:95 1:95\nclip weich 1.4\nidle\n+hips.z .3:0 .55:.07 1.3:0\narm.r.flex 0:0 .35:-28 .55:95 .7:104 1.3:0\nelbow.r.flex 0:10 .4:60 .6:8 .75:14 1.4:10\n+spine1.turn .1:0 .35:-8 .5:10 1.3:0\n+head.flex 0:0 .3:6 1.3:0\nclip gang 1 loop\ngait walk',
  );
  for (const k of ['NO WINDUP', 'STIFF trunk', 'STIFF head'])
    assert.ok(tips(a).includes(k), k + ' ' + tips(a));
  assert.deepEqual(tips(a, 1), []);
  assert.deepEqual(tips(a, 2), []);
  const line = /`\+(spine1\.\w+) ([^`]+)`/.exec(
    check(a.M, a.S[0]).tips.find(t => t.startsWith('STIFF trunk')),
  );
  const b = run(`figure h 1.8\nclip schlag 1\narm.r.flex 0:0 .3:0 .4:95 1:95\n+${line[1]} ${line[2]}`);
  assert.ok(!tips(b).includes('STIFF trunk'), 'eingesetzte Zeile hilft');
  for (const src of [
    'beast cat\nclip a 1.6\njump\nclip b 1.8\nswipe sit taps 3',
    'beast horse\nclip a 4\nlie\nclip b 1.05 loop\ngait walk',
    'beast dragon\nclip a 2.6\nswipe high\nclip b 2.6\ntakeoff',
    'figure h 1.8\nclip a 1.2\nstrike slash\nclip b 2.9\npickup\nclip c 5 loop\nidle',
  ]) {
    const r = run(src);
    r.S.forEach((_, i) => assert.deepEqual(tips(r, i), [], src + i));
  }
  const k = run(readFileSync(new URL('../examples/crate.rig', import.meta.url), 'utf8')),
    t = tell(k.M, k.S[0], 5);
  assert.match(t, /leans forward \d+°/);
  assert.match(t, /hands at floor in front/);
  assert.match(t, /crate [^;]*touches hand/);
  assert.match(t, /crate [^;]*touches shelf/);
  assert.ok(t.length < 900, t.length);
  const m = run(
    'part a box .2,.2,.2 at 0,.1,0\npart b box .1,.6,.1 at 0,.5,0 < a hinge x -90..90\nclip c 1\nb 0:0 1:45',
  );
  assert.match(tell(m.M, m.S[0]), /b 45/);
});
test('Gehen und Rennen treffen die gemessenen Werte, ohne Hinweis und bei jedem Tempo ohne Befund', () => {
  const r = run(
    'figure\n' +
      [
        [0.7, 1.35],
        [1, 1.2],
        [1.3, 1.05],
        [1.6, 0.92],
      ]
        .map(([v, t], i) => `clip w${i} ${t} loop\ngait walk speed ${v}`)
        .join('\n') +
      '\n' +
      [
        [1.5, 0.76],
        [2.2, 0.72],
        [3, 0.7],
      ]
        .map(([v, t], i) => `clip r${i} ${t} loop\ngait run speed ${v}`)
        .join('\n'),
  );
  assert.equal(issues(r), '');
  assert.deepEqual(
    r.R.flatMap(x => x.tips),
    [],
  );
  const S = r.S[1],
    p = (f, n) => f.p[r.M.by[n].i],
    y = S.frames.map(f => p(f, 'hips')[1]),
    x = S.frames.map(f => p(f, 'hips')[0]),
    R = a => Math.max(...a) - Math.min(...a);
  assert.ok(R(y) > 0.02 && R(y) < 0.035 && R(x) > 0.035 && R(x) < 0.07, `${R(y)} ${R(x)}`);
  const d = (a, b) => dist(a, b),
    knee = S.frames.map(f => {
      const h = p(f, 'leg.l'),
        k = p(f, 'knee.l'),
        a = p(f, 'foot.l');
      return d(h, a) / (d(h, k) + d(k, a));
    });
  assert.ok(Math.max(...knee) > 0.995);
}); // Knie im Gehen einmal fast gestreckt
test('Gang-Hinweise nennen Messwert, Sollwert und Korrektur', () => {
  const t = s => run('figure\nclip c ' + s).R[0].tips.join('\n');
  assert.match(t('1.1 loop\ngait walk sway .2'), /STIFF hips shift sideways .*people at .*: sway 1/);
  assert.match(t('1.1 loop\ngait walk bounce 3'), /EXAGGERATED hips rise/);
  assert.match(t('.6 loop\ngait walk speed .7'), /TEMPO .*pattering.*set the clip to 1\.\d+s/);
  assert.match(t('1.1 loop\ngait walk\nhips.turn 0:0'), /STIFF hips turn/);
  assert.equal(t('1.1 loop\ngait walk\narm.lr.flex 0:60'), '');
  assert.equal(t('1.2 loop\ngait walk back'), '');
});
test('Rueckwaerts gehen und seitwaerts folgen den Messwerten', () => {
  const M = load(
      'figure h 1.75\nclip back 1.2 loop\ngait walk back\nclip side 1.1 loop\ngait strafe left\nclip hop .62 loop\ngait strafe right',
    ),
    S = solveAll(M),
    y = (s, n) => s.frames.map(f => f.p[M.by[n].i][1]),
    rng = a => Math.max(...a) - Math.min(...a);
  for (const s of S)
    assert.equal(
      check(M, s).issues?.length ?? (check(M, s).text.startsWith('OK') ? 0 : 1),
      0,
      check(M, s).text,
    );
  assert.ok(rng(y(S[0], 'foot.l')) < 0.11, 'rueckwaerts gehen: Fuesse bleiben flach');
  assert.ok(rng(y(S[2], 'hips')) > 0.1, 'Galopp federt');
  assert.ok(rng(y(S[1], 'hips')) < 0.08, 'Seitschritt bleibt ruhig');
});
test('Stile des Gehens: Staerke 0 ist der normale Gang, Staerke 1 zeigt die gemessene Haltung', () => {
  const run = s => {
    const M = load(`figure h 1.75\nclip x 1.4 loop\ngait walk speed .8 ${s}`),
      S = solveAll(M)[0],
      p = (n, k) => S.frames.reduce((a, f) => a + f.p[M.by[n].i][k], 0) / S.frames.length;
    return { S, M, lean: p('head', 2) - p('hips', 2), hands: p('hand.l', 2) - p('hips', 2) };
  };
  const n = run(''),
    z = run('style zombie 1'),
    o = run('style old'),
    nul = run('style old 0');
  assert.ok(z.hands > n.hands + 0.4, 'Zombie streckt die Arme vor');
  assert.ok(o.lean > n.lean + 0.15, 'alt geht gebeugt');
  assert.ok(Math.abs(nul.lean - n.lean) < 0.005);
  assert.throws(() => run('style merry'), /style old\|/);
  assert.throws(() => load('figure h 1.75\nclip x 1 loop\ngait run style old'), /unknown "style"/);
  for (const k of ['old 1', 'drunk 1 cycles 4', 'angry 1', 'sad 1', 'proud 1', 'zombie 1']) {
    const T = { old: 1.8, drunk: 4.9, angry: 0.88, sad: 1.47, proud: 1.25, zombie: 1.47 }[k.split(' ')[0]],
      M = load(`figure h 1.75\nclip x ${T} loop\ngait walk style ${k}`),
      t = check(M, solveAll(M)[0]).text;
    assert.ok(t.startsWith('OK'), k + t);
  }
});
test('eleven more walking styles: clean, limp mirrors, tiptoe keeps the heels up', () => {
  const run = (o, T) => {
    const M = load(`figure h 1.75\nclip x ${T} loop\ngait walk ${o}`),
      S = solveAll(M)[0];
    return { M, S, c: check(M, S), y: (n, i = 1) => S.frames.map(f => f.p[M.by[n].i][i]) };
  };
  for (const [k, T] of Object.entries({
    happy: 1.15,
    heavy: 1.25,
    tiptoe: 1.2,
    march: 1.1,
    robot: 1,
    limp: 1.3,
    'limp.r': 1.3,
    crouch: 1.2,
    highknees: 1.5,
    cane: 1.45,
    dark: 1.15,
    rushed: 0.78,
  })) {
    const r = run('style ' + k, T);
    assert.ok(r.c.text.startsWith('OK'), k + r.c.text);
    assert.match(r.c.info.join(), new RegExp('reads as ' + k.split('.')[0]));
  }
  const top = (r, n) => Math.max(...r.y(n)),
    l = run('style limp.l', 1.3),
    r = run('style limp.r', 1.3);
  assert.ok(
    Math.abs(top(l, 'foot.l') - top(r, 'foot.r')) < 0.005 &&
      Math.abs(top(l, 'foot.r') - top(r, 'foot.l')) < 0.005,
  );
  assert.ok(top(l, 'foot.r') - top(l, 'foot.l') > 0.015);
  assert.ok(
    Math.min(...run('style tiptoe', 1.2).y('foot.l')) >
      Math.min(...run('speed .74', 1.2).y('foot.l')) + 0.012,
  );
});
test('mood in words: keyed walks are read, lost styles get a fix that works', () => {
  const text = (T, o, k = '') => {
    const M = load(`figure h 1.75\nclip x ${T} loop\ngait walk ${o}\n${k}`);
    return check(M, solveAll(M)[0]).text;
  };
  assert.doesNotMatch(text(1.1, ''), /reads as|MOOD/);
  assert.match(text(1.5, 'speed .75', '+head.flex 0:28\n+spine1.flex 0:5'), /reads as sad/);
  const t = text(1.5, 'style angry', '+head.flex 0:20');
  assert.match(t, /MOOD reads as sad, not angry/);
  const T = +t.match(/set the clip to ([\d.]+)s/)[1];
  assert.ok(Math.abs(T - 0.88) < 0.05, t);
  assert.match(text(T, 'style angry', '+head.flex 0:20'), /reads as angry/);
  const g = text(1.5, 'style sad', '+head.flex 0:-35'),
    f = g.match(/add `(\+head\.flex 0:\d+)`/)[1];
  assert.match(text(1.5, 'style sad', '+head.flex 0:-35\n' + f), /reads as sad/);
});
test('natural 1 with cycles: steps differ, feet and loop seam stay exact, feedback counts single steps', () => {
  const run = (o, k = '') => {
      const M = load(`figure h 1.75\nclip x 4.4 loop\ngait walk cycles 4 ${o}\n${k}`),
        S = solveAll(M)[0];
      return { M, S, c: check(M, S), p: (n, i) => S.frames[i].p[M.by[n].i] };
    },
    a = run(''),
    b = run('', 'natural 1'),
    n = a.S.frames.length - 1,
    q = Math.round(n / 4);
  const d = (r, k, i, j) => Math.hypot(...r.p(k, i).map((x, m) => x - r.p(k, j)[m]));
  assert.ok(d(a, 'hand.l', 5, 5 + q) < 0.02 && d(b, 'hand.l', 5, 5 + q) > 0.02);
  assert.ok(d(b, 'hand.l', 0, n) < 1e-6);
  for (let i = 0; i <= n; i += 7)
    assert.ok(Math.hypot(...a.p('foot.l', i).map((x, m) => x - b.p('foot.l', i)[m])) < 0.002);
  assert.ok(b.c.text.startsWith('OK'));
  assert.equal(b.c.tips.length, 0, b.c.text);
});
test('ik foot am Boden hält die Sohle auch in tiefer Hocke waagerecht und nennt die Grenze', () => {
  const src = line => `figure h 1.75\nclip c 2\nidle\n+hips.y 0:0 1:-.55 2:0\n${line}`,
    { M } = run('figure h 1.75\nclip c 1\nidle'),
    at = c => M.by['foot.' + c].rest.map(v => v.toFixed(3)).join(),
    r = run(src(`ik foot.l 0:${at('l')} 2:${at('l')}\nik foot.r 0:${at('r')} 2:${at('r')}`)),
    f = r.S[0].frames[Math.round(r.S[0].frames.length / 2)],
    up = qrot(f.W[r.M.by['foot.l'].i], [0, 1, 0]);
  assert.ok(up[1] > 0.995, `${up}`);
  assert.match(issues(r), /LIMIT foot\.lr\.flex .*hips too low/);
  assert.doesNotMatch(issues(r), /FLOOR (foot|toe)/);
});
