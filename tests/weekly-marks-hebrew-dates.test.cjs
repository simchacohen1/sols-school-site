'use strict';
// Weekly marks -> Nigri: the name uses the parsha and the description the Hebrew dates, never ordinary dates (the owner, 25-26 Dec 2026). Only that text
// changes: the Date field, the week, the marks, the comments and anything typed by hand stay as they were. Nothing here calls Nigri.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const C = require('../shared/weekly-practice-marks-core.js');
const rows = [{ sid: 'a', id: 'a', result: { posuk: { n: 2, mark: 90 }, chidon: { n: 1, mark: 80 }, rashi: { n: 3, mark: 70 } } }], names = { a: 'Boy A' };
const bodies = (day, over, parsha = 'Vayechi') => C.nigriBodies(rows, Object.assign(C.weekRange(day), { parsha }), 'B3 ET', names, over).map(b => b.body);
const weeks = (from, n) => Array.from({ length: n }, (_, i) => C.weekRange(C.addDays(from, 7 * i)));
const SECULAR = /\d|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec/;

test('the owner\'s example: name and description of all three marks, and the Date field stays an ordinary date', () => {
  const b = bodies('2026-12-20');
  assert.deepEqual(b.map(x => x.test_name), ['Posuk Practice Vayechi', 'Chumash Chidon Vayechi', 'Rashi Reading Vayechi']);
  assert.deepEqual(b.map(x => x.description), ['Posuk Practice average for the week י׳–ט״ז טבת.', 'Chidon average for the week י׳–ט״ז טבת.', 'Rashi reading average for the week י׳–ט״ז טבת.']);
  assert.deepEqual(b.map(x => x.date), ['2026-12-25', '2026-12-25', '2026-12-25']);
  assert.deepEqual(b.map(x => [x.type, x.topic, x.students[0].mark]), [['quiz', 'Chumash Translation', 90], ['classwork', 'Chumash Comprehension', 80], ['classwork', 'Chumash-Rashi', 70]]);
});

test('a week across two months, across the ordinary year, across the Hebrew year, and in both Adars', () => {
  const w = d => C.hebrewWeek(C.weekRange(d));
  assert.equal(w('2027-01-03'), 'כ״ד טבת–א׳ שבט');
  assert.equal(w('2026-12-27'), 'י״ז–כ״ג טבת', 'Dec 27 - Jan 2 is inside one Hebrew month');
  assert.equal(w('2026-09-06'), 'כ״ד אלול–א׳ תשרי', 'Rosh Hashana 5787 is Shabbos, 12 Sep 2026');
  assert.equal(w('2027-03-07'), 'כ״ח אדר א׳–ד׳ אדר ב׳');
  assert.equal(w('2026-02-22'), 'ה׳–י״א אדר', 'an ordinary year has one Adar');
});

test('15 and 16 are written ט״ו and ט״ז, and every day of a month is written correctly', () => {
  assert.deepEqual(Array.from({ length: 30 }, (_, i) => C.hebrewNumber(i + 1)), ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ז׳', 'ח׳', 'ט׳', 'י׳', 'י״א', 'י״ב', 'י״ג', 'י״ד', 'ט״ו', 'ט״ז', 'י״ז', 'י״ח', 'י״ט', 'כ׳',
    'כ״א', 'כ״ב', 'כ״ג', 'כ״ד', 'כ״ה', 'כ״ו', 'כ״ז', 'כ״ח', 'כ״ט', 'ל׳']);
});

test('40 years of weeks: the description always has the Hebrew dates and never an ordinary one', () => {
  for (const r of weeks('2020-01-05', 52 * 40)) for (const k of C.KIND_ORDER) {
    const d = C.markDescription(k, r), w = C.hebrewWeek(r);
    assert.ok(w && d.endsWith(' for the week ' + w + '.'), d); assert.doesNotMatch(d, SECULAR);
    assert.equal(d, d.normalize('NFC'), 'one way of writing it'); assert.doesNotMatch(d, /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/, 'no hidden direction marks');
  }
});

test('the Hebrew text survives the trip to the service exactly', () => {
  for (const b of bodies('2027-01-03')) {
    const back = JSON.parse(Buffer.from(JSON.stringify(b), 'utf8').toString('utf8'));
    assert.equal(back.test_name, b.test_name); assert.equal(back.description, b.description); assert.match(back.description, /כ״ד טבת–א׳ שבט\.$/);
  }
});

test('a name and date typed by hand are kept as typed; a retry of an older mark keeps its older name', () => {
  const [p, c] = bodies('2026-12-20', { posuk: { test_name: 'Parshas Vayechi test 12/25', date: '2026-12-24' } });
  assert.equal(p.test_name, 'Parshas Vayechi test 12/25'); assert.equal(p.date, '2026-12-24'); assert.equal(c.test_name, 'Chumash Chidon Vayechi');
  const [old] = bodies('2026-12-13', { posuk: { test_name: 'Posuk Practice Dec 13-19' } });
  assert.equal(C.retryBody(old, ['Boy A']).test_name, 'Posuk Practice Dec 13-19 #2');
  const ui = fs.readFileSync(__dirname + '/../record_pesukim/weekly-nigri.js', 'utf8');
  assert.match(ui, /prior\.name \? \{ test_name: prior\.name \}/);
});

test('the week and the key a sent mark is saved under do not change', () => {
  assert.deepEqual([C.weekRange('2026-12-23').start, C.weekRange('2026-12-23').end, C.weekRange('2026-12-23').friday], ['2026-12-20', '2026-12-26', '2026-12-25']);
  const ui = fs.readFileSync(__dirname + '/../record_pesukim/weekly-nigri.js', 'utf8');
  assert.match(ui, /MARKS_ROOT \+ '\/' \+ s\.cls \+ '\/' \+ s\.range\.start \+ '\/' \+ kind/);
});

// ---- the parsha in the name; none found: the teacher types it. A browser without Hebrew dates has the parsha in the description too ----
// Every title Hebcal gives for 2024-2035 (outside Israel), as it writes them (curly apostrophes).
const TITLES = ["Parshas Achrei Mos", "Parshas Achrei Mos-Kedoshim", "Parshas Balak", "Parshas Bamidbar", "Parshas Bechukosai", "Parshas Behar", "Parshas Behar-Bechukosai", "Parshas Beha’aloscha", "Parshas Bereshis", "Parshas Beshalach", "Parshas Bo", "Parshas Chayei Sara", "Parshas Chukas", "Parshas Chukas-Balak", "Parshas Devarim", "Parshas Eikev", "Parshas Emor", "Parshas Ha’azinu", "Parshas Kedoshim", "Parshas Ki Savo", "Parshas Ki Seitzei", "Parshas Ki Sisa", "Parshas Korach", "Parshas Lech-Lecha", "Parshas Masei", "Parshas Matos", "Parshas Matos-Masei", "Parshas Metzora", "Parshas Miketz", "Parshas Mishpatim", "Parshas Nasso", "Parshas Nitzavim", "Parshas Nitzavim-Vayeilech", "Parshas Noach", "Parshas Pekudei", "Parshas Pinchas", "Parshas Re’eh", "Parshas Shemos", "Parshas Shmini", "Parshas Shoftim", "Parshas Sh’lach", "Parshas Tazria", "Parshas Tazria-Metzora", "Parshas Terumah", "Parshas Tetzaveh", "Parshas Toldos", "Parshas Tzav", "Parshas Vaera", "Parshas Vaeschanan", "Parshas Vayakhel", "Parshas Vayakhel-Pekudei", "Parshas Vayechi", "Parshas Vayeilech", "Parshas Vayera", "Parshas Vayeshev", "Parshas Vayetzei", "Parshas Vayigash", "Parshas Vayikra", "Parshas Vayishlach", "Parshas Yisro"];
function noHebrew(run) {
  const real = Intl.DateTimeFormat;
  try { Intl.DateTimeFormat = function (l, o) { if (/hebrew/.test(l)) throw new RangeError('no Hebrew calendar'); return new real(l, o); }; return run(); } finally { Intl.DateTimeFormat = real; }
}
const bytes = x => Buffer.byteLength(x, 'utf8');
const answer = (title, date) => ({ items: [{ category: 'candles', title: 'Candle lighting', date: '2026-12-25T16:14:00-05:00' }, { category: 'parashat', title, date }] });
const withParsha = (day, title) => { const r = C.weekRange(day); r.parsha = C.parshaFrom(answer(title, r.end), r); return r; };

test('without Hebrew dates: the parsha in the name and the description, and the Date field unchanged', () => noHebrew(() => {
  const b = C.nigriBodies(rows, withParsha('2026-12-20', 'Parshas Vayechi'), 'B3 ET', names).map(x => x.body);
  assert.deepEqual(b.map(x => x.test_name), ['Posuk Practice Vayechi', 'Chumash Chidon Vayechi', 'Rashi Reading Vayechi']);
  assert.deepEqual(b.map(x => x.description), ['Posuk Practice average for Parshas Vayechi.', 'Chidon average for Parshas Vayechi.', 'Rashi reading average for Parshas Vayechi.']);
  assert.deepEqual(b.map(x => x.date), ['2026-12-25', '2026-12-25', '2026-12-25']);
}));

test('every parsha and double parsha, all three marks: 30 characters and 30 bytes at most, also with " #2"', () => noHebrew(() => {
  assert.equal(TITLES.length, 60); assert.equal(TITLES.filter(t => t.includes('-') && !t.includes('Lech')).length, 7, 'the seven double parshas');
  for (const t of TITLES) {
    const r = withParsha('2026-12-20', t); assert.ok(r.parsha, t);
    for (const k of C.KIND_ORDER) {
      const n = C.markName(k, r), again = C.retryName(n);
      assert.ok(n.endsWith(' ' + r.parsha), 'the whole parsha is there: ' + n);
      assert.equal(again, n + ' #2'); assert.ok(again.length <= 30 && bytes(again) <= 30, again);
      assert.doesNotMatch(n + C.markDescription(k, r), /\d/);
    }
  }
  assert.equal(C.markName('chidon', withParsha('2026-12-20', 'Parshas Achrei Mos-Kedoshim')), 'Chidon Achrei Mos-Kedoshim');
  assert.equal(C.markName('posuk', withParsha('2026-12-20', 'Parshas Sh\u2019lach')), "Posuk Practice Sh'lach");
}));

test('Hebrew dates but no parsha (Yom Tov, or the lookup failed): no name is made up, the description still has the Hebrew dates', () => {
  const b = bodies('2026-12-20', {}, '');
  assert.deepEqual(b.map(x => x.test_name), ['', '', '']); assert.equal(b[0].description, 'Posuk Practice average for the week י׳–ט״ז טבת.');
});

test('no Hebrew dates and no parsha: no name is made up, and there is no ordinary date anywhere', () => noHebrew(() => {
  const r = C.weekRange('2026-12-20');
  for (const parsha of ['', undefined, C.parshaFrom(null, r), C.parshaFrom({ items: [] }, r), C.parshaFrom(answer('Parshas Vayechi', '2026-12-19'), r), C.parshaFrom(answer('Parshas 12/26', r.end), r)]) {
    const b = C.nigriBodies(rows, Object.assign({}, r, { parsha }), 'B3 ET', names).map(x => x.body);
    assert.deepEqual(b.map(x => x.test_name), ['', '', '']);
    assert.deepEqual(b.map(x => x.description), ['Posuk Practice average for the week.', 'Chidon average for the week.', 'Rashi reading average for the week.']);
    assert.deepEqual(C.KIND_ORDER.map(k => C.defaultFields(k, Object.assign({}, r, { parsha }), 'B3 ET').test_name), ['', '', '']);
  }
  const typed = C.nigriBodies(rows, r, 'B3 ET', names, { posuk: { test_name: 'Vayechi review' } })[0].body;
  assert.equal(typed.test_name, 'Vayechi review');
}));

test('the page looks the parsha up for the week it shows, sends nothing without a name, and asks for one', () => {
  const ui = fs.readFileSync(__dirname + '/../record_pesukim/weekly-nigri.js', 'utf8');
  assert.match(ui, /const parsha = parshaOf\(range\);/); assert.match(ui, /range\.parsha = await parsha;\s*const fields/);
  assert.match(ui, /if \(!b\.test_name\) return 'Give the mark a name\.'/); assert.match(ui, /Please type a name for this mark\./);
  assert.ok(ui.indexOf('const bad = checkFields(item.body)') < ui.indexOf('await deliver(b, status)'), 'checked before anything is sent');
  assert.doesNotMatch(ui, /shortWeek/);
});
