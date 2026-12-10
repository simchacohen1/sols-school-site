// Regression: every tile and sidebar item on Teacher Home must open a real page (never a redirect back to the home
// page, never a missing file), and the Davening Player tile must open the Eastern or Western time page by class.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
require(path.join(root, 'shared/home-tool-registry.js'));
const R = globalThis.B3HomeToolRegistry;
const html = fs.readFileSync(path.join(root, 'teacher-home.html'), 'utf8');

function targetFile(href) {
  const clean = href.split('#')[0].split('?')[0];
  return path.join(root, clean);
}
function checkOpens(label, href) {
  assert.ok(href && !/^https?:/.test(href), label + ' has a local href');
  const f = targetFile(href);
  assert.ok(fs.existsSync(f) && fs.statSync(f).isFile(), label + ' -> ' + href + ' must exist');
  const text = fs.readFileSync(f, 'utf8').slice(0, 3000);
  assert.ok(!/http-equiv="refresh"|location\.replace\(['"]\.\.\/index\.html/i.test(text), label + ' -> ' + href + ' must not just redirect away');
}
const teacherTiles = JSON.parse(html.match(/const TEACHER_TILES=(\[[^\]]*\])/)[1].replace(/'/g, '"'));

const CLASSES = [['et', 'ET Class'], ['wt', 'WT Class'], ['TEST-X', 'Some WT class'], ['abc', 'Plain class']];

test('every tile on Teacher Home opens an existing page, for every kind of class', () => {
  for (const [id, name] of CLASSES) {
    R.groups.forEach(g => g.tiles.forEach(t => {
      checkOpens('group tile ' + (t.key || t.id), R.withClass(t.teacherHref || t.href, id));
    }));
    teacherTiles.forEach(key => {
      const t = R.teacherTools.find(x => x.id === key);
      assert.ok(t, 'TEACHER_TILES id ' + key + ' exists in the registry');
      checkOpens('teacher tile ' + key, R.teacherTileHref(t, id, name));
    });
  }
});

test('every sidebar item opens an existing page', () => {
  const hrefs = [...html.matchAll(/side\['[\w-]+'\]=\{[^\n]*?R\.withClass\('([^']+)'/g)].map(m => m[1]);
  const plain = [...html.matchAll(/side\['[\w-]+'\]=\{[^\n]*?href:'([^']+)'/g)].map(m => m[1]);
  assert.ok(hrefs.length >= 4, 'found the sidebar hrefs');
  [...hrefs, ...plain].forEach(h => checkOpens('sidebar ' + h, h));
});

test('Davening Player opens the ET page for an ET class and the WT page for a WT class', () => {
  const t = R.teacherTools.find(x => x.id === 'davening');
  assert.strictEqual(R.teacherTileHref(t, 'et', 'ET'), 'davening_student_app_et/index.html?class=et');
  assert.strictEqual(R.teacherTileHref(t, 'wt', 'WT'), 'davening_student_app_wt/index.html?class=wt');
  assert.match(R.teacherTileHref(t, 'TEST-1', 'Boys WT 5'), /^davening_student_app_wt\//);
  assert.match(R.teacherTileHref(t, 'TEST-2', 'Boys ET 5'), /^davening_student_app_et\//);
  assert.ok(!/davening_student_app\//.test(R.teacherTileHref(t, 'x', 'y')), 'never the old redirect page');
});

test('every owner sidebar panel opens an existing page', () => {
  const src = fs.readFileSync(path.join(root, 'owner-sidebar.js'), 'utf8');
  const hrefs = [...src.matchAll(/id: '[\w-]+', icon: '[^']*', title: '[^']*', href: '([^']+)'/g)].map(m => m[1]);
  assert.ok(hrefs.length >= 6, 'found the owner sidebar hrefs');
  hrefs.forEach(h => checkOpens('owner sidebar ' + h, h));
});
