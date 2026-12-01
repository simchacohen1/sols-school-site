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
