'use strict';
// Interactive "x/y see it" with several tabs (2026-12-16). In B3 ET the bar said 5/11 and named 6 boys "he is on another tab or
// window" while their screens showed the workbook; several had 2 tabs open. The teacher's page kept ONE report per boy, so when the
// tab in front was quiet for over 6 seconds, the "I am hidden" of the tab behind it replaced its "shown".
// Rule (owner): a boy sees it if ANY of his tabs shows it in front. He is red only if none of his tabs does.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Core = require('../class-pointer-prototype/interactive-core.js');
const mode = fs.readFileSync(__dirname + '/../class-pointer-prototype/interactive-mode.js', 'utf8');

// The teacher page's own fromStudent and seeNow, run with a clock and a list of open connections.
function lesson() {
  const cut = (from, to) => { const a = mode.indexOf(from), b = mode.indexOf(to, a); assert.ok(a > 0 && b > a, from); return mode.slice(a, b); };
  const clock = { now: 1000000 }, open = [], seen = { reports: {}, sentAt: { 'id:avi': 1 } };
  const body = cut('  function fromStudent(member,message){', "    if(message.type==='ia-page'){") + '}\n' + cut('  function reportsNow(){', '  function renderBar(){');
  const made = new Function('Core', 'state', 'seen', 'active', 'entries', 'lines', 'Date', body + ';return {fromStudent,reportsNow}')(
    Core, { active: true, id: 'act1', shared: true, mode: 'own' }, seen, () => true, () => open, new Map(), { now: () => clock.now });
  return {
    tab(id) { const m = { id, studentId: 'avi', name: 'Avi', admitted: true, connection: { open: true } }; open.push(m); return m; },
    close(m) { open.splice(open.indexOf(m), 1); },
    says: (m, why, more) => made.fromStudent(m, { type: 'ia-shown', id: 'act1', why, ...more }),
    wait(s) { clock.now += s * 1000; },
    sum: () => Core.seeSummary(Core.roster(open), made.reportsNow(), seen.sentAt, clock.now),
    why() { const s = this.sum(); return s.notYet.length ? s.notYet[0].why : 'sees it'; }
  };
}

test('workbook in front, another tab behind: he sees it, also when the front tab was quiet for 7 seconds', () => {
  const l = lesson(), front = l.tab('presence:front'), behind = l.tab('presence:behind');
  l.says(front, 'shown');
  for (const s of [1, 3, 3]) { l.wait(s); l.says(behind, 'tab-hidden'); assert.equal(l.why(), 'sees it'); }
  l.wait(4); l.says(behind, 'tab-hidden');
  assert.equal(l.why(), 'sees it', '11 seconds after the last word of the front tab');
  assert.deepEqual([l.sum().seeing, l.sum().total], [1, 1], 'one boy, counted once');
});

test('the order of the tabs’ reports does not matter', () => {
  const l = lesson(), front = l.tab('presence:front'), behind = l.tab('presence:behind');
  l.says(behind, 'tab-hidden'); l.says(front, 'shown'); assert.equal(l.why(), 'sees it');
  l.says(behind, 'tab-hidden'); assert.equal(l.why(), 'sees it');
});

test('no tab of his shows it: red at once, even though one just did', () => {
  const l = lesson(), front = l.tab('presence:front'), behind = l.tab('presence:behind');
  l.says(front, 'shown'); l.says(behind, 'tab-hidden');
  l.wait(1); l.says(front, 'tab-hidden');
  assert.equal(l.why(), 'tab-hidden');
});

test('the tab that showed it is closed, or says nothing any more: it no longer counts', () => {
  const l = lesson(), front = l.tab('presence:front'), behind = l.tab('presence:behind');
  l.says(front, 'shown'); l.says(behind, 'tab-hidden'); l.close(front);
  assert.equal(l.why(), 'tab-hidden');
  const q = lesson(), a = q.tab('presence:a'), b = q.tab('presence:b');
  q.says(a, 'shown'); q.wait(Core.REPORT_STALE_MS / 1000 + 1); q.says(b, 'tab-hidden');
  assert.equal(q.why(), 'tab-hidden');
});

test('red: the reason is the one from the tab in front, not "another tab"', () => {
  const l = lesson(), front = l.tab('presence:front'), behind = l.tab('presence:behind');
  l.says(front, 'covered'); l.wait(1); l.says(behind, 'tab-hidden');
  assert.equal(l.why(), 'covered');
});

test('one tab works as before', () => {
  const l = lesson(), only = l.tab('presence:only');
  l.says(only, 'shown'); assert.equal(l.why(), 'sees it');
  l.says(only, 'tab-hidden'); assert.equal(l.why(), 'tab-hidden');
  l.says(only, 'shown'); assert.equal(l.why(), 'sees it');
  l.wait(20); assert.equal(l.why(), 'no-answer');
});

test('every place that counts the boys uses all of their tabs', () => {
  assert.equal((mode.match(/Core\.seeSummary\(/g) || []).length, (mode.match(/Core\.seeSummary\([^;]*?reportsNow\(\)/g) || []).length);
});
