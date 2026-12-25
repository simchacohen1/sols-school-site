/* A Chossid is a Lamdan: marks from a CSV file (pure functions, no Firebase, no page).
   Used by sync-to-nigri/chossid-lamdan.html and tests/chossid-lamdan-csv.test.cjs.
   Columns: class, boy name, mark, comment. The title row may be missing, and the columns may be in another order when there is one.
   A name is matched by itself only when it is the same name (any word order, capitals and accents ignored). Anything else is asked. */
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('../sync-to-nigri/nigri-name-match.js') : root.NigriNameMatch);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ChossidLamdanCsv = api;
})(typeof self !== 'undefined' ? self : this, function (NM) {
  'use strict';
  const HEADER = ['class', 'boy name', 'mark', 'comment'], LEAVE_OUT = '-';

  // Excel saves a plain "CSV" in the Windows alphabet, not UTF-8. Returns the text, or throws in plain words for an Excel workbook.
  function decode(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (b[0] === 0x50 && b[1] === 0x4b) throw new Error('This is an Excel file, not a CSV. In Excel choose File, Save As, "CSV UTF-8", then upload that file.');
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { return new TextDecoder('windows-1252').decode(b); }
  }

  // CSV text -> [{ line, cells }]. Quoted cells may hold commas, line breaks and "" for a quote. Empty lines are dropped.
  function cells(text) {
    const s = String(text || '').replace(/^\uFEFF/, ''), first = s.split(/\r?\n|\r/, 1)[0];
    const sep = first.includes('\t') ? '\t' : !first.includes(',') && first.includes(';') ? ';' : ',';
    const out = []; let row = [], cur = '', quoted = false, was = false, line = 1, start = 1;
    const cell = () => { row.push(was ? cur : cur.trim()); cur = ''; was = false; };
    const end = () => { cell(); if (row.some(c => c.trim())) out.push({ line: start, cells: row.map(c => c.trim()), sep }); row = []; };
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (quoted) {
        if (ch === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else quoted = false; } else { if (ch === '\n') line++; cur += ch; }
      } else if (ch === '"' && !cur.trim() && !was) { quoted = true; was = true; cur = ''; }
      else if (ch === sep) cell();
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; end(); line++; start = line; }
      else cur += ch;
    }
    if (quoted) throw new Error('A quote mark (") that starts on line ' + start + ' is never closed. Fix that line and upload again.');
    end();
    return out;
  }

  const word = s => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
  const WHAT = { class: 'cls', classname: 'cls', boyname: 'name', boy: 'name', name: 'name', student: 'name', studentname: 'name', mark: 'mark', marks: 'mark', grade: 'mark', score: 'mark', comment: 'comment', comments: 'comment' };
  // -> [{ line, cls, name, mark, comment }]. mark is '' or a whole number 0-100 as text; a mark that is not one gives badMark and stays ''.
  function parse(text) {
    let rows = cells(text), at = { cls: 0, name: 1, mark: 2, comment: 3 };
    if (!rows.length) throw new Error('The file is empty.');
    const head = rows[0].cells.map(c => WHAT[word(c)]);
    if (head.filter(Boolean).length >= 2) {
      if (!head.includes('name') || !head.includes('mark')) throw new Error('The title row needs the columns: class, boy name, mark, comment.');
      at = {}; head.forEach((h, i) => { if (h && at[h] === undefined) at[h] = i; }); rows = rows.slice(1);
    }
    return rows.map(r => {
      const c = r.cells, get = k => (at[k] === undefined ? '' : c[at[k]] || '');
      let comment = get('comment');
      // A comment typed with commas and no quote marks spills into the cells after it: put it back together.
      if (at.comment === Math.max(...Object.values(at)) && c.length > at.comment + 1) comment = c.slice(at.comment).join(r.sep + ' ').replace(/[\s,;]+$/, '');
      const raw = get('mark'), m = /^(\d{1,3})(?:\.0+)?\s*%?$/.exec(raw), ok = m && Number(m[1]) <= 100;
      return { line: r.line, cls: get('cls'), name: get('name').replace(/^'/, ''), mark: ok ? String(Number(m[1])) : '', badMark: raw && !ok ? raw : '', comment };
    }).filter(r => r.name || r.mark || r.badMark || r.comment);
  }

  const label = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/morning$/, '');
  // classes: [{ id, titles: [names on the site], section: Nigri class }]. "B3 ET" is the morning class when he has both; a teacher who has
  // only the afternoon class may write "B3 ET" too. '' in the class column = the class on the screen.
  function classFor(text, classes, currentId) {
    const k = label(text);
    if (!k) return classes.find(c => c.id === currentId) || null;
    const byName = classes.filter(c => c.titles.some(t => label(t) === k));
    if (byName.length) return byName.length === 1 ? byName[0] : byName.find(c => c.id === currentId) || null;
    const bySection = classes.filter(c => label(c.section) === k);
    return bySection.length === 1 ? bySection[0] : null;
  }

  /* rows (from parse) + classes [{ id, titles, section, names }] -> { groups, unknown }.
     groups: one per class that has at least one mark or comment: { id, rows: [{ ...row, pick, guess, why }] }.
     pick = the roster name, or '' when it must be chosen (why = 'unknown' | 'twice'), or LEAVE_OUT when he chooses to leave the line out.
     A class whose lines are all empty (a blank file filled in for one class only) is not in the groups, so its draft is not touched. */
  function match(rows, classes, currentId) {
    const by = new Map(), unknown = [];
    rows.forEach(r => { const c = classFor(r.cls, classes, currentId); if (!c) { unknown.push(r); return; } if (!by.has(c)) by.set(c, []); by.get(c).push(r); });
    const groups = [], untouched = [];
    by.forEach((list, c) => {
      if (!list.some(r => r.mark || r.badMark || r.comment)) { untouched.push(c.id); return; }
      const g = { id: c.id, rows: list.map(r => {
        const same = c.names.filter(n => NM.nameKey(n) === NM.nameKey(r.name));
        return Object.assign({}, r, { pick: same.length === 1 ? same[0] : '', guess: '', why: same.length === 1 ? '' : 'unknown' });
      }) };
      const count = {}; g.rows.forEach(r => { if (r.pick) count[r.pick] = (count[r.pick] || 0) + 1; });
      g.rows.forEach(r => { if (count[r.pick] > 1) { r.guess = r.pick; r.pick = ''; r.why = 'twice'; } });
      const free = c.names.filter(n => !count[n]).map(n => ({ id: n, name: n }));
      g.rows.forEach(r => { if (r.why === 'unknown') { const x = NM.guess(r.name, free); r.guess = x ? x.id : ''; } });
      groups.push(g);
    });
    return { groups, unknown, untouched };
  }
  // What still stops the draft from being filled: lines with no boy chosen, and a boy chosen for two lines.
  function problems(group) {
    const seen = {}; let open = 0; const twice = [];
    group.rows.forEach(r => { if (!r.pick) open++; else if (r.pick !== LEAVE_OUT) { if (seen[r.pick]) twice.push(r.pick); seen[r.pick] = true; } });
    return { open, twice };
  }

  // students: the draft rows { key: row }. Every boy gets the mark and comment of his line; a boy with no line (or an empty one) is left EMPTY,
  // never the default. All rows count as the teacher's own, so later ratings do not fill them in.
  function fill(students, group) {
    const line = {}; group.rows.forEach(r => { if (r.pick && r.pick !== LEAVE_OUT) line[r.pick] = r; });
    const out = {};
    Object.keys(students).forEach(k => {
      const s = students[k], r = line[s.name];
      out[k] = Object.assign({}, s, { mark: r && r.mark !== '' ? Number(r.mark) : '', comment: r ? r.comment : '', edited: true });
    });
    return out;
  }
  const isEmpty = s => String(s.mark == null ? '' : s.mark).trim() === '';

  const cell = v => { let t = String(v == null ? '' : v).replace(/[\r\n]+/g, ' ').trim(); if (/^[=+\-@]/.test(t)) t = "'" + t; return /[",]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  // lists: [{ title, names }] -> the blank file, one line per boy. The mark at the start is what makes Excel read Hebrew.
  function blank(lists) {
    const lines = [HEADER.join(',')];
    lists.forEach(l => l.names.forEach(n => lines.push([l.title, n, '', ''].map(cell).join(','))));
    return '\uFEFF' + lines.join('\r\n') + '\r\n';
  }

  return { HEADER, LEAVE_OUT, decode, parse, classFor, match, problems, fill, isEmpty, blank };
});
