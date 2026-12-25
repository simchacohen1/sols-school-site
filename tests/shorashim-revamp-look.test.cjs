'use strict';
// Regression: the boy's Shorashim pages got the bright cartoon look (look.css). It is a look only: every old id stays, nothing about
// listening or saying words aloud, Hebrew always carries nekudos, the menorah has straight branches, and only the boy page loads it.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const dir = path.join(__dirname, '..', 'shorashim', 'revamp');
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), css = fs.readFileSync(path.join(dir, 'look.css'), 'utf8');
const teacher = fs.readFileSync(path.join(dir, 'teacher.html'), 'utf8'), pictures = fs.readFileSync(path.join(dir, 'pictures.html'), 'utf8');

test('the boy page loads look.css and wears body.boy; the teacher and picture pages do not', () => {
  assert.match(html, /<body class="boy">/);
  assert.match(html, /href="look\.css\?v=/);
  assert.ok(html.indexOf('href="style.css') < html.indexOf('href="look.css'), 'look.css comes after style.css');
  assert.ok(!/look\.css/.test(teacher) && !/look\.css/.test(pictures));
});

test('every rule in look.css is scoped to body.boy, so nothing else changes', () => {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = stripped.split('}').map(s => s.trim()).filter(Boolean).map(s => s.replace(/^(@(media|container)[^{]*\{\s*)+/, '').trim()).filter(Boolean);
  for (const r of rules) { const sel = r.split('{')[0].trim(); if (!sel) continue; for (const part of sel.split(',')) assert.ok(/^(html\.b3-chanukah )?body\.boy/.test(part.trim()), 'unscoped selector: ' + part.trim()); }
});

test('the old ids the app and the specs use are all still there', () => {
  for (const id of ['startBtn', 'rewardsBtn', 'friendsBtn', 'speedBtn', 'wallBtn', 'unsureBtn', 'nextBtn', 'skipBtn', 'stopBtn', 'moreBtn', 'finishBtn', 'speedStop', 'speedAgain', 'speedHome', 'wallBack', 'wallBox', 'wallFilter', 'choices', 'speedChoices', 'segs', 'hud', 'hudPts', 'hudStreak', 'side', 'tabs', 'tiles', 'doneStars', 'luGo', 'pgoBtn', 'pstartBtn']) assert.ok(html.includes('id="' + id + '"'), 'missing #' + id);
  for (const v of ['v-home', 'v-q', 'v-intro', 'v-done', 'v-speedpick', 'v-speed', 'v-speeddone', 'v-wall', 'v-rewards', 'v-friends', 'v-levelup']) assert.ok(html.includes('id="' + v + '"'), 'missing ' + v);
});

test('stars and streak show in the top bar, filled in by the same hud() that fills the round bar', () => {
  assert.ok(html.includes('id="topPts"') && html.includes('id="topStreak"'));
  const app = fs.readFileSync(path.join(dir, 'app.js'), 'utf8');
  assert.match(app, /\$\('topPts'\)\.textContent = '⭐ ' \+ st\.pointsTotal/);
  assert.match(app, /\$\('topStreak'\)\.textContent = '🔥 ' \+ st\.streak/);
});

test('no listening or microphone screens; the one saying-aloud line is the new word screen the owner asked for (2026-12-23)', () => {
  assert.equal((html.match(/say the word/gi) || []).length, 1); assert.match(html, /id="meet3">Say the word and its translation out loud <b>3 times<\/b>\./);
  for (const [name, txt] of [['index.html', html], ['look.css', css]]) assert.ok(!/listening|pronunc|microphone|say it out loud|waveform/i.test(txt), name + ' mentions listening/speaking');
});

test('Hebrew in the boy page always has nekudos', () => {
  const body = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<script[\s\S]*?<\/script>/g, '');
  const words = body.match(/[א-תְ-ׇ]+/g) || [];
  assert.ok(words.length >= 1, 'the Hebrew title is there');
  for (const w of words) assert.match(w, /[ְ-ׇּׁׂ]/, 'no nekudos: ' + w);
});

test('the menorah has straight branches: only straight bars, no curves', () => {
  const m = html.match(/<symbol id="s-menorah"[\s\S]*?<\/symbol>/);
  assert.ok(m, 'the menorah is drawn');
  assert.ok(!/<path|<circle|<polyline|<polygon|<line/.test(m[0]), 'only rectangles (and flames), no curved arms');
  assert.equal((m[0].match(/<rect/g) || []).length >= 10, true, 'base, stem, bar and seven uprights');
});

test('no logos, brands or known characters in the new markup', () => {
  assert.ok(!/<image|<img/.test(html.replace(/<!--[\s\S]*?-->/g, '')) || !/href="data:|xlink:href/.test(html), 'no pasted images');
  assert.ok(!/mario|pokemon|disney|minecraft|roblox|sonic|pixar|lego/i.test(html + css));
});

test('the menorah beside Home shows only while the site Chanukah theme is on (html.b3-chanukah), not all year', () => {
  const look = require('node:fs').readFileSync('shorashim/revamp/look.css', 'utf8');
  assert.match(look, /body\.boy \.menorah\{display:none;/, 'hidden by default');
  assert.match(look, /html\.b3-chanukah body\.boy \.menorah\{display:block\}/, 'shown with the theme');
  assert.ok(!/(^|\n)body\.boy \.menorah\{[^}]*display:block/.test(look), 'never shown without the theme');
  assert.match(look, /body\.boy \.tabhome\{margin-left:auto;/, 'Home stays on the right without the menorah');
  const theme = require('node:fs').readFileSync('chanukah-theme.js', 'utf8');
  assert.match(theme, /html\.classList\.toggle\("b3-chanukah", on\)/);
  assert.ok(!/shorashim/i.test(theme.slice(theme.indexOf('OFF_PATHS'), theme.indexOf('function pageIsExcluded'))), 'the theme is not switched off on this page');
});
