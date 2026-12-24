/* Shorashim revamp, teacher view: choosing the word list for a class, and making his own list.
   A class uses ONE list (settings.listKey): a built-in one, or one of the teacher's own (shorashimPath/<ws>/<class>/lists/<id>).
   Reuses what the old Shorashim tool has: the "Hebrew | English" paste format, and the teacher's earlier lists (shorashimLibraries/<uid>), read only. */
(function () {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const $ = id => document.getElementById(id);

  /* ctx: { db, ws, classId, uid, S, L, vocab, builtin, settings, custom (map id -> stored), members: [sid], status(text, err), reload() } */
  function init(ctx) {
    const { db, ws, classId, S, L } = ctx;
    let weekRec = ctx.week || null;   // the booklet week of this class (lists.js weekNow)
    let chosen = ctx.settings.listKey || 'vocab1';
    let editing = null;          // { id|null, name, entries: [] }
    let sources = null;          // [{ key, label, entries }]
    let ticked = new Set();
    const show = (id, on) => $(id).classList.toggle('hidden', !on);
    const current = () => ctx.settings.listKey || 'vocab1';

    const builtinMeta = () => [{ key: 'vocab1', name: 'Vocab Levels 1-3', note: 'The main path: Vocab 1, then 2, then 3, 5 words to a level', count: ctx.vocab.entries.length }].concat(ctx.builtin.filter(l => l.key !== 'vocab1').map(l => ({ key: l.key, name: l.name, note: l.key === 'booklet' ? 'The 180 roots of the booklet. It goes by week: no word check and no levels' : l.note, count: l.count })));
    const nameOf = key => { const b = builtinMeta().find(x => x.key === key); if (b) return b.name; const c = ctx.custom[key]; return c ? c.name : 'My list'; };
    const countOf = key => { const b = builtinMeta().find(x => x.key === key); if (b) return b.count; const c = ctx.custom[key]; return c ? Object.keys(c.words || {}).length : 0; };

    /* ----- the card on the page ----- */
    function paintCard() {
      const key = current();
      $('listName').textContent = nameOf(key) + ' (' + countOf(key) + ' words)';
      $('listNote').textContent = /^c-/.test(key) ? 'Your own list.' : ((builtinMeta().find(x => x.key === key) || {}).note || '');
    }

    /* ----- the week of the 3rd grade booklet (the boys' Booklet tab) ----- */
    const bookletWords = (ctx.builtin.find(l => l.key === 'booklet') || {}).entries || [], WEEKS = L.weekBank(bookletWords, 1).weeks;
    const dayText = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
    function paintWeek() {
      const w = L.weekNow(weekRec, S.schoolDay(), WEEKS);
      $('weekSel').innerHTML = (w.set ? '' : '<option value="">Choose the week</option>') + Array.from({ length: WEEKS }, (_, i) => '<option value="' + (i + 1) + '"' + (w.set && w.week === i + 1 ? ' selected' : '') + '>Week ' + (i + 1) + '</option>').join('');
      $('weekAuto').checked = w.auto;
      $('weekNote').textContent = !w.set ? 'Not set yet, so the boys see Week 1.' : (w.next ? 'Week ' + (w.week + 1) + ' starts ' + dayText(w.next) + '.' : (w.week >= WEEKS ? 'This is the last week.' : 'Stays on Week ' + w.week + ' until you change it.'));
      $('weekNote').classList.toggle('warn', !w.set);
      $('weekWords').innerHTML = w.set ? L.weekBank(bookletWords, w.week).entries.filter(e => e.level === 1).map(e => '<span><b class="he" dir="rtl" lang="he">' + esc(e.he) + '</b> ' + esc(e.en) + '</span>').join('') : '';
    }
    async function saveWeek(week, auto) {
      const before = weekRec; weekRec = L.weekStored(week, auto, S.schoolDay()); paintWeek();
      try { await S.writeList(db, ws, classId, L.WEEK_ID, weekRec); ctx.status('Saved: Week ' + week); if (ctx.onWeek) ctx.onWeek(week); }
      catch (e) { console.error(e); weekRec = before; paintWeek(); ctx.status('Could not save the week.', true); }
    }
    $('weekSel').onchange = () => { const n = Number($('weekSel').value); if (n) saveWeek(n, $('weekAuto').checked); };
    $('weekAuto').onchange = () => { const w = L.weekNow(weekRec, S.schoolDay(), WEEKS); if (w.set) saveWeek(w.week, $('weekAuto').checked); };   // stays on the week it is now
    paintWeek();

    /* ----- choose a list ----- */
    function paintPick() {
      const row = (key, name, sub, own) => `<label class="rowitem${chosen === key ? ' on' : ''}" data-key="${esc(key)}"><input type="radio" name="listpick" value="${esc(key)}"${chosen === key ? ' checked' : ''}><span><b>${esc(name)}</b><small>${esc(sub)}</small></span>${own ? `<span class="row"><button type="button" class="btn ghost small ed" data-id="${esc(key)}">Edit</button><button type="button" class="btn ghost small del" data-id="${esc(key)}">Delete</button></span>` : '<span></span>'}</label>`;
      $('builtinRows').innerHTML = builtinMeta().map(l => row(l.key, l.name, l.count + ' words. ' + (l.note || ''), false)).join('');
      const mine = Object.keys(ctx.custom).sort((a, b) => (ctx.custom[b].updatedAt || 0) - (ctx.custom[a].updatedAt || 0));
      $('mineRows').innerHTML = mine.map(id => row(id, ctx.custom[id].name, countOf(id) + ' words', true)).join('') || '<p class="rule">You have no lists of your own yet.</p>';
      $('pickUse').disabled = chosen === current();
      $('pickWarn').textContent = chosen === current() ? '' : chosen === 'booklet' ? 'The boys keep their progress. The booklet goes by week: they start with the week you set on this page.' : 'The boys keep their progress. Each boy takes a quick word check again, for the new list, the next time he opens Shorashim.';
    }
    function openPick() { chosen = current(); paintPick(); show('pickModal', true); }
    $('changeList').onclick = openPick;
    $('pickCancel').onclick = () => show('pickModal', false);
    $('pickModal').onchange = ev => { const r = ev.target.closest('input[name=listpick]'); if (r) { chosen = r.value; paintPick(); } };
    $('pickModal').onclick = ev => {
      const ed = ev.target.closest('.ed'), del = ev.target.closest('.del');
      if (ed) { ev.preventDefault(); openEdit(ed.dataset.id); }
      if (del) { ev.preventDefault(); removeList(del.dataset.id); }
    };
    $('newList').onclick = () => openEdit(null);
    $('pickUse').onclick = async () => {
      const key = chosen; if (key === current()) return;
      $('pickUse').disabled = true;
      try {
        const now = Date.now();
        await S.updateSettings(db, ws, classId, { listKey: key, listName: nameOf(key).slice(0, 60), updatedAt: now });
        // every boy takes the word check again, for the new list (the same teacher note the Retake button writes)
        if (key !== 'booklet') await Promise.all(ctx.members.map(sid => S.writeTeacherNote(db, ws, classId, sid, { retakeAt: now, updatedAt: now }).catch(() => null)));
        ctx.settings.listKey = key; ctx.settings.listName = nameOf(key);
        ctx.status('Saved'); show('pickModal', false); paintCard(); ctx.reload();
      } catch (e) { console.error(e); ctx.status('Could not save the list.', true); $('pickUse').disabled = false; }
    };
    async function removeList(id) {
      if (id === current()) { $('pickWarn').textContent = 'This list is in use by the class. Choose another list first.'; return; }
      if (!window.confirm('Delete "' + nameOf(id) + '"? The boys keep their progress on its words.')) return;
      try { await S.deleteList(db, ws, classId, id); delete ctx.custom[id]; if (chosen === id) chosen = current(); paintPick(); ctx.status('Deleted'); }
      catch (e) { ctx.status('Could not delete.', true); }
    }

    /* ----- make or edit my own list ----- */
    async function loadSources() {
      if (sources) return sources;
      const out = [{ key: 'vocab1', label: 'Vocab Levels 1-3 (' + ctx.vocab.entries.length + ')', entries: ctx.vocab.entries.map(e => ({ id: e.id, he: e.he, en: e.en })) }];
      ctx.builtin.filter(l => l.entries).forEach(l => out.push({ key: l.key, label: l.name + ' (' + l.entries.length + ')', entries: l.entries }));
      // the teacher's earlier lists from the old Shorashim tool (read only): each list of that library is one more source
      try {
        const cat = (await db.ref('shorashimLibraries/' + ctx.uid + '/catalog/shorashim').once('value')).val();
        const items = (Array.isArray(cat) ? cat : Object.values(cat || {})).filter(i => i && !i.hidden && !i.bookletWeek && (i.front || i.hebrew) && i.english);
        const groups = {};
        items.forEach(i => { const g = i.perek ? 'Perek ' + i.perek : String(i.listName || i.list || 'Main List'); (groups[g] = groups[g] || []).push({ id: L.makeId(i.front || i.hebrew, i.english), he: String(i.front || i.hebrew), en: String(i.english) }); });
        Object.keys(groups).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).forEach(g => out.push({ key: 'old:' + g, label: 'My earlier list: ' + g + ' (' + groups[g].length + ')', entries: groups[g] }));
      } catch (e) { /* no earlier lists, or no access: the other sources still work */ }
      sources = out; return out;
    }
    const inIds = () => new Set(editing.entries.map(e => e.id));
    function paintSource() {
      const src = (sources || []).find(s => s.key === $('srcSel').value) || (sources || [])[0]; if (!src) return;
      const q = $('srcFind').value.trim().toLowerCase(), have = inIds();
      const shown = src.entries.filter(e => !q || e.en.toLowerCase().includes(q) || e.he.includes(q)).slice(0, 400);
      $('srcRows').innerHTML = shown.map(e => `<label class="srcrow${have.has(e.id) ? ' in' : ''}"><input type="checkbox" data-id="${esc(e.id)}"${have.has(e.id) ? ' disabled' : ''}${ticked.has(e.id) ? ' checked' : ''}><span class="he" dir="rtl" lang="he">${esc(e.he)}</span><span>${esc(e.en)}</span><span></span></label>`).join('') || '<p class="rule" style="padding:8px">No words.</p>';
    }
    function paintIn() {
      $('inCount').textContent = editing.entries.length;
      $('inRows').innerHTML = editing.entries.map((e, i) => `<div class="srcrow"><span>${i + 1}</span><span class="he" dir="rtl" lang="he">${esc(e.he)}</span><span>${esc(e.en)}</span><button type="button" data-rm="${esc(e.id)}" aria-label="Remove ${esc(e.en)}">✕</button></div>`).join('') || '<p class="rule" style="padding:8px">Nothing yet. Tick words on the left, or paste your own.</p>';
      const v = L.validate(editing.entries);
      $('editWarn').textContent = editing.entries.length && !v.ok ? v.problems[0] : '';
      $('editSave').disabled = !v.ok || !$('listTitle').value.trim();
    }
    async function openEdit(id) {
      editing = id ? { id, name: ctx.custom[id].name, entries: L.fromStored(ctx.custom[id]) } : { id: null, name: '', entries: [] };
      $('editTitle').textContent = id ? 'Edit my list' : 'Make my own list';
      $('listTitle').value = editing.name; $('pasteBox').value = ''; $('pasteNote').textContent = ''; $('srcFind').value = ''; ticked = new Set();
      await loadSources();
      $('srcSel').innerHTML = sources.map(s => `<option value="${esc(s.key)}">${esc(s.label)}</option>`).join('');
      paintSource(); paintIn(); show('pickModal', false); show('editModal', true);
    }
    /* a Hebrew word can be in the list only once (two tiles with the same Hebrew would make the games unfair); returns how many were added */
    const addEntries = list => {
      const have = inIds(), keys = new Set(editing.entries.map(e => L.hebKey(e.he))); let n = 0;
      list.forEach(e => { const k = L.hebKey(e.he); if (!have.has(e.id) && !keys.has(k) && editing.entries.length < L.MAX) { editing.entries.push({ id: e.id, he: e.he, en: e.en }); have.add(e.id); keys.add(k); n++; } });
      paintIn(); paintSource(); return n;
    };
    $('srcSel').onchange = () => { ticked = new Set(); paintSource(); };
    $('srcFind').oninput = paintSource;
    $('srcRows').onchange = ev => { const c = ev.target.closest('input[type=checkbox]'); if (c) { if (c.checked) ticked.add(c.dataset.id); else ticked.delete(c.dataset.id); } };
    $('tickAll').onclick = () => { $('srcRows').querySelectorAll('input[type=checkbox]:not(:disabled)').forEach(c => { c.checked = true; ticked.add(c.dataset.id); }); };
    $('addTicked').onclick = () => { const src = sources.find(s => s.key === $('srcSel').value); addEntries(src.entries.filter(e => ticked.has(e.id))); ticked = new Set(); paintSource(); };
    $('addPasted').onclick = () => {
      const r = L.parseLines($('pasteBox').value);
      const n = addEntries(r.entries), skipped = r.entries.length - n;
      $('pasteNote').textContent = n + ' added' + (skipped ? ' (' + skipped + ' already in the list)' : '') + (r.bad.length ? '. Could not read ' + r.bad.length + ' line' + (r.bad.length === 1 ? '' : 's') + ': ' + r.bad.slice(0, 2).join(' / ') : '');
      if (!r.bad.length) $('pasteBox').value = '';
    };
    $('inRows').onclick = ev => { const b = ev.target.closest('[data-rm]'); if (!b) return; editing.entries = editing.entries.filter(e => e.id !== b.dataset.rm); paintIn(); paintSource(); };
    $('listTitle').oninput = paintIn;
    $('editCancel').onclick = () => { show('editModal', false); openPick(); };
    $('editSave').onclick = async () => {
      const v = L.validate(editing.entries); if (!v.ok) return;
      const id = editing.id || L.newListId(), stored = L.toStored($('listTitle').value, editing.entries);
      $('editSave').disabled = true;
      try {
        await S.writeList(db, ws, classId, id, stored);
        ctx.custom[id] = stored; chosen = id;
        ctx.status('Saved'); show('editModal', false);
        // a list that is already the class's list: its new words reach the boys the next time they open the page
        if (id === current()) { await S.updateSettings(db, ws, classId, { listName: stored.name, updatedAt: Date.now() }).catch(() => null); ctx.reload(); return; }
        paintPick(); show('pickModal', true);
      } catch (e) { console.error(e); ctx.status('Could not save the list.', true); $('editSave').disabled = false; }
    };
    paintCard();
  }
  window.ShorashimTeacherLists = { init };
})();
