/* Owner-only "Import Nigri student IDs" (admin, inside one school).
 *
 * Needs (load first): nigri-name-match.js, nigri-student-import-core.js. nigri-auth.js (the Google sign-in proof for the sync service) is
 * loaded only when the owner opens this section, so the admin page does not wake the sync service on every visit. This page is
 * owner-only (the service refuses anyone else), so it does not use the teacher school gate.
 * The owner picks his own Nigri export (xlsx or csv). The file is read in THIS browser only: it is never uploaded. Names, grades
 * and Hebrew names are used to match each boy to one of our students; the screen shows "Matched X of Y" per class, flags odd
 * classes ("B8", "B8 / B8 ET 1"), and lets him pick the right student for anyone that did not match. Save sends only
 * { ourStudentId: childID } to the sync service (PUT /nigri-student-ids, owner only). Nothing from the file is stored in the
 * browser, logged, or kept on the page after Save or Cancel.
 */
(function () {
  'use strict';
  if (window.NigriStudentImportUI) return;
  const Core = window.NigriStudentImport;
  const state = { phase: 'idle', result: null, problems: [], message: '', saved: null, host: null, api: null, schoolName: '', fileName: '' };
  // phase: idle | reading | review | saving | saved | error

  function base() {
    const custom = String(window.NIGRI_LOGIN_SERVER || '').replace(/\/+$/, '');
    if (/^https:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(custom) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(custom)) return custom;
    return (window.NigriAuth && window.NigriAuth.BASE) || 'https://nigrisync.onrender.com';
  }
  function describe(status, body) {
    if (status === 401) return 'Please sign in with the owner Google account first.';
    if (status === 403) return 'Only the owner can import Nigri student IDs.';
    if (status === 404) return 'The Nigri sync service is not set up for this yet.';
    if (status === 429) return 'Too many tries. Wait a minute.';
    if (body && typeof body.error === 'string' && status < 600) return body.error;
    return 'Could not do that right now. Try again in a minute.';
  }
  let authLoading = null;
  function ensureAuth() {
    if (window.NigriAuth) return Promise.resolve(true);
    if (!authLoading) authLoading = new Promise(resolve => {
      const s = document.createElement('script'); s.src = 'sync-to-nigri/nigri-auth.js?v=20261206-ids';
      s.onload = () => resolve(!!window.NigriAuth); s.onerror = () => { authLoading = null; resolve(false); };
      document.head.appendChild(s);
    });
    return authLoading;
  }
  async function call(method, payload) {
    await ensureAuth();
    if (window.NigriAuth && window.NigriAuth.wake) { try { await window.NigriAuth.wake(); } catch (e) { /* the call below says what happened */ } }
    const token = window.NigriAuth && await window.NigriAuth.getToken();
    if (!token) return { ok: false, message: describe(401) };
    let res;
    try {
      res = await fetch(base() + '/nigri-student-ids', {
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

  function set(next) { Object.assign(state, next); render(); }

  async function loadSaved() {
    const r = await call('GET');
    state.saved = r.ok && r.body && r.body.saved ? { count: r.body.count, savedAt: r.body.savedAt, ids: r.body.ids || {} } : null;
    state.savedChecked = true;
    render();
  }

  // The owner chose a file: read it here, match it, show it. `file` is only held while this function runs.
  async function chooseFile(file) {
    if (!file) return;
    set({ phase: 'reading', message: '', result: null, problems: [], fileName: file.name });
    try {
      if (file.size > Core.MAX_FILE) throw new Error('That file is too big to be a student list.');
      const rows = await Core.readFileBytes(new Uint8Array(await file.arrayBuffer()), file.name);
      const parsed = Core.parseRows(rows);
      if (!parsed.columnsOk || !parsed.students.length) { set({ phase: 'error', message: parsed.problems[0] || 'No students found in that file.' }); return; }
      const classes = state.api.classes();
      if (!classes.length) { set({ phase: 'error', message: 'This school has no classes yet, so there is nothing to match to.' }); return; }
      const saved = state.saved && state.saved.ids ? state.saved.ids : {};
      set({ phase: 'review', result: Core.matchStudents(parsed.students, classes, { saved }), problems: parsed.problems, message: '' });
    } catch (e) {
      set({ phase: 'error', message: e && e.message && /Excel|big|sheet|file/i.test(e.message) ? e.message : 'Could not read that file. Use the Nigri export as .xlsx or .csv.' });
    }
  }

  async function save() {
    if (!state.result || !state.result.matched) return;
    const payload = Core.savePayload(state.result, state.saved && state.saved.ids);
    const count = Object.keys(payload.ids).length;
    set({ phase: 'saving' });
    const r = await call('PUT', payload);
    if (!r.ok) { set({ phase: 'review', message: r.message }); return; }
    // Forget the file's data: only the ids were kept, and they are on the service now.
    set({ phase: 'saved', result: null, problems: [], fileName: '', saved: { count, savedAt: Date.now(), ids: payload.ids }, message: '' });
  }
  function cancel() { set({ phase: 'idle', result: null, problems: [], fileName: '', message: '' }); }

  // ---------- the screen ----------
  const CSS = '.ftt-nsi table{border-collapse:collapse;width:100%;margin:8px 0;font-size:15px}.ftt-nsi th,.ftt-nsi td{border:1px solid #d5e0e9;padding:6px 8px;text-align:left;vertical-align:top}' +
    '.ftt-nsi .ok{color:#15803d;font-weight:800}.ftt-nsi .err{color:#b91c1c;font-weight:700}.ftt-nsi .warn{background:#fff4cf;border:1px solid #d9b94a;border-radius:10px;padding:10px 12px;margin:10px 0;font-size:15px;line-height:1.4}' +
    '.ftt-nsi .flag{display:inline-block;background:#fff4cf;border:1px solid #d9b94a;border-radius:999px;padding:1px 9px;font-size:13px;font-weight:700;color:#7a5b00}' +
    '.ftt-nsi select{padding:8px;font-size:15px;max-width:100%}.ftt-nsi .btns{display:flex;gap:10px;flex-wrap:wrap;margin-top:12px}.ftt-nsi button.plain{background:#fff;color:#2563eb;border:1px solid #bfdbfe}' +
    '.ftt-nsi .wrap{overflow-x:auto}';
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
  const btn = (text, onclick, cls) => { const b = el('button', text, cls || ''); b.type = 'button'; b.onclick = onclick; return b; };
  const when = ms => { try { return new Date(ms).toLocaleString(); } catch (e) { return ''; } };

  function reviewView(box) {
    const r = state.result;
    box.append(el('div', Core.summaryText(r), 'ok'));
    box.append(el('p', 'Matched by name inside the class the file lists. Nothing is saved until you press Save, and only the Nigri ids are saved (no names, no classes).', 'hint'));
    if (state.problems.length) { const w = el('div', null, 'warn'); w.append(el('b', 'Rows skipped:')); const ul = el('ul'); state.problems.slice(0, 20).forEach(p => ul.append(el('li', p))); w.append(ul); box.append(w); }

    const wrap = el('div', null, 'wrap'); const table = el('table'); table.setAttribute('data-groups', '1');
    const head = el('tr'); ['Nigri class', 'Our class', 'Matched'].forEach(h => head.append(el('th', h))); table.append(head);
    r.groups.forEach(g => {
      const tr = el('tr'); tr.setAttribute('data-group', g.label);
      const first = el('td', g.label + ' '); if (g.odd) first.append(el('span', 'Check this class: ' + g.reason, 'flag'));
      tr.append(first, el('td', g.ourClasses.length ? g.ourClasses.join(', ') : 'no class of ours fits'), el('td', 'Matched ' + g.matched + ' of ' + g.total));
      table.append(tr);
    });
    wrap.append(table); box.append(wrap);

    if (r.oddRows.length) {
      const w = el('div', null, 'warn'); w.setAttribute('data-odd', '1');
      w.append(el('b', 'Odd classes in the file (' + r.oddRows.length + (r.oddRows.length === 1 ? ' boy' : ' boys') + '). '));
      w.append(document.createTextNode('These were matched by name only, across every class of ours that fits, never by class alone. Check each one below.'));
      box.append(w);
    }
    if (r.unmatched.length) {
      const w = el('div', null, 'warn'); w.append(el('b', 'These boys did not match one of our students (' + r.unmatched.length + '). Pick the right student, or leave them out:'));
      const t = el('table'); t.setAttribute('data-unmatched', '1');
      r.unmatched.forEach(b => {
        const tr = el('tr'); tr.setAttribute('data-child', b.childID);
        const nameCell = el('td', b.name || '(no name)'); if (b.nameHe) nameCell.append(document.createElement('br'), document.createTextNode(b.nameHe));
        const classCell = el('td', b.gradeText || '(no class)'); if (b.odd) classCell.append(' ', el('span', 'odd', 'flag')); if (b.flag) classCell.append(document.createElement('br'), el('small', b.flag));
        const pickCell = el('td'); const sel = document.createElement('select'); sel.setAttribute('aria-label', 'Our student for ' + (b.name || 'this boy')); sel.setAttribute('data-child', b.childID);
        const none = document.createElement('option'); none.value = ''; none.textContent = 'Not one of our students (leave out)'; sel.append(none);
        const c = Core.choices(r, b.childID);
        const add = (label, list) => { if (!list.length) return; const g = document.createElement('optgroup'); g.label = label; list.forEach(s => { const o = document.createElement('option'); o.value = s.id; o.textContent = s.name; g.append(o); }); sel.append(g); };
        add('In this boy’s class', c.inClass); add('Other students of this school', c.others);
        sel.onchange = () => { Core.assign(r, b.childID, sel.value); render(); };
        pickCell.append(sel); tr.append(nameCell, classCell, pickCell); t.append(tr);
      });
      w.append(el('div', null, 'wrap')); w.lastChild.append(t); box.append(w);
    }
    if (r.ourWithoutId.length) {
      const d = el('details'); d.append(el('summary', r.ourWithoutId.length + ' of our students have no Nigri id yet (not in the file, or not matched)'));
      const ul = el('ul'); r.ourWithoutId.slice(0, 300).forEach(s => ul.append(el('li', s.name))); d.append(ul); box.append(d);
    }
    const row = el('div', null, 'btns');
    const save_ = btn('Save ' + r.matched + ' Nigri student ' + (r.matched === 1 ? 'ID' : 'IDs'), save); save_.disabled = !r.matched;
    row.append(save_, btn('Cancel', cancel, 'plain')); box.append(row);
  }

  function render() {
    const host = state.host;
    if (!host) return;
    if (!document.getElementById('fttNsiCss')) { const s = document.createElement('style'); s.id = 'fttNsiCss'; s.textContent = CSS; document.head.appendChild(s); }
    const box = el('div', null, 'ftt-nsi');
    const msg = el('div', state.message, state.phase === 'error' || state.message ? 'err' : ''); msg.setAttribute('role', 'status');
    if (state.phase === 'reading') box.append(el('p', 'Reading ' + state.fileName + '… The file stays in this browser.'));
    else if (state.phase === 'saving') box.append(el('p', 'Saving…'));
    else if (state.phase === 'review') { reviewView(box); box.append(msg); }
    else {
      if (state.phase === 'saved') box.append(el('div', 'Saved ✓ ' + (state.saved ? state.saved.count : 0) + ' Nigri student IDs for ' + (state.schoolName || 'this school') + '. The file and its names are not kept anywhere.', 'ok'));
      else if (state.saved) box.append(el('div', 'Saved earlier: ' + state.saved.count + ' student IDs' + (state.saved.savedAt ? ' (' + when(state.saved.savedAt) + ')' : '') + '. Import again to add or fix some.', 'ok'));
      else if (state.savedChecked) box.append(el('p', 'No Nigri student IDs saved yet.', 'hint'));
      const row = el('div', null, 'formrow');
      const input = document.createElement('input'); input.type = 'file'; input.accept = '.xlsx,.csv'; input.id = 'nigriStudentFile'; input.setAttribute('aria-label', 'Nigri students export (.xlsx or .csv)');
      input.onchange = () => { const f = input.files && input.files[0]; input.value = ''; chooseFile(f); };
      row.append(input); box.append(row, msg);
    }
    host.replaceChildren(box);
  }

  // api: { classes: () => [{id, name, students:[{id,name}]}] } for the open school, supplied by the admin page.
  function show(host, api, schoolName) {
    const changed = state.host === host && state.schoolName === schoolName;
    state.host = host; state.api = api; state.schoolName = schoolName || '';
    if (!changed && state.phase !== 'idle') { state.phase = 'idle'; state.result = null; state.problems = []; state.message = ''; }
    render();
    if (!state.savedChecked) loadSaved();
  }
  function reset() { Object.assign(state, { phase: 'idle', result: null, problems: [], message: '', fileName: '' }); if (state.host) render(); }

  window.NigriStudentImportUI = { state, show, reset, chooseFile, save, cancel };
})();
