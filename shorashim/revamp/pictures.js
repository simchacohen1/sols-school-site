/* Shorashim revamp, owner-only picture approval (owner 2026-12-15): every word with its picture, Approve or Replace.
   - A word's picture here is: the one the owner picked with Replace (shorashimPictures/proposed/<wordId>, owner-only), else the first
     suggestion in picture-suggestions.json (emoji, made for this page; boys never load that file).
   - Approve writes shorashimPictures/approved/<wordId> = { url, at }. Only an approved picture is ever shown to a boy; until then a word has none.
   - Replace: another suggestion, any emoji he types, a picture link, an uploaded picture, or "no picture". It still waits for Approve.
   - Upload picture: the same owner-only uploader as the Shorashim teacher page (../teacher-screenshot.js). The file is stored only when he presses Use.
   Words: the main path (Vocab 1 to 3), the 3rd grade booklet, Perek 18 and Perek 19, by level, 12 to a page (no long list). */
(function () {
  'use strict';
  const S = window.ShorashimStore, P = window.ShorashimPics, L = window.ShorashimLists, U = window.ShorashimPictureUpload;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const msg = t => { $('pmsg').textContent = t; $('p-msg').classList.remove('hidden'); $('p-body').classList.add('hidden'); };
  const status = (t, err) => { const s = $('status'); s.textContent = t || ''; s.classList.toggle('err', !!err); if (t && !err) setTimeout(() => { if (s.textContent === t) s.textContent = ''; }, 3000); };
  const PAGE = 12;

  function owner() {
    const api = window.B3SiteSettings;
    if (!api || typeof api.onAuthStateChanged !== 'function') return Promise.reject(new Error('Sign-in is unavailable. Open this page from Teacher Home.'));
    return new Promise((resolve, reject) => {
      let done = false;
      api.onAuthStateChanged((user, authorized, access) => {
        if (done) return; done = true;
        if (!user || !authorized || !access || !access.authorized || access.role !== 'admin') reject(new Error('Owner only. Sign in with the owner account in Teacher Center.'));
        else resolve({ user, access });
      });
    });
  }

  async function main() {
    const get = async u => (await fetch(u)).json();
    const [vocab, lj, sug] = await Promise.all([get('bank.json?v=20261215-vocab3'), get('lists.json?v=20261215-vocab3'), get('picture-suggestions.json?v=20261215-vocab3')]);
    const lists = [{ key: 'vocab1', name: 'Main path (Vocab 1-3)', bank: L.halves(vocab) }].concat((lj.lists || []).filter(l => l.entries).map(l => ({ key: l.key, name: l.name, bank: L.toBank(l.entries, { key: l.key, name: l.name }) })));
    if (!firebase.apps.length) firebase.initializeApp(window.B3_FIREBASE_CONFIG);
    await owner();
    const db = firebase.database();
    let approved = {}, proposed = {};
    try { [approved, proposed] = await Promise.all([S.readPictures(db), S.readProposed(db)]); }
    catch (e) { msg('Owner only: the database did not let this account read pictures. (' + (e && e.code || 'denied') + ')'); return; }

    const ui = { list: 'vocab1', level: 0, show: 'wait', q: '', page: 0, dlg: null };
    const listOf = () => lists.find(l => l.key === ui.list) || lists[0];
    const suggestions = id => ((sug.words || {})[id] || {}).p || [];
    /* the picture this word would get if approved now: what he picked with Replace, else the first suggestion ('' = no picture) */
    const current = id => {
      if (proposed[id]) return proposed[id].url === P.NONE ? '' : String(proposed[id].url || '');
      const s = suggestions(id)[0]; return s ? P.emojiUrl(s) : '';
    };
    const isApproved = id => !!P.approvedOf(approved, id);
    const isWaiting = id => (!isApproved(id) && !(proposed[id] && proposed[id].url === P.NONE)) || (isApproved(id) && !!proposed[id] && proposed[id].url !== P.NONE && proposed[id].url !== approved[id].url);

    function words() {
      const bank = listOf().bank, q = ui.q.trim().toLowerCase();
      return bank.entries.filter(e => (!ui.level || e.level === ui.level) && (!q || e.en.toLowerCase().includes(q) || e.he.includes(ui.q.trim()))
        && (ui.show === 'all' || (ui.show === 'ok' ? isApproved(e.id) : isWaiting(e.id))));
    }
    function counts() {
      const all = lists.reduce((n, l) => n + l.bank.entries.length, 0), ok = lists.reduce((n, l) => n + l.bank.entries.filter(e => isApproved(e.id)).length, 0);
      $('pCount').textContent = ok + ' of ' + all + ' words have an approved picture';
    }
    function fillLevels() {
      const n = listOf().bank.levels.length;
      $('pLevel').innerHTML = '<option value="0">All levels</option>' + Array.from({ length: n }, (_, i) => '<option value="' + (i + 1) + '">Level ' + (i + 1) + '</option>').join('');
      $('pLevel').value = String(ui.level);
    }
    function card(e) {
      const ok = isApproved(e.id), url = current(e.id), shown = ok && !isWaiting(e.id) ? approved[e.id].url : url, none = !!proposed[e.id] && proposed[e.id].url === P.NONE;
      const pic = P.html(shown, e.en) || '<span class="p2none">No picture</span>';
      const weak = !ok && !proposed[e.id] && (sug.words[e.id] || {}).w;
      const state = none ? '<span class="chip">No picture (your choice)</span>' : ok && !isWaiting(e.id) ? '<span class="chip pts">✓ Approved</span>' : (ok ? '<span class="chip">New picture waiting</span>' : (weak ? '<span class="chip n" title="No emoji really shows this word: a drawing may be better">Hard to picture</span>' : ''));
      const canApprove = !!url && (!ok || isWaiting(e.id));
      return '<div class="p2card' + (ok && !isWaiting(e.id) ? ' ok' : '') + '" data-id="' + esc(e.id) + '">'
        + '<div class="p2pic">' + pic + '</div>'
        + '<div class="p2he" dir="rtl" lang="he">' + esc(e.he) + '</div><div class="p2en">' + esc(e.en) + '</div>'
        + '<div class="p2state">' + state + '</div>'
        + '<div class="p2btns">' + (canApprove ? '<button type="button" class="btn primary small" data-act="approve">Approve</button>' : '') + '<button type="button" class="btn ghost small" data-act="replace">Replace</button>'
        + (ok && !isWaiting(e.id) ? '<button type="button" class="btn ghost small" data-act="remove" title="Boys stop seeing this picture">Take off</button>' : '') + '</div></div>';
    }
    function draw() {
      $('p-msg').classList.add('hidden'); $('p-body').classList.remove('hidden');
      document.querySelectorAll('[data-show]').forEach(b => b.classList.toggle('on', b.dataset.show === ui.show));
      const ws = words(), pages = Math.max(1, Math.ceil(ws.length / PAGE));
      ui.page = Math.min(ui.page, pages - 1);
      const shown = ws.slice(ui.page * PAGE, ui.page * PAGE + PAGE);
      $('pGrid').innerHTML = shown.map(card).join('') || '<p class="big-note">' + (ui.show === 'wait' ? 'Nothing is waiting here. 🎉' : 'No words here.') + '</p>';
      $('pPage').textContent = ws.length ? 'Page ' + (ui.page + 1) + ' of ' + pages + ' · ' + ws.length + ' words' : '';
      $('pPrev').disabled = ui.page === 0; $('pNext').disabled = ui.page >= pages - 1;
      $('pAll').disabled = !shown.some(e => current(e.id) && (!isApproved(e.id) || isWaiting(e.id)));
      counts();
    }

    async function approve(id) {
      const url = current(id); if (!url) return;
      await S.approveUrl(db, id, url);
      approved[id] = { url, at: Date.now() }; delete proposed[id];
    }
    function openDlg(id) {
      const e = listOf().bank.entries.find(x => x.id === id); ui.dlg = { id, pick: current(id) };
      $('pDlgWord').innerHTML = '<span class="he" dir="rtl" lang="he">' + esc(e.he) + '</span> ' + esc(e.en);
      const alts = suggestions(id).map(s => P.emojiUrl(s)).filter(Boolean);
      if (approved[id] && !alts.includes(approved[id].url)) alts.push(approved[id].url);
      $('pAlts').innerHTML = alts.map(u => '<button type="button" class="p2alt' + (u === ui.dlg.pick ? ' on' : '') + '" data-url="' + esc(u) + '">' + P.html(u, 'choice') + '</button>').join('') || '<p class="rule">No other suggestions.</p>';
      $('pEmoji').value = ''; $('pUrl').value = '';
      clearUpload(); $('pUpRow').classList.toggle('hidden', !(U && U.ownerSignedIn()));
      $('pDlg').classList.remove('hidden'); (($('pAlts').querySelector('.p2alt')) || $('pEmoji')).focus();
    }
    const closeDlg = () => { clearUpload(); $('pDlg').classList.add('hidden'); ui.dlg = null; };
    /* ---- Upload picture: choose or paste a file, see it, then Use stores it and proposes it (never approves it) */
    const upMsg = (t, err) => { $('pUpMsg').textContent = t || ''; $('pUpMsg').classList.toggle('err', !!err); };
    const clearUpload = () => {
      const img = $('pUpImg'); if (img.src) URL.revokeObjectURL(img.src);
      img.removeAttribute('src'); img.classList.add('hidden'); $('pUse').disabled = false; upMsg('');
      if (ui.dlg) ui.dlg.blob = null;
    };
    async function chooseFile(file) {
      const dlg = ui.dlg; if (!dlg || !file || !U || !U.ownerSignedIn()) return;
      clearUpload(); upMsg('Getting the picture ready…');
      try {
        const blob = await U.prepare(file); if (ui.dlg !== dlg) return;
        dlg.blob = blob; $('pUpImg').src = URL.createObjectURL(blob); $('pUpImg').classList.remove('hidden');
        $('pEmoji').value = ''; $('pUrl').value = ''; $('pAlts').querySelectorAll('.p2alt').forEach(x => x.classList.remove('on'));
        upMsg('Press “Use this picture” to upload it.');
      } catch (e) { if (ui.dlg === dlg) upMsg(e && e.message || 'Could not read that picture.', true); }
    }
    async function useUpload() {
      const dlg = ui.dlg; $('pUse').disabled = true; upMsg('Uploading…');
      try {
        const url = await U.store(dlg.blob); if (ui.dlg !== dlg) return;   // cancelled meanwhile: nothing is proposed
        await useDlg(url);
        if (ui.dlg === dlg) upMsg('Uploaded, but the choice was not saved. Press Use this picture to try again.', true);
      } catch (e) {
        if (ui.dlg === dlg) upMsg(/unauthorized|denied/i.test(String(e && e.code)) ? 'This account may not upload pictures.' : 'Could not upload: ' + (e && e.message || 'error'), true);
      } finally { if (ui.dlg === dlg) $('pUse').disabled = false; }
    }
    async function useDlg(url, none) {
      const id = ui.dlg.id;
      try {
        if (none) { await S.proposePicture(db, id, P.NONE); proposed[id] = { url: P.NONE, at: Date.now() }; if (approved[id]) { await S.removeApproved(db, id); delete approved[id]; } status('This word will have no picture.'); }
        else { await S.proposePicture(db, id, url); proposed[id] = { url, at: Date.now() }; status('Picked. Press Approve when it looks right.'); }
        closeDlg(); draw();
      } catch (e) { status('Could not save: ' + (e && e.code || 'error'), true); }
    }

    $('pList').innerHTML = lists.map(l => '<option value="' + l.key + '">' + esc(l.name) + ' (' + l.bank.entries.length + ')</option>').join('');
    $('pList').onchange = () => { ui.list = $('pList').value; ui.level = 0; ui.page = 0; fillLevels(); draw(); };
    $('pLevel').onchange = () => { ui.level = Number($('pLevel').value) || 0; ui.page = 0; draw(); };
    document.querySelectorAll('[data-show]').forEach(b => { b.onclick = () => { ui.show = b.dataset.show; ui.page = 0; draw(); }; });
    $('pSearch').oninput = () => { ui.q = $('pSearch').value; ui.page = 0; draw(); };
    $('pPrev').onclick = () => { ui.page--; draw(); };
    $('pNext').onclick = () => { ui.page++; draw(); };
    $('pAll').onclick = async () => {
      const ws = words().slice(ui.page * PAGE, ui.page * PAGE + PAGE).filter(e => current(e.id) && (!isApproved(e.id) || isWaiting(e.id)));
      if (!ws.length || !confirm('Approve the ' + ws.length + ' pictures shown on this page? Boys will see them.')) return;
      try { for (const e of ws) await approve(e.id); status(ws.length + ' pictures approved.'); } catch (e) { status('Could not approve: ' + (e && e.code || 'error'), true); }
      draw();
    };
    $('pGrid').onclick = async ev => {
      const b = ev.target.closest('[data-act]'); if (!b) return;
      const id = b.closest('[data-id]').dataset.id;
      try {
        if (b.dataset.act === 'approve') { await approve(id); status('Approved. Boys now see it on this word.'); }
        else if (b.dataset.act === 'remove') { await S.removeApproved(db, id); delete approved[id]; status('Taken off. Boys no longer see it.'); }
        else return openDlg(id);
        draw();
      } catch (e) { status('Could not do that: ' + (e && e.code || 'error'), true); }
    };
    $('pAlts').onclick = ev => { const b = ev.target.closest('[data-url]'); if (!b) return; clearUpload(); ui.dlg.pick = b.dataset.url; $('pAlts').querySelectorAll('.p2alt').forEach(x => x.classList.toggle('on', x === b)); };
    if (U) $('pUpFile').accept = U.INPUT_TYPES.join(',');
    $('pUpBtn').onclick = () => $('pUpFile').click();
    $('pUpFile').onchange = () => { const f = $('pUpFile').files[0]; $('pUpFile').value = ''; chooseFile(f); };
    document.addEventListener('paste', ev => {   // on the page: with no text box focused, the browser does not send the paste to the window
      if (!ui.dlg) return;
      const it = Array.from(ev.clipboardData && ev.clipboardData.items || []).find(x => x.kind === 'file' && x.type.startsWith('image/'));
      if (it) { ev.preventDefault(); chooseFile(it.getAsFile()); }
    });
    $('pEmoji').oninput = $('pUrl').oninput = () => { if (ui.dlg && ui.dlg.blob) clearUpload(); };
    $('pUse').onclick = () => {
      if (ui.dlg.blob) return useUpload();
      const em = $('pEmoji').value.trim(), link = $('pUrl').value.trim();
      if (em) { const u = P.emojiUrl(em); if (!u) return status('Only emoji there please (up to 3).', true); return useDlg(u); }
      if (link) { if (!P.HTTPS.test(link)) return status('The link must start with https://', true); return useDlg(link); }
      if (!ui.dlg.pick) return status('Pick a picture first.', true);
      useDlg(ui.dlg.pick);
    };
    $('pNone').onclick = () => useDlg('', true);
    $('pCancel').onclick = closeDlg;
    $('pDlg').onkeydown = ev => { if (ev.key === 'Escape') closeDlg(); };
    fillLevels(); draw();
  }
  main().catch(e => msg(e && e.message ? e.message : 'Could not open this page.'));
})();
