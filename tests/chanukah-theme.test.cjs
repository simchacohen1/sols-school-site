'use strict';
// Regression tests for the Chanukah theme (chanukah-theme.js). Pure logic: no browser, no network.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const theme = require('../chanukah-theme.js');
const root = path.join(__dirname, '..');
const at = d => new Date(d + 'T15:00:00Z'); // 10-11 am in New York, a school-day time

test('Chanukah 5787: on 25 Kislev (Dec 5 2026) through the eighth day (Dec 12), off before and after', () => {
  assert.equal(theme.info(at('2026-12-04')).active, false);
  for (let d = 5; d <= 12; d++) {
    const i = theme.info(at('2026-12-' + String(d).padStart(2, '0')));
    assert.equal(i.active, true, 'Dec ' + d);
    assert.equal(i.day, d - 4);
  }
  assert.equal(theme.info(at('2026-12-13')).active, false);
});

test('works in later years by the Hebrew calendar (5788 and 5789)', () => {
  assert.equal(theme.info(at('2027-12-24')).active, false);
  assert.equal(theme.info(at('2027-12-25')).day, 1);
  assert.equal(theme.info(at('2027-12-26')).day, 2);
  assert.equal(theme.info(at('2028-12-13')).day, 1);
  assert.equal(theme.info(at('2028-12-20')).day, 8);
  assert.equal(theme.info(at('2028-12-21')).active, false);
  assert.equal(theme.info(at('2027-07-15')).active, false);
});

test('menorah candles for tonight: night 1 is the eve of 24 Kislev, night 2 on 25 Kislev ... night 8, then the full eighth-day menorah', () => {
  assert.equal(theme.info(at('2026-12-03')).night, 0);
  assert.equal(theme.info(at('2026-12-04')).night, 1);
  assert.equal(theme.info(at('2026-12-05')).night, 2);
  assert.equal(theme.info(at('2026-12-06')).night, 3);
  assert.equal(theme.info(at('2026-12-11')).night, 8);
  const last = theme.info(at('2026-12-12'));
  assert.equal(last.night, 8);
  assert.equal(last.eighth, true);
  assert.equal(theme.info(at('2026-12-13')).night, 0);
});

test('owner switch: on and off beat the date; anything else is automatic', () => {
  assert.equal(theme.shouldShow('on', at('2026-07-01')), true);
  assert.equal(theme.shouldShow('off', at('2026-12-06')), false);
  assert.equal(theme.shouldShow('auto', at('2026-12-06')), true);
  assert.equal(theme.shouldShow('auto', at('2026-07-01')), false);
  assert.equal(theme.shouldShow('garbage', at('2026-12-06')), true);
  assert.equal(theme.shouldShow(undefined, at('2026-07-01')), false);
});

test('never on lessons, whiteboard, quizzes or recording pages; on home and games', () => {
  for (const p of ['/class-pointer-prototype/classroom.html', '/class-pointer-prototype/student-view.html', '/preview-pointer-repair/class-pointer-prototype/classroom.html',
    '/weekly-quiz/index.html', '/weekly-quiz/teacher.html', '/record_pesukim/student.html', '/record-mishnayos/student.html', '/kriah-assessment/index.html', '/whiteboard.html'])
    assert.equal(theme.pageIsExcluded(p, ''), true, p);
  assert.equal(theme.pageIsExcluded('/anything.html', '?mode=whiteboard'), true);
  for (const p of ['/', '/index.html', '/shorashim/index.html', '/sefer-hamitzvos/index.html', '/teacher-home.html', '/owner-admin.html'])
    assert.equal(theme.pageIsExcluded(p, ''), false, p);
  assert.equal(theme.isHomePath('/'), true);
  assert.equal(theme.isHomePath('/index.html'), true);
  assert.equal(theme.isHomePath('/shorashim/index.html'), false);
});

test('theme stays one shared file: loaded from domain-redirect.js, no page carries its own copy', () => {
  assert.match(fs.readFileSync(path.join(root, 'domain-redirect.js'), 'utf8'), /\/chanukah-theme\.js/);
  const js = fs.readFileSync(path.join(root, 'chanukah-theme.js'), 'utf8');
  assert.ok(Buffer.byteLength(js) < 32 * 1024, 'theme file stays small');
  assert.doesNotMatch(js, /<img|\.png|\.jpg|\.gif/i, 'no image files are downloaded');
  assert.match(js, /pointer-events:none/);
  assert.match(js, /z-index:-1/);
  assert.match(js, /@media print/);
  assert.match(js, /prefers-reduced-motion/);
  assert.match(fs.readFileSync(path.join(root, 'owner-admin.html'), 'utf8'), /chanukah-theme-admin\.js/);
  assert.match(fs.readFileSync(path.join(root, 'chanukah-theme-admin.js'), 'utf8'), /b3Games\/siteSettings\/chanukahTheme/);
});

test('menorahs have straight diagonal arms (no curves) and a raised shamash', () => {
  const src = fs.readFileSync(path.join(root, 'chanukah-theme.js'), 'utf8');
  const body = fn => { const s = src.indexOf('function ' + fn); return src.slice(s, src.indexOf('\n  }\n', s)); };
  for (const fn of ['menorah(', 'menorahBannerSvg(']) {
    const code = body(fn);
    assert.doesNotMatch(code, /["' ][QqCcSsTtAa]-?\d/, fn + ' must not draw curves');
    assert.match(code, /L/, fn + ' draws straight arm lines');
  }
  const svg = theme.bannerSvg(5);
  const rects = [...svg.matchAll(/<rect x="[\d.]+" y="(\d+)"/g)].map(m => +m[1]);
  assert.equal(rects.length, 9);
  assert.equal(Math.min(...rects), rects[4], 'shamash (centre) is the tallest');
  assert.equal(new Set(rects.filter((_, i) => i !== 4)).size, 1, 'the other eight stand level');
  assert.equal((svg.match(/b3ch-flame/g) || []).length, 6, '5 lit candles plus the shamash');
});

test("the theme never re-runs firebase-config.js as a script, and the admin card tolerates a stubbed firebase", () => {
  const fs = require("node:fs");
  const theme = fs.readFileSync(__dirname + "/../chanukah-theme.js", "utf8");
  assert.ok(!/createElement\(["']script["']\)/.test(theme), "injecting firebase-config.js again redeclares the page's config");
  const admin = fs.readFileSync(__dirname + "/../chanukah-theme-admin.js", "utf8");
  assert.ok(/typeof ref\.on === "function"/.test(admin), "admin card must not throw when firebase.database().ref().on is missing");
});

test("the setting URL keeps a database query (local emulator ?ns=)", () => {
  const src = require("node:fs").readFileSync(__dirname + "/../chanukah-theme.js", "utf8");
  assert.ok(/function settingUrl\(/.test(src) && /new URL\(base\)/.test(src));
  assert.ok(!/url \+ SETTING_PATH/.test(src), "never concatenate the path onto a database URL that may end in ?ns=");
});
