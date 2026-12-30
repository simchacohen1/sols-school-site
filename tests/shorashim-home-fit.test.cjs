'use strict';
// Boys' report (16-17 Dec 2026): on the Shorashim home "Play a round" and the top tabs were cut off or on top of each other.
// The home sized itself by the WINDOW height only, so a zoomed-in Chromebook, a short window or the homework bar above the
// page made the left card spill its buttons below the screen or over the word tiles. These checks keep the fix in place;
// e2e/shorashim-games-layout.spec.ts ("home fits a short page area") checks it in a real browser.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '..', 'shorashim', 'revamp');
const style = fs.readFileSync(path.join(dir, 'style.css'), 'utf8');
const look = fs.readFileSync(path.join(dir, 'look.css'), 'utf8');
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');

test('the page area is a size container, and the home card is a width container', () => {
  assert.match(style, /#stage\{container:stage \/ size\}/);
  assert.match(style, /\.home \.start\{container:startcard \/ inline-size;min-height:0\}/);
});

test('the home shrinks by the room the page area really has, in steps', () => {
  assert.match(look, /@container stage \(max-height:540px\)\{/);
  assert.match(look, /@container stage \(max-height:660px\)\{\s*@container startcard \(max-width:400px\)\{/);   // a narrow card shrinks sooner
  assert.match(look, /@container stage \(max-height:400px\)\{[^}]*\.scrollrow\{display:none\}/);
  assert.match(look, /@container stage \(max-height:300px\)\{[^}]*\.plan\{display:none\}/);
});

test('Play a round never gets wider than its card', () => {
  assert.match(style, /\.home \.btn\.huge\{max-width:100%;white-space:nowrap\}/);
  assert.match(look, /@container startcard \(max-width:390px\)\{\s*body\.boy \.home \.btn\.huge\{/);
});

test('the two cards stack only below 700px wide, and then the page area scrolls instead of the cards overlapping', () => {
  assert.match(style, /@media \(max-width:700px\)\{\.home\{grid-template-columns:1fr;grid-template-rows:auto auto\}\}/);
  assert.doesNotMatch(style, /\.home\{grid-template-columns:1fr;grid-template-rows:auto 1fr\}/);
});

test('the top tabs wrap to a second row instead of being cut off', () => {
  assert.match(style, /\.tabs\{flex:none;display:flex;flex-wrap:wrap;/);
});

test('the new CSS is loaded (cache bust)', () => {
  assert.ok(/style\.css\?v=(202612[23]\d|202[7-9]\d{4})-/.test(html));
  assert.ok(/look\.css\?v=(202612[23]\d|202[7-9]\d{4})-/.test(html));
});
