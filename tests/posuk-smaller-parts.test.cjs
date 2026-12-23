// Posuk Practice "Smaller parts": the stored breaks, how they are laid on the site's own words, one send for all of them
// in one free send, and the teacher's save.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const S = require('../record_pesukim/posuk-smaller-parts.js');
const core = require('../backend/functions/posuk-review-core.cjs');
const { lists } = JSON.parse(fs.readFileSync('record_pesukim/smaller-parts-list.json', 'utf8'));
const student = fs.readFileSync('record_pesukim/student.html', 'utf8').replace(/\r\n/g, '\n');

// The owner's splits for Bereishis 23, as he wrote them (| = break). In 12 he wrote עם־הארץ; the site has עם הארץ, and he OK'd it as one part.
const OWNER = {
  1: 'ויהיו חיי שרה | מאה שנה | ועשרים שנה | ושבע שנים | שני | חיי שרה',
  2: 'ותמת שרה | בקרית ארבע | הוא חברון | בארץ כנען | ויבא אברהם | לספד לשרה | ולבכתה',
  3: 'ויקם אברהם | מעל פני מתו | וידבר אל־בני־חת | לאמר',
  4: 'גר־ותושב אנכי | עמכם | תנו לי | אחזת־קבר | עמכם | ואקברה מתי | מלפני',
  5: 'ויענו בני־חת | את־אברהם | לאמר לו',
  6: 'שמענו אדני | נשיא אלהים אתה | בתוכנו | במבחר קברינו | קבר את־מתך | איש ממנו | את־קברו | לא־יכלה ממך | מקבר מתך',
  7: 'ויקם אברהם | וישתחו | לעם־הארץ | לבני־חת',
  8: 'וידבר אתם | לאמר | אם־יש את־נפשכם | לקבר את־מתי | מלפני | שמעוני | ופגעו־לי | בעפרון בן־צחר',
  9: 'ויתן־לי | את־מערת המכפלה | אשר־לו | אשר | בקצה | שדהו | בכסף מלא | יתננה לי | בתוככם | לאחזת־קבר',
  10: 'ועפרון ישב | בתוך בני־חת | ויען עפרון החתי | את־אברהם | באזני בני־חת | לכל | באי | שער־עירו | לאמר',
  11: 'לא־אדני | שמעני | השדה | נתתי לך | והמערה אשר־בו | לך נתתיה | לעיני בני־עמי | נתתיה לך | קבר מתך',
  12: 'וישתחו אברהם | לפני | עם הארץ',
  13: 'וידבר אל־עפרון | באזני עם־הארץ | לאמר | אך | אם־אתה לו שמעני | נתתי | כסף השדה | קח ממני | ואקברה את־מתי | שמה',
  14: 'ויען עפרון | את־אברהם | לאמר לו',
  15: 'אדני | שמעני | ארץ | ארבע מאת שקל־כסף | ביני ובינך | מה־הוא | ואת־מתך קבר',
  16: 'וישמע אברהם | אל־עפרון | וישקל אברהם | לעפרן | את־הכסף | אשר דבר | באזני בני־חת | ארבע מאות שקל כסף | עבר לסחר',
  17: 'ויקם שדה עפרון | אשר במכפלה | אשר לפני ממרא | השדה | והמערה אשר־בו | וכל־העץ | אשר בשדה | אשר בכל־גבלו | סביב',
  18: 'לאברהם | למקנה | לעיני בני־חת | בכל | באי | שער־עירו',
  19: 'ואחרי־כן | קבר אברהם | את־שרה אשתו | אל־מערת | שדה המכפלה | על־פני ממרא | הוא חברון | בארץ כנען',
  20: 'ויקם השדה | והמערה אשר־בו | לאברהם | לאחזת־קבר | מאת בני־חת'
};
// The site's own text (Sefaria) of the pesukim with a loose line or section mark, and of 23:1.
const SITE_1 = "וַיִּהְיוּ֙ חַיֵּ֣י שָׂרָ֔ה מֵאָ֥ה שָׁנָ֛ה וְעֶשְׂרִ֥ים שָׁנָ֖ה וְשֶׁ֣בַע שָׁנִ֑ים שְׁנֵ֖י חַיֵּ֥י שָׂרָה׃";
const SITE_6 = "שְׁמָעֵ֣נוּ ׀ אֲדֹנִ֗י נְשִׂ֨יא אֱלֹהִ֤ים אַתָּה֙ בְּתוֹכֵ֔נוּ בְּמִבְחַ֣ר קְבָרֵ֔ינוּ קְבֹ֖ר אֶת־מֵתֶ֑ךָ אִ֣ישׁ מִמֶּ֔נּוּ אֶת־קִבְר֛וֹ לֹא־יִכְלֶ֥ה מִמְּךָ֖ מִקְּבֹ֥ר מֵתֶךָ׃";
const SITE_20 = "וַיָּ֨קׇם הַשָּׂדֶ֜ה וְהַמְּעָרָ֧ה אֲשֶׁר־בּ֛וֹ לְאַבְרָהָ֖ם לַאֲחֻזַּת־קָ֑בֶר מֵאֵ֖ת בְּנֵי־חֵת׃ {ס}";
const bare = t => t.replace(/[^א-ת־ ]/g, '').replace(/ +/g, ' ').trim();

test('the stored list is exactly the owner\'s splits, and the words are never changed', () => {
  assert.deepEqual(Object.keys(lists.Bereishis['23']), Object.keys(OWNER));
  for(const [n, line] of Object.entries(OWNER)){
    const want = line.split(' | '), text = want.join(' ');
    const got = S.partsFor(text, S.pick(lists, null, 'Bereishis', 23, n));
    assert.deepEqual(got, want, '23:' + n);
    assert.equal(got.join(' '), text);
  }
});

test('the site\'s nekudos, trop and marks are kept; a loose line or {ס} is not a word', () => {
  for(const [n, text] of [[1, SITE_1], [6, SITE_6], [20, SITE_20]]){
    const got = S.partsFor(text, S.pick(lists, null, 'Bereishis', 23, n));
    assert.equal(got.join(' '), text.split(/\s+/).join(' '), 'the same words and marks come back (only a hard space becomes a plain one)');
    assert.deepEqual(got.map(p => bare(p.replace('{ס}', ''))), OWNER[n].split(' | '));
  }
});

test('no list, no breaks, or a different number of words: no Smaller parts', () => {
  assert.equal(S.partsFor(SITE_1, S.pick(lists, null, 'Bereishis', 22, 1)), null);
  assert.equal(S.partsFor(SITE_1, null), null);
  assert.equal(S.partsFor(SITE_1, { words: 12 }), null);
  assert.equal(S.partsFor(SITE_1, { words: 11, breaks: [2] }), null);
  assert.equal(S.partsFor(SITE_1, { words: 12, breaks: [4, 2] }), null);
  assert.equal(S.partsFor(SITE_1, { words: 12, breaks: [12] }), null);
  const two = [{ posukNum: 1, text: SITE_1 }, { posukNum: 6, text: SITE_6 }];
  assert.equal(S.partsForSelection(two, lists, null, 'Bereishis', 23).length, 6 + 9);
  assert.equal(S.partsForSelection([two[0], { posukNum: 21, text: 'א ב ג ד' }], lists, null, 'Bereishis', 23), null, 'every posuk needs a list');
});

test('a teacher\'s edit wins over the list, also when every break was removed', () => {
  assert.deepEqual(S.pick(lists, { 1: { words: 12, breaks: [3] } }, 'Bereishis', 23, 1).breaks, [3]);
  assert.equal(S.partsFor(SITE_1, S.pick(lists, { 1: { words: 12, at: 5 } }, 'Bereishis', 23, 1)), null);
  assert.equal(S.partsFor(SITE_1, S.pick(lists, { 6: { words: 17 } }, 'Bereishis', 23, 1)).length, 6);
});

test('the boys\' page: whole posuk first, both levels, and Split into parts is untouched', () => {
  assert.match(student, /id="splitOnBtn"[^>]*>✂️ Split into parts</);
  assert.match(student, /id="smallOnBtn"[^>]*>🧩 Smaller parts</);
  assert.match(student, /const parts = B3PosukSplit\.splitPosuk\(currentPosukText\);/);
  assert.match(student, /texts\.length > B3SmallerParts\.MAX_PARTS/, 'saved smaller parts come back after leaving');
});

// Two side by side looked like it went down but went right to left, so boys recorded in the wrong order (23 Dec 2026).
test('Smaller parts are one column, top to bottom, with the current part marked and finished parts checked off', () => {
  const css = student.match(/ {2}#splitList\.small\{([^}]*)\}/)[1];
  assert.match(css, /display:flex; flex-direction:column;/);
  assert.doesNotMatch(student, /#splitList\.small\{[^}]*(grid-template-columns|direction:rtl|row-reverse|column-reverse)/);
  assert.match(student, /splitRecIdx >= 0 \? splitRecIdx : splitRecs\.findIndex\(r => !r\)/);
  assert.match(student, /classList\.toggle\('current', on\)/);
  assert.match(student, /class="split-check hidden"/);
  assert.match(student, /html\.small-parts-open #scrollBox\{ position:static; \}/, 'the posuk box must not stay on top of the parts');
});

// ---- the server ----
function fakeDb(initial = {}){
  const root = structuredClone(initial), ks = p => p.split('/');
  const read = p => ks(p).reduce((o, k) => (o == null ? undefined : o[k]), root);
  const write = (p, v) => { const k = ks(p); let o = root; k.slice(0, -1).forEach(x => { o = o[x] ??= {}; }); o[k.at(-1)] = structuredClone(v); };
  const snap = v => ({ val: () => v === undefined ? null : structuredClone(v), exists: () => v != null });
  return { root, ref: p => ({
    async get(){ return snap(read(p)); }, async set(v){ write(p, v); },
    async update(v){ Object.entries(v).forEach(([k, x]) => write(p + '/' + k, x)); },
    async transaction(fn){ const next = fn(structuredClone(read(p)) ?? null); if(next === undefined) return { committed:false, snapshot:snap(read(p)) }; write(p, next); return { committed:true, snapshot:snap(read(p)) }; }
  }) };
}
const make = db => core.createPosukReview({ rtdb: db, now: () => 5_000_000, resolveRewardStudentId: async () => 'rw1', studentInfo: async () => ({}), fileExists: async () => true });

test('23:9 sent in 10 smaller parts: every part, one free send, one grade', async () => {
  const KEY = 'ChayeiSarah_23_9', texts = OWNER[9].split(' | ');
  const partAudio = Object.fromEntries(texts.map((_t, i) => [i + 1, { path: `posukPractice/s1/${KEY}_part${i + 1}.webm`, mime: 'audio/webm', durationMs: 2000 }]));
  const db = fakeDb({ studentRewards: { students: { rw1: { rewardBalance: 20 } } }, posukPractice: { attempts: { s1: { [KEY]: { a1: { partsCount: 10, partTexts: texts, splitLevel: 'small', partAudio } } } } } });
  const review = make(db);
  const r = await review.submit({ studentId: 's1', classId: 'c1', selectionKey: KEY, attemptId: 'a1', hebrewText: texts.join(' '), sefer: 'Bereishis' });
  assert.equal(r.pointsCharged, 0);
  assert.deepEqual(r.submission.partAudio.map(p => p.part), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(r.submission.partTexts, texts);
  assert.equal(db.root.studentRewards.students.rw1.rewardBalance, 20);
  const scope = { students: { s1: { classId: 'c1', classIds: ['c1'] } }, selected: 'c1', owner: false };
  assert.equal((await review.grade({ teacherEmail: 't@x', scope, studentId: 's1', submissionId: 'a1', points: 10 })).status, 'gold');
});

test('a teacher saves breaks: stored for the boys without his name, with a private log', async () => {
  const db = fakeDb(), review = make(db);
  const r = await review.saveSmallerParts({ teacherEmail: 't@x', sefer: 'Shemos', perek: 1, posuk: 7, words: 12, breaks: [2, 5] });
  assert.deepEqual(r.entry, { words: 12, breaks: [2, 5], at: 5_000_000 });
  assert.deepEqual(db.root.posukPractice.settings.smallerParts.Shemos[1][7], r.entry);
  assert.equal(db.root.posukPractice.smallerPartsLog.Shemos_1_7[5_000_000].by, 't@x');
  await review.saveSmallerParts({ sefer: 'Shemos', perek: 1, posuk: 7, words: 12, breaks: [] });
  for(const bad of [{ sefer: 'x/y' }, { perek: 0 }, { posuk: 1.5 }, { words: 1 }, { breaks: [5, 2] }, { breaks: [12] }, { breaks: ['2'] }, { breaks: null }])
    await assert.rejects(() => review.saveSmallerParts({ sefer: 'Shemos', perek: 1, posuk: 7, words: 12, breaks: [2], ...bad }), JSON.stringify(bad));
});

test('the server lets teachers use the save, only after their sign-in check, in both copies', () => {
  for(const d of ['functions', 'functions-staging']){
    const js = fs.readFileSync(`backend/${d}/student-rewards-auto-award.js`, 'utf8');
    assert.match(js, /'posuk-excusals','posuk-smaller-parts'\]/);
    assert.ok(js.indexOf('const teacher=await requireTeacher(req);') < js.indexOf('action==="posuk-smaller-parts"'));
  }
});
