/* Nigri student ids: the owner's own Nigri export (xlsx or csv) matched to our students (pure code, no page, no network).
 *
 * The file (columns LastName, kidFirst, childID, childGrades, totalDaySection, optional Hebrew last/first name) is read ONLY in
 * the owner's browser. Names, grades and the day section are used to match each boy to one of our students and are then
 * forgotten; the only thing that is ever saved is { ourStudentId: childID }. Nothing from the file is committed or logged.
 * Used by sync-to-nigri/nigri-student-import.js (admin) and tests/nigri-student-import.test.cjs (fake data only).
 */
(function (root, factory) {
  const api = factory(root.NigriNameMatch || (typeof require === 'function' ? require('./nigri-name-match.js') : null));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NigriStudentImport = api;
})(typeof self !== 'undefined' ? self : this, function (NM) {
  'use strict';
  const SURE = 0.8;            // names must fit at least this well, and nobody else may fit as well
  const MAX_FILE = 5 * 1024 * 1024, MAX_ROWS = 3000;

  // ---------- reading the file: a minimal xlsx reader (a zip of xml files) ----------
  const u16 = (b, o) => b[o] | (b[o + 1] << 8);
  const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  async function inflateRaw(bytes) {
    const ds = new DecompressionStream('deflate-raw');
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer());
  }
  async function unzip(bytes) {
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 70000); i--) { if (u32(bytes, i) === 0x06054b50) { eocd = i; break; } }
    if (eocd < 0) throw new Error('not a zip');
    const count = u16(bytes, eocd + 10);
    if (count > 500) throw new Error('too many parts');
    const files = {};
    let at = u32(bytes, eocd + 16);
    for (let n = 0; n < count; n++) {
      if (u32(bytes, at) !== 0x02014b50) throw new Error('bad zip');
      const method = u16(bytes, at + 10), csize = u32(bytes, at + 20), usize = u32(bytes, at + 24);
      const nameLen = u16(bytes, at + 28), extraLen = u16(bytes, at + 30), commentLen = u16(bytes, at + 32), local = u32(bytes, at + 42);
      const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen));
      at += 46 + nameLen + extraLen + commentLen;
      if (!/^xl\/(worksheets\/sheet\d+\.xml|sharedStrings\.xml|workbook\.xml)$/.test(name)) continue;   // only what is needed
      if (usize > 30 * 1024 * 1024) throw new Error('too big');
      const start = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28);
      const data = bytes.subarray(start, start + csize);
      files[name] = new TextDecoder().decode(method === 0 ? data : method === 8 ? await inflateRaw(data) : (() => { throw new Error('unsupported zip'); })());
    }
    return files;
  }
  const decodeXml = t => String(t).replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(+d))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  function sharedStrings(xml) {
    if (!xml) return [];
    return (xml.match(/<si[\s>][\s\S]*?<\/si>|<si\/>/g) || []).map(si => decodeXml(((si.replace(/<rPh[\s\S]*?<\/rPh>/g, '')).match(/<t(?:\s[^>]*)?>[\s\S]*?<\/t>/g) || []).map(t => t.replace(/^<t(?:\s[^>]*)?>/, '').replace(/<\/t>$/, '')).join('')));
  }
  const colIndex = ref => { const m = /^([A-Z]+)/.exec(ref); let n = 0; for (const ch of m ? m[1] : 'A') n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  function sheetRows(xml, strings) {
    const rows = [];
    (String(xml).match(/<row[\s>][\s\S]*?<\/row>/g) || []).forEach(rowXml => {
      const row = [];
      (rowXml.match(/<c\s[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || []).forEach(cell => {
        const attrs = /^<c\s([^>]*?)\/?>/.exec(cell)[1];
        const ref = (/\br="([A-Z]+\d+)"/.exec(attrs) || [])[1], type = (/\bt="([^"]+)"/.exec(attrs) || [])[1];
        let value = '';
        const v = /<v>([\s\S]*?)<\/v>/.exec(cell);
        if (type === 's') value = v ? strings[+v[1]] || '' : '';
        else if (type === 'inlineStr') value = decodeXml(((cell.match(/<t(?:\s[^>]*)?>[\s\S]*?<\/t>/g) || []).map(t => t.replace(/^<t(?:\s[^>]*)?>/, '').replace(/<\/t>$/, ''))).join(''));
        else if (v) value = decodeXml(v[1]).replace(/^(-?\d+)\.0+$/, '$1');
        if (ref) row[colIndex(ref)] = value;
      });
      rows.push(Array.from(row, x => (x == null ? '' : String(x))));
    });
    return rows;
  }
  // bytes (Uint8Array) of an .xlsx -> array of rows (array of strings), first sheet.
  async function readXlsx(bytes) {
    if (!bytes || bytes.length > MAX_FILE) throw new Error('That file is too big to be a student list.');
    let files;
    try { files = await unzip(bytes); } catch (e) { throw new Error('That does not look like an Excel (.xlsx) file.'); }
    const sheet = Object.keys(files).filter(n => /worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.match(/(\d+)\.xml$/)[1], 10) - parseInt(b.match(/(\d+)\.xml$/)[1], 10))[0];
    if (!sheet) throw new Error('That Excel file has no sheet.');
    return sheetRows(files[sheet], sharedStrings(files['xl/sharedStrings.xml']));
  }
  function parseCsv(text) {
    const rows = []; let row = [], cell = '', q = false;
    const s = String(text || '').replace(/^﻿/, '');
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (q) { if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  async function readFileBytes(bytes, name) {
    if (/\.csv$/i.test(name || '')) return parseCsv(new TextDecoder().decode(bytes));
    return readXlsx(bytes);
  }

  // ---------- turning rows into boys ----------
  const norm = h => String(h == null ? '' : h).toLowerCase().replace(/[^a-z0-9_]/g, '');
  const ALIASES = {
    last: ['lastname', 'last'], first: ['kidfirst', 'firstname', 'first'], childID: ['childid', 'id'],
    grades: ['childgrades', 'childgrade', 'grades', 'grade', 'class', 'classes'], day: ['totaldaysection', 'daysection'],
    lastHe: ['lastname_he', 'lasthe', 'lastnamehebrew'], firstHe: ['firstname_he', 'firsthe', 'firstnamehebrew']
  };
  function findColumns(header) {
    const cols = {};
    (header || []).forEach((h, i) => { const k = norm(h); Object.keys(ALIASES).forEach(f => { if (cols[f] == null && ALIASES[f].includes(k)) cols[f] = i; }); });
    // The two Hebrew columns can come without a heading: they sit right after the day-section column.
    if (cols.lastHe == null && cols.firstHe == null && cols.day != null && !norm(header[cols.day + 1]) && !norm(header[cols.day + 2]) && header.length >= cols.day + 3) {
      cols.lastHe = cols.day + 1; cols.firstHe = cols.day + 2;
    }
    return cols;
  }
  const NORMAL_GRADE = /^B\d+ (?:ET|WT)(?: \d+)?$/i;
  // "B8 / B8 ET 1" -> two grades, odd. "B8" (no ET/WT) is odd. "B3 ET" is normal.
  function parseGrades(text) {
    const labels = String(text || '').split(/[\/,;]/).map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
    let reason = '';
    if (!labels.length) reason = 'no class listed';
    else if (labels.length > 1) reason = 'listed in more than one class';
    else if (!NORMAL_GRADE.test(labels[0])) reason = 'class name is not like "B3 ET" or "B3 WT"';
    return { labels, odd: !!reason, reason };
  }
  // rows (array of arrays, first row = headings) -> { students, problems, columnsOk }
  function parseRows(rows) {
    const problems = [];
    if (!rows || rows.length < 2) return { students: [], problems: ['The file has no student rows.'], columnsOk: false };
    if (rows.length > MAX_ROWS + 1) return { students: [], problems: ['The file has more than ' + MAX_ROWS + ' rows.'], columnsOk: false };
    const cols = findColumns(rows[0]);
    const missing = ['last', 'first', 'childID', 'grades'].filter(k => cols[k] == null);
    if (missing.length) return { students: [], problems: ['Could not find the column(s): ' + missing.map(k => ({ last: 'LastName', first: 'kidFirst', childID: 'childID', grades: 'childGrades' })[k]).join(', ') + '.'], columnsOk: false };
    const get = (r, k) => (cols[k] == null ? '' : String(r[cols[k]] == null ? '' : r[cols[k]]).replace(/\s+/g, ' ').trim());
    const students = [], seen = new Set();
    rows.slice(1).forEach((r, i) => {
      if (!r || r.every(c => !String(c == null ? '' : c).trim())) return;
      const childID = get(r, 'childID');
      if (!/^\d{1,12}$/.test(childID)) { problems.push('Row ' + (i + 2) + ' has no valid childID, so it is skipped.'); return; }
      if (seen.has(childID)) { problems.push('Row ' + (i + 2) + ' repeats childID ' + childID + ', so it is skipped.'); return; }
      seen.add(childID);
      const g = parseGrades(get(r, 'grades'));
      students.push({ childID, last: get(r, 'last'), first: get(r, 'first'), lastHe: get(r, 'lastHe'), firstHe: get(r, 'firstHe'), gradeText: get(r, 'grades'), grades: g.labels, odd: g.odd, oddReason: g.reason, day: get(r, 'day'), row: i + 2 });
    });
    return { students, problems, columnsOk: true };
  }

  // ---------- matching to our students ----------
  // Our classes whose name holds every word of the Nigri class. A normal class ("B3 ET") takes the closest classes (fewest extra
  // words); an odd one ("B8") takes every class that fits, so nothing is guessed from the class alone.
  function classPool(label, siteClasses, odd) {
    const g = NM.tokens(label);
    if (!g.length) return [];
    let best = Infinity, out = [];
    (siteClasses || []).forEach(c => {
      const t = NM.tokens(c.name || c.id);
      if (!g.every(w => t.includes(w))) return;
      const extra = t.length - g.length;
      if (odd) out.push(c); else if (extra < best) { best = extra; out = [c]; } else if (extra === best) out.push(c);
    });
    return out;
  }
  const nameVariants = s => [(s.first + ' ' + s.last).trim(), (s.firstHe + ' ' + s.lastHe).trim()].filter(x => x);
  const bestScore = (s, siteName) => Math.max(0, ...nameVariants(s).map(v => NM.score(v, siteName)));

  function poolStudents(s, siteClasses) {
    const byId = new Map();
    s.grades.forEach(label => classPool(label, siteClasses, s.odd).forEach(c => (c.students || []).forEach(st => byId.set(st.id, st))));
    return Array.from(byId.values());
  }
  function allSiteStudents(siteClasses) {
    const byId = new Map();
    (siteClasses || []).forEach(c => (c.students || []).forEach(st => { if (!byId.has(st.id)) byId.set(st.id, st); }));
    return Array.from(byId.values());
  }
  // The one sure pick from a pool, or null (nobody fits well enough, or two fit equally well).
  function pick(s, pool) {
    const scored = pool.map(st => ({ st, sc: bestScore(s, st.name) })).sort((a, b) => b.sc - a.sc);
    if (!scored.length || scored[0].sc < SURE) return null;
    if (scored[1] && scored[1].sc >= scored[0].sc - 0.02) return null;
    return scored[0].st;
  }

  // students (from parseRows), our classes ([{id, name, students:[{id,name}]}]), opts.saved = {ourStudentId: childID} from an earlier import.
  function matchStudents(students, siteClasses, opts) {
    const saved = (opts && opts.saved) || {};
    const savedByChild = {};
    Object.keys(saved).forEach(sid => { savedByChild[String(saved[sid])] = sid; });
    const siteById = new Map(allSiteStudents(siteClasses).map(st => [st.id, st]));
    const rows = students.map(s => ({ childID: s.childID, name: (s.first + ' ' + s.last).trim(), nameHe: (s.firstHe + ' ' + s.lastHe).trim(), gradeText: s.gradeText, grades: s.grades.slice(), odd: s.odd, oddReason: s.oddReason, day: s.day, _s: s }));
    // pass 1: every boy finds his sure pick on his own, ignoring the others
    rows.forEach(r => {
      const sid = savedByChild[r.childID];
      if (sid && siteById.has(sid)) { r.pick = sid; r.how = 'saved'; return; }
      const st = pick(r._s, poolStudents(r._s, siteClasses));
      if (st) { r.pick = st.id; r.how = 'name'; }
    });
    // pass 2: two boys that picked the same student of ours are both left for the owner to decide
    const count = {};
    rows.forEach(r => { if (r.pick) count[r.pick] = (count[r.pick] || 0) + 1; });
    rows.forEach(r => {
      if (r.pick && count[r.pick] > 1) { r.flag = 'two Nigri boys fit the same student of ours'; delete r.pick; delete r.how; }
      else if (r.pick) r.siteStudentId = r.pick;
      delete r.pick;
    });
    const result = { rows, siteStudents: siteById, siteClasses: siteClasses || [] };
    refresh(result);
    return result;
  }
  function refresh(result) {
    const groups = [], index = {};
    result.rows.forEach(r => {
      const key = r.gradeText || '(no class listed)';
      let g = index[key];
      if (!g) {
        const pool = r.grades.flatMap(l => classPool(l, result.siteClasses, r.odd));
        g = index[key] = { label: key, odd: r.odd, reason: r.oddReason, ourClasses: Array.from(new Set(pool.map(c => c.name || c.id))), total: 0, matched: 0 };
        groups.push(g);
      }
      g.total++; if (r.siteStudentId) g.matched++;
    });
    groups.sort((a, b) => (a.odd - b.odd) || a.label.localeCompare(b.label, undefined, { numeric: true }));
    result.groups = groups;
    result.matched = result.rows.filter(r => r.siteStudentId).length;
    result.unmatched = result.rows.filter(r => !r.siteStudentId);
    result.oddRows = result.rows.filter(r => r.odd);
    const used = new Set(result.rows.map(r => r.siteStudentId).filter(Boolean));
    result.ourWithoutId = Array.from(result.siteStudents.values()).filter(st => !used.has(st.id));
    return result;
  }
  // The owner picks the right student for one boy ('' = none of ours). A student already matched to another boy moves to this one.
  function assign(result, childID, siteStudentId) {
    const row = result.rows.find(r => r.childID === String(childID));
    if (!row) return result;
    if (siteStudentId && result.siteStudents.has(siteStudentId)) {
      result.rows.forEach(r => { if (r !== row && r.siteStudentId === siteStudentId) { delete r.siteStudentId; delete r.how; } });
      row.siteStudentId = siteStudentId; row.how = 'picked'; delete row.flag;
    } else { delete row.siteStudentId; delete row.how; }
    return refresh(result);
  }
  // Choices for one unmatched boy: his class's students first, then everyone else, none already matched to someone else.
  function choices(result, childID) {
    const row = result.rows.find(r => r.childID === String(childID));
    if (!row) return { inClass: [], others: [] };
    const taken = new Set(result.rows.filter(r => r !== row && r.siteStudentId).map(r => r.siteStudentId));
    const inClassIds = new Set(poolStudents(row._s, result.siteClasses).map(s => s.id));
    const free = Array.from(result.siteStudents.values()).filter(s => !taken.has(s.id));
    const byName = (a, b) => String(a.name).localeCompare(String(b.name));
    return { inClass: free.filter(s => inClassIds.has(s.id)).sort(byName), others: free.filter(s => !inClassIds.has(s.id)).sort(byName) };
  }

  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  const summaryText = result => 'Matched ' + result.matched + ' of ' + result.rows.length;
  // The only thing that is saved: our student id -> Nigri childID.
  // `keep` = ids already saved for students who are NOT in this school's list (another school's import), so this import never wipes them.
  function savePayload(result, keep) {
    const ids = {};
    const mine = new Set(result.siteStudents.keys());
    Object.keys(keep || {}).forEach(sid => { if (!mine.has(sid)) ids[sid] = String(keep[sid]); });
    result.rows.forEach(r => { if (r.siteStudentId) ids[r.siteStudentId] = r.childID; });
    return { ids };
  }

  return { MAX_FILE, SURE, readXlsx, parseCsv, readFileBytes, findColumns, parseGrades, parseRows, classPool, matchStudents, assign, choices, refresh, summaryText, savePayload, plural };
});
