'use strict';
// Pictures on the English answers (owner 2026-12-20). In every Hebrew-to-English multiple choice (the word check, round questions,
// word race, speed run) each answer shows the approved picture of ITS OWN word beside the meaning, all the same size, plus its own 🔊
// that only speaks. All or nothing: one answer without an approved picture, or one picture that fails to load, and the whole question
// shows none (English and 🔊 stay), so a picture can never give the answer away. The words asked and the scoring do not change.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const P = require('../shorashim/revamp/pics.js');
const dir = path.join(__dirname, '..', 'shorashim', 'revamp');
const read = f => fs.readFileSync(path.join(dir, f), 'utf8');
const app = read('app.js'), games = read('games.js'), css = read('style.css'), html = read('index.html');

const HOUSE = P.emojiUrl('🏠'), MAIL = P.emojiUrl('📮'), DOG = P.emojiUrl('🐕'), BOOK = P.emojiUrl('📖');
const DRAWN = 'https://funtorahtools.com/shorashim/revamp/pics/tree.svg';
const approved = { a: { url: HOUSE }, b: { url: MAIL }, c: { url: DOG }, d: { url: BOOK }, e: { url: DRAWN }, n: { url: P.NONE }, bad: { url: 'http://x.example/a.png' } };

test('choicePics: every answer gets the picture of its own word', () => {
  assert.deepEqual(P.choicePics(approved, ['c', 'a', 'd', 'b']), { c: DOG, a: HOUSE, d: BOOK, b: MAIL });
  assert.deepEqual(P.choicePics(approved, ['a', 'e']), { a: HOUSE, e: DRAWN });
});

test('choicePics: one answer without an approved picture means no pictures for the whole question', () => {
  assert.equal(P.choicePics(approved, ['a', 'b', 'c', 'zz']), null, 'no picture at all');
  assert.equal(P.choicePics(approved, ['a', 'b', 'c', 'n']), null, 'the owner chose "no picture"');
  assert.equal(P.choicePics(approved, ['a', 'b', 'c', 'bad']), null, 'not an https picture');
  assert.equal(P.choicePics({}, ['a', 'b']), null);
  assert.equal(P.choicePics(null, ['a', 'b']), null);
  assert.equal(P.choicePics(approved, ['a']), null, 'a single answer is not a choice');
  assert.equal(P.choicePics(approved, undefined), null);
});

test('choicePicHTML: decorative and without text, so the answer text and its spoken name stay exactly the English', () => {
  const e = P.choicePicHTML(HOUSE);
  assert.match(e, /^<span class="cpic picemoji n1" aria-hidden="true" data-e="🏠"><\/span>$/);
  assert.equal(e.replace(/<[^>]*>/g, ''), '', 'no text inside: the emoji is drawn by CSS');
  const two = P.choicePicHTML(P.emojiUrl('🏠🌳'));
  assert.match(two, /picemoji n2/);
  const d = P.choicePicHTML(DRAWN);
  assert.match(d, /^<span class="cpic" aria-hidden="true"><img class="picimg" alt="" src="\/shorashim\/revamp\/pics\/tree\.svg"/);
  assert.equal(d.replace(/<[^>]*>/g, ''), '');
  assert.equal(P.choicePicHTML(P.NONE), '');
  assert.equal(P.choicePicHTML('javascript:alert(1)'), '');
  assert.ok(!/["<>]/.test(P.choicePicHTML('https://x.example/a.png?q="><b>').replace(/^<span class="cpic" aria-hidden="true"><img class="picimg" alt="" src="|" referrerpolicy="no-referrer" decoding="async"><\/span>$/g, '')), 'the address is escaped');
});

/* the answer renderer of app.js, run on its own with a tiny fake page */
function appHelpers(pictures, help) {   // help = the question's Hebrew word still shows its picture (a new word)
  const start = app.indexOf('  function choicePics(q)'), end = app.indexOf('  /* turning the flashcard');
  const line = app.slice(app.indexOf('  const hebChoice'), app.indexOf('\n', app.indexOf('  const choiceHTML')));
  assert.ok(start > 0 && end > start && line.length > 20, 'helpers found in app.js');
  const body = app.slice(start, end) + '\n' + line;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const say = (text, cls) => `<button type="button" class="say${cls ? ' ' + cls : ''}" data-say="${esc(text)}" aria-label="Hear ${esc(text)}">🔊</button>`;
  const ctx = { Pics: P, helpPic: () => (help ? 'x' : ''), hebPics: () => null, hebPicHTML: () => '', st: { pictures }, esc, say, out: {} };
  vm.runInNewContext(body + '\nout.choicePics = choicePics; out.enChoice = enChoice; out.markPics = markPics; out.choiceHTML = choiceHTML;', ctx);
  return ctx.out;
}
const q4 = { type: 'heb_to_meaning', choices: [{ id: 'a', label: 'House' }, { id: 'b', label: 'Sent' }, { id: 'c', label: 'Dog' }, { id: 'd', label: 'Book' }] };

test('app.js: every English answer shows its own picture, the same box on each, with a separate 🔊 outside the answer button', () => {
  const h = appHelpers(approved), pics = h.choicePics(q4);
  assert.deepEqual(Object.keys(pics), ['a', 'b', 'c', 'd']);
  const out = h.choiceHTML(q4, pics);
  const cards = out.split('<div class="cw').slice(1);
  assert.equal(cards.length, 4);
  for (const c of q4.choices) {
    const card = cards.find(x => x.includes('data-id="' + c.id + '"'));
    const btn = card.slice(card.indexOf('<button type="button" class="choice'), card.indexOf('</button>') + 9);
    assert.match(card, /^ hasSay hasPic">/);
    assert.ok(btn.includes(P.choicePicHTML(approved[c.id].url)), c.id + ' shows its own picture');
    assert.equal(btn.replace(/<[^>]*>/g, ''), c.label, 'the answer text is just the English');
    assert.ok(!btn.includes('data-say'), 'the 🔊 is not inside the answer button');
    assert.ok(card.slice(card.indexOf('</button>')).includes('data-say="' + c.label + '"'), 'its own 🔊 after the button');
  }
  assert.equal((out.match(/class="cpic/g) || []).length, 4, 'the same picture box on every answer');
});

test('app.js: while the picture is on the Hebrew word, the English answers show none (owner 2026-12-23), so he still has to read them', () => {
  assert.equal(appHelpers(approved, true).choicePics(q4), null);
});

test('app.js: one answer without a picture: no picture on any answer, the English and the 🔊 stay as before', () => {
  const { d, ...three } = approved, h = appHelpers(three);
  assert.equal(h.choicePics(q4), null);
  const out = h.choiceHTML(q4, null);
  assert.ok(!/cpic|withpic|hasPic/.test(out));
  assert.equal((out.match(/data-say=/g) || []).length, 4);
  assert.equal(out, q4.choices.map(c => `<div class="cw hasSay"><button type="button" class="choice" data-id="${c.id}">${c.label}</button><button type="button" class="say" data-say="${c.label}" aria-label="Hear ${c.label}">🔊</button></div>`).join(''), 'exactly the answers of before');
});

test('app.js: only Hebrew-to-English questions get pictures on English answers; Hebrew answers have none unless the word is new', () => {
  const h = appHelpers(approved);
  for (const type of ['meaning_to_heb', 'odd_one_out', 'match', undefined]) assert.equal(h.choicePics(Object.assign({}, q4, { type })), null, String(type));
  const heb = Object.assign({}, q4, { type: 'meaning_to_heb' }), out = h.choiceHTML(heb, null);
  assert.ok(!/cpic|data-say/.test(out));
  assert.equal((out.match(/class="choice he"/g) || []).length, 4);
});

/* a fake answers box for markPics */
function fakeBox(imgs) {
  const els = { cpic: [], withpic: [], hasPic: [] };
  const mk = cls => { const e = { removed: false, cls: new Set([cls]), remove() { this.removed = true; }, classList: { remove: c => e.cls.delete(c) } }; return e; };
  for (let i = 0; i < 4; i++) { els.cpic.push(mk('cpic')); els.withpic.push(mk('withpic')); els.hasPic.push(mk('hasPic')); }
  const box = { dataset: {}, querySelectorAll: sel => sel === '.cpic img' ? imgs : (sel === '.cpic' ? els.cpic : (sel === '.withpic' ? els.withpic : (sel === '.hasPic' ? els.hasPic : []))) };
  return { box, els };
}
const fakeImg = (complete, w) => { const img = { complete, naturalWidth: w, on: {} }; img.addEventListener = (t, f) => { img.on[t] = f; }; return img; };

test('app.js: one picture that fails to load takes the pictures off every answer of the question', () => {
  const h = appHelpers(approved), imgs = [fakeImg(false, 0), fakeImg(false, 0)], { box, els } = fakeBox(imgs);
  h.markPics(box, { a: 1 });
  assert.equal(box.dataset.pics, 'on');
  assert.ok(imgs.every(i => typeof i.on.error === 'function'));
  imgs[1].on.error();
  assert.equal(box.dataset.pics, 'off');
  assert.ok(els.cpic.every(e => e.removed), 'every picture removed');
  assert.ok(els.withpic.every(e => !e.cls.has('withpic')) && els.hasPic.every(e => !e.cls.has('hasPic')));
  imgs[0].on.error();   // a second failure changes nothing
  assert.equal(box.dataset.pics, 'off');
});

test('app.js: a picture that already failed (cached broken) hides them all at once; no pictures marks the box off', () => {
  const h = appHelpers(approved), { box, els } = fakeBox([fakeImg(true, 0)]);
  h.markPics(box, { a: 1 });
  assert.equal(box.dataset.pics, 'off'); assert.ok(els.cpic.every(e => e.removed));
  const ok = fakeBox([fakeImg(true, 120)]); h.markPics(ok.box, { a: 1 }); assert.equal(ok.box.dataset.pics, 'on');
  const none = fakeBox([]); h.markPics(none.box, null); assert.equal(none.box.dataset.pics, 'off');
});

test('every Hebrew-to-English multiple choice uses the picture answers: word check and rounds, speed run, word race', () => {
  const sc = app.slice(app.indexOf('function showChoices'), app.indexOf('/* One question on screen'));
  assert.match(sc, /const pics = choicePics\(q\);/);
  assert.match(sc, /choiceHTML\(q, pics\); markPics\(\$\('choices'\), pics\);/);
  const sp = app.slice(app.indexOf('function speedNext'), app.indexOf('function speedAnswer'));
  assert.match(sp, /q\.choices\.map\(c => enChoice\(c, pics\)\)/);
  assert.match(sp, /markPics\(\$\('speedChoices'\), pics\)/);
  assert.match(app, /const gameCtx = onDone => \(\{[^}]*choicePics, enChoice, markPics \}\);/);
  const race = games.slice(games.indexOf('function race('), games.indexOf('const WHACK_GRACE'));
  assert.match(race, /const pics = !he && o\.choicePics \? o\.choicePics\(q\) : null, hp = /);
  assert.match(race, /o\.enChoice\(c, pics\)/);
  assert.match(race, /o\.markPics\(box\.querySelector\('\.choices\.rc'\), pics\)/);
});

test('the 🔊 only speaks: the page-wide speaker click never answers, and answers are wired to .choice only', () => {
  assert.match(app, /document\.addEventListener\('click', ev => \{ const b = ev\.target\.closest && ev\.target\.closest\('\[data-say\]'\); if \(b && b\.dataset\.sayhe\) sayWord\(b\.dataset\.sayhe, b\.dataset\.say\); else if \(b && b\.dataset\.say\) speak\(b\.dataset\.say\); \}\);/);
  assert.match(app, /\$\('choices'\)\.querySelectorAll\('\.choice'\)\.forEach\(b => b\.onclick = \(\) => choose\(b\.dataset\.id\)\)/);
  assert.match(app, /\$\('speedChoices'\)\.querySelectorAll\('\.choice'\)\.forEach\(b => \{ b\.onclick = \(\) => speedAnswer\(b\.dataset\.id\); \}\)/);
});

test('nothing about which words are asked or how they are scored changed: the questions are still built by quiz.js the same way', () => {
  assert.match(app, /if \(game === 'mc' \|\| game === 'mc2' \|\| game === 'odd'\) showChoices\(build\(game === 'mc' \? 'heb_to_meaning'/);
  assert.match(app, /const id = sp\.ids\[sp\.i\], q = Q\.build\(\{ bank: st\.bank, words: st\.words, id, activity: 'heb_to_meaning', rand: Math\.random \}\);/);
  assert.match(app, /const ok = id === st\.q\.answer;/);
  assert.match(app, /if \(st\.mode === 'place'\) \{ if \(b\.dataset\.id === id\) b\.classList\.add\('sel'\); return; \}/, 'the word check still shows no right or wrong');
});

test('the same picture box on every answer, and the new files are loaded (cache bust)', () => {
  assert.match(css, /\.choice\.withpic \.cpic\{flex:none;width:56px;height:56px;/);
  assert.match(css, /\.cpic\.picemoji::before\{content:attr\(data-e\)/);
  assert.match(css, /\.cpic \.picimg\{width:100%;height:100%;object-fit:contain\}/);
  assert.ok(html.includes('pics.js?v=20261220-choicepics')); assert.match(html, /games\.js\?v=2026122\d-/);
  assert.match(html, /app\.js\?v=2026122\d-/);
  assert.match(html, /style\.css\?v=2026122\d-/);   // a later CSS change may bump it again
});
