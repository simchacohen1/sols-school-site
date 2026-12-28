/* Shorashim revamp, teacher view: choosing the word list for a class, and making his own list.
   A class uses ONE list (settings.listKey): a built-in one, or one of the teacher's own (shorashimPath/<ws>/<class>/lists/<id>).
   Reuses what the old Shorashim tool has: the "Hebrew | English" paste format, and the teacher's earlier lists (shorashimLibraries/<uid>), read only. */
(function () {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const $ = id => document.getElementById(id);

  /* ctx: { db, ws, classId, uid, S, L, vocab, builtin, settings, custom (map id -> stored), members: [sid], status(text, err), reload() } */
  function init(ctx) {
    const { db, ws, classId, S, L } = ctx, Src = window.ShorashimSource;
    let weekRec = ctx.week || null;   // the saved week of the previous booklet (lists.js weekNow)
    let chosen = ctx.settings.listKey || 'vocab1';
    let editing = null;          // { id|null, name, entries: [] }
    let sources = null;          // [{ key, label, entries }]
    let ticked = new Set();
    const show = (id, on) => $(id).classList.toggle('hidden', !on);
    const current = () => ctx.settings.listKey || 'vocab1';

    const builtinMeta = () => [{ key: 'vocab1', name: 'Regular path', note: 'Vocab 1, then 2, then 3', count: ctx.vocab.entries.length }].concat(ctx.builtin.filter(l => l.key !== 'vocab1').map(l => ({ key: l.key, name: l.name, note: l.key === 'booklet' ? 'The 180 roots of the booklet. It goes by week: no word check and no levels' : l.note, count: l.count })));
    const perekCount = {}; Object.keys(ctx.perakim.perakim).forEach(n => { perekCount[n] = L.activeFor({ settings: { listKey: Src.perekKey(n) }, vocabBank: ctx.vocab, perakim: ctx.perakim }).count; });
    const nameOf = key => { if (Src.perekOf(key)) return 'Perek ' + Src.perekOf(key); const b = builtinMeta().find(x => x.key === key); if (b) return b.name; const c = ctx.custom[key]; return c ? c.name : 'My list'; };
    const countOf = key => { if (Src.perekOf(key)) return perekCount[Src.perekOf(key)]; const b = builtinMeta().find(x => x.key === key); if (b) return b.count; const c = ctx.custom[key]; return c ? Object.keys(c.words || {}).length : 0; };

    /* ----- the card on the page ----- */
    function paintCard() {
      const key = current();
      $('listName').textContent = nameOf(key) + ' (' + countOf(key) + ' words)';
      const log = Src.readLog(ctx.srcLog, ctx.settings), was = log.length ? log[log.length - 1].from : '', back = was && was !== key && was !== 'booklet' && (Src.perekOf(was) || builtinMeta().some(x => x.key === was) || ctx.custom[was]);
      show('switchBack', !!back); if (back) { $('switchBack').textContent = '↩ Back to ' + nameOf(was); $('switchBack').onclick = () => openPick(was); }
      $('listNote').textContent = Src.perekOf(key) ? 'The words of this perek of Bereishis.' : /^c-/.test(key) ? 'Your own list.' : ((builtinMeta().find(x => x.key === key) || {}).note || '');
    }


    /* ----- the previous booklet (owner 2026-12-27): the weekly booklet is in SOLS Shoroshim now. What the boys saved here stays, with the same week setting as before.
       Shown only to a class that has such records, a saved week, or is still on that list. ----- */
    const bookletWords = (ctx.builtin.find(l => l.key === 'booklet') || {}).entries || [], WEEKS = L.weekBank(bookletWords, 1).weeks, E = window.ShorashimEngine;
    const dayText = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
    const saved = (ctx.boys || []).filter(b => L.hasOldBooklet(b.words));
    function paintWeek() {
      const w = L.weekNow(weekRec, S.schoolDay(), WEEKS), own = current() === 'booklet';
      $('weekSel').innerHTML = (w.set ? '' : '<option value="">Not set</option>') + Array.from({ length: WEEKS }, (_, i) => '<option value="' + (i + 1) + '"' + (w.set && w.week === i + 1 ? ' selected' : '') + '>Week ' + (i + 1) + '</option>').join('');
      $('weekAuto').checked = w.auto; $('weekAuto').disabled = !w.set;
      $('weekNote').textContent = (!w.set ? 'No week is set, so only saved words of Week 1 can be practiced.' : w.next ? 'Week ' + (w.week + 1) + ' starts ' + dayText(w.next) + '.' : w.week >= WEEKS ? 'This is the last week.' : 'Stays on Week ' + w.week + ' until you change it.')
        + (own ? ' This class still uses the booklet as its word list, so the week also sets its new words.' : ' A boy only gets words he already saved, never new ones.');
      $('oldRows').innerHTML = saved.map(b => { const o = L.oldBooklet(bookletWords, b.words, w.week), all = o.weeks.reduce((t, x) => t.concat(x.words), []), m = all.filter(e => E.statusOf(b.words[e.id]) === 'mastered').length, ws = o.weeks.map(x => x.week);
        return '<tr data-sid="' + esc(b.sid) + '"><td>' + esc(b.name) + '</td><td>' + all.length + '</td><td>' + m + '</td><td>' + (ws.length === 1 ? ws[0] : ws[0] + ' to ' + ws[ws.length - 1]) + '</td><td>' + o.open.length + '</td></tr>'; }).join('') || '<tr><td colspan="5">No boy in this class has saved booklet words.</td></tr>';
    }
    async function saveWeek(week, auto) {
      const before = weekRec; weekRec = L.weekStored(week, auto, S.schoolDay()); paintWeek();
      try { await S.writeList(db, ws, classId, L.WEEK_ID, weekRec); ctx.status('Saved: Week ' + week); if (ctx.onWeek) ctx.onWeek(week); }
      catch (e) { console.error(e); weekRec = before; paintWeek(); ctx.status('Could not save the week.', true); }
    }
    $('weekSel').onchange = () => { const n = Number($('weekSel').value); if (n) saveWeek(n, $('weekAuto').checked); };
    $('weekAuto').onchange = () => { const w = L.weekNow(weekRec, S.schoolDay(), WEEKS); if (w.set) saveWeek(w.week, $('weekAuto').checked); };   // stays on the week it is now
    $('oldBookBtn').classList.toggle('hidden', !(saved.length || weekRec || current() === 'booklet'));
    $('oldBookBtn').onclick = () => { paintWeek(); show('oldModal', true); }; $('oldClose').onclick = () => show('oldModal', false);

    /* ----- choose a list ----- */
    function paintPick() {
      const row = (key, name, sub, own) => `<label class="rowitem${chosen === key ? ' on' : ''}" data-key="${esc(key)}"><input type="radio" name="listpick" value="${esc(key)}"${chosen === key ? ' checked' : ''}><span><b>${esc(name)}</b><small>${esc(sub)}</small></span>${own ? `<span class="row"><button type="button" class="btn ghost small ed" data-id="${esc(key)}">Edit</button><button type="button" class="btn ghost small del" data-id="${esc(key)}">Delete</button></span>` : '<span></span>'}</label>`;
      // the older built-in lists (Perek 18, Perek 19, the booklet) are offered only to a class that uses one or has used it: every perek is below now, and the booklet is in SOLS Shoroshim
      const used = new Set([current()]); Src.readLog(ctx.srcLog, ctx.settings).forEach(e => { used.add(e.from); used.add(e.to); });
      $('builtinRows').innerHTML = builtinMeta().filter(l => l.key === 'vocab1' || used.has(l.key)).map(l => row(l.key, l.key === 'vocab1' ? l.name : l.name + ' (older list)', l.count + ' words. ' + (l.key === 'vocab1' ? l.note : ''), false)).join('');
      $('perekGrid').innerHTML = Object.keys(perekCount).map(n => { const k = Src.perekKey(n); return `<label class="pk${chosen === k ? ' on' : ''}" data-key="${k}" title="${perekCount[n]} words"><input type="radio" name="listpick" value="${k}" aria-label="Perek ${n}, ${perekCount[n]} words"${chosen === k ? ' checked' : ''}><b>${n}</b></label>`; }).join('');
      const mine = Object.keys(ctx.custom).sort((a, b) => (ctx.custom[b].updatedAt || 0) - (ctx.custom[a].updatedAt || 0));
      $('mineRows').innerHTML = mine.map(id => row(id, ctx.custom[id].name, countOf(id) + ' words', true)).join('') || '<p class="rule">You have no lists of your own yet.</p>';
      $('pickNow').textContent = 'Now: ' + nameOf(current()) + (chosen === current() ? '' : '.  New: ' + nameOf(chosen) + ' (' + countOf(chosen) + ' words)');
      $('pickUse').disabled = chosen === current();
      $('pickWarn').textContent = chosen === current() ? '' : chosen === 'booklet' ? 'The boys keep everything they learned. The booklet goes by week. The weekly booklet of the school is in SOLS Shoroshim.' : 'The boys keep every word, level and point, and nobody takes a word check again. A boy who is playing now changes after his round.';
    }
    function openPick(key) { chosen = key || current(); paintPick(); show('pickModal', true); }
    $('changeList').onclick = () => openPick();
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
        // only the class's setting changes, together with its line in the log (source.js). No boy's record is written: no word check, no level, no point.
        const last = Src.readLog(ctx.srcLog, ctx.settings).pop(), now = Math.max(Date.now(), last ? last.at + 1 : 0), entry = Src.entry(current(), key, now, ctx.settings.updatedAt);
        await S.switchSource(db, ws, classId, { key, name: nameOf(key).slice(0, 60), at: now, logId: Src.LOG_ID, entry });
        ctx.srcLog = { words: Object.assign({}, (ctx.srcLog || {}).words, { [entry.id]: entry.word }) }; ctx.settings.updatedAt = now;
        ctx.settings.listKey = key; ctx.settings.listName = nameOf(key);
        ctx.status('Saved'); show('pickModal', false); paintCard(); ctx.reload();
      } catch (e) { console.error(e); ctx.status('Could not save. The class stays on ' + nameOf(current()) + '.', true); $('pickUse').disabled = false; }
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
