import { bodies } from './bodies.mjs';
const root = '../..';
const { openBody, checkBody } = await import(root + '/src/any/tools.js');
const { loadBody } = await import(root + '/src/any/body.js');
const only = process.argv[2]?.split(','),
  what = process.argv[3]?.split(',');
for (const [n, f] of Object.entries(bodies)) {
  if (only && only[0] !== '' && !only.includes(n)) continue;
  const glb = f();
  let B;
  try {
    B = loadBody(glb, {});
  } catch (e) {
    console.log(n, 'LOAD', e.message);
    continue;
  }
  const s = Math.round(100 * B.size),
    T = {
      vor: `0 rest\n~ at=0,${s}`,
      rueck: `0 rest\n~ at=0,${-s}`,
      seit: `0 rest\n~ at=${Math.round(s / 2)},0`,
      dreh: '0 rest\n~ face=90',
      bogen: `0 rest\n~ at=${Math.round(s / 2)},${s} face=60\n+.5 hold`,
      kurz: `0 rest\n~ at=0,${Math.round(s / 5)}`,
      loop: 'GO',
      schnell: 'GO trot',
      huepf: `go hop\n0 rest\n~ at=0,${s}`,
      renne: `go run\n0 rest\n~ at=0,${3 * s}\n+.4 hold`,
      rennloop: 'GO run',
      renntempo: 'GO walk speed ' + Math.round(100 * 0.9 * Math.sqrt(9.8 * B.tall)),
      renn2: `0 rest\n${((3 * s) / 100 / (0.8 * Math.sqrt(9.8 * B.tall))).toFixed(2)} at=0,${3 * s}\n+.4 hold`,
    };
  if (what?.[0] === 'info')
    console.log(
      n,
      'size',
      s,
      'tall',
      B.tall.toFixed(2),
      'legs',
      B.legs.map(c => c.name + ':' + c.len.toFixed(2)).join(' '),
    );
  for (const [k, r] of Object.entries(T)) {
    if (what && !what.includes(k)) continue;
    const t0 = Date.now(),
      src = `creature from m.glb\nclip T${r.startsWith('GO') ? ' loop\ngo ' + (r.slice(3) || 'walk') + '\nposes\n0 rest\n2 rest' : '\nposes\n' + r}`;
    try {
      const { B, clips } = openBody(src, () => glb),
        c = checkBody(B, clips[0]);
      console.log(
        `${c.problems.length ? '✗' : '✓'} ${n} ${k} ${clips[0].times.at(-1).toFixed(2)}s`,
        c.problems.map(p => p.slice(0, +process.env.W || 110)).join(' | '),
        Date.now() - t0 > 8000 ? Date.now() - t0 + 'ms' : '',
      );
    } catch (e) {
      console.log('E', n, k, process.env.S ? e.stack.slice(0, 500) : e.message.slice(0, 160));
    }
  }
}
