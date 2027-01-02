// Usage: BRAIN=<folder with the agents' transcripts> node bench/agent62/measure.mjs
// Parse exact transcript metrics (tokens, wall-clock seconds, CLI calls, writes, revisions)
// directly from subagent transcript.jsonl files. Never estimates anything.
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const BRAIN = process.env.BRAIN ?? '.';
const ROOT = new URL('.', import.meta.url);
const trials = JSON.parse(readFileSync(new URL('trials.json', ROOT), 'utf8'));

function parseTranscript(convId) {
  const file = join(BRAIN, convId, '.system_generated', 'logs', 'transcript.jsonl');
  if (!existsSync(file)) return { missing: true };
  const lines = readFileSync(file, 'utf8')
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map(l => JSON.parse(l));
  let input = 0,
    cacheRead = 0,
    output = 0,
    cliCalls = 0,
    writes = 0,
    rigWrites = 0,
    firstAt = null,
    lastAt = null;
  for (const row of lines) {
    if (row.created_at) {
      const ms = Date.parse(row.created_at);
      if (Number.isFinite(ms)) {
        if (firstAt === null || ms < firstAt) firstAt = ms;
        if (lastAt === null || ms > lastAt) lastAt = ms;
      }
    }
    if (typeof row.input_tokens === 'number') input += row.input_tokens;
    if (typeof row.cache_read_tokens === 'number') cacheRead += row.cache_read_tokens;
    if (typeof row.output_tokens === 'number') output += row.output_tokens;
    for (const tc of row.tool_calls ?? []) {
      if (tc.name === 'run_command') cliCalls++;
      if (tc.name === 'write_file' || tc.name === 'edit_file') {
        writes++;
        const p = String(tc.args?.Path ?? '');
        if (/f\.rig/i.test(p)) rigWrites++;
      }
    }
  }
  return {
    convId,
    seconds: firstAt !== null && lastAt !== null ? Math.round((lastAt - firstAt) / 1000) : null,
    cliCalls,
    writes,
    revisions: Math.max(0, rigWrites - 1),
    input_tokens: input,
    cache_read_tokens: cacheRead,
    output_tokens: output,
    total_tokens: input + cacheRead + output,
    uncached_tokens: input + output,
  };
}

const out = { v062: {}, vnew: {} };
for (const ver of ['v062', 'vnew']) {
  for (const [id, convId] of Object.entries(trials[ver])) {
    out[ver][id] = parseTranscript(convId);
  }
}
writeFileSync(new URL('usage.json', ROOT), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
