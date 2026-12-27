// Nigri Sync attendance page: after a refresh, boys saved as absent stay Absent, saved ratings come back, and
// unsaved changes come back per class + date. Fictional names only.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const R = require('../sync-to-nigri/attendance-restore-core.js');
const html = fs.readFileSync(path.join(__dirname, '..', 'sync-to-nigri', 'index.html'), 'utf8');

const RATINGS = ['Excellent', 'Good', 'Fair', 'Needs Improvement'];
const CATS = ['Learning', 'Participation'];
const present = () => ({ davening: 'present', class1: 'present', class2: 'present', class3: 'present' });
const SAVED_AT = '2026-12-21T15:00:00.000Z', BEFORE = Date.parse(SAVED_AT) - 60000, AFTER = Date.parse(SAVED_AT) + 60000;

test('a boy saved as absent shows Absent in every period after a refresh with no draft (the reported bug)', () => {
  const out = R.restoreRow({ att: present(), draftRating: {} }, 0, { status: 'absent', savedAt: SAVED_AT, ratings: {} }, CATS, RATINGS);
  assert.deepEqual(out.att, { davening: 'absent', class1: 'absent', class2: 'absent', class3: 'absent' });
  assert.equal(out.unsaved, false);
});

test('saved ratings (Learning, Participation) come back after a refresh', () => {
  const out = R.restoreRow({ att: present(), draftRating: {} }, 0,
    { status: 'present', savedAt: SAVED_AT, ratings: { Learning: 'Excellent', Participation: 'Fair' } }, CATS, RATINGS);
  assert.deepEqual(out.ratings, { Learning: 'Excellent', Participation: 'Fair' });
  assert.deepEqual(out.att, present());
});

test('unsaved changes made after the save win over the saved day', () => {
  const att = Object.assign(present(), { class2: 'late' });
  const out = R.restoreRow({ att, draftRating: { Learning: 'Needs Improvement' } }, AFTER,
    { status: 'absent', savedAt: SAVED_AT, ratings: {} }, CATS, RATINGS);
  assert.equal(out.unsaved, true);
  assert.equal(out.att.class2, 'late');
  assert.equal(out.att.davening, 'present');
  assert.deepEqual(out.ratings, { Learning: 'Needs Improvement' });
});

test('an older draft loses to a later save, but keeps its period detail where it agrees', () => {
  // Draft said all absent, later saved present: back to present.
  const allAbs = { davening: 'absent', class1: 'excused', class2: 'absent', class3: 'absent' };
  assert.deepEqual(R.restoreRow({ att: allAbs, draftRating: {} }, BEFORE, { status: 'present', savedAt: SAVED_AT, ratings: { Learning: 'Good' } }, CATS, RATINGS).att, present());
  // Draft had a late period and was saved present: the late period stays.
  const late = Object.assign(present(), { class1: 'late' });
  assert.equal(R.restoreRow({ att: late, draftRating: { Learning: 'Fair' } }, BEFORE, { status: 'present', savedAt: SAVED_AT, ratings: { Learning: 'Good' } }, CATS, RATINGS).att.class1, 'late');
  // ...and the saved rating wins over the older draft rating.
  assert.deepEqual(R.restoreRow({ att: late, draftRating: { Learning: 'Fair' } }, BEFORE, { status: 'present', savedAt: SAVED_AT, ratings: { Learning: 'Good' } }, CATS, RATINGS).ratings, { Learning: 'Good' });
  // Excused in every period agrees with a saved absent day, so it is kept as it was.
  assert.deepEqual(R.restoreRow({ att: allAbs, draftRating: {} }, 0, { status: 'absent', savedAt: SAVED_AT, ratings: {} }, CATS, RATINGS).att, allAbs);
});

test('nothing saved yet: the draft is shown as it is', () => {
  const att = Object.assign(present(), { class3: 'absent' });
  const out = R.restoreRow({ att, draftRating: { Participation: 'Excellent', Junk: 'Excellent' } }, AFTER, null, CATS, RATINGS);
  assert.deepEqual(out.att, att);
  assert.deepEqual(out.ratings, { Participation: 'Excellent' });
});

test('drafts from before this change (no changedAt) count their draft time', () => {
  assert.equal(R.changedAtOf({ attendance: {} }, { savedAt: 123 }), 123);
  assert.equal(R.changedAtOf({ attendance: {}, changedAt: 0 }, { savedAt: 123 }), 0);
  assert.equal(R.changedAtOf(undefined, { savedAt: 123 }), 0);
  assert.equal(R.isUnsaved(0, SAVED_AT), false);
  assert.equal(R.isUnsaved(AFTER, SAVED_AT), true);
  assert.equal(R.isUnsaved(BEFORE, SAVED_AT), false);
  assert.equal(R.isUnsaved(BEFORE, ''), true);
});

test('page wiring: loads the helper, merges saved days in dpLoad, and keeps drafts per class + date', () => {
  assert.match(html, /<script src="attendance-restore-core\.js\?v=[^"]+"><\/script>/);
  // Saved status, time and ratings go to restoreRow for every matched boy.
  assert.match(html, /savedDay = \{ status: \(d\.att && d\.att\.status\)/);
  assert.match(html, /R\.restoreRow\(r, r\.changedAt, savedDay, dp\.cats\.map\(c => c\.name\), RATINGS\)/);
  assert.match(html, /r\.att = out\.att; r\.rating = out\.ratings;/);
  // Every on-screen change stamps the boy as changed; a Daily Points save clears the stamp.
  assert.equal((html.match(/rows\[idx\]\.changedAt = Date\.now\(\)/g) || []).length, 3);
  assert.match(html, /targets\.forEach\(t => \{ t\.row\.changedAt = 0; \}\);\s*saveCurrentDraft\(\);/);
  assert.match(html, /changedAt: r\.changedAt \|\| 0/);
  // A Nigri sync no longer wipes the draft (it holds the per-period marks), it marks it sent.
  const sync = html.slice(html.indexOf('syncBtn.addEventListener("click"'), html.indexOf('// --- Daily Points (Student Rewards)'));
  assert.match(sync, /recordNigriSent\(sentKey, sentNow, left\)/); assert.match(html, /function recordNigriSent\([\s\S]*?markCurrentDraftSynced\(\);/);
  assert.doesNotMatch(sync, /clearCurrentDraft\(\)/);
  // Drafts stay keyed by class + date, so B3 ET and B3 WT never mix.
  assert.match(html, /function draftKey\(section, date\) \{ return `\$\{section\}__\$\{date\}`; \}/);
  assert.match(html, /drafts\[draftKey\(classSelect\.value, dateInput\.value\)\]/);
});

test('the reset button says what it does now: back to what is saved', () => {
  assert.match(html, /id="resetBtn"[^>]*>Reset to saved<\/button>/);
  assert.doesNotMatch(html, /Reset all to Present \/ Good/);
  assert.match(html, /resetBtn\.addEventListener\("click", \(\) => \{[\s\S]*?clearCurrentDraft\(\);\s*renderStudents\(\{ skipDraft: true, nigri \}\);\s*\}\)/);
});
