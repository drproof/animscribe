import test from 'node:test';
import assert from 'node:assert/strict';
import { completion } from '../src/any/command.js';

test('style alone does not require more work, unverified requests do', () => {
  const clean = { problems: [], open: 0, info: ['TIP STILL head'] };
  assert.match(completion(clean), /^READY/);
  assert.match(completion({ ...clean, open: 1 }), /^REVIEW/);
  assert.match(completion({ ...clean, info: ['TIP BALANCE'] }), /^REVIEW/);
  assert.match(completion({ ...clean, problems: ['HIT'] }), /^FIX/);
});
