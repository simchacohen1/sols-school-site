// The boys' Chazara tile opens the new Chazara (chazara-cycle, PR 1309), not the old chart.
// The teacher side, homework links and the old page itself stay as they were.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

function loadRegistry() {
  const sandbox = {};
  vm.runInNewContext(read('shared/home-tool-registry.js'), sandbox);
  return sandbox.B3HomeToolRegistry;
}

test('the boys\' Chazara tile opens the new Chazara; teachers keep the Chazara dashboard', () => {
  const reg = loadRegistry();
  const tiles = reg.groups.flatMap(g => g.tiles).filter(t => t.id === 'chazara');
  assert.equal(tiles.length, 1, 'one Chazara tile');
  assert.equal(tiles[0].href, 'chazara-cycle/index.html');
  assert.equal(tiles[0].teacherHref, 'chazara/teacher.html');
  assert.notEqual(tiles[0].studentHome, false, 'still on the boys\' home');
});

test('the new Chazara page exists and is closed the same way as the old one', () => {
  const html = read('chazara-cycle/index.html');
  assert.match(html, /game-gate\.js[^"]*" data-game-id="chazara"/);
  assert.match(html, /student-lock\.js[^"]*" data-feature="chazara"/);
  assert.ok(fs.existsSync(path.join(ROOT, 'chazara/index.html')), 'old page is kept');
});

test('every page loads the same (new) version of the tile list, so browsers pick up the switch', () => {
  const pages = ['index.html', 'teacher-home.html', 'games-tools-settings.html', 'multiplayer/index.html',
    'one-lock.html', 'shakla/index.html', 'teacher-preview-tool.html'];
  const versions = new Set(pages.map(p => {
    const m = read(p).match(/home-tool-registry\.js\?v=([A-Za-z0-9_-]+)/);
    assert.ok(m, p + ' loads the tile list');
    return m[1];
  }));
  assert.equal(versions.size, 1, 'one version everywhere: ' + [...versions].join(', '));
  assert.notEqual([...versions][0], '20261216-shakla1', 'version was bumped for the switch');
});

test('What\'s new tells teachers about the new Chazara', () => {
  const data = JSON.parse(read('shared/whats-new.json'));
  const lines = data.weeks.flatMap(w => w.groups.flatMap(g => g.items));
  assert.ok(lines.some(t => /Chazara tile and Follow the Teacher now open the new Chazara/.test(t)));
});

test('Follow the Teacher: "send boys to Chazara" goes to the new Chazara', () => {
  const sandbox = {};
  vm.runInNewContext(read('follow-teacher/core.js'), sandbox);
  const core = sandbox.FTTFollowTeacherCore;
  assert.ok(core && core.DESTINATIONS, 'follow-teacher core loads');
  assert.equal(core.DESTINATIONS.chazara.path, '/chazara-cycle/');
  assert.equal(core.destinationPath({ destination: 'chazara' }), '/chazara-cycle/');
  // Every page loads the same, new version of it.
  const v = f => (read(f).match(/core\.js\?v=([A-Za-z0-9_-]+)/) || [])[1];
  assert.equal(v('game-gate.js'), '20261221-chazara-cycle');
  assert.equal(v('index.html'), '20261221-chazara-cycle');
  assert.equal(v('follow-teacher/teacher.html'), '20261221-chazara-cycle');
});

test('homework Chazara items stay on the old chart (owner, 21 Dec 2026)', () => {
  assert.match(read('assignment-center/homework-items.js'), /chazara: \{ name: 'Chazara', icon: '🔁', url: '\.\.\/chazara\/index\.html' \}/);
  assert.match(read('assignment-center/homework-common.js'), /chazara: '\.\.\/chazara\/index\.html'/);
});
