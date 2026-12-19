'use strict';
// Regression for the 18 Dec 2026 download spike (Realtime Database ~17 GB per school day): Cloud Functions downloaded
// whole class records (ET ~316 KB, mostly the boys' saved words) on almost every call. They must read only the small
// class fields (backend/functions/class-light-read.cjs), and the Student Rewards teacher lists must not read all of
// pointRequests for one class.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const light = require('../backend/functions/class-light-read.cjs');

test('readLightClass reads every small field and never the heavy ones', async () => {
  const cls = { active: true, name: 'Grade 3', members: { avi: { active: true } }, toolGrants: { x: true }, access: { locked: true },
    siteEnabled: true, teacherIds: { t1: true }, locks: { a: 1 },
    studentVocabulary: { avi: { w1: { hebrew: 'x' } } }, resources: { r: 1 }, managementAudit: { m: 1 } };
  const asked = [];
  const get = async p => { asked.push(p); return p.split('/').slice(4).reduce((v, k) => v?.[k], { grade3: cls }) ?? null; };
  const row = await light.readLightClass(get, 'testSchool', 'grade3');
  for (const heavy of light.HEAVY_CLASS_FIELDS) {
    assert.ok(!asked.some(p => p.endsWith('/' + heavy) || p.includes('/' + heavy + '/')), heavy + ' is never read');
    assert.equal(row[heavy], undefined);
  }
  assert.ok(!asked.includes('b3Games/workspaces/testSchool/classes/grade3'), 'the whole class is never read');
  for (const field of ['active', 'name', 'members', 'toolGrants', 'access', 'siteEnabled', 'teacherIds', 'locks']) assert.deepEqual(row[field], cls[field], field);
  assert.equal(await light.readLightClass(get, 'testSchool', 'nope'), null, 'a missing class is null, like the whole read');
  const only = await light.readLightClass(get, 'testSchool', 'grade3', ['active', 'name', 'studentVocabulary']);
  assert.deepEqual(only, { active: true, name: 'Grade 3' }, 'asking for a heavy field still does not read it');
});

test('the heavy and light field lists do not overlap', () => {
  for (const f of light.HEAVY_CLASS_FIELDS) assert.ok(!light.LIGHT_CLASS_FIELDS.includes(f), f);
});

test('lock and tool checks only use class fields the light read returns (so locks decide exactly as before)', () => {
  const allowed = new Set([...light.LIGHT_CLASS_FIELDS, 'schedule']); // schedule comes from multiplayerCenter, added by the caller
  const files = ['multiplayer-lock-policy.cjs', 'lock-allow-server.cjs', 'class-day.cjs', 'arcade-open-policy.cjs', 'student-locks-core.cjs', 'student-tool-policy.js'];
  for (const file of files) {
    const src = read('backend/functions/' + file);
    for (const m of src.matchAll(/\b(?:classRow|cls|row)\??\.\s*([A-Za-z_]+)/g)) {
      if (['val', 'length', 'map', 'filter', 'some', 'forEach', 'get'].includes(m[1])) continue;
      assert.ok(allowed.has(m[1]), `${file} uses class field "${m[1]}": add it to LIGHT_CLASS_FIELDS in class-light-read.cjs`);
    }
  }
});

test('the Arcade, sign-in and Class Pointer functions never read a whole class record', () => {
  const whole = [
    /ref\(`b3Games\/workspaces\/\$\{[A-Za-z_.]+\}\/classes\/\$\{[A-Za-z_.]+\}`\)\.(get|once)/,
    /store\.get\(`b3Games\/workspaces\/\$\{[A-Za-z_.]+\}\/classes\/\$\{[A-Za-z_.]+\}`\)/,
    /get\('b3Games\/workspaces\/b3-2026\/classes\/'\+\w+\)/,
    /db\.ref\(base\)\.once\('value'\)/,
    /ref\(`\$\{base\}\/classes\/\$\{id\}`\)\.get\(\)/,
  ];
  for (const file of ['backend/functions/multiplayer-games.js', 'backend/functions-staging/multiplayer-games.js',
    'backend/functions/student-auth.js', 'backend/functions-staging/student-auth.js']) {
    // Class Pointer join/share (class-pointer-share-auth.js) gets the same fix in its own PR (#1453).
    const src = read(file);
    for (const re of whole) assert.ok(!re.test(src), `${file} reads a whole class record (${re}): use class-light-read.cjs`);
    assert.match(src, /require\('\.\/class-light-read\.cjs'\)/, file + ' uses the light class read');
  }
});

test('the staging copies of the light reader and the Arcade function stay identical to live', () => {
  assert.equal(read('backend/functions-staging/class-light-read.cjs'), read('backend/functions/class-light-read.cjs'));
  assert.equal(read('backend/functions-staging/multiplayer-games.js'), read('backend/functions/multiplayer-games.js'));
});

test('Student Rewards teacher lists read only the class boys\' key ranges, never all of pointRequests', () => {
  for (const file of ['backend/functions/student-rewards-auto-award.js', 'backend/functions-staging/student-rewards-auto-award.js']) {
    const src = read(file);
    const body = name => { const i = src.indexOf('async function ' + name + '('); assert.ok(i >= 0, name); return src.slice(i, src.indexOf('\n}\n', i)); };
    const chazara = body('listPendingChazaraRequests');
    const scoped = chazara.slice(0, chazara.indexOf('// Owner viewing all classes'));
    assert.ok(!/ref\(`\$\{SR_ROOT\}\/pointRequests`\)\.get\(\)/.test(scoped), file + ': the class approval panel must not read all pointRequests');
    assert.match(scoped, /pointRequestsForStudents\(/);
    assert.match(body('rashiTeacherList'), /scope\s*\?\s*await pointRequestsForStudents\(/, file + ': the class Rashi list reads only its boys');
    // Every reviewable request type has its key range, or the panel would silently miss requests.
    const list = name => JSON.parse(src.match(new RegExp('function ' + name + '\\(item\\)\\{return (\\[[^\\]]+\\])'))[1].replace(/'/g, '"'));
    const prefixes = src.match(/function reviewablePrefixes\(studentId\)\{\s*return ([^\n]+)\n/)[1];
    for (const source of list('isMilestoneRequest')) assert.ok(prefixes.includes(`'${source}'`), 'milestone source ' + source + ' has a key range');
    assert.ok(prefixes.includes('`chazara_${studentId}_`') && prefixes.includes('`shorashim_${studentId}_`'));
    assert.match(src, /function isReviewableRequest\(item\)\{return isChazaraRequest\(item\)\|\|isShorashimRequest\(item\)\|\|isMilestoneRequest\(item\);\}/,
      'a new reviewable type needs its key range in reviewablePrefixes');
  }
});
