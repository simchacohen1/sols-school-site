/* Teacher page, Translations tab, "Smaller parts": where a posuk is cut into its smallest parts (posuk-smaller-parts.js).
   The teacher picks a posuk and taps between two words to add or remove a break. Save sends the breaks to the server
   (page.save); this file never writes to the database itself. `page` comes from teacher.html. */
(function (root) {
  'use strict';
  function create(page) {
    const core = root.B3SmallerParts, esc = page.esc;
    let box = null, list = null, edits = {}, texts = [], at = null, posuk = null, words = [], breaks = new Set(), saved = '', busy = false, token = 0;
    const el = id => box.querySelector('#' + id);
    const now = () => [...breaks].sort((a, b) => a - b);
    const dirty = () => posuk != null && now().join() !== saved;
    const hasParts = n => !!core.partsFor(texts[n - 1], core.pick(list, edits, at.sefer, at.perek, n));
    const leaveOk = () => !dirty() || root.confirm('You changed the breaks of this posuk and did not save. Leave without saving?');

    async function loadList() {
      if (list) return;
      const r = await fetch('smaller-parts-list.json?v=20261222-smaller');
      if (!r.ok) throw new Error('list ' + r.status);
      list = (await r.json()).lists || {};
    }
    function open(mount) {
      box = mount; at = null; posuk = null; breaks = new Set(); saved = '';
      box.innerHTML = '<div class="sp-pick"><select id="spPerek" class="tr-perek" aria-label="Perek"></select>' +
        '<span class="tr-note">Tap between two words to add or remove a break. Saved for every class.</span></div>' +
        '<div id="spChips" class="sp-chips" aria-label="Posuk"></div><div id="spWork"><div class="empty-msg">Choose a perek.</div></div>';
      const sel = el('spPerek');
      page.fillPerek(sel);
      let last = sel.value;
      sel.onchange = () => {
        if (!leaveOk()) { const p = page.parsePerek(last); if (p) page.setPerek(sel, p.sefer, p.perek); return; }
        last = sel.value; openPerek(page.parsePerek(sel.value));
      };
    }
    async function openPerek(pk) {
      const mine = ++token;
      at = pk; posuk = null; breaks = new Set(); saved = '';
      el('spChips').innerHTML = '';
      if (!pk) { el('spWork').innerHTML = '<div class="empty-msg">Choose a perek.</div>'; return; }
      el('spWork').innerHTML = '<div class="loading">Loading…</div>';
      try {
        const [, e, t] = await Promise.all([loadList(), page.loadEdits(pk.sefer, pk.perek), page.loadText(pk.sefer, pk.perek)]);
        if (mine !== token || !box.isConnected) return;
        if (!t.length) throw new Error('no text');
        edits = e; texts = t;
      } catch (err) {
        console.error(err);
        if (mine === token && box.isConnected) el('spWork').innerHTML = '<div class="empty-msg">Could not load this perek. Please try again.</div>';
        return;
      }
      drawChips();
      el('spWork').innerHTML = '<div class="empty-msg">Choose a posuk. A green one already has smaller parts.</div>';
    }
    function drawChips() {
      el('spChips').innerHTML = texts.map((_t, i) => {
        const n = i + 1, has = hasParts(n);
        return '<button type="button" class="sp-chip' + (has ? ' has' : '') + (n === posuk ? ' on' : '') + '" data-n="' + n + '" aria-pressed="' + (n === posuk) + '"' +
          (has ? ' title="Has smaller parts"' : '') + '>' + n + '</button>';
      }).join('');
      box.querySelectorAll('.sp-chip').forEach(b => { b.onclick = () => { if (!busy && leaveOk()) openPosuk(Number(b.dataset.n)); }; });
    }
    function openPosuk(n) {
      posuk = n; words = core.wordsOf(texts[n - 1]);
      const entry = core.pick(list, edits, at.sefer, at.perek, n);
      const ok = core.partsFor(texts[n - 1], entry);
      breaks = new Set(ok ? Object.values(entry.breaks) : []); saved = now().join();
      drawChips();
      el('spWork').innerHTML = '<div class="sp-words" id="spWords" dir="rtl" lang="he">' + words.map((w, i) => '<span class="sp-word">' + esc(w) + '</span>' +
          (i < words.length - 1 ? '<button type="button" class="sp-gap" data-g="' + (i + 1) + '"></button>' : '')).join('') + '</div>' +
        '<div class="sp-bar"><button type="button" class="btn small gold" id="spSave">💾 Save</button><button type="button" class="btn small sp-plain" id="spUndo">↩ Undo changes</button>' +
        '<button type="button" class="btn small sp-plain" id="spClear">Remove all breaks</button><span class="tr-msg" id="spMsg" role="status"></span></div>' +
        '<div class="sp-see" id="spSee"></div>';
      box.querySelectorAll('.sp-gap').forEach(b => { b.onclick = () => {
        if (busy) return;
        const g = Number(b.dataset.g);
        if (breaks.has(g)) breaks.delete(g); else breaks.add(g);
        el('spMsg').textContent = ''; paint();
      }; });
      el('spUndo').onclick = () => { breaks = new Set(saved ? saved.split(',').map(Number) : []); el('spMsg').textContent = ''; paint(); };
      el('spClear').onclick = () => { breaks = new Set(); el('spMsg').textContent = ''; paint(); };
      el('spSave').onclick = save;
      paint();
    }
    function paint() {
      box.querySelectorAll('.sp-gap').forEach(b => {
        const on = breaks.has(Number(b.dataset.g));
        b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
        b.title = on ? 'Tap to remove this break' : 'Tap to add a break here';
        b.setAttribute('aria-label', (on ? 'Remove the break after word ' : 'Add a break after word ') + b.dataset.g);
      });
      const changed = dirty();
      el('spSave').disabled = busy || !changed; el('spUndo').disabled = busy || !changed; el('spClear').disabled = busy || !breaks.size;
      el('spSee').innerHTML = breaks.size
        ? '<b>The boys get ' + (breaks.size + 1) + ' parts:</b><div class="sp-parts" dir="rtl" lang="he">' + core.cut(words, now()).map((t, i) => '<span class="sp-part"><i>' + (i + 1) + '</i>' + esc(t) + '</span>').join('') + '</div>'
        : '<b>No breaks: the boys do not see “Smaller parts” on this posuk.</b>';
    }
    async function save() {
      if (busy || !dirty()) return;
      const where = at, n = posuk, list2 = now();
      busy = true; paint(); el('spMsg').textContent = 'Saving…';
      let msg;
      try {
        const r = await page.save({ sefer: where.sefer, perek: where.perek, posuk: n, words: words.length, breaks: list2 });
        edits[n] = r.entry; saved = list2.join();
        msg = '✓ Saved for every class.';
      } catch (err) { console.error(err); msg = '⚠️ ' + (err.message || 'Could not save. Please try again.'); }
      busy = false;
      if (!box.isConnected || at !== where || !el('spMsg')) return;
      drawChips(); paint(); el('spMsg').textContent = msg;
    }
    return { open, leaveOk: () => !box || !box.isConnected || leaveOk() };
  }
  root.B3SmallerPartsEditor = { create };
})(window);
