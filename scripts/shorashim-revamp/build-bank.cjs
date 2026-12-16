#!/usr/bin/env node
/* Shorashim revamp, Stage 1: builds the merged word bank (static file, no Firebase).

   Inputs (all in the repo, read only):
     shorashim/data/chumash-vocab-3-levels.csv     Vocab 1, 2, 3 (689 entries)
     shorashim/booklet-3rd-grade.js                Booklet (180 roots)
     shorashim/revamp/data/perek-18-19-export.json Perek 18 and 19 word catalog (233 words)
     shorashim/shoresh-bank.js                     the existing Find the Shoresh bank (hand-marked forms)
     weekly-quiz/torah-pointed.json                the Chumash text (Sefaria, Masorah): occurrence counts and real forms
   Output:
     shorashim/revamp/bank.json

   Rules (owner, 2026-12-05): every entry is its own base word (verb: its root; noun: the word itself); entries are taught
   with common prefixes and suffixes, but ONLY shapes that really occur in the Chumash text; look-alike and same-meaning
   groups are used as found; 10 base words per level; order = Vocab 1, 2, 3, booklet-new, perek-new, and inside each tier
   by how often the word occurs in the Chumash (most frequent first).

   Usage: node scripts/shorashim-revamp/build-bank.cjs [--check]   (--check only reports, writes nothing) */
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..', '..');
const R = (...p) => path.join(root, ...p);

const H = require(R('shorashim', 'revamp', 'hebrew-text.js'));
const { consonants, tokensOf } = H;

// Main path (owner, 2026-12-15): Vocab Levels 1, 2 and 3, no prefix/suffix forms, no Booklet/Perek merge (those are their own lists, lists.json).
// Vocab Level 1 keeps exactly its first 24 levels (boys already have progress on them); Vocab 2 and 3 continue after it, 10 words per level.
// The full build (all lists merged, forms) is kept in this file for a later stage: SHORASHIM_BANK_SCOPE=full.
const FULL = process.env.SHORASHIM_BANK_SCOPE === 'full';
const LEVEL_SIZE = 10;
const MAX_FORMS = 12;

/* ---------- read the sources ---------- */
function readVocab() {
  const lines = fs.readFileSync(R('shorashim', 'data', 'chumash-vocab-3-levels.csv'), 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/).slice(1);
  const counters = { 1: 0, 2: 0, 3: 0 };
  return lines.map((l, i) => {
    const a = l.indexOf(','), b = l.indexOf(',', a + 1);
    const lvl = +l.slice(0, a);
    counters[lvl] = (counters[lvl] || 0) + 1;
    // Same ids the existing tool uses (chumash-vocab-l1-001), so old progress maps one to one.
    const oldId = `chumash-vocab-l${lvl}-${String(counters[lvl]).padStart(3, '0')}`;
    return { lvl, he: l.slice(a + 1, b).trim(), en: l.slice(b + 1).trim().replace(/^"|"$/g, ''), oldId, order: i };
  });
}
function readBooklet() {
  const g = {};
  new Function('window', fs.readFileSync(R('shorashim', 'booklet-3rd-grade.js'), 'utf8'))(g);
  return g.FTT_BOOKLET_SHORASHIM.map(x => ({ oldId: x.id, week: x.bookletWeek, num: x.bookletNumber, root: x.front.replace(/[.\s]/g, ''), rootDisp: x.front, en: x.english }));
}
const readPerek = () => JSON.parse(fs.readFileSync(R('shorashim', 'revamp', 'data', 'perek-18-19-export.json'), 'utf8'));
const readTorah = () => JSON.parse(fs.readFileSync(R('weekly-quiz', 'torah-pointed.json'), 'utf8'));
const ShoreshBank = require(R('shorashim', 'shoresh-bank.js'));

/* ---------- English helpers ---------- */
const STOP = new Set(['to', 'the', 'a', 'an', 'of', 'and', 'or', 'be', 'is', 'was', 'were', 'with', 'in', 'on', 'for', 'one', 'who', 'that', 'it', 'his', 'her']);
// Past tense and near words folded to one word, so "Said" matches "say" and "Listen" matches "hear".
const SYN = { said: 'say', made: 'make', did: 'do', went: 'go', saw: 'see', gave: 'give', sent: 'send', knew: 'know', stood: 'stand', took: 'take', fell: 'fall',
  sat: 'sit', ate: 'eat', heard: 'hear', listen: 'hear', afraid: 'fear', born: 'birth', able: 'can', alive: 'live', living: 'live', life: 'live', end: 'finish', ran: 'run',
  came: 'come', brought: 'bring', built: 'build', found: 'find', set: 'put', lay: 'lie', slept: 'sleep', rose: 'rise', bore: 'birth', led: 'lead', left: 'leave',
  no: 'not', spoke: 'speak', walked: 'go', walk: 'go', ten: '10', '1,000': 'thousand' };
function stemEn(w) { if (SYN[w]) return SYN[w]; const s = w.replace(/(ing|ed|es|s)$/, ''); return SYN[s] || s; }
function enTokens(en) {
  const all = String(en).toLowerCase().replace(/\([^)]*\)/g, ' ').split(/[^a-z']+/).filter(Boolean);
  const real = all.filter(w => !STOP.has(w));
  return new Set((real.length ? real : all).map(stemEn));   // a gloss made only of small words (on, to, with, who) keeps them
}
function enOverlap(a, b) { const A = enTokens(a), B = enTokens(b); for (const x of A) if (B.has(x)) return true; return false; }
const IRREGULAR_PAST = new Set(('went saw said took gave ran came made did sat stood fell rose built brought sent heard knew found put set drank ate bore born lay slept cut struck hit ' +
  'was became led left told spoke began drew threw sold bought swore dwelt had got let kept met paid read sang sought shut stole stuck sworn won wrote hid held lost lent broke chose fled flew forgot forgave grew hung rode shook shot slew spread swept swam taught tore woke wore wept wound ' +
  'blessed cursed cried called answered asked commanded added turned counted cooked baked rested').split(/\s+/));
const NOT_VERB = new Set(['seed', 'bread', 'head', 'bed', 'red', 'shed', 'speed', 'weed', 'reed', 'creed', 'deed', 'hundred', 'sacred', 'naked', 'wicked', 'blessed', 'beloved', 'aged', 'wretched']);
function looksVerb(en) {
  const w = String(en).toLowerCase().trim().replace(/^to /, '').split(/[\s/,(]/)[0];
  if (!w || NOT_VERB.has(w)) return false;
  if (/^to (?!me|him|her|us|them|you)/i.test(en)) return true;
  return IRREGULAR_PAST.has(w) || /[a-z]{3,}ed$/.test(w);
}

/* ---------- Chumash occurrence index ---------- */
function indexTorah(torah) {
  const byKey = new Map();   // consonant key -> Map(surface -> count)
  let total = 0;
  for (const book of Object.values(torah.books)) for (const pasuk of book) for (const tok of tokensOf(pasuk)) {
    const k = consonants(tok);
    if (!k) continue;
    total++;
    let m = byKey.get(k); if (!m) byKey.set(k, m = new Map());
    m.set(tok, (m.get(tok) || 0) + 1);
  }
  return { byKey, total };
}
const loose = k => k.replace(/[וי]/g, '');
const keyCount = (idx, k) => { const m = idx.byKey.get(k); if (!m) return 0; let n = 0; for (const c of m.values()) n += c; return n; };
const topSurface = (idx, k) => { const m = idx.byKey.get(k); if (!m) return ''; return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'he'))[0][0]; };

/* ---------- merge the three lists into one bank ---------- */
function mergeBank() {
  const vocab = readVocab(), booklet = FULL ? readBooklet() : [], perek = FULL ? readPerek() : [];
  const entries = [];
  const addEntry = e => { entries.push(e); return e; };

  // Vocab: every row is an entry. The one true duplicate (a repeated word with the same meaning) is folded into the first.
  const seenVocab = new Map();
  let dupFolded = 0;
  for (const v of vocab) {
    const key = consonants(v.he.split(/[\/,(]/)[0]);
    const dupKey = H.exactKey(v.he) + '|' + v.en.toLowerCase();
    if (seenVocab.has(dupKey)) { const e = seenVocab.get(dupKey); e.old.push(v.oldId); e.sources.push({ s: 'vocab' + v.lvl }); dupFolded++; continue; }
    const e = addEntry({
      id: `cv-l${v.lvl}-${v.oldId.slice(-3)}`, he: v.he, en: v.en, kind: looksVerb(v.en) ? 'verb' : 'word',
      stem: key, tier: v.lvl, order: v.order, old: [v.oldId], sources: [{ s: 'vocab' + v.lvl }], week: null, perek: [], forms: [], formsFromBank: [],
    });
    seenVocab.set(dupKey, e);
  }
  const vocabEntries = entries.slice();
  const byStem = new Map();
  for (const e of vocabEntries) { if (!byStem.has(e.stem)) byStem.set(e.stem, []); byStem.get(e.stem).push(e); }
  const byLoose = new Map();
  for (const e of vocabEntries) { const l = loose(e.stem); if (!byLoose.has(l)) byLoose.set(l, []); byLoose.get(l).push(e); }
  const byBankRoot = new Map();
  for (const e of vocabEntries) {
    const r = ShoreshBank.rootOfItem({ front: e.he, english: e.en });
    if (r) { e.bankRoot = r.id; if (!byBankRoot.has(r.id)) byBankRoot.set(r.id, []); byBankRoot.get(r.id).push(e); }
  }
  // A candidate is the same word only when the English agrees. A booklet ROOT (dotted, a verb) may also match the one verb
  // entry with the same consonants when the English differs. Nothing else is merged: a noun is never folded into a verb.
  // The same spelling WITH the same vowels as exactly one entry is the same word even when the English differs (לֹא "Not" / "no").
  function pick(cands, en, dottedRoot, front) {
    if (!cands || !cands.length) return null;
    const withEn = cands.filter(c => enOverlap(c.en, en));
    if (withEn.length) return withEn.find(c => c.kind === 'verb') || withEn[0];
    if (front && !dottedRoot) { const ex = cands.filter(c => H.exactKey(c.he) === H.exactKey(front)); if (ex.length === 1) return ex[0]; }
    if (dottedRoot) { const v = cands.filter(c => c.kind === 'verb'); if (v.length === 1) return v[0]; }
    return null;
  }

  // Booklet: a root matches a vocab entry with the same consonants (or the same Find the Shoresh root); otherwise it is new.
  const stats = { vocabRows: vocab.length, dupFolded, bookletMatched: 0, bookletNew: 0, perekMatched: 0, perekNew: 0, perekToBooklet: 0 };
  const bookletEntryByStem = new Map();
  for (const b of booklet) {
    const k = consonants(b.root);
    const dotted = /\./.test(b.rootDisp);
    let e = pick(byStem.get(k), b.en, dotted, b.rootDisp) || pick(byBankRoot.get(k), b.en, dotted) || pick(byLoose.get(loose(k)), b.en, false);
    if (e) {
      e.old.push(b.oldId); e.sources.push({ s: 'booklet', week: b.week, n: b.num });
      if (e.week == null || b.week < e.week) e.week = b.week;
      stats.bookletMatched++;
    } else {
      e = addEntry({
        id: `bk-w${String(b.week).padStart(2, '0')}-${b.num}`, he: dotted ? H.finalize(H.strip(b.root)) : b.rootDisp, en: b.en, kind: dotted ? 'verb' : 'word', stem: k, tier: 4, order: b.week * 10 + b.num,
        old: [b.oldId], sources: [{ s: 'booklet', week: b.week, n: b.num }], week: b.week, perek: [], forms: [], formsFromBank: [], rootDisp: b.rootDisp,
      });
      bookletEntryByStem.set(k, [e]);
      stats.bookletNew++;
    }
  }

  // Perek 18 and 19 (the school's own word list): match an existing entry, or add a new one.
  for (const p of perek) {
    const k = consonants(String(p.front).split(/[\/,(]/)[0]);
    const exact = vocabEntries.filter(v => H.exactKey(v.he) === H.exactKey(p.front));
    let e = pick(exact, p.english, false, p.front) || pick(byStem.get(k), p.english, false, p.front) || pick(bookletEntryByStem.get(k), p.english, false, p.front) || pick(byBankRoot.get(k), p.english, false) || pick(byLoose.get(loose(k)), p.english, false);
    const oldKey = p.id;
    const ref = { perek: p.perek, pasuk: Number(p.pasuk) || null, form: p.form };
    if (e) {
      if (!e.old.includes(oldKey)) e.old.push(oldKey);
      e.sources.push({ s: 'perek', perek: p.perek, pasuk: ref.pasuk });
      e.perek.push(ref);
      stats.perekMatched++;
    } else {
      e = addEntry({
        id: `pk-${p.id}`, he: p.front, en: p.english, kind: looksVerb(p.english) ? 'verb' : 'word', stem: k, tier: 5, order: p.perek * 1000 + (Number(p.pasuk) || 0),
        old: [oldKey], sources: [{ s: 'perek', perek: p.perek, pasuk: ref.pasuk }], week: null, perek: [ref], forms: [], formsFromBank: [],
      });
      const arr = byStem.get(k) || []; arr.push(e); byStem.set(k, arr);
      stats.perekNew++;
    }
  }
  return { entries, stats };
}

/* ---------- prefix / suffix forms that really occur in the Chumash ---------- */
const PRE_COMMON = ['', 'ו', 'ה', 'ב', 'ל', 'מ', 'כ', 'ש', 'וה', 'וב', 'ול', 'ומ', 'וכ', 'וש'];
const PRE_SHORT = ['', 'ו', 'ה', 'ב', 'ל', 'מ', 'כ', 'ש', 'וה', 'וב', 'ול'];
const PRE_VERB = ['י', 'ת', 'נ', 'א', 'וי', 'ות', 'ונ', 'וא'];
const SUF_COMMON = ['', 'ו', 'ה', 'י', 'ך', 'ם', 'ן', 'נו', 'הם', 'הן', 'כם', 'כן', 'ים', 'ות', 'יו', 'יה', 'יך', 'ינו', 'יהם', 'יהן', 'ני', 'ת'];
const DROP_SUF = ['ו', 'ים', 'ות', 'תי', 'תם', 'תן', 'ית', 'ינו'];   // endings that really replace a final ה (בנה: בנו, פרות)
const SUF_SHORT = ['', 'ו', 'י', 'ך', 'ם', 'ן', 'נו', 'ים', 'ות', 'יו', 'יה', 'ינו', 'יהם'];
const SUF_VERB = ['תי', 'ת', 'תם', 'תן', 'ו', 'נו', 'ה', 'ני', 'ם', 'ן', 'ון', 'נה'];

function candidateKeys(stem, isVerb) {
  const out = new Map();  // candidate key -> {pre, suf, kind}
  const stems = [stem];
  if (stem.length >= 3 && /[הי]$/.test(stem)) stems.push(stem.slice(0, -1));   // בנה -> בנו, פרה -> פרות
  const short = stem.length <= 2;
  const pres = (short ? PRE_SHORT : PRE_COMMON).concat(!short && isVerb ? PRE_VERB : []);
  const sufs = (short ? SUF_SHORT : SUF_COMMON).concat(!short && isVerb ? SUF_VERB : []);
  for (const st of stems) for (const P of pres) for (const X of sufs) {
    if (st !== stem && !DROP_SUF.includes(X)) continue;
    const k = P + st + X;
    if (!out.has(k)) out.set(k, { pre: P, suf: X, dropped: st !== stem });
  }
  return out;
}

function attachForms(entries, idx) {
  // A real token that is the bare spelling of ANOTHER entry belongs to that entry, not to this one.
  const bareOwners = new Map();
  for (const e of entries) { if (!bareOwners.has(e.stem)) bareOwners.set(e.stem, new Set()); bareOwners.get(e.stem).add(e.id); }
  // Words with the same spelling (אֶל / אַל / אֵל) share their Chumash tokens, so we cannot tell which one a token is.
  // The bare count is shared out equally, and the prefix and suffix forms go to the first one only (lowest tier, then list order).
  // Outside the full build, Vocab Level 1 shares only with Level 1 words, so its counts (and so its level order) never change when later words are added.
  const homKey = e => FULL ? e.stem : e.stem + (e.tier === 1 ? '|1' : '|2');
  const homographs = new Map();
  for (const e of entries) { if (!homographs.has(homKey(e))) homographs.set(homKey(e), []); homographs.get(homKey(e)).push(e); }
  for (const arr of homographs.values()) arr.sort((a, b) => a.tier - b.tier || a.order - b.order);
  // A shape that could belong to two different words (בְּנֵי = בן + י, or בנה without its ה + י) is given to ONE of them:
  // the spelling that needs no dropped letter first, then the earlier tier, then the more frequent word.
  const claims = new Map();
  for (const e of entries) {
    if (!FULL || homographs.get(homKey(e))[0] !== e) continue;
    const bareN = keyCount(idx, e.stem);
    for (const [k, af] of candidateKeys(e.stem, e.kind === 'verb')) {
      if (k === e.stem) continue;
      const arr = claims.get(k) || []; arr.push({ e, dropped: !!af.dropped, bareN }); claims.set(k, arr);
    }
  }
  const winner = new Map();
  for (const [k, arr] of claims) { arr.sort((a, b) => a.dropped - b.dropped || a.e.tier - b.e.tier || b.bareN - a.bareN || (a.e.id < b.e.id ? -1 : 1)); winner.set(k, arr[0].e.id); }
  for (const e of entries) {
    const isVerb = e.kind === 'verb';
    const group = homographs.get(homKey(e)), isPrimary = FULL && group[0] === e;
    const bare = e.stem;
    const forms = [];
    const bareCount = Math.floor(keyCount(idx, bare) / group.length);
    forms.push({ he: e.he.split(/[\/,(]/)[0].trim() || topSurface(idx, bare) || bare, n: bareCount, base: true });
    let total = bareCount;
    const cands = isPrimary ? candidateKeys(bare, isVerb) : new Map();
    const found = [];
    for (const [k, af] of cands) {
      if (k === bare) continue;
      const owners = bareOwners.get(k);
      if (owners && !owners.has(e.id)) continue;
      if (winner.get(k) !== e.id) continue;
      const n = keyCount(idx, k);
      if (n < (bare.length <= 2 ? 2 : 1)) continue;   // a 2-letter word needs a shape seen twice, or the shape is probably another word
      found.push({ he: topSurface(idx, k), n, pre: af.pre, suf: af.suf, key: k });
    }
    found.sort((a, b) => b.n - a.n || a.key.length - b.key.length);
    total += found.reduce((t, f) => t + f.n, 0);
    for (const f of found.slice(0, MAX_FORMS - 1)) forms.push({ he: f.he, n: f.n, pre: f.pre || undefined, suf: f.suf || undefined });
    // The hand-marked forms of the existing Find the Shoresh bank (verified by the team) always stay.
    const bankRoot = e.bankRoot || (ShoreshBank.BY_KEY && ShoreshBank.BY_KEY.get(bare) && ShoreshBank.BY_KEY.get(bare).id);
    if (bankRoot && isVerb && isPrimary) {
      const r = ShoreshBank.BY_ID.get(bankRoot);
      for (const f of (r && r.forms) || []) {
        const clean = f.he;
        if (!forms.some(x => consonants(x.he) === consonants(clean))) forms.push({ he: clean, n: keyCount(idx, consonants(clean)), src: 'bank', meaning: f.gloss });
      }
    }
    for (const pk of e.perek) {
      if (pk.form && !forms.some(x => consonants(x.he) === consonants(pk.form))) forms.push({ he: pk.form, n: keyCount(idx, consonants(pk.form)), src: 'perek' });
    }
    e.forms = forms;
    e.freq = total;
    delete e.formsFromBank;
  }
}

/* ---------- look-alike and same-meaning groups (used as found) ---------- */
const SOUND_PAIRS = [['ח', 'כ'], ['ק', 'כ'], ['ט', 'ת'], ['ס', 'ש'], ['א', 'ע'], ['ב', 'פ'], ['ד', 'ת'], ['ג', 'ק'], ['צ', 'ס'], ['ז', 'ס'], ['ה', 'ח']];
const soundSet = new Set(SOUND_PAIRS.flatMap(([a, b]) => [a + b, b + a]));
// A spelling with a vowel-letter ו or י inside (יאור) is compared without it (יאר), as a boy sees the root.
const skeleton = st => (st.length >= 4 ? st[0] + st.slice(1, -1).replace(/[וי]/g, '') + st.slice(-1) : st);
function lookalikeType(a0, b0) {
  const a = skeleton(a0), b = skeleton(b0);
  if (a === b || a.length !== b.length || a.length < 3) return null;
  const A = [...a], B = [...b];
  const diff = A.map((c, i) => (c === B[i] ? -1 : i)).filter(i => i >= 0);
  if (diff.length === 1 && a.length <= 4 && soundSet.has(A[diff[0]] + B[diff[0]])) return 'sound';
  if (diff.length === 2 && A[diff[0]] === B[diff[1]] && A[diff[1]] === B[diff[0]]) return 'swap';   // exactly two letters traded places
  return null;
}
function lookalikeGroups(entries) {
  const out = [], seen = new Set();
  const list = entries.filter(e => e.stem.length >= 3 && e.stem.length <= 5);
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    if (a.stem === b.stem || skeleton(a.stem) === skeleton(b.stem)) continue;
    const t = lookalikeType(a.stem, b.stem);
    if (!t) continue;
    if (enOverlap(a.en, b.en)) continue;
    const key = [a.id, b.id].sort().join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ type: t, ids: [a.id, b.id] });
  }
  return out;
}
const SAME_STOP = new Set(['not', 'no', 'that', 'this', 'which', 'what', 'all', 'with', 'from', 'on', 'in', 'at', 'by', 'up', 'down', 'out', 'over', 'also', 'again', 'then', 'there', 'here', 'where', 'when', 'if', 'but', 'so', 'as', 'than', 'very', 'many', 'he', 'she', 'we', 'they', 'you', 'i', 'me', 'him', 'them', 'us']);
function meaningTokens(en) {
  const parts = String(en).toLowerCase().replace(/\([^)]*\)/g, '').split(/[\/,;]/).map(s => s.trim().replace(/^(to|the|a|an) /, '').trim()).filter(Boolean);
  return [...new Set(parts)].filter(p => !SAME_STOP.has(p) && p.length > 1);
}
function sameMeaningGroups(entries) {
  const by = new Map();
  for (const e of entries) for (const t of meaningTokens(e.en)) { if (!by.has(t)) by.set(t, []); by.get(t).push(e); }
  const out = [], seen = new Set();
  for (const [gloss, es] of by) {
    const uniq = [...new Map(es.map(e => [e.id, e])).values()];
    const stems = new Set(uniq.map(e => e.stem));
    if (uniq.length < 2 || uniq.length > 6 || stems.size < 2) continue;   // same spelling = homographs, not synonyms
    const ids = uniq.map(e => e.id).sort();
    const key = ids.join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ gloss, ids });
  }
  return out;
}

/* ---------- levels ---------- */
function chunk(list) {
  // levels of 10; a last level of fewer than 5 words shares its words with the level before (as lists.js does), so no level is tiny
  const chunks = [];
  for (let i = 0; i < list.length; i += LEVEL_SIZE) chunks.push(list.slice(i, i + LEVEL_SIZE));
  if (chunks.length > 1 && chunks[chunks.length - 1].length < 5) {
    const tail = chunks.pop(), prev = chunks.pop(), all = prev.concat(tail), cut = Math.ceil(all.length / 2);
    chunks.push(all.slice(0, cut), all.slice(cut));
  }
  return chunks;
}
function buildLevels(entries) {
  const ordered = entries.slice().sort((a, b) => a.tier - b.tier || b.freq - a.freq || a.order - b.order || a.id.localeCompare(b.id));
  // Vocab Level 1 is cut on its own, so its levels never move when words are added after it; everything after it continues in levels of 10.
  const chunks = chunk(ordered.filter(e => e.tier === 1)).concat(chunk(ordered.filter(e => e.tier !== 1)));
  const levels = chunks.map((c, i) => { c.forEach(e => { e.level = i + 1; }); return { n: i + 1, ids: c.map(e => e.id) }; });
  return { ordered: [].concat(...chunks), levels };
}

function build() {
  const torah = readTorah();
  const idx = indexTorah(torah);
  const { entries, stats } = mergeBank();
  attachForms(entries, idx);
  const look = lookalikeGroups(entries);
  const same = sameMeaningGroups(entries);
  const byId = new Map(entries.map(e => [e.id, e]));
  for (const g of look) for (const id of g.ids) (byId.get(id).look = byId.get(id).look || []).push(...g.ids.filter(x => x !== id));
  same.forEach((g, i) => { g.id = 's' + (i + 1); for (const id of g.ids) (byId.get(id).same = byId.get(id).same || []).push(...g.ids.filter(x => x !== id)); });
  const { ordered, levels } = buildLevels(entries);

  const oldIdMap = {};
  for (const e of entries) for (const o of e.old) oldIdMap[o] = e.id;

  const outEntries = ordered.map(e => {
    const o = { id: e.id, he: e.he, en: e.en, kind: e.kind, level: e.level, tier: e.tier, freq: e.freq, sources: e.sources, old: e.old, forms: e.forms };
    if (e.week != null) o.week = e.week;
    if (e.rootDisp) o.rootDisp = e.rootDisp;
    if (e.perek.length) o.perek = e.perek;
    if (e.look) o.look = [...new Set(e.look)];
    if (e.same) o.same = [...new Set(e.same)];
    o.stem = e.stem;
    return o;
  });
  stats.entriesWithTwoOrMoreRealForms = entries.filter(e => e.forms.filter(f => !f.base).length >= 2).length;
  const bank = {
    version: 1,
    note: 'Built by scripts/shorashim-revamp/build-bank.cjs. Do not edit by hand. Ids are permanent; level order may be re-sorted by rebuilding.',
    levelSize: LEVEL_SIZE,
    stats: Object.assign(stats, { entries: entries.length, levels: levels.length, lookalikePairs: look.length, sameMeaningGroups: same.length, torahTokens: idx.total }),
    entries: outEntries, levels, groups: { lookalike: look, same }, oldIdMap,
  };
  return bank;
}

module.exports = { build, looksVerb, lookalikeType, candidateKeys, meaningTokens };

if (require.main === module) {
  const bank = build();
  const out = R('shorashim', 'revamp', 'bank.json');
  if (process.argv.includes('--check')) console.log(JSON.stringify(bank.stats, null, 1));
  else { fs.writeFileSync(out, JSON.stringify(bank)); console.log('wrote', path.relative(root, out), fs.statSync(out).size, 'bytes'); console.log(JSON.stringify(bank.stats, null, 1)); }
}
