import { bodies } from './bodies.mjs';
const { openBody, checkBody } = await import('../../src/any/tools.js');
const { loadBody } = await import('../../src/any/body.js');
const only = process.argv[2]?.split(','),
  what = process.argv[3]?.split(',');
for (const [n, f] of Object.entries(bodies)) {
  if (only && only[0] !== '' && !only.includes(n)) continue;
  const glb = f();
  const B = loadBody(glb, {}),
    C = B.chains,
    s = 100 * B.size,
    h = 100 * B.tall,
    r = v => Math.round(v * 10) / 10;
  const arm = Object.keys(C).find(k => /^(arm|wing|tentacle)/.test(C[k].kind)),
    leg = B.legs[0]?.name;
  const T = {
    duck: `0 rest\n~ crouch\n+.4 hold\n~ rest`,
    streck: `0 rest\n~ rise\n+.3 hold\n~ rest`,
    sprung: `0 rest\n~ crouch:.6\n~ body=0,${r(0.35 * h)}\n~ crouch:.4\n~ rest`,
    weit: `0 rest\n~ crouch:.6\n~ at=0,${r(0.5 * s)} body=0,${r(0.3 * h)}\n~ at=0,${r(0.9 * s)} crouch:.4\n~ at=0,${r(0.9 * s)}`,
    neig: `0 rest\n~ body=0,0,0,0,12\n+.3 hold\n~ rest`,
    kipp: `0 rest\n~ body=0,0,0,0,0,10\n+.3 hold\n~ rest`,
    dreh: `0 rest\n~ body=0,0,0,20\n+.3 hold\n~ rest`,
    schieb: `0 rest\n~ body=${r(0.06 * s)},0,0\n+.3 hold\n~ rest`,
    tief: `0 rest\n~ body=0,${r(-0.15 * h)},0\n+.5 hold\n~ rest`,
    ...(C.head && {
      nick: `0 rest\n~ head=0,25\n~ head=0,-25\n~ head=0,25\n~ rest`,
      schau: `0 rest\n~ head=40,0\n+.4 hold\n~ head=-40,0\n+.4 hold\n~ rest`,
      schnueff: `0 rest\n~ head=0,-40 body=0,${r(-0.1 * h)},0\n+.5 hold\n~ rest`,
    }),
    ...(C.tail && {
      wedel: `0 rest\n3 hold\nwave tail 25 side .3-2.7`,
      schwanz: `0 rest\n~ tail=0,30\n+.3 hold\n~ rest`,
    }),
    ...(leg && {
      heb: `0 rest\n~ ${leg}=0,25\n+.4 hold\n~ rest`,
      stampf: `0 rest\n~ ${leg}=0,30\n.15 hold\n~ rest`.replace('.15 hold', '+.15 hold'),
    }),
    lauf: `0 rest\n~ at=0,${r(s)}\n+.4 hold\n~ at=0,${r(s)} crouch:.5\n+.3 hold\n~ at=0,${r(s)}`,
    atmen: '0 rest\n4 hold\nlife 1',
    umkehr: `0 rest\n~ at=0,${r(s)}\n~ at=0,${r(s)} face=180\n~ at=0,0 face=180`,
    stand: 'LOOP',
  };
  for (const [k, w] of Object.entries(T)) {
    if (what && !what.includes(k)) continue;
    const src = `creature from m.glb\nclip T${w === 'LOOP' ? ' 4 loop\nlife 1' : '\n' + w}`;
    try {
      const { B, clips } = openBody(src, () => glb),
        c = checkBody(B, clips[0]);
      console.log(
        `${c.problems.length ? '✗' : '✓'} ${n} ${k} ${clips[0].times.at(-1).toFixed(2)}s`,
        c.problems.map(p => p.slice(0, +process.env.W || 130)).join(' | '),
      );
    } catch (e) {
      console.log('E', n, k, process.env.S ? e.stack.slice(0, 500) : e.message.slice(0, 160));
    }
  }
}
