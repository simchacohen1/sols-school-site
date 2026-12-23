'use strict';
// Homework checklist items: one assignment can hold several specific items,
// each an activity plus its exact details (for example Posuk Practice,
// Bereishis perek 18, pesukim 12-14). Students open each item in the real
// activity in "homework mode"; the activity reports when the item is done.
// This file is copied unchanged into homework-staging/ (a test keeps them equal).

const MAX_ITEMS = 12;
const ITEM_TYPES = ['posuk', 'mishnayos', 'rashiLetters', 'chazara', 'shorashim', 'weeklyQuiz', 'workbook', 'other'];
// Parts the site cannot see being finished: the teacher marks these done.
const TEACHER_MARKED = ['workbook', 'other'];
const SEFORIM = ['Bereishis', 'Shemos', 'Vayikra', 'Bamidbar', 'Devarim'];
const SKILLS = ['reading', 'translate', 'understand'];
const RASHI_UNITS = ['zayin', 'bet', 'tsadi', 'alef', 'tsadisofit', 'memsofit', 'shin', 'samech', 'finalreview'];
const ID = /^[A-Za-z0-9_-]{1,40}$/;
// Workbook: the workbook's name and its exact pages. The boy sends a photo or file of each page (see fileSlot).
const WORKBOOK_PAGES_MAX = 20, WORKBOOK_NAME_MAX = 60, WORKBOOKS_MAX = 40;
// What a class starts with until its teacher adds or removes a name.
const STARTER_WORKBOOKS = ['B3 Chayei Sarah Workbook 1'];

const bad = message => { throw Object.assign(new Error(message), { code: 400 }); };
const clean = (s, n) => String(s == null ? '' : s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f<>]/g, '').trim().slice(0, n);
const int = (v, lo, hi, what) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < lo || n > hi) bad(what);
  return n;
};
function range(d, label) {
  const perek = int(d.perek, 1, 150, label + ': choose a perek.');
  const from = int(d.from, 1, 200, label + ': choose the first posuk.');
  const to = int(d.to == null || d.to === '' ? from : d.to, 1, 200, label + ': choose the last posuk.');
  if (to < from) bad(label + ': the last posuk must come after the first.');
  if (to - from > 39) bad(label + ': choose 40 pesukim or fewer in one item.');
  return { perek, from, to };
}

// Validates one item and returns only the fields we keep.
function cleanItem(raw, index) {
  const label = 'Item ' + (index + 1);
  if (!raw || typeof raw !== 'object') bad(label + ' is missing.');
  if (!ITEM_TYPES.includes(raw.type)) bad(label + ': choose an activity.');
  const d = raw.details && typeof raw.details === 'object' ? raw.details : {};
  let details = {};
  if (raw.type === 'posuk') {
    const sefer = d.sefer == null || d.sefer === '' ? 'Bereishis' : d.sefer;
    if (!SEFORIM.includes(sefer)) bad(label + ': choose a sefer.');
    const skills = Array.isArray(d.skills) ? [...new Set(d.skills)].filter(s => SKILLS.includes(s)) : [];
    details = { sefer, ...range(d, label), skills: skills.length ? SKILLS.filter(s => skills.includes(s)) : ['reading'] };
  } else if (raw.type === 'chazara') {
    details = { ...range(d, label), times: d.times == null || d.times === '' ? 1 : int(d.times, 1, 5, label + ': times must be 1 to 5.') };
  } else if (raw.type === 'mishnayos') {
    const masechta = clean(d.masechta, 40);
    if (!masechta) bad(label + ': choose a masechta.');
    const perek = int(d.perek, 1, 60, label + ': choose a perek.');
    const from = int(d.from, 1, 60, label + ': choose the first mishna.');
    const to = int(d.to == null || d.to === '' ? from : d.to, 1, 60, label + ': choose the last mishna.');
    if (to < from) bad(label + ': the last mishna must come after the first.');
    if (to - from > 39) bad(label + ': choose 40 mishnayos or fewer in one item.');
    details = { masechta, perek, from, to };
  } else if (raw.type === 'weeklyQuiz') {
    const quizId = typeof d.quizId === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(d.quizId) ? d.quizId : '';
    const quizTitle = clean(d.quizTitle, 120);
    details = quizId ? { quizId, quizTitle } : {};
  } else if (raw.type === 'rashiLetters') {
    const letters = Array.isArray(d.letters) ? [...new Set(d.letters)].filter(x => RASHI_UNITS.includes(x)) : [];
    if (!letters.length) bad(label + ': choose at least one Rashi letter.');
    details = { letters: RASHI_UNITS.filter(x => letters.includes(x)) };
  } else if (raw.type === 'workbook' && (d.workbook != null || d.pages != null)) {
    // Older "Workbook page" items had only a note and no pages: they stay as they were.
    const workbook = clean(d.workbook, WORKBOOK_NAME_MAX);
    if (!workbook) bad(label + ': choose a workbook.');
    if (!Array.isArray(d.pages) || !d.pages.length) bad(label + ': choose the workbook pages.');
    const pages = [...new Set(d.pages.map(p => int(p, 1, 999, label + ': page numbers must be 1 to 999.')))].sort((a, b) => a - b);
    if (pages.length > WORKBOOK_PAGES_MAX) bad(label + ': choose ' + WORKBOOK_PAGES_MAX + ' pages or fewer.');
    details = { workbook, pages };
  }
  const note = clean(raw.note, 200);
  return { id: typeof raw.id === 'string' && ID.test(raw.id) ? raw.id : '', type: raw.type, details, ...(note ? { note } : {}) };
}

// Validates the whole list. Keeps existing ids (so finished items stay finished
// after an edit) and gives new items a fresh id.
function cleanItems(list, newId) {
  if (list == null) return null;
  if (!Array.isArray(list)) bad('Homework items must be a list.');
  if (!list.length) return null;
  if (list.length > MAX_ITEMS) bad('Use ' + MAX_ITEMS + ' items or fewer in one homework.');
  const seen = new Set();
  return list.map((raw, i) => {
    const item = cleanItem(raw, i);
    if (!item.id || seen.has(item.id)) {
      do { item.id = 'i' + String(newId()).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 30); } while (seen.has(item.id));
    }
    seen.add(item.id);
    return item;
  });
}

const itemsOf = def => (Array.isArray(def && def.items) ? def.items : []);
// Only ids of items that still exist count as done.
function doneMap(def, rec) {
  const out = {}, done = (rec && rec.itemsDone) || {};
  for (const item of itemsOf(def)) if (done[item.id]) out[item.id] = Number(done[item.id]) || true;
  return out;
}
function allDone(def, rec) {
  const items = itemsOf(def);
  if (!items.length) return false;
  const done = doneMap(def, rec);
  return items.every(item => done[item.id]);
}

// ---- workbook pages and names ------------------------------------------------
const pagesOf = item => (item && item.type === 'workbook' && item.details && Array.isArray(item.details.pages) ? item.details.pages : []);
// Which workbook page(s) a sent file is for. null when the file is not for a workbook page.
function fileSlot(def, body) {
  if (body.itemId == null && body.pages == null) return null;
  const item = itemsOf(def).find(x => x.id === body.itemId), allowed = pagesOf(item);
  if (!allowed.length) bad('That workbook is not part of this homework any more. Please refresh the page.');
  const pages = Array.isArray(body.pages) ? [...new Set(body.pages)].sort((a, b) => a - b) : [];
  if (!pages.length || !pages.every(p => allowed.includes(p))) bad('That page is not part of this homework any more. Please refresh the page.');
  return { itemId: item.id, pages };
}
// The workbook names of one class. saved = { names: [...] }, or null until a teacher changes the list.
const workbookNames = saved => (saved ? (Array.isArray(saved.names) ? saved.names.filter(x => typeof x === 'string' && x) : []) : STARTER_WORKBOOKS.slice());
function changeWorkbooks(saved, change) {
  const names = workbookNames(saved), same = (a, b) => a.toLowerCase() === b.toLowerCase();
  if (change.remove != null) return names.filter(x => !same(x, clean(change.remove, WORKBOOK_NAME_MAX)));
  const name = clean(change.add, WORKBOOK_NAME_MAX).replace(/\s+/g, ' ');
  if (!name) bad('Write the name of the workbook.');
  if (names.some(x => same(x, name))) return names;
  if (names.length >= WORKBOOKS_MAX) bad('This class already has ' + WORKBOOKS_MAX + ' workbooks. Remove one first.');
  return [...names, name];
}

const teacherMarked = item => !!item && TEACHER_MARKED.includes(item.type);

module.exports = { MAX_ITEMS, ITEM_TYPES, TEACHER_MARKED, teacherMarked, SEFORIM, SKILLS, RASHI_UNITS, cleanItem, cleanItems, itemsOf, doneMap, allDone,
  WORKBOOK_PAGES_MAX, STARTER_WORKBOOKS, pagesOf, fileSlot, workbookNames, changeWorkbooks };
