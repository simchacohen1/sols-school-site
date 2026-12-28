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

test('only English is ever read aloud, never the Hebrew, with or without a Hebrew voice on the computer (owner 2026-12-27)', () => {
  assert.doesNotMatch(app + games + html, /sayWord|sayhe|he-IL|SpeechSynthesisUtterance|speechSynthesis/, 'no Hebrew voice anywhere on the page');
  assert.match(app, /play: id => speak\(ent\(id\)\.en\)/, 'a right drop in drag and drop reads the English');
  const said = (app + games).match(/data-say="\$\{esc\(([^)]*)\)\}/g) || [];
  for (const x of said) assert.doesNotMatch(x, /\.he\b/, x);
  // run the real speak(): what reaches the voice is exactly the English it was given
  const src = app.slice(app.indexOf('function speak(text)')).split('\n')[0], heard = [];
  const speak = new Function('window', 'document', src + '\nreturn speak;')({ SolsVoice: { speak: t => { heard.push(t); } } }, { querySelectorAll: () => [] });
  speak('Son'); assert.deepEqual(heard, ['Son']);
});

test('nothing is ever spoken by itself: only his own tap speaks (a 🔊, a right drop, or turning over a review card)', () => {
  for (const src of [app, games]) {
    const calls = src.split('\n').filter(l => /\bspeak\(/.test(l) && !/function speak\(/.test(l) && !/play: id => speak\(ent\(id\)\.en\)/.test(l) && l.trim() !== 'speak(e.en);');
    for (const l of calls) assert.match(l, /dataset\.say/, 'auto speech: ' + l.trim().slice(0, 100));
  }
  const open = app.slice(app.indexOf('function cardOpen()'), app.indexOf('function cardSaid('));
  assert.equal(app.split('\n').filter(l => l.trim() === 'speak(e.en);').length, 1); assert.match(open, /\n\s+speak\(e\.en\);/, 'the review card reads its English when he taps it');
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

