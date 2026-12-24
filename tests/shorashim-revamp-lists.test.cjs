const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), { execFileSync } = require('node:child_process');
const E = require('../shorashim/revamp/engine.js');
const Q = require('../shorashim/revamp/quiz.js');
const L = require('../shorashim/revamp/lists.js');
const vocab = require('../shorashim/revamp/bank.json');
const builtin = require('../shorashim/revamp/lists.json').lists;

const words = n => Array.from({ length: n }, (_, i) => ({ id: 'x-' + String(i).padStart(4, '0'), he: 'מִלָּה' + 'אבגדהוזחטי'[i % 10] + 'ךםןףץ'[Math.floor(i / 10) % 5] + (i > 49 ? 'ת' : ''), en: 'word' + String.fromCharCode(97 + (i % 26)) + String.fromCharCode(97 + Math.floor(i / 26)) + 'q' + i }));

test('the built-in lists file is up to date and every list in it is usable', () => {
  execFileSync('node', ['scripts/shorashim-revamp/build-lists.cjs', '--check'], { cwd: require('node:path').resolve(__dirname, '..') });
  assert.deepEqual(builtin.map(l => l.key), ['vocab1', 'booklet', 'perek18', 'perek19']);
  const seen = new Set(vocab.entries.map(e => e.id));
  for (const l of builtin.filter(l => l.entries)) {
    assert.equal(l.entries.length, l.count);
    assert.ok(l.count >= 100, l.key);
    assert.ok(L.validate(l.entries).ok, l.key + ': ' + L.validate(l.entries).problems.join(' '));
    for (const e of l.entries) { assert.ok(!seen.has(e.id), 'id used twice: ' + e.id); seen.add(e.id); assert.match(e.id, L.ID_RE); assert.ok(e.he && e.en); }
  }
});

test('pasted words: Hebrew | English per line, English first is turned around, unreadable lines are reported', () => {
  const r = L.parseLines('הָלַךְ | walked\nsat - יָשַׁב\nאָכַל\t ate\n\nnot a pair\nhello | world\nבָּרָא | created | made');
  assert.deepEqual(r.entries.map(e => [e.he, e.en]), [['הָלַךְ', 'walked'], ['יָשַׁב', 'sat'], ['אָכַל', 'ate'], ['בָּרָא', 'created / made']]);
  assert.deepEqual(r.bad, ['not a pair', 'hello | world']);
  assert.equal(L.makeId('הָלַךְ', 'Walked'), L.makeId(' הָלַךְ ', 'walked'), 'the same word typed twice is the same word');
  assert.match(L.makeId('א', 'a'), L.ID_RE);
});

test('a list needs enough different words; too few, too many or look-alike meanings are refused with a plain reason', () => {
  assert.equal(L.validate(words(5)).ok, false);
  assert.match(L.validate(words(5)).problems[0], /at least 6/);
  assert.ok(L.validate(words(6)).ok);
  assert.ok(L.validate(words(300)).ok);
  assert.equal(L.validate(words(301)).ok, false);
  const same = words(8).map(e => ({ ...e, en: 'saw' }));
  assert.equal(L.validate(same).ok, false);
  assert.match(L.validate(same).problems[0], /same meaning/);
  const dup = words(8); dup.push(dup[0]);
  assert.equal(L.validate(dup).ok, false);
});

test('a list becomes levels of 5 in its own order, with no tiny or oversized level', () => {
  for (const n of [6, 9, 10, 11, 14, 15, 20, 21, 23, 24, 95, 300]) {
    const b = L.toBank(words(n));
    assert.equal(b.entries.length, n);
    assert.deepEqual(b.levels.flatMap(l => l.ids), words(n).map(e => e.id), 'order kept, every word once');
    assert.ok(b.levels.every(l => l.ids.length <= 7 && (b.levels.length === 1 || l.ids.length >= 4)), n + ': ' + b.levels.map(l => l.ids.length));
    b.levels.forEach(l => l.ids.forEach(id => assert.equal(b.entries.find(e => e.id === id).level, l.n)));
  }
});

test('stored lists round-trip with their order, and a broken stored list is read safely', () => {
  const es = words(12), st = L.toStored('  Week   3 ', es);
  assert.equal(st.name, 'Week 3');
  assert.deepEqual(L.fromStored(st), es);
  assert.deepEqual(L.fromStored(null), []);
  assert.deepEqual(L.fromStored({ words: { 'X!': { he: 'א', en: 'a', o: 0 }, 'x-ok1': { he: 'ב', en: 'b', o: 1 }, 'x-ok2': { he: 'ג' } } }).map(e => e.id), ['x-ok1']);
});

test('the list a class uses: built-in, the teacher\'s own, and a list that cannot be found', () => {
  const v = L.activeFor({ settings: {}, vocabBank: vocab, builtin });
  assert.equal(v.key, 'vocab1'); assert.equal(v.bank.entries.length, vocab.entries.length); assert.equal(v.bank.levels.length, 137); assert.equal(vocab.levels.length, 70, 'the file itself is not changed');
  const bk = L.activeFor({ settings: { listKey: 'booklet' }, vocabBank: vocab, builtin });
  assert.equal(bk.count, 180); assert.equal(bk.bank.entries.length, 180); assert.ok(bk.bank.entries.every(e => e.id.startsWith('bk-')));
  const own = L.toStored('Week 3', words(14));
  const c = L.activeFor({ settings: { listKey: 'c-abc123' }, vocabBank: vocab, builtin, custom: own });
  assert.equal(c.name, 'Week 3'); assert.equal(c.bank.entries.length, 14);
  assert.ok(L.activeFor({ settings: { listKey: 'c-abc123' }, vocabBank: vocab, builtin, custom: null }).error);
  assert.ok(L.activeFor({ settings: { listKey: 'c-abc123' }, vocabBank: vocab, builtin, custom: L.toStored('Tiny', words(3)) }).error);
  assert.ok(L.activeFor({ settings: { listKey: 'nonsense' }, vocabBank: vocab, builtin }).error);
});

test('every question, the placement test and the games use only the words of the class list', () => {
  const picks = vocab.entries.slice(0, 7).map(e => ({ id: e.id, he: e.he, en: e.en })).concat(words(8));   // a mix of bank words and typed ones
  const act = L.activeFor({ settings: { listKey: 'c-mixed01' }, vocabBank: vocab, builtin, custom: L.toStored('Mix', picks) });
  const bank = act.bank, ids = new Set(picks.map(e => e.id));
  assert.equal(bank.entries.length, 15);
  for (const e of picks) for (const activity of ['heb_to_meaning', 'meaning_to_heb', 'hear_to_heb', 'odd_one_out', 'match']) {
    const q = Q.build({ bank, words: { [e.id]: { right: { match: 3 } } }, id: e.id, activity, rand: Math.random });
    const used = q.type === 'match' ? q.pairs.map(p => p.id) : q.choices.map(c => c.id);
    assert.ok(used.every(id => ids.has(id)), 'a word from outside the list was offered: ' + used.filter(id => !ids.has(id)));
    assert.ok(new Set(used).size === used.length && used.length >= 4, activity + ' needs 4 different choices');
  }
  // the placement test only asks list words, over the list's own levels
  let s = E.placementStart(bank); assert.equal(s.max, bank.levels.length);
  const asked = [];
  for (let i = 0; i < 40 && !s.done; i++) { const q = E.placementNext(s, bank, Math.random); if (!q) break; asked.push(q.id); s = E.placementAnswer(s, q, i % 3 !== 2); }
  assert.ok(asked.length && asked.every(id => ids.has(id)));
  assert.ok(s.start >= 1 && s.start <= bank.levels.length);
  // practice: what comes next is always a list word, and new words come from the list's levels only
  let words_ = {}; const hist = []; const profile = E.updateProfile(bank, words_, { start: 1 }).profile;
  for (let i = 0; i < 150; i++) {
    const item = E.pickNext({ bank, words: words_, profile, day: '2026-12-08', rand: Math.random, hist, sinceMaint: 0, sinceGame: i % 7 });
    if (!item) break;
    assert.ok(ids.has(item.id), 'next word is not on the list: ' + item.id);
    const w = E.applyAnswer(words_[item.id] || null, { activity: item.activity, correct: true, day: '2026-12-08', gap: E.gapSince(hist, item.id) });
    words_[item.id] = w; hist.push({ id: item.id, ok: true });
  }
  assert.ok(Object.keys(words_).every(id => ids.has(id)));
  assert.ok(Object.keys(words_).length >= 8, 'the practice moves through the list');
});

test('the student page and the teacher page are wired to the list', () => {
  const app = fs.readFileSync('shorashim/revamp/app.js', 'utf8'), t = fs.readFileSync('shorashim/revamp/teacher.js', 'utf8'), tl = fs.readFileSync('shorashim/revamp/teacher-lists.js', 'utf8');
  assert.match(app, /L\.activeFor\(/); assert.match(app, /st\.bank = weekly \? await bookletBank\(\) : act\.bank/);
  assert.doesNotMatch(app, /st\.bank = (vocab|bank)\b(?!\s*=)/, 'the page must use the list\'s bank, never the Vocab bank directly');
  assert.match(app, /completed: \[\], start: st\.pl\.start/, 'a new test starts the levels again for the new list');
  assert.match(t, /L\.activeFor\(/); assert.doesNotMatch(t, /enabled:/, 'no on/off switch on the teacher page (2026-12-14): the usual open/close decides');
  // changing the list owes every boy the word check again, through the same retake note the Retake button writes
  assert.match(tl, /updateSettings\(db, ws, classId, \{ listKey: key/);
  assert.match(tl, /writeTeacherNote\(db, ws, classId, sid, \{ retakeAt: now/);
  // the teacher page shows which list is set
  assert.match(fs.readFileSync('shorashim/revamp/teacher.html', 'utf8'), /id="listName"/);
  assert.match(tl, /\$\('listName'\)\.textContent = nameOf\(key\)/);
});

test('the list editor adds a Hebrew word only once (two tiles with the same Hebrew would make the games unfair)', () => {
  const src = fs.readFileSync(require('node:path').join(__dirname, '../shorashim/revamp/teacher-lists.js'), 'utf8');
  assert.ok(src.includes('L.hebKey(e.he)'));
  assert.equal(typeof L.hebKey, 'function');
  assert.equal(L.hebKey('יָשַׁב'), L.hebKey('יָשַׁב'));
});

test('tabs (owner 2026-12-15): Booklet opens the 3rd grade booklet list, Perakim opens any perek of Bereishis, My Path is the class list; nothing new is saved', () => {
  const app = fs.readFileSync('shorashim/revamp/app.js', 'utf8'), html = fs.readFileSync('shorashim/revamp/index.html', 'utf8');
  assert.ok(app.includes("const want = tab === 'perek' ? 'b' + perek : (tab === 'booklet' ? 'booklet' : '')"));
  assert.ok(app.includes("(await loadBuiltin()).find(l => l.key === 'booklet')"));
  assert.equal((html.match(/data-tab="perek"/g) || []).length, 1, 'one Perakim button');
  assert.ok(/data-tab="perek">&#9635; Perakim</.test(html) && html.includes('id="perakimBox"') && !html.includes('perekPick'));
  // a side list never writes its own profile or the summary the teacher sees: only My Path's profile (theme, time) is saved
  const sp = app.slice(app.indexOf('function saveProfile()'), app.indexOf('function levelUp('));
  assert.ok(sp.includes('if (st.side || byWeek()) {') && sp.indexOf('if (st.side || byWeek())') < sp.indexOf('saveSummary') && sp.includes('if (!st.side) { const s = E.summary'), 'a side tab never writes the summary');
  const built = require('../shorashim/revamp/lists.json').lists;
  const g = {}; new Function('window', fs.readFileSync('shorashim/booklet-3rd-grade.js', 'utf8'))(g);
  assert.equal(built.find(l => l.key === 'booklet').entries.length, g.FTT_BOOKLET_SHORASHIM.filter(x => !x.hidden).length);
  assert.ok(built.find(l => l.key === 'perek18').entries.length > 50 && built.find(l => l.key === 'perek19').entries.length > 50);
});
