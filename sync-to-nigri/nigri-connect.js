/* "Connect your Nigri account" + sending School Marks with the teacher's own Nigri login (issue 550, PR #631).
 *
 * Needs (load first): nigri-school-gate.js (window.B3NigriGate) and nigri-auth.js (window.NigriAuth).
 * Put <div data-nigri-connect></div> where the box should appear. It is shown only to teachers whose school has
 * "Syncs to Nigri" on. The owner never sees it: the owner's sync is unchanged (the service's own account).
 *
 * The password goes to NigriSync once, in one PUT over HTTPS, and is never stored, logged or shown again here.
 * The server keeps it encrypted (b3Private/nigriLogins/<uid>) and answers only {saved, hint, updatedAt}.
 *
 * NigriConnect.sendMarks(body, ownerSend):
 *   - owner: calls ownerSend() exactly as the page did before (returns that Response);
 *   - teacher: posts to /sync-marks with his Google sign-in only (never the old key); the server logs in to Nigri
 *     with his own saved login and refuses if his school does not sync.
 */
(function () {
  'use strict';
  if (window.NigriConnect) return;
  const listeners = [];
  const state = { role: 'unknown', saved: false, hint: '', ready: false };
  let settleReady;
  const ready = new Promise(r => { settleReady = r; });

  function base() {
    const custom = String(window.NIGRI_LOGIN_SERVER || '').replace(/\/+$/, '');
    if (/^https:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(custom) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(custom)) return custom;
    return (window.NigriAuth && window.NigriAuth.BASE) || 'https://nigrisync.onrender.com';
  }
  function describe(status, body) {
    if (status === 401) return 'Please sign in with your teacher Google account first.';
    if (status === 404) return 'Connecting your own Nigri account is not turned on yet. Ask the owner.';
    if (status === 429) return 'Too many tries. Wait a minute.';
    if (body && typeof body.error === 'string' && status < 500) return body.error;
    return 'Could not do that right now. Try again in a minute.';
  }
  function wakeService() {
    return window.NigriAuth && window.NigriAuth.wake ? window.NigriAuth.wake(() => { if (!state.ready) set({ connecting: true }); }) : Promise.resolve(true);
  }
  async function call(method, payload) {
    await wakeService();
    const token = window.NigriAuth && await window.NigriAuth.getToken();
    if (!token) return { ok: false, message: describe(401) };
    let res;
    try {
      const send = () => fetch(base() + '/nigri-login', {
        method, cache: 'no-store', credentials: 'omit',
        headers: Object.assign({ Authorization: 'Bearer ' + token }, payload ? { 'Content-Type': 'application/json' } : {}),
        body: payload ? JSON.stringify(payload) : undefined
      });
      res = await send();
      if (res.status === 502 || res.status === 503) { await wakeService(); res = await send(); }
    } catch (e) { return { ok: false, message: 'Could not reach the Nigri sync service.' }; }
    let body = null;
    try { body = await res.json(); } catch (e) { body = null; }
    if (!res.ok) return { ok: false, status: res.status, message: describe(res.status, body) };
    return { ok: true, saved: !!(body && body.saved), hint: String((body && body.hint) || '') };
  }
  function set(next) {
    Object.assign(state, next);
    listeners.forEach(fn => { try { fn(Object.assign({}, state)); } catch (e) {} });
    render();
  }

  // ---------- the box ----------
  const CSS = '.ftt-nc{background:#fff;border:2px solid #bdd5e8;border-radius:14px;padding:16px 18px;margin:14px 0;font-family:inherit;color:#18324a}' +
    '.ftt-nc h3{margin:0 0 4px;font-size:19px}.ftt-nc p{margin:4px 0 10px;color:#4a6274;font-size:14px;line-height:1.4}' +
    '.ftt-nc .row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.ftt-nc input{flex:1 1 180px;padding:10px;border:1px solid #bdd5e8;border-radius:9px;font:inherit}' +
    '.ftt-nc button{padding:10px 16px;border-radius:9px;border:0;background:#2d6ea3;color:#fff;font:inherit;font-weight:700;cursor:pointer}' +
    '.ftt-nc button.plain{background:#fff;color:#2d6ea3;border:1px solid #bdd5e8}.ftt-nc button.danger{background:#fff;color:#b91c1c;border:1px solid #fecaca}' +
    '.ftt-nc .ok{color:#1e7a46;font-weight:800}.ftt-nc .msg{min-height:1.2em;font-size:14px;margin-top:8px}.ftt-nc .err{color:#b91c1c;font-weight:700}' +
    '.ftt-nc.connected{border-color:#9fd7b5}';
  let editing = false;
  function boxes() { return Array.from(document.querySelectorAll('[data-nigri-connect]')); }
  function render() {
    boxes().forEach(host => {
      if (state.role !== 'teacher') { host.hidden = true; host.textContent = ''; return; }
      host.hidden = false;
      if (host.getAttribute('data-nigri-connect') === 'link') { renderLink(host); return; }
      if (!document.getElementById('fttNcCss')) { const s = document.createElement('style'); s.id = 'fttNcCss'; s.textContent = CSS; document.head.appendChild(s); }
      const box = document.createElement('section');
      box.className = 'ftt-nc' + (state.saved ? ' connected' : '');
      const h = document.createElement('h3'); h.textContent = 'Connect your Nigri account'; box.appendChild(h);
      const p = document.createElement('p');
      p.textContent = 'Marks you sync are saved to Nigri with your own Nigri login. It is stored locked on the sync service; nobody, not even the owner, can see your password.';
      box.appendChild(p);
      const msg = document.createElement('div'); msg.className = 'msg';
      if (!state.ready) {
        msg.textContent = state.connecting ? 'Connecting to Nigri… the sync service wakes up each morning; this can take up to a minute.' : 'Checking…'; box.appendChild(msg);
      } else if (state.saved && !editing) {
        const row = document.createElement('div'); row.className = 'row';
        const ok = document.createElement('span'); ok.className = 'ok'; ok.textContent = 'Connected ✓ (username ending …' + state.hint + ')';
        const replace = button('Replace', 'plain', () => { editing = true; render(); });
        const remove = button('Disconnect', 'danger', async () => {
          if (!confirm('Disconnect your Nigri account? You will need to connect it again before syncing.')) return;
          remove.disabled = true; msg.textContent = 'Disconnecting…';
          const r = await call('DELETE');
          if (r.ok) set({ saved: false, hint: '' }); else { msg.className = 'msg err'; msg.textContent = r.message; remove.disabled = false; }
        });
        row.append(ok, replace, remove); box.append(row, msg);
      } else {
        const row = document.createElement('div'); row.className = 'row';
        const user = document.createElement('input'); user.placeholder = 'Nigri username'; user.autocomplete = 'off'; user.maxLength = 200;
        const pass = document.createElement('input'); pass.type = 'password'; pass.placeholder = 'Nigri password'; pass.autocomplete = 'off'; pass.maxLength = 200;
        const go = button(state.saved ? 'Save new login' : 'Connect', '', async () => {
          const u = user.value.trim(), pw = pass.value;
          if (!u || !pw) { msg.className = 'msg err'; msg.textContent = 'Enter your Nigri username and password.'; return; }
          go.disabled = true; msg.className = 'msg'; msg.textContent = 'Saving…';
          const firstTime = !state.saved;
          const r = await call('PUT', { username: u, password: pw });
          if (r.ok && r.saved && firstTime) readClassesOnce(u, pw);   // his first sign-in: read his own class IDs once, same login
          pass.value = '';                       // never kept on the page
          if (r.ok) { editing = false; set({ saved: r.saved, hint: r.hint }); }
          else { msg.className = 'msg err'; msg.textContent = r.message; go.disabled = false; }
        });
        pass.addEventListener('keydown', e => { if (e.key === 'Enter') go.click(); });
        row.append(user, pass, go);
        if (state.saved) row.append(button('Cancel', 'plain', () => { editing = false; render(); }));
        box.append(row, msg);
        if (state.error) { msg.className = 'msg err'; msg.textContent = state.error; }
      }
      host.replaceChildren(box);
    });
  }
  // Small link version: "Nigri account: connected ✓ · change". The sign-in itself is the dialog below.
  function renderLink(host) {
    const wrap = document.createElement('span'); wrap.className = 'ftt-nc-link small'; wrap.style.cssText = 'font-size:13px;color:#4a6274;white-space:nowrap';
    if (!state.ready) { wrap.textContent = 'Nigri account: checking…'; host.replaceChildren(wrap); return; }
    const a = document.createElement('a'); a.href = '#'; a.style.cssText = 'color:#2d6ea3;font-weight:700'; a.textContent = state.saved ? 'change' : 'connect';
    a.onclick = e => { e.preventDefault(); openDialog(); };
    wrap.append(state.saved ? 'Nigri account: connected ✓ · ' : 'Nigri account: not connected · ', a);
    host.replaceChildren(wrap);
  }
  // The sign-in box (Nigri username + password) in a small window. Resolves true once his login is saved, false if he cancels.
  let dialogOpen = null;
  function openDialog() {
    if (dialogOpen) return dialogOpen;
    dialogOpen = new Promise(resolve => {
      const prevFocus = document.activeElement;
      const over = document.createElement('div');
      over.setAttribute('role', 'dialog'); over.setAttribute('aria-modal', 'true'); over.setAttribute('aria-label', 'Nigri sign-in'); over.id = 'fttNigriDialog';
      over.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px;font-family:inherit';
      const box = document.createElement('div');
      box.style.cssText = 'background:#fff;color:#18324a;border-radius:14px;padding:20px;max-width:380px;width:100%;box-shadow:0 10px 40px rgba(0,0,0,.3)';
      const h = document.createElement('h3'); h.style.cssText = 'margin:0 0 4px;font-size:19px'; h.textContent = state.saved ? 'Change your Nigri login' : 'Sign in to Nigri';
      const p = document.createElement('p'); p.style.cssText = 'margin:4px 0 12px;color:#4a6274;font-size:14px;line-height:1.4';
      p.textContent = 'Your marks are saved to Nigri with your own login. It is stored locked on the sync service; nobody, not even the owner, can see your password.';
      const field = ph => { const i = document.createElement('input'); i.placeholder = ph; i.autocomplete = 'off'; i.maxLength = 200; i.style.cssText = 'display:block;width:100%;box-sizing:border-box;margin:0 0 8px;padding:10px;border:1px solid #bdd5e8;border-radius:9px;font:inherit'; return i; };
      const user = field('Nigri username'), pass = field('Nigri password'); pass.type = 'password'; user.id = 'fttNigriUser'; pass.id = 'fttNigriPass';
      const msg = document.createElement('div'); msg.setAttribute('role', 'status'); msg.style.cssText = 'min-height:1.2em;font-size:14px;margin:4px 0 10px';
      const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end';
      const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
      const done = ok => { document.removeEventListener('keydown', onKey, true); over.remove(); dialogOpen = null; try { prevFocus && prevFocus.focus && prevFocus.focus(); } catch (e) {} resolve(ok); };
      const go = button(state.saved ? 'Save new login' : 'Sign in and continue', '', async () => {
        const u = user.value.trim(), pw = pass.value;
        if (!u || !pw) { msg.style.color = '#b91c1c'; msg.textContent = 'Enter your Nigri username and password.'; return; }
        go.disabled = true; msg.style.color = ''; msg.textContent = 'Saving…';
        const firstTime = !state.saved;
        const r = await call('PUT', { username: u, password: pw });
        if (r.ok && r.saved && firstTime) readClassesOnce(u, pw);   // his first sign-in: read his own class IDs once, same login
        pass.value = '';                       // never kept on the page
        if (r.ok && r.saved) { set({ saved: true, hint: r.hint, error: '' }); done(true); }
        else { msg.style.color = '#b91c1c'; msg.textContent = r.message || 'Could not save your login.'; go.disabled = false; }
      });
      const cancel = button('Cancel', 'plain', () => done(false));
      go.style.cssText = 'padding:10px 16px;border-radius:9px;font:inherit;font-weight:700;cursor:pointer;border:0;background:#2d6ea3;color:#fff';
      cancel.style.cssText = 'padding:10px 16px;border-radius:9px;font:inherit;font-weight:700;cursor:pointer;background:#fff;color:#2d6ea3;border:1px solid #bdd5e8';
      row.append(cancel);
      if (state.saved) {
        const off = button('Disconnect', 'danger', async () => {
          if (!confirm('Disconnect your Nigri account? You will be asked to sign in again before sending.')) return;
          off.disabled = true; msg.textContent = 'Disconnecting…';
          const r = await call('DELETE');
          if (r.ok) { set({ saved: false, hint: '' }); done(false); } else { msg.style.color = '#b91c1c'; msg.textContent = r.message; off.disabled = false; }
        });
        off.style.cssText = 'padding:10px 16px;border-radius:9px;font:inherit;font-weight:700;cursor:pointer;background:#fff;color:#b91c1c;border:1px solid #fecaca';
        row.append(off);
      }
      row.append(go);
      document.addEventListener('keydown', onKey, true);
      pass.addEventListener('keydown', e => { if (e.key === 'Enter') go.click(); });
      over.addEventListener('mousedown', e => { if (e.target === over) done(false); });
      box.append(h, p, user, pass, msg, row); over.append(box); document.body.appendChild(over);
      user.focus();
    });
    return dialogOpen;
  }
  // First sign-in only: hand the same login to the class reader (nigri-ids-setup.js) for ONE read-only look at his own classes.
  // It copies the password into its request at once; nothing here or there keeps it.
  function readClassesOnce(u, pw) {
    try { if (window.NigriIdsSetup && typeof window.NigriIdsSetup.startRead === 'function') window.NigriIdsSetup.startRead(u, pw); } catch (e) { /* the box shows what happened */ }
  }
  function button(text, cls, onclick) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = text; if (cls) b.className = cls; b.onclick = onclick; return b;
  }

  // Follows the school check: a saved sign-in can be put back a moment after the first answer ("signed-out") was given.
  let turn = 0, latest = null;
  function start() {
    const G = window.B3NigriGate;
    if (!G) latest = follow({ allowed: false });
    else if (G.onChange) G.onChange(gate => { latest = follow(gate); });
    else G.ready.then(gate => { latest = follow(gate); });
  }
  // Waits until the newest answer of the school check has been worked through.
  async function settled() {
    await ready;
    for (let seen = null; seen !== latest;) { seen = latest; await seen; }
  }
  async function follow(gate) {
    const mine = ++turn;
    if (!gate || !gate.allowed) { set({ role: 'none', saved: false, hint: '', ready: true }); settleReady(state); return; }
    if (gate.reason === 'owner') { set({ role: 'owner', ready: true }); settleReady(state); return; }
    set({ role: 'teacher', saved: false, hint: '', ready: false });
    const r = await call('GET');
    if (mine !== turn) return;
    set(r.ok ? { saved: r.saved, hint: r.hint, ready: true, connecting: false, error: '' } : { saved: false, ready: true, connecting: false, error: r.message });
    settleReady(state);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { render(); start(); }, { once: true });
  else { render(); start(); }

  // ---------- sending School Marks ----------
  // Before sending anything: null = OK to go on; otherwise a plain reason to show (nothing was sent).
  async function cannotSync() {
    await settled();
    if (state.role === 'owner') return null;
    if (state.role !== 'teacher') return 'Nigri sync is not turned on for your school.';
    if (!state.saved) return 'Connect your Nigri account first (the box on this page).';
    return null;
  }
  // Like cannotSync, but a teacher who has not connected yet is asked for his Nigri login right here (a small sign-in box).
  // null = OK to go on; otherwise a plain reason (nothing was sent).
  async function ensureConnected() {
    await settled();
    if (state.role === 'owner') return null;
    if (state.role !== 'teacher') return 'Nigri sync is not turned on for your school.';
    if (!state.saved) await openDialog();
    return state.saved ? null : 'Nigri sign-in was cancelled. Nothing was sent.';
  }
  // onWaiting (optional): called once if the sync service has to wake up first, so the page can say so.
  async function sendMarks(body, ownerSend, onWaiting) { return postToService('/sync-marks', body, ownerSend, onWaiting); }
  // The same for another write: '/attach-reports' (PDFs onto a mark that already exists).
  async function postToService(path, body, ownerSend, onWaiting) {
    if (!/^\/(sync-marks|attach-reports)$/.test(path)) throw new Error('Unknown Nigri action.');
    await settled();
    if (state.role === 'owner') return { response: await ownerSend(onWaiting), via: 'owner' };
    const reason = await cannotSync();
    if (reason) throw new Error(reason);
    const token = window.NigriAuth && await window.NigriAuth.getToken();
    if (!token) throw new Error('Please sign in with your teacher Google account first.');
    // Teacher: his sign-in only, never the old shared key. Same server as his login box.
    // Waits for the service to wake and retries only when the marks surely never arrived (never a blind resend).
    const A = window.NigriAuth;
    let init = {
      method: 'POST', cache: 'no-store', credentials: 'omit',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body)
    };
    if (A.withNigriClass) init = A.withNigriClass(init);      // "B3 ET · Afternoon" is "B3 ET" in Nigri
    const go = () => (A.fetchWhenAwake ? A.fetchWhenAwake(base() + path, init, onWaiting) : fetch(base() + path, init));
    const response = A.track ? await A.track(path, init, go) : await go();   // a send that fails is kept (Sync to Nigri page)
    return { response, via: 'teacher' };
  }

  window.NigriConnect = { ready, state, cannotSync, ensureConnected, openDialog, sendMarks, postToService, onChange: fn => { listeners.push(fn); } };
})();
