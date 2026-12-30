/* Nigri IDs self-setup: "Read my classes from Nigri" (builds on the existing Nigri sign-in; there is no second one).
 *
 * Needs (load first): nigri-auth.js (window.NigriAuth), nigri-name-match.js, nigri-ids-core.js, nigri-connect.js (window.NigriConnect).
 * Put <div data-nigri-ids hidden></div> where the box should appear. It shows only to a signed-in teacher whose school has
 * "Syncs to Nigri" on (the same rule as the Connect box); the service checks it again on every call.
 *
 * What happens: the first time a teacher connects his Nigri login, nigri-connect.js hands his username and password to
 * NigriIdsSetup.startRead() for ONE read of his own classes (POST /nigri-directory on the sync service, read only). The service
 * answers with Class_Name, Class_Grade and coursID, nothing else (it does not read students: their ids come from the owner's
 * import in admin). We match the classes to ours and show "Found X classes, Y courses". He then presses Save.
 *
 * The password: used for that one request, never stored (not in this page's state, localStorage, the database or any log) and
 * never shown in an error. The fields are emptied the moment the request is sent.
 */
(function () {
  'use strict';
  if (window.NigriIdsSetup) return;
  const Core = window.NigriIdsCore;
  const state = { phase: 'idle', result: null, message: '', saved: null, ready: false };   // phase: idle | form | reading | found | saving | saved | error
  let formOpen = false;

  function base() {
    const custom = String(window.NIGRI_LOGIN_SERVER || '').replace(/\/+$/, '');
    if (/^https:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(custom) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(custom)) return custom;
    return (window.NigriAuth && window.NigriAuth.BASE) || 'https://nigrisync.onrender.com';
  }
  function describe(status, body) {
    if (status === 401) return 'Please sign in with your teacher Google account first.';
    if (status === 403 && body && typeof body.error === 'string') return body.error;
    if (status === 404) return 'Reading your Nigri classes is not turned on yet. Ask the owner.';
    if (status === 429) return 'Too many tries. Wait a few minutes.';
    if (body && typeof body.error === 'string' && status < 600) return body.error;
    return 'Could not do that right now. Try again in a minute.';
  }
  // One JSON call to the sync service. `payload` may hold the password: it is only put in the request body here.
  async function call(method, path, payload) {
    if (window.NigriAuth && window.NigriAuth.wake) { try { await window.NigriAuth.wake(); } catch (e) { /* the call below says what happened */ } }
    const token = window.NigriAuth && await window.NigriAuth.getToken();
    if (!token) return { ok: false, message: describe(401) };
    let res;
    try {
      res = await fetch(base() + path, {
        method, cache: 'no-store', credentials: 'omit',
        headers: Object.assign({ Authorization: 'Bearer ' + token }, payload ? { 'Content-Type': 'application/json' } : {}),
        body: payload ? JSON.stringify(payload) : undefined
      });
    } catch (e) { return { ok: false, message: 'Could not reach the Nigri sync service.' }; }
    let body = null;
    try { body = await res.json(); } catch (e) { body = null; }
    if (!res.ok) return { ok: false, status: res.status, message: describe(res.status, body) };
    return { ok: true, body };
  }

  // ---------- our own classes (what the Nigri ones are matched to) ----------
  async function loadSiteClasses() {
    return typeof window.NigriIdsSetup.siteClasses === 'function' ? await window.NigriIdsSetup.siteClasses() : await readSiteClasses();
  }
  async function readSiteClasses() {
    const db = window.firebase.database(), user = window.firebase.auth().currentUser;
    const ws = (window.B3SiteSettings && window.B3SiteSettings.workspaceId) || 'b3-2026';
    const row = (await db.ref('b3Games/workspaces/' + ws + '/teachers/' + user.uid + '/classIds').once('value')).val() || {};
    const ids = Object.keys(row).filter(id => row[id] === true && /^[A-Za-z0-9_-]{1,100}$/.test(id));
    const out = [];
    for (const id of ids) {
      const c = (await db.ref('b3Games/workspaces/' + ws + '/classes/' + id).once('value')).val();
      if (!c || c.active === false) continue;
      out.push({ id, name: String(c.name || id) });
    }
    return out;
  }

  function set(next) {
    Object.assign(state, next);
    render();
  }

  // ---------- reading ----------
  // Starts ONE read of his own classes with the login he just typed. Returns a promise that settles when the screen is up to date.
  // The password is copied into the request body before this function returns; nothing keeps it afterwards.
  function startRead(username, password) {
    const u = String(username || '').trim();
    let body = { username: u, password: String(password || '') };
    if (!u || !body.password) { body = null; set({ phase: 'error', message: 'Enter your Nigri username and password.' }); return Promise.resolve(false); }
    set({ phase: 'reading', message: '' });
    const request = call('POST', '/nigri-directory', body);   // body is serialised inside call() before its first await finishes
    body = null;
    return request.then(async r => {
      if (!r.ok) { set({ phase: 'error', message: r.message }); return false; }
      try {
        const site = await loadSiteClasses();
        set({ phase: 'found', result: Core.matchDirectory(r.body, site), message: '' });
        return true;
      } catch (e) { set({ phase: 'error', message: 'Found your Nigri classes but could not read our own classes to match them.' }); return false; }
    });
  }

  async function save() {
    if (!state.result) return;
    set({ phase: 'saving' });
    const r = await call('PUT', '/nigri-ids', Core.savePayload(state.result));
    if (!r.ok) { set({ phase: 'found', message: r.message }); return; }
    set({ phase: 'saved', saved: r.body, message: '' });
  }
  async function loadStatus() {
    const r = await call('GET', '/nigri-ids');
    set({ saved: r.ok && r.body && r.body.saved ? r.body : null, ready: true });
  }

  // ---------- the box ----------
  const CSS = '.ftt-ni{background:#fff;border:2px solid #bdd5e8;border-radius:14px;padding:14px 18px;margin:14px 0;color:#18324a;font-family:inherit}' +
    '.ftt-ni h3{margin:0 0 4px;font-size:18px}.ftt-ni p{margin:4px 0 10px;color:#4a6274;font-size:14px;line-height:1.4}' +
    '.ftt-ni .row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:6px 0}.ftt-ni input{flex:1 1 180px;padding:10px;border:1px solid #bdd5e8;border-radius:9px;font:inherit}' +
    '.ftt-ni button{padding:10px 16px;border-radius:9px;border:0;background:#2d6ea3;color:#fff;font:inherit;font-weight:700;cursor:pointer}.ftt-ni button.plain{background:#fff;color:#2d6ea3;border:1px solid #bdd5e8}' +
    '.ftt-ni button:disabled{opacity:.5;cursor:default}.ftt-ni .ok{color:#1e7a46;font-weight:800}.ftt-ni .err{color:#b91c1c;font-weight:700}' +
    '.ftt-ni table{border-collapse:collapse;width:100%;margin:8px 0}.ftt-ni th,.ftt-ni td{border:1px solid #d5e0e9;padding:6px 8px;text-align:left;font-size:14px}.ftt-ni select{padding:6px;border-radius:8px;border:1px solid #bdd5e8;font:inherit;max-width:100%}' +
    '.ftt-ni .warn{background:#fff4cf;border:1px solid #d9b94a;border-radius:8px;padding:8px 10px;margin:8px 0;font-size:14px}';
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
  const btn = (text, onclick, cls) => { const b = el('button', text, cls || ''); b.type = 'button'; b.onclick = onclick; return b; };

  function foundView(box) {
    const r = state.result;
    box.append(el('div', Core.summaryText(r), 'ok'));
    box.append(el('p', Core.detailText(r)));
    const list = el('ul'); list.style.cssText = 'margin:6px 0;padding-left:20px;font-size:14px';
    r.classes.forEach(c => list.append(el('li', c.classGrade + ' (course ids ' + c.courses.map(x => x.coursID).join(', ') + ')' + (c.siteClassId ? ' → our class "' + c.siteClassName + '"' : ' → no class of ours matches this one yet'))));
    box.append(list);
    const row = el('div', null, 'row');
    row.append(btn('Save these classes', save), btn('Cancel', () => set({ phase: 'idle', result: null, message: '' }), 'plain'));
    box.append(row);
  }

  function render() {
    const hosts = Array.from(document.querySelectorAll('[data-nigri-ids]'));
    if (!hosts.length) return;
    const role = window.NigriConnect && window.NigriConnect.state.role;
    hosts.forEach(host => {
      if (role !== 'teacher' || !(window.NigriConnect.state.saved || state.phase !== 'idle')) { host.hidden = true; host.textContent = ''; return; }
      host.hidden = false;
      if (!document.getElementById('fttNiCss')) { const s = document.createElement('style'); s.id = 'fttNiCss'; s.textContent = CSS; document.head.appendChild(s); }
      const box = el('section', null, 'ftt-ni'); box.setAttribute('role', 'region'); box.setAttribute('aria-label', 'Your Nigri classes');
      box.append(el('h3', 'Your Nigri classes'));
      const msg = el('div', state.message, state.phase === 'error' ? 'err' : ''); msg.setAttribute('role', 'status');
      if (state.phase === 'reading') { box.append(el('p', 'Reading your classes from Nigri… this can take a minute. Nothing is changed on Nigri.')); }
      else if (state.phase === 'saving') { box.append(el('p', 'Saving…')); }
      else if (state.phase === 'found') { foundView(box); box.append(msg); }
      else if (state.phase === 'saved') {
        const s = state.saved || {};
        box.append(el('div', 'Saved ✓ ' + (s.classCount || 0) + ' classes, ' + (s.courseCount || 0) + ' courses (' + (s.matchedClassCount || 0) + ' matched to our classes).', 'ok'));
        box.append(btn('Read again', () => { formOpen = true; set({ phase: 'form' }); }, 'plain'));
      } else if (state.phase === 'form' || formOpen && state.phase === 'error') {
        box.append(el('p', 'Type your own Nigri login. It is used only for this one read of your classes. It is not stored, logged or shown anywhere. Only your class names and class ids are kept; nothing else is read.'));
        const row = el('div', null, 'row');
        const user = document.createElement('input'); user.placeholder = 'Nigri username'; user.autocomplete = 'off'; user.maxLength = 200; user.setAttribute('aria-label', 'Nigri username');
        const pass = document.createElement('input'); pass.type = 'password'; pass.placeholder = 'Nigri password'; pass.autocomplete = 'off'; pass.maxLength = 200; pass.setAttribute('aria-label', 'Nigri password');
        const go = btn('Read my classes', () => { formOpen = false; const u = user.value, p = pass.value; pass.value = ''; user.value = ''; startRead(u, p); });
        pass.addEventListener('keydown', e => { if (e.key === 'Enter') go.click(); });
        row.append(user, pass, go, btn('Cancel', () => { formOpen = false; set({ phase: 'idle', message: '' }); }, 'plain'));
        box.append(row, msg);
      } else {
        if (state.saved && state.saved.saved) box.append(el('div', 'Saved ✓ ' + (state.saved.classCount || 0) + ' classes, ' + (state.saved.courseCount || 0) + ' courses (' + (state.saved.matchedClassCount || 0) + ' matched).', 'ok'));
        else box.append(el('p', 'Read your own classes from Nigri once, so marks can go to the right class. Read only: nothing on Nigri is changed.'));
        box.append(btn(state.saved && state.saved.saved ? 'Read again' : 'Read my classes from Nigri', () => { formOpen = true; set({ phase: 'form', message: '' }); }, state.saved && state.saved.saved ? 'plain' : ''));
        box.append(msg);
      }
      host.replaceChildren(box);
    });
  }

  async function start() {
    if (!window.NigriConnect) return;
    await window.NigriConnect.ready;
    // Also when the sign-in arrives a moment later (a new tab): ask once whether his classes were read already.
    let asked = false;
    const follow = async () => {
      const c = window.NigriConnect.state;
      if (!asked && c.role === 'teacher' && c.saved && state.phase === 'idle') { asked = true; await loadStatus(); } else if (!state.ready) set({ ready: true });
      render();
    };
    window.NigriConnect.onChange(follow);
    await follow();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();

  // `siteClasses` can be replaced (tests, other pages): () => Promise<[{id, name}]>.
  window.NigriIdsSetup = { state, startRead, save, render, loadStatus, siteClasses: null };
})();
