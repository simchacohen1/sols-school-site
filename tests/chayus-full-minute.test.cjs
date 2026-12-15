'use strict';
// Monday 14 Dec 2026 (WT): a boy davening for a full minute was given only about 40 seconds, because the short pauses
// between his words were not counted. A minute of davening must count as a minute, and silence must still count as nothing.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createMeter } = require('../chayus-meter/core.js');

const VOICE = 0.05, QUIET = 0.002;
// heard(t) says whether his voice sounds at that moment.
function count(seconds, heard, { step = 200, aux, start = {} } = {}) {
  const m = createMeter({ calibrationMs: 0, ...start });
  m.start(0);
  for (let t = step; t <= seconds * 1000; t += step) m.sample(heard(t) ? VOICE : QUIET, t, aux);
  return m.snapshot().countedSeconds;
}

test('a minute of davening with normal pauses between words counts as a minute', () => {
  assert.ok(count(60, t => (t / 200) % 3 !== 0) >= 58, 'two thirds voice, short gaps');
  assert.ok(count(60, t => t % 4000 < 2800) >= 56, 'phrases with a breath after each one');
});

test('it never counts more than the real time', () => {
  for (const heard of [() => true, t => (t / 200) % 2 === 0, t => t % 4000 < 2800]) {
    assert.ok(count(60, heard) <= 60);
  }
});

test('silence, a stop at the end and a long break are not counted', () => {
  assert.equal(count(60, () => false), 0);
  assert.ok(count(60, t => t <= 10000) <= 10, 'fifty silent seconds at the end');
  const brk = count(60, t => t <= 10000 || t > 50000);
  assert.ok(brk <= 20.2, `a forty second break counted: ${brk}`);
});

test('a noise now and then does not turn into a minute', () => {
  const c = count(60, t => t % 3000 === 0);
  assert.ok(c <= 8.2, `counted ${c}`);
});

test('a slow computer that checks late still gives the full minute', () => {
  assert.ok(count(60, () => true, { step: 1000 }) >= 58);
});

test('a pause of the meter is never bridged', () => {
  const m = createMeter({ calibrationMs: 0 });
  m.start(0);
  for (let t = 200; t <= 5000; t += 200) m.sample(VOICE, t);
  m.pause(5000); m.start(7000);
  for (let t = 7200; t <= 12000; t += 200) m.sample(VOICE, t);
  assert.ok(m.snapshot().countedSeconds <= 10);
});

test('the pages load the new counting code', () => {
  const fs = require('node:fs'), path = require('node:path');
  for (const page of ['chayus-meter', 'davening_student_app_et', 'davening_student_app_wt']) {
    const html = fs.readFileSync(path.join(__dirname, '..', page, 'index.html'), 'utf8');
    assert.doesNotMatch(html, /core\.js\?v=20261204-loudfix/);
  }
});
