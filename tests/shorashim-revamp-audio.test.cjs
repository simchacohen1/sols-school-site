const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs');
const app = fs.readFileSync('shorashim/revamp/app.js', 'utf8');
const html = fs.readFileSync('shorashim/revamp/index.html', 'utf8');

const games = fs.readFileSync('shorashim/revamp/games.js', 'utf8');
/* Boys who cannot read must be able to hear every English word on the page, but only when they press 🔊. */
test('every place that prints an English word also has its 🔊 button', () => {
  for (const [name, src] of [['app', app], ['games', games]]) {
    const printers = src.split('\n').filter(l => /esc\((get\(id\)\.en|e\.en|q\.prompt\.en|c\.label|p\.en|r\.en|d\.en)\)/.test(l));
    assert.ok(printers.length >= 3, name);
    for (const l of printers.filter(x => !/fben|class="arena|class="choice he[^`]*data-id="\$\{esc\(c\.id\)\}" dir="rtl"/.test(x))) assert.match(l, /say\(|data-say/, 'English printed without 🔊 in ' + name + ': ' + l.trim().slice(0, 90));
  }
  assert.ok(app.includes("say(e.en, 'tiny')"), 'the feedback after an answer has its Hear it button');
  assert.match(app, /closest\('\[data-say\]'\)[\s\S]{0,120}speak\(b\.dataset\.say\)/, 'one handler speaks what a button carries');
});

test('the word itself is read (sayWord) only from a new word\'s 🔊 and when he put a word in its right place in drag and drop (owner 2026-12-23)', () => {
  const calls = (app + games).split('\n').filter(l => /\bsayWord\(|\bo\.play\(/.test(l) && !/function sayWord/.test(l));
  assert.equal(calls.length, 3); assert.ok(calls.some(l => /dataset\.sayhe/.test(l))); assert.ok(calls.some(l => /play: id => sayWord/.test(l))); assert.ok(calls.some(l => /✓ Right!/.test(l) && /if \(o\.play\) o\.play/.test(l)));
  assert.match(app, /if \(!voice\) return speak\(en\);/, 'Hebrew is read only by a Hebrew voice');
});

test('nothing is ever spoken by itself: speak() is only called from the 🔊 click handler', () => {
  for (const src of [app, games]) {
    const calls = src.split('\n').filter(l => /\bspeak\(/.test(l) && !/function speak\(/.test(l) && !/speak\(en\);/.test(l) && !/speechSynthesis\.speak/.test(l));
    for (const l of calls) assert.match(l, /dataset\.say/, 'auto speech: ' + l.trim().slice(0, 100));
  }
  assert.ok(!/hear_to_heb/.test(games), 'no listening game');
  assert.ok(!/q\.prompt\.speak/.test(app + games), 'no listening prompt');
});

test('the 🔊 is a separate button, so tapping it never answers or selects', () => {
  const css = fs.readFileSync('shorashim/revamp/style.css', 'utf8');
  assert.match(css, /\.say\{/);
  assert.doesNotMatch(app.split('\n').filter(l => /class="say/.test(l)).join('\n'), /class="choice/);
});

test('a wrong answer on a Hebrew-tile question names the right Hebrew (with nekudos) and its meaning, marked without color alone; the test shows nothing', () => {
  const fs2 = require('node:fs'), path2 = require('node:path');
  const app = fs2.readFileSync(path2.join(__dirname, '../shorashim/revamp/app.js'), 'utf8');
  const css = fs2.readFileSync(path2.join(__dirname, '../shorashim/revamp/style.css'), 'utf8');
  const html = fs2.readFileSync(path2.join(__dirname, '../shorashim/revamp/index.html'), 'utf8');
  assert.ok(app.includes('class="fbhe"') && app.includes('e.he') && app.includes("' = '") || app.includes('</span> = <span'), 'Hebrew = English in the feedback');
  assert.ok(/choices \.choice\.right::after\{content:"✓ correct"/.test(css), 'the right tile has a text mark');
  assert.ok(/choices \.choice\.wrong::after/.test(css));
  assert.ok(app.includes("if (st.mode === 'place') { if (b.dataset.id === id) b.classList.add('sel'); return; }"), 'the placement test still shows no right/wrong');
  assert.ok(html.includes('This takes a few minutes.') && !html.includes('About 5 minutes'));
});

