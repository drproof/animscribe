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
  const g = r(s),
    H = C.head ? 'head' : C.spine ? 'spine' : 'body';
  const has = k => !!C[k],
    A = Object.keys(C).filter(k => /^arm/.test(k)),
    arm1 = A.find(k => /\.r$/.test(k)) ?? A[0],
    tail = Object.keys(C).find(k => /^tail/.test(k)),
    two = B.legs.length === 2;
  const all2 = arm1 ? arm1.replace(/\.r$/, '.lr') : H,
    F2 = B.legs.filter(c => c.name.startsWith('leg1')).length ? 'leg1' : 'leg';
  const J = B.J,
    pt = c => c.tip.map(v => 100 * v),
    rt = c => J[c.joints[0]].rest.map(v => 100 * v),
    al = arm1 ? 100 * Math.hypot(...C[arm1].tip.map((v, k) => v - J[C[arm1].joints[0]].rest[k])) : 0;
  const hd = C.head && pt(C.head),
    sh = arm1 && rt(C[arm1]),
    L1 = C['leg1.r'],
    p3 = (x, y, z) => [x, y, z].map(r).join();
  const T = {
    ...(C.head && {
      fress: `0 rest\n1 head.to=${p3(0, 0, hd[2] + 0.05 * s)}\n2.5 hold\n3.3 rest`,
      trink: `0 rest\n1 crouch:.4 head.to=${p3(0, 0.03 * h, hd[2])}\n2.5 hold\n3.3 rest`,
      schnapp: `0 rest\n.6 head.to=${p3(0.15 * s, hd[1], hd[2])} hit\n1 hold\n1.6 rest`,
      hochseh: `0 rest\n.8 head.to=${p3(0, hd[1] + 0.15 * s, hd[2])}\n1.6 hold\n2.4 rest`,
    }),
    ...(arm1 && {
      heb0: `0 rest\n.9 ${arm1}.to=${p3(sh[0], 0, sh[2] + 0.25 * h)}\n1.4 hold\n2.2 rest`,
      heb1: `0 rest\n.9 crouch:.6 ${arm1}.to=${p3(sh[0], 0, sh[2] + 0.25 * h)}\n1.4 hold\n2.2 rest`,
      heb2: `0 rest\n.9 body=0,${r(-h * 0.35)},0,0,25 ${arm1}.to=${p3(sh[0], 0, sh[2] + 0.3 * h)}\n1.4 hold\n2.2 rest`,
      heb3: `0 rest\n.9 ${arm1}.to=${p3(sh[0], 0.3 * h, sh[2] + 0.3 * h)}\n1.4 hold\n2.2 rest`,
      knopf: `0 rest\n.6 ${arm1}.to=${p3(sh[0], sh[1], sh[2] + 0.9 * al)}\n1 hold\n1.5 rest`,
      fern: `0 rest\n.6 ${arm1}.to=${p3(sh[0], sh[1] - 0.2 * al, sh[2] + 1.3 * al)}\n1 hold\n1.5 rest`,
      hoch: `0 rest\n.6 ${arm1}.to=${p3(sh[0], sh[1] + 1.1 * al, sh[2])}\n1 hold\n1.5 rest`,
      quer: `0 rest\n.6 ${arm1}.to=${p3(-sh[0] * 1.5, sh[1] - 0.1 * al, sh[2] + 0.6 * al)}\n1 hold\n1.5 rest`,
      seite: `0 rest\n.6 ${arm1}.to=${p3(sh[0] * 1 + Math.sign(sh[0]) * 1.25 * al, sh[1], sh[2])}\n1 hold\n1.5 rest`,
    }),
    ...(L1 && {
      pfote: `0 rest\n.6 leg1.r.to=${p3(100 * L1.foot[0], 0.5 * h, 100 * L1.foot[2] + 0.3 * h)}\n1.2 hold\n1.8 rest`,
      scharr: `0 rest\n.4 leg1.r.to=${p3(100 * L1.foot[0], 0.15 * h, 100 * L1.foot[2] + 0.3 * h)}\n.6 leg1.r.to=${p3(100 * L1.foot[0], 0.02 * h, 100 * L1.foot[2] - 0.2 * h)}\n.9 rest`,
    }),
  };
  for (const [k, w] of Object.entries(T)) {
    if (what && !what.includes(k)) continue;
    const src = `creature from m.glb\nclip T${w.startsWith('LOOP') ? ' ' + w.slice(5).replace('\n', ' loop\n') : '\n' + w}`;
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
