const test = require('node:test'), assert = require('node:assert/strict');
const I = require('../shared/teacher-home-icons.js'), L = require('../shared/teacher-home-layout.js');
const ids = new Set(I.ids());
test('every Teacher Home tile and sidebar item has an illustrated icon (no emoji left)', () => {
  const need = [...L.TILES.map(t => t.id), ...L.SIDE];
  const missing = need.filter(id => !ids.has(id));
  assert.deepEqual(missing, []);
});
test('icons are plain static SVG: same viewBox, no scripts, no external links', () => {
  for (const id of ids) {
    const m = I.markup(id);
    assert.match(m, /^<svg [^>]*viewBox="0 0 48 48"/, id);
    assert.ok(!/<script|onload|onclick|href=|xlink|javascript:/i.test(m), id + ' has nothing active in it');
  }
});
test('unknown ids return null so the page keeps its fallback', () => { assert.equal(I.markup('nope'), null); });
