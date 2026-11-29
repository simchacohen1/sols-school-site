const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../shorashim/shoresh-bank.js');

test('every form is marked, and the marked letters really are in the word and belong to the root', () => {
  const bad = [];
  B.ROOTS.forEach(r => {
    const allowed = new Set(r.key.split('').concat(...r.key.split('').map(c => (B.WEAK[c] || '').split(''))));
    r.forms.forEach(f => {
      const marked = B.markedLetters(f), word = B.letters(f.he).join('');
      if (marked.length < 2) bad.push(`${r.id} ${f.he}: fewer than 2 marked letters`);
      let i = 0; for (const c of word) if (c === marked[i]) i++;
      if (i !== marked.length) bad.push(`${r.id} ${f.he}: marked letters ${marked} not found in order in ${word}`);
      for (const c of marked) if (!allowed.has(c)) bad.push(`${r.id} ${f.he}: ${c} is not part of ${r.id}`);
      if (!f.gloss) bad.push(`${r.id} ${f.he}: no meaning`);
    });
  });
  assert.deepEqual(bad, []);
});

test('every quiz root has enough real words and no word is listed twice', () => {
  const seen = new Map();
  B.QUIZ_ROOTS.forEach(r => {
    assert.ok(r.forms.length >= 3, r.id + ' needs at least 3 forms');
    r.forms.forEach(f => { assert.ok(!seen.has(f.he) || seen.get(f.he) === r.id, f.he + ' is in two roots'); seen.set(f.he, r.id); });
  });
  assert.ok(B.QUIZ_ROOTS.length >= 50);
});

test('a learned word maps to its root, including weak-letter spellings', () => {
  assert.equal(B.rootOfItem({ front: 'רָאָה' }).id, 'ראה');
  assert.equal(B.rootOfItem({ front: 'בָּא' }).id, 'בוא');
  assert.equal(B.rootOfItem({ front: 'קוּם' }).id, 'קום');
  assert.equal(B.rootOfItem({ front: 'הָלַךְ' }).id, 'הלך');
  assert.equal(B.rootOfItem({ front: 'אָב' }), null);
  assert.equal(B.rootOfItem({ front: 'רֹאשׁ' }), null); // look-alike decoy only
});

test('Find the Shoresh: 4 choices, exactly one right, only about learned roots', () => {
  for (let n = 0; n < 200; n++) {
    const q = B.buildFindQuestion({ learned: ['ראה', 'שמע', 'עבד'] });
    assert.equal(q.choices.length, 4);
    assert.equal(q.choices.filter(c => c.correct).length, 1);
    assert.ok(['ראה', 'שמע', 'עבד'].includes(q.rootId));
    assert.equal(new Set(q.choices.map(c => c.id)).size, 4);
    assert.equal(q.form.root, q.rootId);
  }
  assert.equal(B.buildFindQuestion({ learned: [] }), null);
});

test('Spot the Words: always 4 words, 1 to 4 right, decoys are never from the shoresh', () => {
  const counts = new Set();
  for (let n = 0; n < 400; n++) {
    const r = B.buildSpotRound({ rootId: 'שמע' });
    assert.equal(r.tiles.length, 4);
    const yes = r.tiles.filter(t => t.has).length; counts.add(yes);
    assert.ok(yes >= 1 && yes <= 4);
    r.tiles.forEach(t => { assert.equal(t.root === 'שמע', t.has); });
    assert.equal(new Set(r.tiles.map(t => t.he)).size, 4);
  }
  assert.deepEqual([...counts].sort(), [1, 2, 3, 4]);
  assert.equal(B.buildSpotRound({ rootId: 'שמע', yes: 4 }).tiles.every(t => t.has), true);
});

test('decoys are tricky: they share letters with the shoresh', () => {
  let total = 0, tricky = 0;
  for (let n = 0; n < 100; n++) {
    const r = B.buildSpotRound({ rootId: 'ראה', yes: 1 });
    r.tiles.filter(t => !t.has).forEach(t => { total++; if (B.looksLike(['ר', 'א', 'ה'], t.he) >= 2 || B.letters(t.he).some(c => 'ראה'.includes(c))) tricky++; });
  }
  assert.ok(tricky / total > 0.9);
});

test('Spot the Words partial points: one per word judged correctly', () => {
  const tiles = [{ has: true }, { has: false }, { has: true }, { has: false }];
  assert.equal(B.scoreSpot(tiles, [0, 2]).points, 4);
  assert.equal(B.scoreSpot(tiles, [0, 1, 2, 3]).points, 2);
  assert.equal(B.scoreSpot(tiles, []).points, 2);
  assert.equal(B.scoreSpot(tiles, [0]).points, 3);
  assert.equal(B.scoreSpot(tiles, [0, 2]).perfect, true);
});

test('highlight wraps exactly the marked letters', () => {
  const f = B.ROOTS.find(r => r.id === 'ראה').forms[0];
  const html = B.highlightHTML(f, s => s, 'x');
  assert.equal(html.replace(/<[^>]+>/g, ''), f.he);
  assert.equal((html.match(/<span/g) || []).length, f.spans.length);
});

test('the bank covers most Chumash Vocab words that have a root, and look-alike spellings go to the right root', () => {
  globalThis.window = globalThis; delete require.cache[require.resolve('../shorashim/chumash-vocab.js')];
  require('../shorashim/chumash-vocab.js');
  const vocab = globalThis.FTT_CHUMASH_VOCAB, rootOf = front => { const i = vocab.find(v => v.front === front); assert.ok(i, front + ' is not in the vocab'); const r = B.rootOfItem(i); return r && r.id; };
  const mapped = vocab.filter(i => B.rootOfItem(i)).length;
  assert.ok(mapped >= 420, 'only ' + mapped + ' of ' + vocab.length + ' words map to a root');
  assert.equal(rootOf('בְּרָכָה'), 'ברך'); assert.equal(rootOf('מִזְבֵּחַ'), 'זבח'); assert.equal(rootOf('כֻּתּוֹנֶת'), 'כתנ');
  assert.equal(rootOf('שַׁעַר'), 'שער'); assert.equal(rootOf('שֵׂעָר'), 'שׂער'); // gate vs hair
  assert.equal(rootOf('בֹּקֶר'), 'בקר'); assert.equal(rootOf('בָּקָר'), 'בקרׂ'); // morning vs cattle
  assert.equal(rootOf('חֹשֶׁך'), 'חשך'); assert.equal(rootOf('חָשַׂךְ'), 'חשׂך'); // darkness vs held back
  assert.equal(rootOf('שָׂבָע'), 'שׂבע'); assert.equal(rootOf('שִׁבְעָה'), null); assert.equal(rootOf('שְׁבוּעָה'), 'שבע'); // full vs seven
  assert.equal(rootOf('עִוֵּר'), 'עורׂ'); assert.equal(rootOf('עוֹר'), 'עור'); // blind vs skin
  ['עַד', 'אֲבָל', 'אֵלֶה', 'עוּר', 'גָמָל', 'אַמָה', 'אֻמָה', 'פָּרָה'].forEach(w => assert.equal(rootOf(w), null, w + ' belongs to another root'));
  const same = (a, b) => assert.notEqual(B.BY_ID.get(a), undefined, a);
  same('שׂער'); same('חשׂך');
});

test('two roots with the same letters never show up together as answers or as Spot decoys', () => {
  B.QUIZ_ROOTS.forEach(r => {
    for (let k = 0; k < 3; k++) {
      const q = B.buildFindQuestion({ learned: [r.id] });
      assert.equal(new Set(q.choices.map(c => B.BY_ID.get(c.id).key)).size, 4, r.id + ' has two answers with the same letters');
      const s = B.buildSpotRound({ rootId: r.id });
      s.tiles.filter(t => !t.has).forEach(t => assert.notEqual(B.BY_ID.get(t.root).key, r.key, r.id + ' got a same-letters decoy'));
    }
  });
});

test('the bank only has three-letter roots and no number words', () => {
  assert.deepEqual(B.ROOTS.filter(r => B.letters(r.id).length !== 3).map(r => r.id), []);
  ['ארבע', 'חמש', 'שלש', 'שמנה', 'תשע', 'עשר', 'מאה', 'אלף'].forEach(id => assert.equal(B.BY_ID.get(id), undefined, id + ' is a number'));
  globalThis.window = globalThis; require('../shorashim/chumash-vocab.js');
  ['אַרְבָּעָה', 'חֲמִשָּׁה', 'שְׁלֹשָׁה', 'עֶשְׂרִים', 'אֶלֶף', 'מֵאָה'].forEach(w => { const i = globalThis.FTT_CHUMASH_VOCAB.find(v => v.front.replace(/ּ/g, '') === w.replace(/ּ/g, '')); if (i) assert.equal(B.rootOfItem(i), null, w); });
});
