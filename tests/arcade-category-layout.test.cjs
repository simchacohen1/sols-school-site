// B3 ET, 18 Dec 2026: "on the games page, when we scroll down the list of games, the screen turns white."
// The Arcade shows its categories two to a row. A grid row stretched every box to the tallest one, so the box next to the
// 10 Dreidel games became an empty white panel about 2,000 px tall. These checks keep the fix in place; the real-browser
// check is e2e-staging/games-scroll-white.spec.ts.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const css = fs.readFileSync('multiplayer/center.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const js = fs.readFileSync('multiplayer/center.js', 'utf8');

// The value of `prop` in the LAST rule whose selector list is exactly `selector` (later rules win).
function lastValue(selector, prop) {
  let found = null;
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1].split(',').map(s => s.trim()).includes(selector)) {
      const decl = m[2].split(';').map(d => d.split(':')).find(([p]) => p && p.trim() === prop);
      if (decl) found = decl.slice(1).join(':').trim();
    }
  }
  return found;
}

test('each category box is only as tall as its own games (no stretched empty panel beside a long category)', () => {
  assert.equal(lastValue('.category-shelf', 'align-items'), 'start');
});

test('a big category spans both columns with more games to a row', () => {
  assert.equal(lastValue('.category-shelf>.category-wide', 'grid-column'), '1/-1');
  assert.match(lastValue('#gameCategories .category-group.category-wide .category-game-grid', 'grid-template-columns') || '', /^repeat\(auto-fill,minmax\(\d+px,1fr\)\)$/);
  // Beats the 3+2 centring rules (#gameCategories .category-game-grid>.game:nth-child(4):nth-last-child(2) ...).
  assert.equal(lastValue('#gameCategories .category-group.category-wide .category-game-grid>.game:nth-child(n)', 'grid-column'), 'auto');
});

test('the Dreidel category (10 games) is drawn wide; the 5-game categories stay two to a row', () => {
  const min = Number((/var WIDE_CATEGORY_MIN = (\d+);/.exec(js) || [])[1]);
  assert.ok(min >= 5 && min < 10, 'WIDE_CATEGORY_MIN is between 5 and 9');
  assert.match(js, /games\.length > WIDE_CATEGORY_MIN \? " category-wide" : ""/);
  const dreidel = (js.match(/"dreidel-[a-z]+": "dreidel"/g) || []).length;
  assert.ok(dreidel > min, 'the Dreidel category has more games than the limit, so it is wide');
});

test('the Arcade page loads the fixed files (new version stamps)', () => {
  const html = fs.readFileSync('multiplayer/index.html', 'utf8');
  assert.match(html, /center\.css\?v=nowhite-20261218/);
  assert.match(html, /center\.js\?v=20261218-nowhite/);
});
