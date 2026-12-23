'use strict';
// "Open one game…" shows every item as the icon and name the boys see (owner, 21 Dec 2026):
// the boys' home tile if there is one, otherwise the Arcade tile. All on one screen, a small heading per group, no tabs, no search box.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

function load() {
  const ctx = { console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of ['arcade-open-policy.js', 'shared/home-tool-registry.js', 'shared/one-lock-icons.js']) vm.runInContext(read(f), ctx, { filename: f });
  return ctx;
}
function arcadeGames() {
  const src = read('multiplayer/center.js');
  const m = /var GAMES = (\[[\s\S]*?\n  \]);/.exec(src);
  assert.ok(m, 'multiplayer/center.js GAMES list found');
  return vm.runInNewContext(m[1]);
}

test('the Arcade icons and names are the same as the Arcade tiles (multiplayer/center.js)', () => {
  const { B3ItemIcons: I } = load();
  const games = arcadeGames();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(Object.keys(I.ARCADE).sort())), JSON.parse(JSON.stringify(games.map(g => g.key).sort())));
  games.forEach(g => assert.deepStrictEqual(Array.from(I.ARCADE[g.key]), [g.icon, g.name], g.key));
});

test('every item has a real icon and name; a boys\' home tile wins over the Arcade tile', () => {
  const ctx = load(), I = ctx.B3ItemIcons, P = ctx.B3ArcadeOpen;
  const items = (P && P.ITEMS) || [];
  assert.ok(items.length > 40, 'all items loaded');
  items.forEach(i => { const l = I.iconFor(i); assert.ok(l.icon && l.icon !== '⬜', i.id + ' has an icon'); assert.ok(l.name, i.id + ' has a name'); });
  const home = {};
  ctx.B3HomeToolRegistry.groups.forEach(g => g.tiles.forEach(t => { if (!t.companion && t.studentHome !== false && !home[t.id]) home[t.id] = t; }));
  ['shorashim', 'yiddish', 'gematria', 'chazara', 'halacha', 'my-island'].forEach(id => {
    const l = I.iconFor({ id, name: id }), t = home[id];
    assert.strictEqual(l.icon, t.icon, id); assert.strictEqual(l.name, t.title, id);
  });
  assert.strictEqual(I.iconFor({ id: 'yiddish' }).kind, 'img');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(I.iconFor({ id: 'checkers', name: 'Checkers' }))), { icon: '♟️', kind: '', name: 'Checkers' });
  assert.strictEqual(I.iconFor({ id: 'class-pointer', name: 'Class Pointer' }).icon, '👆');
  // The two Davening items must not both be called "Davening".
  assert.notStrictEqual(I.iconFor({ id: 'chayus-meter', name: 'x' }).name, I.iconFor({ id: 'davening', name: 'x' }).name);
  assert.strictEqual(I.iconFor({ id: 'chayus-meter', name: 'x' }).name, 'Chayus Meter');
});

test('the picker: one screen of icon tiles under group headings, no tabs, no search box', () => {
  const html = read('one-lock.html'), js = read('one-lock-editor.js');
  assert.doesNotMatch(html, /id="oneCats"/);
  assert.match(html, /<div id="oneItems"><\/div>/);
  const order = ['shared/one-lock.js', 'shared/home-tool-registry.js', 'shared/one-lock-icons.js', 'one-lock-editor.js'].map(f => html.indexOf('<script src="' + f));
  order.forEach(n => assert.ok(n > 0));
  assert.deepStrictEqual(order.slice().sort((a, b) => a - b), order, 'icons load before the editor');
  const draw = js.slice(js.indexOf('function drawOne()'), js.indexOf('function loadBoys()'));
  assert.match(draw, /L\.CATEGORIES\.forEach/);
  assert.match(draw, /className: 'tile'/);
  assert.match(draw, /el\('h3', \{ text: nameOfCat\(c\.id\) \}\)/);
  assert.doesNotMatch(draw, /subtabs\(|type: 'search'|<input/);
});

test('the picker starts on "The whole class", listed first; "Some boys" is one tap away (owner, 23 Dec 2026)', () => {
  const js = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'one-lock-editor.js'), 'utf8');
  assert.match(js, /\$\('pickOne'\)\.addEventListener\('click', function \(\) \{ nowPick = \{\}; nowBoys = \{\}; nowWho = 'class'; loadBoys\(\);/);
  assert.doesNotMatch(js + require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'one-lock.html'), 'utf8'), /one game for some boys/, 'it is called "Open one game…" now');
  assert.match(js, /\[\['class', 'The whole class'\], \['boys', 'Some boys'\]\]/);
});
