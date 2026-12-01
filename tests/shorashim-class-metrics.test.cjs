const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const C = require('../shorashim/class-metrics-core.js');
const M = require('../shorashim/mastery-core.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'shorashim', f), 'utf8');

const NOW = new Date(2026, 10, 25, 12, 0, 0).getTime(); // Wed 25 Nov 2026 (Sunday is 22 Nov)
const DAY = 86400000;
const items = {
  'shorashim:a': { id: 'a', front: 'אָב', english: 'Father' },
  'shorashim:b': { id: 'b', front: 'בֵּן', english: 'Son' },
  'shorashim:hid': { id: 'hid', front: 'חָבֵר', english: 'Friend', hidden: true },
  'shorashim:rare': { id: 'rare', front: 'נָדִיר', english: 'Rare', commonness: 3 },
  'shorashim:rare2': { id: 'rare2', front: 'נָדִיר', english: 'Rare ok', commonness: 3, teacherApproved: true },
  'shorashim:dup': { id: 'dup', front: 'אָב', english: 'Father' }
};
const resolve = k => items[k] || null;
const learn = (rec, k, t) => { rec.cards = rec.cards || {}; rec.cards[k] = { itemKey: k, itemType: 'shorashim', learnedAt: t || NOW - 5 * DAY }; };
const master = (rec, k) => { rec.practice = rec.practice || {}; rec.practice[k] = { trace: 1, mc: 1, match: 1, g_match: 1, g_race: 1, last: NOW - DAY }; }; // 5 different activities

test('the teacher page uses the student page rule for which words count', () => {
  // the rule copied out of the student page, run against the shared one
  const app = read('app.js');
  const body = /function commonnessOf[^\n]*\n[^\n]*function isTeacherApproved[^\n]*\n[^\n]*function isStudentAvailable[^\n]*\n/.exec(app);
  assert.ok(body, 'student rule not found in app.js');
  const studentRule = new Function(body[0] + '; return isStudentAvailable;')();
  Object.values(items).concat([{ commonness: 6 }, { commonness: 5 }, { commonness: 5, approved: true }, { frequency: 2 }, { hidden: true, commonness: 9 }, null])
    .forEach(it => assert.equal(C.isAvailable(it), studentRule(it), JSON.stringify(it)));
});

test('hidden and unapproved words, and duplicates, are counted the same way as the student page', () => {
  const rec = {}; ['a', 'b', 'hid', 'rare', 'rare2', 'dup'].forEach(id => learn(rec, 'shorashim:' + id));
  const g = C.groupsOf(rec, resolve);
  assert.equal(g.length, 3); // father (a + dup merged), son, rare-approved. hidden and unapproved are out.
  const studentSide = M.learnedGroups(rec, k => { const it = resolve(k); return it && !it.hidden && (!C.commonnessOf(it) || C.commonnessOf(it) >= 6 || it.teacherApproved) ? it : null; }, 'shorashim');
  assert.equal(g.length, studentSide.length);
  const m = C.boyMetrics('x', rec, resolve, NOW);
  assert.equal(m.learned, g.length); assert.equal(m.learned, m.mastered + m.almost + m.fresh);
});

test('mastered / almost mastered / not reviewed split', () => {
  const rec = {}; learn(rec, 'shorashim:a'); learn(rec, 'shorashim:b'); learn(rec, 'shorashim:rare2');
  master(rec, 'shorashim:a'); rec.practice['shorashim:b'] = { trace: 1, last: NOW };
  const m = C.boyMetrics('x', rec, resolve, NOW);
  assert.deepEqual([m.mastered, m.almost, m.fresh], [1, 1, 1]);
  // 4 different activities is not enough, the same activity many times does not help
  const AFTER = M.LEGACY_CUTOFF + 60000; // practised after the new rule went in
  rec.practice['shorashim:b'] = { trace: 9, mc: 9, match: 1, g_match: 1, last: AFTER };
  assert.equal(C.boyMetrics('x', rec, resolve, NOW).mastered, 1);
  rec.practice['shorashim:b'].g_whack = 1;
  assert.equal(C.boyMetrics('x', rec, resolve, NOW).mastered, 2);
});

test('time this week, accuracy and last active', () => {
  const rec = { name: 'Dovid', lastActive: NOW - 4 * DAY, stats: { daily: {} } };
  rec.stats.daily[C.dayKey(NOW)] = { a: 10, r: 8, s: 600 };
  rec.stats.daily[C.dayKey(NOW - 2 * DAY)] = { a: 10, r: 5, s: 300 }; // Monday, same week
  rec.stats.daily[C.dayKey(NOW - 5 * DAY)] = { a: 20, r: 20, s: 900 }; // last week
  const m = C.boyMetrics('d', rec, resolve, NOW);
  assert.equal(m.weekSeconds, 900); assert.equal(m.accuracy, Math.round(33 / 40 * 100));
  assert.equal(m.daysSince, 4); assert.equal(m.inactive, true);
  assert.equal(C.boyMetrics('e', { lastActive: NOW - DAY }, resolve, NOW).inactive, false);
  assert.equal(C.boyMetrics('f', {}, resolve, NOW).inactive, true); // never
  assert.equal(C.boyMetrics('f', {}, resolve, NOW).accuracy, null);
  assert.equal(C.startOfWeek(NOW), new Date(2026, 10, 22).getTime());
});

test('recording answers, time and mastery on the student page', () => {
  const rec = {}; learn(rec, 'shorashim:a');
  C.recordAnswer(rec, 'shorashim:a', false, NOW); C.recordAnswer(rec, 'shorashim:a', false, NOW); C.recordAnswer(rec, 'shorashim:a', true, NOW);
  C.recordSeconds(rec, 42, NOW);
  assert.deepEqual(rec.stats.daily[C.dayKey(NOW)], { a: 3, r: 1, s: 42 });
  assert.equal(rec.stats.miss['shorashim:a'], 2); assert.equal(rec.stats.tries['shorashim:a'], 3);
  const g = C.groupsOf(rec, resolve)[0];
  assert.equal(C.markMastered(rec, g, NOW), false); // not mastered yet
  master(rec, 'shorashim:a'); assert.equal(C.markMastered(rec, g, NOW), true); assert.equal(C.markMastered(rec, g, NOW + 5), false);
  assert.equal(C.masteredAtOf(rec, g), NOW);
  const t = C.troubleWords(rec, [g]); assert.equal(t.length, 1); assert.deepEqual([t[0].misses, t[0].tries, t[0].rate], [2, 3, 67]);
  // old days are dropped
  for (let i = 80; i >= 1; i--) C.recordSeconds(rec, 1, NOW - i * DAY);
  assert.ok(Object.keys(rec.stats.daily).length <= 63);
});

test('class summary: mastered this week, 10 hardest words, boys not practising', () => {
  const mk = (name, last, miss) => { const r = { name, lastActive: last, stats: { daily: { [C.dayKey(NOW)]: { a: 5, r: 3, s: 60 } }, miss, tries: {} } }; Object.keys(items).slice(0, 2).forEach(k => { learn(r, k); r.stats.tries[k] = 6; }); return r; };
  const r1 = mk('Aryeh', NOW - DAY, { 'shorashim:a': 4, 'shorashim:b': 1 }), r2 = mk('Binyomin', NOW - 6 * DAY, { 'shorashim:a': 3 }), r3 = mk('Chaim', 0, {});
  master(r1, 'shorashim:b'); r1.stats.masteredV2 = { 'shorashim:b': NOW - DAY };
  master(r2, 'shorashim:b'); r2.stats.masteredV2 = { 'shorashim:b': NOW - 10 * DAY }; // last week
  r2.stats.masteredAt = { 'shorashim:b': NOW - DAY }; // the old rule's date is ignored
  const boys = [['1', r1], ['2', r2], ['3', r3]].map(([id, r]) => C.boyMetrics(id, r, resolve, NOW));
  const s = C.classSummary(boys, NOW);
  assert.equal(s.masteredThisWeek, 1);
  assert.equal(s.hardest[0].front, 'אָב'); assert.equal(s.hardest[0].misses, 7); assert.equal(s.hardest[0].boys, 2);
  assert.ok(s.hardest.length <= 10); assert.ok(!s.hardest.some(x => x.misses < 2));
  assert.deepEqual(s.inactive.map(b => b.name), ['Chaim', 'Binyomin']); // never first, then longest ago
  assert.equal(s.anyStats, true);
  const empty = C.classSummary([C.boyMetrics('z', {}, resolve, NOW)], NOW); assert.equal(empty.masteredThisWeek, 0); assert.equal(empty.anyStats, false);
});

test('14 day chart data and path info', () => {
  const rec = { stats: { daily: { [C.dayKey(NOW)]: { a: 4, r: 4, s: 120 } } }, path: { summary: { batch: 2, size: 5, wordsDone: 3, percent: 70, step: 'Tracing', batchesDone: 1, weak: 2, at: NOW } } };
  const d = C.dailyActivity(rec, NOW, 14);
  assert.equal(d.length, 14); assert.equal(d[13].seconds, 120); assert.equal(d[0].seconds, 0); assert.equal(d[13].key, C.dayKey(NOW));
  assert.deepEqual([C.pathInfo(rec).batch, C.pathInfo(rec).step, C.pathInfo(rec).weak], [2, 'Tracing', 2]);
  assert.equal(C.pathInfo({}), null);
});

test('teacher and student pages are wired to the shared rule', () => {
  const th = read('teacher.html'), idx = read('index.html'), tj = read('teacher.js'), tc = read('teacher-class.js'), tm = read('teacher-mastery.js');
  assert.ok(th.indexOf('class-metrics-core.js') < th.indexOf('teacher.js?') && th.indexOf('teacher-class.js') > th.indexOf('teacher-path.js'));
  assert.ok(th.includes('id="classSummary"') && th.includes('id="classTable"'));
  assert.ok(idx.includes('class-metrics-core.js') && idx.includes('activity-stats.js'));
  assert.match(tj, /ShorashimClass\.isAvailable/); assert.match(tm, /ShorashimClass\.isAvailable/);
  assert.match(tc, /renderDashboard = /); assert.match(tc, /openStudent = /);
  ['Activities done', 'Words practised', 'Words mastered', 'Time', 'Accuracy', 'Last active'].forEach(h => assert.ok(tc.includes("'" + h + "'") || tc.includes('"' + h + '"'), h));
  assert.ok(!/\['learned', 'Learned'/.test(tc), 'the confusing Learned column is gone');
  assert.match(tc, /data-sort/); assert.match(tc, /10 hardest words/); assert.match(tc, /Did not practise/);
  assert.match(read('activity-stats.js'), /shorashim-answer/);
});
