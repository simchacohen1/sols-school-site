'use strict';
// The boys' home page shows the same icons, names, order and groups as Teacher Home, with boys' tools only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const Icons = require('../shared/teacher-home-icons.js');
const Layout = require('../shared/teacher-home-layout.js');
globalThis.B3TeacherHomeIcons = Icons;
require('../shared/home-tool-registry.js');
const R = globalThis.B3HomeToolRegistry;
const html = R.renderMap({ audience: 'student' });
const cards = [...html.matchAll(/<a class="game-card" data-game-id="([^"]+)"(?: data-tile-key="([^"]+)")?.*?<\/a>/gs)]
  .map(m => ({ id: m[1], key: m[2] || m[1], html: m[0], title: m[0].match(/card-title">([^<]*)</)[1] }));

test('two groups, Learning then Class, named as on Teacher Home', () => {
  assert.deepEqual([...html.matchAll(/data-game-group="([^"]+)"/g)].map(m => m[1]), ['learning', 'class']);
  for (const g of R.studentGroups) assert.equal(g.title, Layout.DEFAULT_SECTIONS.find(s => s.id === g.id).title);
});

test('the same order as Teacher Home', () => {
  // The חידון tiles start hidden on Teacher Home, so they have no place there; Game Show is under Teach Live there.
  const skip = ['chumash-quiz', 'record-mishnayos-quiz', 'game-show'];
  for (const g of R.studentGroups) {
    const mine = g.keys.filter(k => !skip.includes(k));
    assert.deepEqual(mine, Layout.TILES.filter(t => t.section === g.id && mine.includes(t.id)).map(t => t.id), g.title);
  }
});

test('every tile has the Teacher Home icon and name', () => {
  const photos = [...read('teacher-home-ui.js').match(/PHOTO_IDS = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
  for (const c of cards) {
    if (photos.includes(c.key)) {
      assert.ok(c.html.includes('src="assets/teacher-icons/' + c.key + '.webp"'), c.key + ' uses the Teacher Home picture');
      assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets/teacher-icons', c.key + '.webp')), c.key + ' picture exists');
    } else {
      assert.ok(Icons.markup(c.key), 'an icon for ' + c.key);
      assert.ok(c.html.includes(Icons.markup(c.key)), c.key + ' uses it');
    }
  }
  const names = Object.fromEntries(cards.map(c => [c.key, c.title]));
  assert.equal(names['posuk-practice-scroll'], 'Posuk Practice');
  assert.equal(names['record-mishnayos'], 'Mishnayos');
  assert.equal(names['chayus-meter'], 'Chayus Meter');
  assert.match(read('teacher-home.html'), /const TITLE=R\.HOME_NAMES;/, 'both pages read one list of names');
});

test("no boy's tool was lost, and nothing for teachers was added", () => {
  const expected = R.groups.flatMap(g => g.tiles).filter(t => t.studentHome !== false).map(t => t.key || t.id).sort();
  assert.deepEqual(cards.map(c => c.key).sort(), expected);
  assert.doesNotMatch(html, /teacher\.html|admin\.html|name-picker|chavrusa|class-dashboard|activity-history/);
});

test('a hidden (locked) tool leaves no empty gap', () => {
  assert.match(read('index.html'), /\.student-card-shell:not\(:has\(> \.game-card:not\(\.hidden\):not\(\.tile-locked-out\)\)\) \{ display: none; \}/);
});

test('Teacher Tools and Approvals never float over the wide rows of tiles', () => {
  assert.match(read('index.html'), /body:has\(#gamesArea:not\(\.hidden\)\) > \.admin-button, body:has\(#gamesArea:not\(\.hidden\)\) > \.approval-button \{ position: absolute; \}/);
});
