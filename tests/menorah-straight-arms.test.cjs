'use strict';
// Every menorah on the site has straight diagonal branches (like the Rambam's drawing), never rounded arms. The menorah emoji
// draws curved arms in most fonts, so the Arcade, the game page and the Chanukah theme settings must not show it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const EMOJI = '\u{1F54E}';

test('no visible menorah emoji in the Arcade, the game page, the theme settings or What\'s new', () => {
  for (const f of ['multiplayer/center.js', 'multiplayer/game.js', 'chanukah-theme-admin.js', 'chanukah-theme.js', 'shared/whats-new.json']) {
    const code = read(f).split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');   // comments may mention it
    assert.equal(code.includes(EMOJI), false, f + ' shows the curved menorah emoji');
  }
});

test('the drawn menorahs use straight lines only', () => {
  const t = require('../chanukah-theme.js');
  for (const svg of [t.tileSvg(), t.bannerSvg(8)]) {
    for (const m of svg.matchAll(/ d="([^"]+)"/g)) {
      if (/[CcSsQqTtAa]/.test(m[1]) && /M0 16|M58 70/.test(m[1])) assert.fail('menorah path has a curve: ' + m[1]);
    }
  }
});
