'use strict';
/* Redo notices for students (Posuk Practice, Mishnayos Practice).

   When a teacher grades a recording AND asks for a redo, the server marks the posuk's review row
   (posukPractice/reviews/<student>/<posukKey>) with redo: true, redoNote and redoAt. A student can read his own review rows.
   This file watches them live and:
     - draws the "Redo" list at the top of the practice page (each row opens that posuk),
     - shows a small notice right away when a new redo arrives while he is on the page,
     - tells the page (onChange) so it can open the posuk for sending.
   Sending the posuk again makes the server clear the redo, and the row leaves the list on its own.
   Pure helpers (redoRows, labelFor) have no page or Firebase dependency and are tested in tests/redo-notice.test.cjs. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(null);
  else root.B3RedoNotice = factory(root);
})(typeof self !== 'undefined' ? self : this, function (win) {
  // "Vayeitzei_29_5-7" -> { sefer prefix, perek 29, from 5, to 7 }
  function parseKey(selectionKey) {
    const parts = String(selectionKey || '').split('_');
    if (parts.length < 3) return null;
    const last = parts.pop(), perek = Number(parts.pop()), m = /^(\d+)(?:-(\d+))?$/.exec(last);
    if (!m || !perek) return null;
    return { perek, from: Number(m[1]), to: Number(m[2] || m[1]) };
  }
  function labelFor(row, key) {
    const p = parseKey(row && row.selectionKey) || parseKey(key);
    if (!p) return 'a recording';
    const unit = row && row.unit === 'mishnah' ? 'Mishnah part ' : 'Posuk ';
    return 'Perek ' + p.perek + ' · ' + unit + p.from + (p.to > p.from ? '–' + p.to : '');
  }
  // The redo rows for one tool (kind: 'posuk' or 'mishnah'), one entry per recording that asked for a redo, newest first.
  function redoRows(reviews, kind) {
    const byRecording = new Map();
    for (const [key, row] of Object.entries(reviews || {})) {
      if (!row || row.redo !== true) continue;
      if ((row.unit === 'mishnah') !== (kind === 'mishnah')) continue;
      const id = String(row.submissionId || key);
      if (byRecording.has(id)) continue;
      byRecording.set(id, { key, id, label: labelFor(row, key), note: String(row.redoNote || ''), at: Number(row.redoAt) || 0,
        score: Number.isFinite(Number(row.score)) && row.score != null ? Number(row.score) : null, row });
    }
    return [...byRecording.values()].sort((a, b) => b.at - a.at);
  }
  function linkFor(item, kind) {
    const p = parseKey(item.row && item.row.selectionKey) || parseKey(item.key);
    if (!p) return '';
    const q = new URLSearchParams();
    if (item.row && item.row.sefer) q.set('sefer', item.row.sefer);
    q.set('perek', String(p.perek)); q.set('posuk', String(p.from));
    if (p.to > p.from) q.set('endPosuk', String(p.to));
    return '?' + q.toString();
  }

  function css(doc) {
    if (doc.getElementById('b3RedoCss')) return;
    const s = doc.createElement('style'); s.id = 'b3RedoCss';
    s.textContent = '#redoList:empty{display:none}#redoList{display:grid;gap:8px;margin:0 0 12px}' +
      '.b3-redo-row{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;border:2px solid #fecaca;border-left:6px solid #dc2626;border-radius:12px;padding:10px 12px;background:#fff7f7;color:#1e293b;text-decoration:none;font:700 15px/1.3 Arial,sans-serif}' +
      '.b3-redo-row .tag{background:#dc2626;color:#fff;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.04em}' +
      '.b3-redo-row .what{font-weight:800}.b3-redo-row .note{flex-basis:100%;font-style:italic;color:#334155;font-weight:600}.b3-redo-row .go{margin-left:auto;background:#1d4ed8;color:#fff;border-radius:10px;padding:7px 12px;font-weight:800}' +
      '#b3RedoToast{position:fixed;right:14px;bottom:14px;z-index:100800;max-width:min(360px,calc(100vw - 28px));background:#7f1d1d;color:#fff;border-radius:14px;padding:12px 14px;box-shadow:0 10px 30px #0f172a66;font:700 14px/1.35 Arial,sans-serif;cursor:pointer}' +
      '#b3RedoToast small{display:block;font-weight:600;opacity:.9;margin-top:2px}';
    doc.head.appendChild(s);
  }
  function el(doc, tag, cls, text) { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function drawList(doc, host, items, kind) {
    if (!host) return;
    css(doc);
    host.replaceChildren();
    items.forEach(it => {
      const a = el(doc, 'a', 'b3-redo-row'); a.href = linkFor(it, kind) || '#'; a.setAttribute('data-redo-row', it.id);
      a.append(el(doc, 'span', 'tag', 'Redo'), el(doc, 'span', 'what', it.label), el(doc, 'span', null, 'Your teacher asked you to record this again.'), el(doc, 'span', 'go', 'Open'));
      if (it.note) a.appendChild(el(doc, 'span', 'note', '💬 ' + it.note));
      host.appendChild(a);
    });
  }
  function toast(doc, fresh, onTap) {
    css(doc);
    const old = doc.getElementById('b3RedoToast'); if (old) old.remove();
    const t = el(doc, 'div'); t.id = 'b3RedoToast'; t.setAttribute('role', 'status');
    t.append(doc.createTextNode('↩ Your teacher asked you to record ' + (fresh.length === 1 ? fresh[0].label : fresh.length + ' recordings') + ' again'));
    const sub = el(doc, 'small', null, fresh.length === 1 && fresh[0].note ? '💬 ' + fresh[0].note : 'Tap to see.'); t.appendChild(sub);
    t.addEventListener('click', () => { t.remove(); if (onTap) onTap(); });
    doc.body.appendChild(t);
    setTimeout(() => { if (t.parentNode) t.remove(); }, 15000);
  }

  // opts: { db, studentId, kind: 'posuk'|'mishnah', host (the #redoList element, optional), onChange(rows, fresh), onTap(), notice (false = no toast) }
  // Returns a function that stops watching.
  function watch(opts) {
    const doc = (win && win.document) || null;
    if (!opts || !opts.db || !opts.studentId || !doc) return function () {};
    const kind = opts.kind === 'mishnah' ? 'mishnah' : 'posuk';
    const ref = opts.db.ref('posukPractice/reviews/' + opts.studentId);
    const known = {};
    let first = true;
    const handler = snap => {
      const reviews = snap.val() || {}, items = redoRows(reviews, kind), fresh = [];
      const now = {};
      items.forEach(it => { now[it.id] = it.at; if (!first && known[it.id] !== it.at) fresh.push(it); });
      Object.keys(known).forEach(k => delete known[k]); Object.assign(known, now);
      first = false;
      drawList(doc, opts.host, items, kind);
      if (fresh.length && opts.notice !== false) toast(doc, fresh, () => { const row = doc.querySelector('[data-redo-row]'); if (row && row.scrollIntoView) row.scrollIntoView({ behavior: 'smooth', block: 'center' }); if (opts.onTap) opts.onTap(fresh); });
      if (opts.onChange) opts.onChange(reviews, fresh);
    };
    ref.on('value', handler, err => console.warn('Could not watch redo requests', err));
    return () => ref.off('value', handler);
  }

  return { parseKey, labelFor, redoRows, linkFor, watch };
});
