'use strict';
// Issue 1640: a finished part of a posuk is kept on this computer until it is saved online, so a page that loads again (or no
// internet) never loses it. Private: kept under the boy's own id, given back only to him, removed as soon as the part is saved
// online, and after 7 days in any case. It is never sent to the teacher from here and never counts for points.
(function (root, make) {
  const api = make();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.B3PartsKeep = Object.assign(api.create(root.indexedDB), { choose: api.choose });
})(typeof self !== 'undefined' ? self : this, function () {
  const DAYS = 7, MAX_AGE = DAYS * 24 * 60 * 60 * 1000;
  const idOf = r => [r.studentId, r.key, r.level || 'split', r.part].join('|');
  function create(idb, now = () => Date.now()) {
    let opening = null, line = Promise.resolve();
    const done = req => new Promise((yes, no) => { req.onsuccess = () => yes(req.result); req.onerror = () => no(req.error); });
    function open() {
      if (!idb) return Promise.reject(new Error('no storage on this computer'));
      if (!opening) {
        const req = idb.open('b3PosukParts', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('parts', { keyPath: 'id' });
        opening = done(req);
        opening.catch(() => { opening = null; });
      }
      return opening;
    }
    // Resolves only when the change is really written.
    async function write(work) {
      const db = await open();
      return new Promise((yes, no) => {
        const tx = db.transaction('parts', 'readwrite'); let out;
        tx.oncomplete = () => yes(out); tx.onerror = tx.onabort = () => no(tx.error || new Error('not kept'));
        work(tx.objectStore('parts'), v => { out = v; });
      });
    }
    const each = (store, fn) => { const c = store.openCursor(); c.onsuccess = () => { const at = c.result; if (at) { fn(at); at.continue(); } }; };
    // One after the other, so "keep" always finishes before the "remove" of the same part.
    const next = work => { const p = line.then(work); line = p.catch(() => {}); return p; };
    // True when the part is really kept.
    const keep = r => next(async () => {
      const bytes = await r.blob.arrayBuffer();
      await write(store => store.put({ id: idOf(r), studentId: r.studentId, key: r.key, level: r.level || '', part: r.part, texts: r.texts, mime: r.mime || '', durationMs: r.durationMs || 0, at: r.at, bytes }));
      return true;
    }).catch(err => { console.warn('Could not keep the part on this computer', err); return false; });
    // Removes one part, but never a newer recording of it (at = when the recording that is finished with was made).
    const remove = (r, at) => next(() => write(store => { const q = store.get(idOf(r)); q.onsuccess = () => { if (q.result && !(q.result.at > at)) store.delete(q.result.id); }; })).catch(() => {});
    // Removes all parts of one posuk of this boy (level given: only that level).
    const clear = (studentId, key, level) => next(() => write(store => each(store, c => { const v = c.value; if (v.studentId === studentId && v.key === key && (level === undefined || v.level === level)) c.delete(); }))).catch(() => {});
    // This boy's kept parts of one posuk, newest first. Too old ones (of anybody) are removed.
    const list = (studentId, key) => next(() => write((store, give) => {
      const out = []; give(out);
      each(store, c => { const v = c.value; if (!(now() - v.at < MAX_AGE)) c.delete(); else if (v.studentId === studentId && v.key === key) out.push(v); });
    })).then(l => l.sort((a, b) => b.at - a.at)).catch(() => []);
    return { keep, remove, clear, list };
  }
  /* Which kept parts belong on the list that is open now. open = { level, texts, recs } or null when no list is open yet.
     A part saved online later than the kept one wins; so does a part he recorded just now. */
  function choose(kept, posukText, open, sentAt) {
    const norm = t => String(t || '').trim().split(/\s+/).join(' ');
    const fit = kept.filter(k => Array.isArray(k.texts) && k.texts.length >= 2 && norm(k.texts.join(' ')) === norm(posukText) && k.part >= 0 && k.part < k.texts.length && !(k.at <= (sentAt || 0)));
    if (!fit.length) return null;
    const level = open ? open.level : fit[0].level, texts = open ? open.texts : fit[0].texts, parts = {};
    for (const k of fit) {
      const r = open && open.recs[k.part];
      if (k.level !== level || k.texts.join('|') !== texts.join('|') || parts[k.part] || (r && (r.blob || r.at >= k.at))) continue;
      parts[k.part] = k;
    }
    return Object.keys(parts).length ? { level, texts, parts } : null;
  }
  return { create, choose, MAX_AGE };
});
