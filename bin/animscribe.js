#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { verifyFile } from './verify.js';
import { brief, plain, proved } from '../src/prove.js';
import { spawn } from 'node:child_process';
import { basename, dirname, join, resolve } from 'node:path';
import { load, solveAll } from '../src/index.js';
import { check, look } from '../src/check.js';
import { readExpect } from '../src/parse.js';
import { tell } from '../src/feel.js';
import { writeGLB, appendAnims } from '../src/gltf.js';
import { godotAnims } from '../src/godot.js';
import { sheet, drawables, bounds, render, VIEWS } from '../src/render.js';
import { fixClips, fixReport } from '../src/fix.js';
import { mendReport } from '../src/mend.js';
import { mendFast } from '../src/mendfast.js';
import { hasPattern, pickMotions } from '../src/pick.js';
import { viewerHTML } from '../src/viewer.js';
import { pathTable } from '../src/table.js';
import { bodyCommand, isStrange } from '../src/any/command.js';
import { loadBare, checkBare, takeClips, listClips, listBones, poseSheet } from '../src/bare.js';

// Die kurze Hilfe reicht für fast alles: Agenten rufen sie auf, auch wenn die Anleitung schon alles sagt
const SHORT = `animscribe guide pose   a new motion for a person or two-legged figure: this one page is all you need (any other body: guide body)
animscribe pose   figure.glb   what the figure is, and the head of your file
animscribe fix    f.rig   check, and writes in the small changes that help
animscribe check  f.rig|out.glb [-e "hand.l touches Box 1.2"]   the full report
animscribe sheet  f.rig|out.glb [CLIP] [--views side,front,3/4,top,back] [--times 0,.5,1 | --cols 8] [--focus hand.l,head] [-o x.png]   the picture
animscribe export f.rig [CLIP] --keep -o out.glb   the figure's own file with the clip added
animscribe tell   f.rig [CLIP]   the motion in words
all commands: animscribe help all`;
const HELP = `animscribe select file.rig CLIP [-o DIR] [--horizontal]   rank checked exports
animscribe variants file.rig CLIP -o DIR   three readings of one poses table, same key times
animscribe build/export --verify reopens the written file and checks expectations
animscribe check  file.rig [clip ...] [-e "hand.l touches Box 1.2" ...]   feedback only; without clip names just your own clips, not those of "motions from"
animscribe build  file.rig [-o dir] [--video] [--godot]   .glb, .png sheet, .html viewer, .mp4 (needs ffmpeg), one .tres per clip
animscribe export file.rig [clip ...] [-o out.glb] [--keep] [--parts]   the character's own file plus just these clips, nothing else changed; --keep = with its old animations, --parts = with your parts
animscribe tell   file.rig [clip ...] [--moments 7]   the motion in words: where hips, chest, gaze, hands, feet and loads are at the key moments
animscribe sheet  file.rig [clip] [--views 3/4,side,front,top,back] [--times 0,.5,1 | --cols 6] [--focus PART,PART] [-o out.png]   focus = close-up that follows the parts; fewer times = larger pictures
animscribe look   file.rig t1,t2 [clip] [name ...]   positions in space
animscribe trace  file.trace [-o file.rig]   optional: joints read off pictures of a real movement become a clip, see guide trace
animscribe points model.glb|model.obj|f.bones [--height CM] [--faces -z] [--focus hand.l:14] [-o x.png]   a model without a skeleton: pictures with a ruler, to read off its joints
animscribe rig    f.bones [-o out.glb]   optional: these joints become skeleton and skin of the model, see guide rig
animscribe guide [pose|body|check|figure|creatures|machines|trace|rig|motion]   format reference; a new motion for a person or two-legged character: read only guide pose; for any other body (snake, bird, spider, octopus, machine): read only guide body
You write the motion yourself, no .rig file:
animscribe clips  motions.glb [word]        names and lengths
animscribe pose   figure.glb [CLIP@SECONDS ...]   the character in five lines (size, reach, weapon, clips, start pose) and the head of a new clip; with CLIP@SECONDS that pose as a row
animscribe bones  figure.glb        which bone is hips, arm.l, elbow.l ... and where it rests
animscribe path   any.glb CLIP ... [--step .1] [--of hips,hand.r,knee.l.bend,Box]        where hips, feet, hands, head and things are over time, as a table
animscribe take   figure.glb motions.glb CLIP ... [-o out.glb] [--fps 60] [--calm .02]   these clips on your figure, every track with all frames; --calm = smooth tiny jolts over so many seconds, 0 = off
animscribe fix    f.rig [CLIP ...]                        tries the lines check proposes for a poses table and keeps what helps; old version in f.rig.old
animscribe fix    out.glb [CLIP ...] [-o fixed.glb]        repairs by itself what needs no decision: sliding feet, arms in the body, jumps, jolts; prints only what is left for you
animscribe check  out.glb [CLIP] [-e "hand.l touches Box 1.2" ...] [--part "Table box 1.2,.7,.6 at 0,.35,1.7" ...] [--like motions.glb:CLIP,CLIP] [--base figure.glb]
              any finished GLB; --part = fixed things that are not in the file (or --part scene.txt with one line per part), --like = the clips you started from (finds jerks), --base = is the figure still the same; if it already has this clip, also what changed against the old one`;
const safe = n => n.replace(/[^\p{L}\p{N}_-]/gu, '_'); // auf jedem Betriebssystem gueltiger Dateiname
const args = process.argv.slice(2),
  flag = (n, d) => {
    const i = args.indexOf(n);
    return i < 0 ? d : args.splice(i, 2)[1];
  },
  bool = n => {
    const i = args.indexOf(n);
    return i >= 0 && !!args.splice(i, 1);
  };
const asks = [];
while (args.includes('-e')) asks.push(flag('-e'));
const parts = [];
while (args.includes('--part')) {
  const v = flag('--part');
  // Statt vieler Zeilen auch eine Datei mit einem Teil je Zeile
  if (/\.(txt|rig)$/.test(v ?? ''))
    parts.push(
      ...readFileSync(v, 'utf8')
        .split(/\r?\n/)
        .map(l =>
          l
            .replace(/#(?![0-9a-fA-F]{6}\b).*$/, '')
            .trim()
            .replace(/^part\s+/, ''),
        )
        .filter(Boolean),
    );
  else parts.push(v);
}
const out = flag('-o'),
  like = flag('--like'),
  base0 = flag('--base'),
  fps = flag('--fps'),
  calm = flag('--calm'),
  stepArg = flag('--step'),
  of = flag('--of'),
  ownViews = flag('--views')?.split(','),
  views = ownViews ?? ['3/4', 'side', 'front'],
  height = flag('--height'),
  faces = flag('--faces'),
  up = flag('--up'),
  texture = flag('--texture'),
  colsArg = flag('--cols'),
  cols = colsArg === undefined ? undefined : +colsArg,
  moments = +(flag('--moments') ?? 7),
  at = flag('--times')?.split(',').map(Number),
  focus = flag('--focus')?.split(','),
  verify = bool('--verify'),
  video = bool('--video'),
  keep = bool('--keep'),
  godot = bool('--godot'),
  withParts = bool('--parts'),
  [cmd, file, ...rest] = args;
try {
  if (cmd === 'guide') {
    // Choose by the same import capabilities used by the CLI. Never guess
    // which model to read in a directory with several inputs or exports.
    const models = file ? [] : readdirSync('.', { withFileTypes: true })
      .filter(e => e.isFile() && /\.glb$/i.test(e.name));
    const auto = /\.glb$/i.test(file ?? '') ? file : models.length === 1 ? models[0].name : null;
    if (!file && !auto) {
      console.log(`Have a GLB? Run animscribe guide model.glb to select one guide by skeleton.
To explicitly use general chains: animscribe guide body model.glb
Built-in person: animscribe guide pose
Built-in animal: animscribe guide creatures
No skeleton: animscribe guide rig
Only checking an existing animation: animscribe guide check
Use the matching guide only. Stop editing when checks pass.`);
      process.exit();
    }
    if (auto || (file === 'body' && /\.glb$/i.test(rest[0] ?? ''))) {
      const { loadBody, describe } = await import('../src/any/tools.js');
      const model = auto ?? rest[0], bytes = readFileSync(model);
      if (auto) {
        const { knownBeast, beastStart } = await import('../src/any/known.js');
        const beast = knownBeast(bytes);
        if (beast) {
          console.log(beastStart(basename(model), beast).join('\n'));
          process.exit();
        }
        if (!isStrange('pose', model, bytes)) {
          console.log(poseSheet(bytes, [], model).join('\n'));
          process.exit();
        }
      }
      const B = loadBody(bytes);
      if (B.rigid && B.J.length === 1) {
        console.log(`${basename(model)} has no skeleton. Use animscribe guide rig.`);
        process.exit();
      }
      console.log(describe(B, basename(model)).join('\n'));
      const chain = B.chains.head ?? Object.values(B.chains).find(c => !c.ground && !c.sub);
      const thing = Object.keys(B.things).find(n => /^[\w.-]+$/.test(n));
      let page = readFileSync(new URL('../guide/body.md', import.meta.url), 'utf8')
        .replace(/^Run .*once for chain and object names\. /m, '')
        .replace('model.glb', () => basename(model));
      if (thing && chain && B.legs.length) {
        // Leave some reach for the vertical drop and for the bend.
        const { dot, sub, mix } = await import('../src/math.js');
        const { lo, hi } = B.things[thing];
        const d = sub(mix(lo, hi, .5), B.J[chain.joints[0]].rest);
        const reach = Math.sqrt(Math.max(0, chain.len ** 2 - (hi[1] - B.J[chain.joints[0]].rest[1]) ** 2));
        const walk = [dot(d, B.left), dot(d, B.fwd) - .8 * reach].map(x => Math.round(100 * x));
        page = page.replace('at=0,60', () => 'at=' + walk.join(','));
      }
      if (!thing) page = page.replace('head.to=Fruit.top', 'head=15,-10').replace(/^expect .*\n/m, '');
      if (!B.legs.length) page = page.replace('1.5 at=0,60', '1.5 head=0,10');
      if (chain) page = page.replace(/\bhead\b/g, () => chain.name);
      else page = page.replace(/1\.5 [\s\S]*?\n\x60{3}/, '1.5 body=0,-2\n3 rest\n\x60\x60\x60');
      console.log(page.replace(/\bFruit\b/g, () => thing ?? 'Fruit'));
      process.exit();
    }
    if (file === 'body' && rest.includes('--full')) {
      console.log(readFileSync(new URL('../guide/body-full.md', import.meta.url), 'utf8'));
      process.exit();
    }
    const T = {
      pose: 1,
      body: 1,
      check: 1,
      figure: 1,
      creatures: 1,
      machines: 1,
      trace: 1,
      rig: 1,
      motion: 1,
    };
    if (file && !T[file]) throw new Error(`guide topics: ${Object.keys(T).join(' ')}`);
    for (const u of [file, ...rest].filter(k => T[k]).map(k => `../guide/${k}.md`))
      console.log(readFileSync(new URL(u, import.meta.url), 'utf8'));
    process.exit();
  }
  if (!cmd || !file || cmd === 'help' || args.includes('--help')) {
    console.log(file === 'all' || rest.includes('all') ? HELP : SHORT);
    process.exit(cmd ? 1 : 0);
  }
  if (cmd === 'trace') {
    const { traceRig } = await import('../src/trace.js');
    const o = out ?? file.replace(/\.\w+$/, '') + '.rig';
    if (resolve(o) === resolve(file))
      throw new Error('trace reads one file and writes another: animscribe trace move.trace -o move.rig');
    const R = traceRig(readFileSync(file, 'utf8'), p => readFileSync(resolve(dirname(file), p)));
    writeFileSync(o, R.src);
    console.log(R.notes.join('\n'));
    console.log(`wrote ${o}, an ordinary file for check, sheet, build and export`);
    process.exit();
  }
  if (cmd === 'points' || cmd === 'rig') {
    const { rigCommand } = await import('../src/rigcommand.js');
    process.exitCode = rigCommand(cmd, file, {
      out,
      views: ownViews,
      height,
      faces,
      up,
      texture,
      focus: focus?.join(','),
    });
    process.exit();
  }
  if (cmd === 'select') {
    const { select } = await import('./select.js');
    const names = rest.filter(x => x !== '--horizontal');
    if (names.length !== 1) throw Error('select needs one clip name');
    process.exitCode = select(file, names[0], out, rest.includes('--horizontal'));
    process.exit();
  }
  if (isStrange(cmd, file, readFileSync(file))) {
    process.exitCode = bodyCommand(cmd, file, rest, {
      out,
      views,
      cols,
      at,
      focus,
      keep,
      moments,
      step: stepArg && +stepArg,
      of: of?.split(','),
      asks,
      verify: verify ? verifyFile : null,
    });
    process.exit();
  }
  if (cmd === 'variants') {
    const { variants } = await import('./variants.js');
    variants(file, rest, out ?? 'out');
    process.exit();
  }
  if (cmd === 'clips') {
    const L = listClips(readFileSync(file), rest);
    console.log(L.join('\n') || 'no clip with that name');
    process.exit();
  }
  if (cmd === 'bones') {
    console.log(listBones(readFileSync(file)).join('\n'));
    process.exit();
  }
  if (cmd === 'pose') {
    console.log(poseSheet(readFileSync(file), rest, file).join('\n'));
    process.exit();
  }
  if (cmd === 'fix' && !/\.glb$/i.test(file)) {
    const was = readFileSync(file, 'utf8'),
      R = await mendFast(was, dirname(file), rest, p => readFileSync(resolve(dirname(file), p))),
      o = out ?? file;
    console.log(mendReport(R));
    if (R.src === was) console.log(`${file} stays as it is`);
    else {
      if (o === file) writeFileSync(file + '.old', was);
      writeFileSync(o, R.src);
      const A = was.split('\n');
      console.log(
        `wrote ${o}${o === file ? `, the version before is ${file}.old` : ''}. Changed lines:\n${R.src
          .split('\n')
          .filter(l => !A.includes(l))
          .map(l => '  ' + l)
          .join('\n')}`,
      );
    }
    process.exit(R.done.some(d => d.after.problems.length) ? 2 : 0);
  }
  if (cmd === 'fix') {
    const R = fixClips(readFileSync(file), rest, { parts, ...(fps && { fps: +fps }) }),
      o = out ?? file.replace(/\.glb$/i, '') + '_fixed.glb';
    writeFileSync(o, R.glb);
    console.log(fixReport(R).join('\n'));
    console.log(`wrote ${o}, everything else in it unchanged`);
    process.exit();
  }
  if (cmd === 'take') {
    const [from, ...clips] = rest;
    if (!from) throw new Error('use: animscribe take figure.glb motions.glb CLIP ... [-o out.glb]');
    const { results, glb } = takeClips(readFileSync(file), readFileSync(from), clips, {
        fps: +(fps ?? 60),
        ...(calm ? { calm: +calm } : {}),
        tell: (n, all) => console.error(`${n} of ${all} clips`),
        keep,
      }),
      o = out ?? 'take.glb';
    writeFileSync(o, glb);
    console.log(results.map(r => r.text).join('\n'));
    console.log(
      `wrote ${o}: your figure with ${clips.join(' ')}, every track at ${fps ?? 60} frames per second`,
    );
    process.exit();
  }
  if (cmd === 'path') {
    if (!/\.glb$/i.test(file))
      throw new Error('use: animscribe path any.glb CLIP ... [--step .1] [--of hips,hand.r]');
    if (stepArg !== undefined && !(+stepArg >= 0.01)) throw new Error('--step .01 or more, in seconds');
    const M = loadBare(readFileSync(file), { parts, clips: rest });
    if (M.clips.length > 8)
      throw new Error(`which clips? the file has: ${listClips(readFileSync(file)).join(', ')}`);
    console.log(
      `cm: x to its left, y up, z forward; * = foot on the floor${M.external.turned ? '; this figure faces -Z in its file, there x and z have the other sign' : ''}`,
    );
    for (const S of solveAll(M))
      console.log(pathTable(M, S, { names: of?.split(','), step: stepArg && +stepArg }));
    process.exit();
  }
  const isGlb = /\.glb$/i.test(file);
  if (cmd === 'check' && isGlb) {
    const m = like && /^(.*\.glb):(.+)$/i.exec(like);
    if (like && !m) throw new Error('use: --like motions.glb:CLIP,CLIP');
    const { M, results } = checkBare(readFileSync(file), {
      parts,
      clips: rest,
      asks,
      like: m && { file: readFileSync(m[1]), clips: m[2].split(',') },
      base: base0 && readFileSync(base0),
    });
    for (const r of results) {
      console.log(r.text);
      if (r.same) console.log('  ' + r.same);
    }
    if (M.external.turned)
      console.log(
        '  note: this character faces -Z in its file. All numbers here are for a figure facing +Z with its left at +X: a place x,y,z of the file is -x,y,-z here, in -e and --part too',
      );
    process.exit(results.some(r => r.problems.length) ? 2 : 0);
  }
  if (isGlb && !['sheet', 'tell', 'look'].includes(cmd))
    throw new Error(
      `${cmd} needs a .rig file; for a .glb there are check, path, tell, sheet, look, take and clips`,
    );
  const bad = views.find(v => !VIEWS[v]);
  if (bad) throw new Error(`unknown view "${bad}", allowed: ${Object.keys(VIEWS).join(' ')}`);
  if (cols !== undefined && !(cols >= 1 && cols <= 24)) throw new Error('--cols 1..24');
  let src = isGlb ? '' : readFileSync(file, 'utf8');
  if (hasPattern(src)) {
    const r = await pickMotions(
      src,
      dirname(file),
      ['check', 'tell', 'export', 'build'].includes(cmd) ? rest : cmd === 'sheet' ? rest.slice(0, 1) : [],
    );
    src = r.src;
    console.log(r.notes.join('\n'));
  }
  const M = isGlb
      ? loadBare(readFileSync(file), { parts })
      : load(src, p => readFileSync(resolve(dirname(file), p))),
    want = ['check', 'tell', 'export', 'build'].includes(cmd)
      ? rest
      : cmd === 'sheet'
        ? rest.slice(0, 1)
        : cmd === 'look'
          ? rest.slice(1, 2)
          : [],
    names = M.clips.map(c => c.name),
    lost = cmd === 'look' ? [] : want.filter(n => !names.includes(n));
  if (lost.length) throw new Error(`clip "${lost[0]}" not found: ${names.join(' ')}`);
  if (want.some(n => names.includes(n))) M.clips = M.clips.filter(c => want.includes(c.name)); // nur rechnen, was gefragt ist
  // Ohne Clipnamen prüft check nur die eigenen Clips, nicht die ganze Sammlung aus motions from
  const lib = M.clips.filter(c => c.source);
  if (cmd === 'check' && !want.length && lib.length && lib.length < M.clips.length)
    M.clips = M.clips.filter(c => !c.source);
  if (asks.length) for (const c of M.clips) c.expect = [...(c.expect ?? []), ...asks.map(a => readExpect(a))];
  const SS = solveAll(M),
    base = basename(file).replace(/\.\w+$/, '');
  const pick = n => SS.find(s => s.name === n) ?? (n ? null : SS[0]);
  if (cmd === 'look') {
    let r = rest.slice(1),
      S = pick(r[0]);
    if (S && r[0]) r = r.slice(1);
    const T = (rest[0] ?? '0').split(',').map(Number);
    if (T.some(Number.isNaN)) throw new Error('use: look file.rig t1,t2 [clip] [name ...]');
    console.log(look(M, S ?? SS[0], T, r));
  } else if (cmd === 'tell') {
    if (!(moments >= 2 && moments <= 40)) throw new Error('--moments 2..40');
    console.log(SS.map(s => tell(M, s, moments)).join('\n'));
  } else if (cmd === 'sheet') {
    const S = pick(rest[0]);
    if (!S) throw new Error(`clip "${rest[0]}" not found: ${SS.map(s => s.name).join(' ')}`);
    const o = out ?? `${base}.${safe(S.name)}.sheet.png`;
    writeFileSync(o, sheet(M, S, views, cols, at, focus));
    console.log(o);
  } else if (cmd === 'export') {
    const R = SS.map(s => check(M, s)),
      o = out ?? `${base}.export.glb`;
    if (!/\.glb$/i.test(o)) throw new Error('export writes one file: -o NAME.glb');
    if (R.length) console.log(R.map(r => brief(plain(r))).join('\n'));
    mkdirSync(dirname(o), { recursive: true });
    writeFileSync(o, M.external ? appendAnims(M.external, M, SS, keep, !withParts) : writeGLB(M, SS));
    console.log(
      `wrote ${o}: ${M.external ? `your file with ${keep ? 'its animations and ' : ''}the clip${SS.length > 1 ? 's' : ''}` : 'model and clips'} ${SS.map(s => s.name).join(' ')}${M.external ? `; mesh, skeleton and names unchanged${withParts ? ', your parts added' : ''}` : ''}`,
    );
    if (verify && verifyFile(o, SS, {}, M)) process.exitCode = 2;
    if (R.some(r => r.problems.length)) process.exitCode = 2;
  } else if (cmd === 'check' || cmd === 'build') {
    const R = SS.map(s => check(M, s)),
      dir0 = dirname(file),
      rep = (
        await Promise.all(
          R.map((r, i) =>
            cmd === 'check' && !isGlb && SS[i].clip.poses
              ? proved(r, { src, dir: dir0, name: SS[i].name, asks })
              : r.text,
          ),
        )
      ).join('\n');
    console.log(rep || 'OK (no clips)');
    if (M.external?.turned)
      console.log(
        '  note: this character faces -Z in its file. All numbers here are for a figure facing +Z with its left at +X: give a place x,y,z of the file as -x,y,-z',
      );
    if (M.external?.skipped)
      console.log(`  note: ${M.external.skipped} mesh part(s) compressed, not shown in the sheet`);
    if (cmd === 'build') {
      const fig = M.nodes.filter(n => n.fig),
        prt = M.nodes.filter(n => n.geo?.mesh);
      console.log(
        `model: ${[fig.length && M.external ? `your character with its own skeleton, no bone renamed or added` : `figure ${fig.length} joints named like ${fig.find(n => n.name === 'arm.l')?.out ?? 'the source'}, one skinned mesh`, prt.length && `${prt.length} parts, each a named node with its origin at the pivot`].filter(Boolean).join('; ')}`,
      );
      const one = /^(.*?)([^/\\]+)\.glb$/i.exec(out ?? ''),
        dir = one ? one[1] || '.' : (out ?? 'out');
      mkdirSync(dir, { recursive: true });
      const o = x => join(dir, (one ? one[2] : base) + x),
        glb = M.external ? appendAnims(M.external, M, SS, keep) : writeGLB(M, SS),
        files = ['.glb', '.html'];
      writeFileSync(o('.glb'), glb);
      if (verify && verifyFile(o('.glb'), SS, {}, M)) process.exitCode = 2;
      writeFileSync(
        o('.html'),
        viewerHTML([
          {
            name: M.name === 'rig' ? base : M.name,
            src,
            report: rep,
            glb: Buffer.from(glb).toString('base64'),
          },
        ]),
      );
      if (godot)
        for (const a of godotAnims(glb)) {
          const x = `.${safe(a.name)}.tres`;
          writeFileSync(o(x), a.text);
          files.push(x);
        }
      for (const S of SS) {
        const x = SS.length > 1 ? '.' + safe(S.name) : '';
        writeFileSync(o(x + '.png'), sheet(M, S, views, cols));
        files.push(x + '.png');
        if (video) {
          await mp4(M, S, o(x + '.mp4'));
          files.push(x + '.mp4');
        }
      }
      console.log(`wrote ${o('')}{${files.join(',')}}`);
    }
    if (R.some(r => r.problems.length)) process.exitCode = 2;
  } else throw new Error(`unknown command "${cmd}"\n${SHORT}`);
} catch (e) {
  console.error(process.env.DEBUG ? e : 'ERROR ' + e.message);
  process.exit(1);
}

function mp4(M, S, file) {
  const W = 720,
    H = 720,
    D = drawables(M),
    B = bounds(M, S.frames, D),
    fps = Math.round((S.frames.length - 1) / S.dur),
    rep = S.loop ? Math.max(1, Math.ceil(4 / S.dur)) : 1,
    n = S.loop ? S.frames.length - 1 : S.frames.length;
  return new Promise((ok, no) => {
    const p = spawn(
      'ffmpeg',
      [
        '-y',
        '-loglevel',
        'error',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgb24',
        '-s',
        `${W}x${H}`,
        '-r',
        String(fps),
        '-i',
        '-',
        '-pix_fmt',
        'yuv420p',
        file,
      ],
      { stdio: ['pipe', 'inherit', 'inherit'] },
    );
    p.on('error', () => no(new Error('--video needs ffmpeg installed')));
    p.on('close', c => (c ? no(new Error('ffmpeg failed')) : ok()));
    (async () => {
      const v = S.move,
        still = v ? null : Array.from({ length: n });
      for (let r = 0; r < rep; r++)
        for (let i = 0; i < n; i++) {
          const im =
            still?.[i] ?? render(M, D, S.frames[i], '3/4', W, H, B, { scroll: v * (S.times[i] + r * S.dur) });
          if (still) still[i] = im;
          if (!p.stdin.write(im)) await new Promise(f => p.stdin.once('drain', f));
        }
      p.stdin.end();
    })().catch(no);
  });
}
