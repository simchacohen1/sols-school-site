const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('staging package blanks every Nigri page that holds the real roster or the shared key', () => {
  const src = read('staging/prepare-site.cjs');
  for (const page of ['weekly-quiz/b3schoolmarksbridge.html', 'weekly-quiz/chossid-lamdan.html'])
    assert.ok(src.includes("'" + page + "'"), page);
  assert.match(src, /NIGRI_PAGES_DISABLED_IN_STAGING\.has\(relative\)/);
});

test('staging package blanks the API_KEY too, swaps the Attendance roster, and audits for "Last First" names', () => {
  const src = read('staging/prepare-site.cjs');
  assert.match(src, /SYNC_KEY\|API_KEY/);
  assert.match(src, /const ROSTERS=\{"Test Class Alef"/);
  assert.match(src, /PRODUCTION_ROSTER_MARKERS/);
  assert.match(src, /contains a real student name/);
  assert.match(src, /relative === 'guest-mode\.js'/);
});

test('Attendance opens for the owner and for teachers the Nigri school check allows; the shared key stays owner-only', () => {
  const html = read('sync-to-nigri/index.html');
  assert.match(html, /id="attendanceChoice" hidden/);
  assert.match(html, /r\.reason === 'owner'/);
  assert.match(html, /if \(!attendanceAllowed\) return;/);
  assert.match(html, /NigriAuth\.request\("\/sync-points"[\s\S]*?attendanceOwner \? API_KEY : null\)/);
  assert.doesNotMatch(html, /"X-Sync-Key"\s*:/);
  assert.match(html, /href="weekly-marks.html"/); assert.match(html, /href="chossid-lamdan.html"/); assert.match(html, /href="classtime.html"/);
  assert.doesNotMatch(html, /school-marks.html/);
});

test('Attendance sync sends attendance only: no points checkbox and no points in the sync request', () => {
  const html = read('sync-to-nigri/index.html');
  assert.doesNotMatch(html, /Also send Nigri/);
  assert.doesNotMatch(html, /data-sync-key="points"/);
  assert.doesNotMatch(html, /NIGRI_POINTS|syncPoints|pts-check/);
  const start = html.indexOf('syncBtn.addEventListener("click"');
  const end = html.indexOf('// --- Daily Points (Student Rewards)');
  assert.ok(start > 0 && end > start);
  assert.doesNotMatch(html.slice(start, end), /student\.points|points:/);
});

test('Attendance: Dav / Cl 1-3 boxes start unticked and each class + date keeps its own ticks and ratings', () => {
  const html = read('sync-to-nigri/index.html');
  assert.equal((html.match(/class="sync-field" data-sync-key="[a-z0-9]+"( checked)?>/g) || []).length, 4);
  assert.doesNotMatch(html, /class="sync-field" data-sync-key="[a-z0-9]+" checked/);
  // Ticks are saved in the class + date draft, restored by applySyncDraft on every render, and saved on every change.
  assert.match(html, /sync: getSelectedSyncFields\(\)/);
  assert.match(html, /function applySyncDraft\(draft\)[\s\S]*?ticked\.has\(cb\.dataset\.syncKey\)/);
  assert.match(html, /applySyncDraft\(draft\);\s*rows = makeRows\(names, draft\)/);
  assert.match(html, /cb\.addEventListener\("change", \(\) => \{ updateButtons\(\); saveCurrentDraft\(\); \}\)/);
  // Ratings carry over only from this class + date's own draft.
  assert.match(html, /ratings: Object\.assign\(\{\}, dp\.ready \? r\.rating : r\.draftRating\)/);
  assert.match(html, /R\.restoreRow\(r, r\.changedAt, savedDay, dp\.cats\.map/);
  assert.match(html, /rows\[idx\]\.rating\[t\.dataset\.cat\] = t\.value;\s*rows\[idx\]\.changedAt = Date\.now\(\);\s*saveCurrentDraft\(\)/);
});
