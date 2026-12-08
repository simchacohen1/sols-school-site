'use strict';
// Regression tests for the teachers' "What's new" page: the one JSON file, the unseen-dot logic, and who may open the page.
// Pure logic and file checks: no browser, no network.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const W = require('../shared/whats-new-core.js');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const data = JSON.parse(read('shared/whats-new.json'));

test('whats-new.json is well formed, newest week first, every line filled in', () => {
  assert.deepEqual(W.problems(data), []);
});

test('whats-new.json is seeded with the Dec 1-7 week and its five groups', () => {
  const w = data.weeks.find(x => x.label === 'Dec 1–7');
  assert.equal(w.label, 'Dec 1–7');
  assert.deepEqual(w.groups.map(g => g.title), ['For every class', 'Class Pointer & lessons', 'Quiz Center', 'Games', 'Teachers & principals']);
  const all = JSON.stringify(w);
  for (const phrase of ['Report a bug', 'Waiting for your teacher', 'Send marks to Nigri', 'B2–B8', 'Chidon lock', 'Cancel', 'WhatsApp', 'Chayus Meter']) {
    assert.ok(all.includes(phrase), 'missing: ' + phrase);
  }
});

test('lines are plain English for teachers: no technical words', () => {
  const banned = /\b(firebase|api|deploy\w*|cache\w*|bug fix|regression|refactor\w*|websocket|webrtc|json|database|backend|frontend|cloud function\w*|endpoint|rules file|pr #?\d+|commit)\b/i;
  for (const w of data.weeks) for (const g of w.groups) for (const t of g.items) {
    assert.ok(!banned.test(t), 'technical wording in: ' + t);
    assert.ok(t.length <= 200, 'too long for a quick read: ' + t);
  }
});

test('problems() catches a bad edit', () => {
  assert.ok(W.problems({}).length);
  assert.ok(W.problems({ weeks: [{ id: '2026-12-01', label: 'a', groups: [{ title: 'x', items: [''] }] }] }).length, 'empty line');
  const older = { id: '2026-11-24', label: 'Nov 24–30', groups: [{ title: 'x', items: ['ok'] }] };
  const newer = { id: '2026-12-01', label: 'Dec 1–7', groups: [{ title: 'x', items: ['ok'] }] };
  assert.deepEqual(W.problems({ weeks: [newer, older] }), []);
  assert.ok(W.problems({ weeks: [older, newer] }).length, 'oldest first is refused');
  assert.ok(W.problems({ weeks: [newer, newer] }).length, 'duplicate week is refused');
});

test('the dot: shown until the page is opened, shown again when a line is added, never for an empty file', () => {
  const mem = () => { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };
  const store = mem();
  assert.equal(W.hasUnseen(data, W.readSeen(store)), true, 'new teacher sees the dot');
  W.markSeen(data, store);
  assert.equal(W.hasUnseen(data, W.readSeen(store)), false, 'opening the page clears it');
  const more = JSON.parse(JSON.stringify(data));
  more.weeks[0].groups[0].items.push('A brand new line.');
  assert.equal(W.hasUnseen(more, W.readSeen(store)), true, 'a line added to the same week brings the dot back');
  const next = JSON.parse(JSON.stringify(data));
  next.weeks.unshift({ id: '2026-12-08', label: 'Dec 8–14', groups: [{ title: 'x', items: ['New week.'] }] });
  assert.equal(W.hasUnseen(next, W.readSeen(store)), true, 'a new week brings the dot back');
  assert.equal(W.hasUnseen({ weeks: [] }, ''), false);
  assert.equal(W.hasUnseen(null, ''), false);
  // storage that throws (private mode) must not break the page
  const broken = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); } };
  assert.equal(W.readSeen(broken), '');
  assert.doesNotThrow(() => W.markSeen(data, broken));
});

test('page: latest week open, older weeks collapsed, teachers/principals/owner only (boys and guests blocked)', () => {
  const html = read('whats-new/index.html');
  assert.match(html, /data-guest="block"/, 'Guest Mode is blocked');
  assert.match(html, /a\.authorized\)show\(\)/, 'content only after teacher authorization');
  assert.match(html, /actingAsStudent/, 'a teacher viewing as a student is turned away');
  assert.ok(!/localStorage\.setItem\([^)]*student/i.test(html));
  assert.match(html, /<details class="week">/, 'older weeks are collapsed');
  assert.ok(!/<details class="week" open/.test(html), 'older weeks start closed');
  assert.match(html, /class="week latest"/, 'latest week is shown open');
  assert.match(html, /W\.markSeen\(data\)/, 'opening the page clears the dot');
});

test('teacher home has the What\'s new link and dot; the student side has neither', () => {
  const home = read('teacher-home.html');
  assert.match(home, /id="whatsNewLink"[^>]*href="whats-new\/index\.html"/);
  assert.match(home, /id="whatsNewDot"/);
  assert.match(home, /shared\/whats-new-core\.js/);
  assert.match(home, /hasUnseen\(data,W\.readSeen\(\)\)/);
  assert.match(home, /get\('previewTeacher'\)\)return/, 'previewing another teacher never touches the dot');
  for (const f of ['index.html', 'app.js', 'student-lock.js']) {
    assert.ok(!/whats-new/i.test(read(f)), f + ' must not mention What\'s new (boys do not see it)');
  }
});

test('the rule is written down for every future session', () => {
  const agents = read('AGENTS.md'), claude = read('CLAUDE.md');
  assert.match(agents, /shared\/whats-new\.json/);
  assert.match(agents, /Sunday–Saturday/);
  assert.match(agents, /Internal or tech-only PRs/);
  assert.match(claude, /shared\/whats-new\.json/);
});

test('the Quiz Center rename is announced under the Quiz Center group', () => {
  const data = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'shared', 'whats-new.json'), 'utf8'));
  const g = data.weeks.find(x => x.label === 'Dec 1–7').groups.find(x => x.title === 'Quiz Center');
  assert.ok(g, 'a Quiz Center group exists');
  assert.ok(g.items.includes('Weekly Quiz is now called Quiz Center.'));
  assert.ok(!data.weeks.find(x => x.label === 'Dec 1–7').groups.some(x => x.title === 'Weekly Quiz'));
});
