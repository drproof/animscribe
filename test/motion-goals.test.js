import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bodies } from '../bench/unseen/models.mjs';
import { extra } from '../bench/unseen/extra.mjs';
import { openBody, checkBody, loadBody } from '../src/any/tools.js';
import { completion } from '../src/any/command.js';
import { goalForms } from '../src/any/guide.js';
const model = i => bodies[i - 1] ?? extra[i - 13];
const run = (i, rig) => {
  const { B, clips } = openBody('creature from model.glb\n' + rig, () => model(i));
  return { B, s: clips[0], r: checkBody(B, clips[0]) };
};

test('every goal form in the guide is one that check can measure on this body', () => {
  for (let i = 1; i <= 16; i++) {
    const B = loadBody(model(i)),
      forms = goalForms(B)
        .slice(1)
        .flatMap(line => {
          const head = line.startsWith('expect motion ') ? 'motion ' : '';
          return line
            .replace(/^expect (motion )?/, '')
            .split(' | ')
            .flatMap(f => (f.startsWith('rise|') ? ['rise body 20', 'fall body 20', 'forward body 20'] : [f]))
            .map(f => head + f.replace(/ \(.*\)$/, ''));
        });
    assert.ok(forms.length >= 5, i + ' ' + forms);
    const { r } = run(i, 'clip A auto\nposes\n0 rest\n2 rest\n' + forms.map(f => 'expect ' + f).join('\n'));
    assert.equal(r.open, 0, i + ' ' + r.text);
    assert.doesNotMatch(r.text, /unknown|use [a-z]+ CHAIN|use:|missing motion/, i + ' ' + r.text);
  }
});

test('a request is never read by the tool, so it cannot be turned into its opposite', () => {
  const near = 'clip A auto\nnature body fluid\nposes\n0 rest\n1.5 spine.to=0,80,76\n2.3 hold\n3.5 rest\n';
  assert.throws(() => run(16, 'clip A auto\nintent Never touch the orb\nposes\n0 rest\n1 rest'), /line 3/);
  assert.match(completion(run(16, near + 'expect spine.tip clear orb 3cm').r), /^READY/);
  assert.match(run(16, near + 'expect motion touch spine.tip orb').r.text, /MISS motion touch/);
});

test('a probe meant to stay above the floor can say so', () => {
  const swing =
    'kind tail leg\nkind head tentacle\nclip A auto\nposes\n0 rest\n.8 head.to=22,12,90\n1.6 head.to=-22,12,90\n2.4 head.to=22,12,90\n3.2 rest\n';
  assert.match(completion(run(12, swing).r), /^REVIEW/);
  assert.match(completion(run(12, swing + 'expect tentacle clear floor').r), /^READY/);
});

test('what only the saved file shows is found by check already', () => {
  const clap = d =>
    `clip A auto\nposes\n0 rest\n.3 arm.l.to=35,89,47 arm.r.to=-35,89,47\n.55 arm.l.to=${d},78,65 arm.r.to=-${d},78,65\n.84 arm.l.to=23,86,47 arm.r.to=-23,86,47\n1.08 arm.l.to=${d},78,65 arm.r.to=-${d},78,65\n1.4 arm.l.to=24,87,46 arm.r.to=-24,87,46\n1.9 rest\n`;
  const goal = 'expect motion taps arm.l.tip arm.r.tip 2';
  const { r } = run(14, clap(4) + goal);
  assert.match(r.text, /GLB HIT/);
  assert.match(completion(r), /^FIX/);
});

test('a pair without .lr in its name can be given one kind', () => {
  const { B } = run(10, 'kind arm tail\nclip A auto\nposes\n0 rest\n1 rest');
  assert.ok(B.chains['tail.l'] && B.chains['tail.r']);
});
