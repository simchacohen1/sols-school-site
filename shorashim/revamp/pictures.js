/* Shorashim revamp, owner-only picture approval.
   A picture is only ever shown to a boy after the owner approves it here: shorashimPictures/approved/<wordId> = { url, at }.
   Proposed pictures live in shorashimPictures/proposed/<wordId> and can be read only by the owner (database rules, PR #1227).
   No picture is generated or shipped by this page: the owner pastes an https address, looks at it, and approves or rejects it. */
(function () {
  'use strict';
  const S = window.ShorashimStore;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const msg = t => { $('pmsg').textContent = t; $('p-msg').classList.remove('hidden'); $('p-body').classList.add('hidden'); };
  const status = (t, err) => { const s = $('status'); s.textContent = t || ''; s.classList.toggle('err', !!err); if (t && !err) setTimeout(() => { if (s.textContent === t) s.textContent = ''; }, 2500); };
  const HTTPS = /^https:\/\/[^\s"'<>]{4,290}$/;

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
    const vocab = await (await fetch('bank.json?v=20261206-2')).json();
    if (!firebase.apps.length) firebase.initializeApp(window.B3_FIREBASE_CONFIG);
    await owner();
    const db = firebase.database();
    let approved = {}, proposed = {}, picked = null;
    const entry = id => vocab.entries.find(e => e.id === id);
    const label = e => e ? '<span class="he" dir="rtl" lang="he">' + esc(e.he) + '</span> ' + esc(e.en) : '';
    const thumb = (url, id) => '<img class="pthumb" alt="Picture for ' + esc((entry(id) || {}).en || id) + '" src="' + esc(url) + '" referrerpolicy="no-referrer" loading="lazy">';

    async function load() {
      try { [approved, proposed] = await Promise.all([S.readPictures(db), S.readProposed(db)]); }
      catch (e) { msg('Owner only: the database did not let this account read pictures. (' + (e && e.code || 'denied') + ')'); throw e; }
      draw();
    }
    function drawWords() {
      const q = $('pSearch').value.trim().toLowerCase();
      const list = vocab.entries.filter(e => !q || e.en.toLowerCase().includes(q) || e.he.includes(q)).slice(0, 60);
      $('pWords').innerHTML = list.map(e => '<button type="button" class="btn ghost prow' + (picked === e.id ? ' on' : '') + '" data-id="' + esc(e.id) + '">' + label(e)
        + (approved[e.id] ? ' <span class="chip pts">approved</span>' : (proposed[e.id] ? ' <span class="chip">waiting</span>' : '')) + '</button>').join('') || '<p class="rule">No word matches.</p>';
    }
    function drawLists() {
      const row = (id, rec, btns) => '<div class="prow2" data-id="' + esc(id) + '">' + thumb(rec.url, id) + '<div class="pinfo"><div>' + label(entry(id)) + '</div><div class="rule">' + esc(new Date(rec.at || 0).toLocaleDateString()) + '</div></div><div class="pbtns">' + btns + '</div></div>';
      const pk = Object.keys(proposed).filter(id => proposed[id] && HTTPS.test(proposed[id].url || ''));
      const ak = Object.keys(approved).filter(id => approved[id] && HTTPS.test(approved[id].url || ''));
      $('pProposed').innerHTML = pk.map(id => row(id, proposed[id], '<button type="button" class="btn primary" data-act="approve">Approve</button><button type="button" class="btn ghost" data-act="reject">Reject</button>')).join('') || '<p class="rule">Nothing is waiting.</p>';
      $('pApproved').innerHTML = ak.map(id => row(id, approved[id], '<button type="button" class="btn ghost" data-act="remove">Remove</button>')).join('') || '<p class="rule">No picture is approved yet, so boys see an empty picture spot.</p>';
    }
    function draw() { $('p-msg').classList.add('hidden'); $('p-body').classList.remove('hidden'); drawWords(); drawLists(); }

    $('pSearch').addEventListener('input', drawWords);
    $('pWords').addEventListener('click', ev => {
      const b = ev.target.closest('[data-id]'); if (!b) return;
      picked = b.dataset.id; const e = entry(picked);
      $('pWord').innerHTML = label(e); $('pUrl').disabled = false; $('pPropose').disabled = false; $('pUrl').value = ''; $('pUrl').focus(); drawWords();
    });
    $('pPropose').addEventListener('click', async () => {
      const url = $('pUrl').value.trim();
      if (!picked) return;
      if (!HTTPS.test(url)) { status('The address must start with https://', true); return; }
      try { await S.proposePicture(db, picked, url); proposed[picked] = { url, at: Date.now() }; $('pUrl').value = ''; status('Saved. Look at it below, then approve it.'); draw(); }
      catch (e) { status('Could not save: ' + (e && e.code || 'error'), true); }
    });
    document.addEventListener('click', async ev => {
      const b = ev.target.closest('[data-act]'); if (!b) return;
      const id = b.closest('[data-id]').dataset.id;
      try {
        if (b.dataset.act === 'approve') { await S.approvePicture(db, id); approved[id] = { url: proposed[id].url, at: Date.now() }; delete proposed[id]; status('Approved. Boys will now see it on this word.'); }
        else if (b.dataset.act === 'reject') { await S.rejectPicture(db, id); delete proposed[id]; status('Rejected.'); }
        else if (b.dataset.act === 'remove') { await S.removeApproved(db, id); delete approved[id]; status('Removed. Boys no longer see it.'); }
        draw();
      } catch (e) { status('Could not do that: ' + (e && e.code || 'error'), true); }
    });
    await load();
  }
  main().catch(e => msg(e && e.message ? e.message : 'Could not open this page.'));
})();
