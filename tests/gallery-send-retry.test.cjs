'use strict';
// Bug reports Dec 7-8: a boy's "Add to Gallery" send failed with no answer (status 0) and showed the browser's own words.
// The send now retries a request that never arrived and always ends in plain words. The core is cut out of gallery-share.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'gallery-share.js'), 'utf8').replace(/\r\n/g, '\n');
const block = /\/\/ <send-core>([\s\S]*?)\/\/ <\/send-core>/.exec(src);
assert.ok(block, 'gallery-share.js must keep the // <send-core> ... // </send-core> block');
const core = new Function(block[1] + '\nreturn {sendWithRetry, failureMessage, RETRY_WAITS};')();
const noWait = () => Promise.resolve();
const networkError = () => Object.assign(new TypeError('Failed to fetch'));
const timeoutError = () => Object.assign(new Error('signal timed out'), { name: 'TimeoutError' });

test('a request that never arrived is tried again and then goes through', async () => {
  let calls = 0; const retries = [];
  const res = await core.sendWithRetry(async () => { calls++; if (calls < 3) throw networkError(); return { status: 201 }; }, noWait, n => retries.push(n));
  assert.equal(res.status, 201); assert.equal(calls, 3); assert.deepEqual(retries, [1, 2]);
});

test('it gives up after the last try and the error reaches the boy as plain words', async () => {
  let calls = 0;
  await assert.rejects(core.sendWithRetry(async () => { calls++; throw networkError(); }, noWait), err => {
    assert.match(core.failureMessage(err), /did not go through.*tap Send again.*still here/);
    return true;
  });
  assert.equal(calls, core.RETRY_WAITS.length + 1);
});

test('a timeout is NOT sent again by itself (the server may have saved it) and says so plainly', async () => {
  let calls = 0;
  await assert.rejects(core.sendWithRetry(async () => { calls++; throw timeoutError(); }, noWait), err => {
    assert.equal(core.failureMessage(err), 'This is taking too long. Check your internet, then tap Send again.');
    return true;
  });
  assert.equal(calls, 1);
});

test('a busy server (5xx) is retried; a refusal (4xx) is not', async () => {
  let calls = 0;
  const ok = await core.sendWithRetry(async () => ({ status: ++calls < 2 ? 503 : 201 }), noWait);
  assert.equal(ok.status, 201); assert.equal(calls, 2);
  calls = 0;
  const refused = await core.sendWithRetry(async () => { calls++; return { status: 429 }; }, noWait);
  assert.equal(refused.status, 429); assert.equal(calls, 1);
});

test('every failure ends in plain words, never the browser\'s own text', () => {
  const m = e => core.failureMessage(e);
  assert.match(m(Object.assign(new Error(''), { httpStatus: 429 })), /wait a few seconds/);
  assert.match(m(Object.assign(new Error(''), { httpStatus: 503 })), /busy right now/);
  assert.equal(m(Object.assign(new Error('Please give your work a title.'), { httpStatus: 400 })), 'Please give your work a title.');
  for (const e of [networkError(), timeoutError(), new Error('boom')]) assert.doesNotMatch(m(e), /Failed to fetch|signal timed out|boom|aborted/i);
});

test('submit() uses the retry and the plain messages (so a later edit cannot drop them)', () => {
  const submit = /async function submit\(\) \{[\s\S]*?\n  \}\n/.exec(src)[0];
  assert.match(submit, /sendWithRetry\(/);
  assert.match(submit, /failureMessage\(error\)/);
  assert.doesNotMatch(submit, /setStatus\(error\.message/);
});
