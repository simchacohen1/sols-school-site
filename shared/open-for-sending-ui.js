/* "Open for sending" grid colours and teacher "Choose what's open" mode.  Global: B3OpenForSending.
   Framework-free. One module for Posuk Practice, Rashi Letters and (later) Mishnayos Practice.

   WHAT IT DOES
   - Student side: paints every grid item green (open for sending) or grey with a lock (practice only), plus a legend.
   - Teacher side ("Student view" of a tool, with a class chosen): a "Choose what's open" button. While it is on, a tap on a
     grid item opens/locks it for sending instead of opening it. Quick buttons: Open all, Lock all, Open/Lock what is shown
     (e.g. the whole perek on screen), Select range (tap the first and the last item). Applies to the whole class or to
     chosen boys (one server call per boy). Changes are shown at once (optimistic) and re-read from the server afterwards.
   - It never redraws the host page. It only adds classes and a small badge to the host's elements and keeps its own panel.

   - Teacher side, always on (no mode to find): every item also carries two small controls. A lock/unlock button opens or
     closes that one item for the class in the page's class tag, and "Open up to here" opens every item from the first one
     shown up to this one. Boys (mode 'student') never get these controls. Option controlStyle: 'compact' (icons, for small
     grid cells, the default) or 'wide' (icons plus words, for list rows). Option controls:false turns them off.

   WHAT THE HOST PAGE MUST SUPPLY (a few lines)
     const ofs = B3OpenForSending.create({
       mode: 'student' | 'teacher',
       getItems: () => [{ el: <element>, rule: 'p:Berachos_1_3-3' }, ...],  // the grid right now; called on every paint/tap.
              // rule strings: posuk/mishna 'p:<Prefix>_<perek>_<n>-<n>' (Prefix = parsha name with no spaces, or the
              // masechta label such as Berachos; n = the posuk / mishna number)  |  Rashi 'r:<sectionId>'.
              // Items must be in display order (Select range uses that order).
       observe: [gridContainerEl],       // optional: repaint when the host rebuilds these elements
       universe: () => [rule, ...],      // optional: every item the host could ever show (default: getItems()). Needed so a
                                         // closed item inside a bigger open group can be split correctly (Rashi: all sections).
       scopeLabel: () => 'Perek 18',     // optional: names "what is shown" for the Open/Lock shown buttons
       panelHost: <element>,             // where the legend (and, in teacher mode, the tools) are drawn
       // teacher mode only:
       classId: 'et', className: 'ET',
       call: (action, fields) => Promise, // B3OpenForSending.teacherCall(classId) gives one built on B3SiteSettings
       students: () => [{ id, name }] | Promise  // B3OpenForSending.loadRoster(classId) gives one built on Firebase
     });
     ofs.setStatus({ all, rules: [{ rule }] });  // student mode: the answer of studentRewardsAutoAward 'submission-open-status'
     ofs.paint();                                // call after the host rebuilds its grid (not needed if observe is set)
     ofs.refresh();                              // teacher mode: re-read from the server (submissionOpenRead)
   The server stays in charge: this only calls submissionOpenRead / submissionOpenChange (ops open, close, openAll, closeAll,
   optional studentId) and the data under classes/<id>/submissionOpen is unchanged. */
(function (root, factory) {
  const core = (typeof module === 'object' && module.exports) ? require('../backend/functions/submission-open-core.cjs') : root.B3SubmissionOpenCore;
  const api = factory(root, core);
  if (typeof module === 'object' && module.exports) module.exports = api; else root.B3OpenForSending = api;
})(typeof self !== 'undefined' ? self : this, function (root, core) {
  'use strict';

  /* ---------- pure logic (tested in tests/open-for-sending-ui.test.cjs) ---------- */
  const LEAF_P = /^p:(.+)_(\d+)_(\d+)-(\d+)$/;

  // Does stored rule `rule` cover the grid item `leaf` (an item rule such as p:Vayeira_18_3-3 or r:zayin)?
  function covers(rule, leaf) {
    if (rule === leaf) return true;
    if (leaf.indexOf('p:') === 0) {
      const m = LEAF_P.exec(leaf);
      if (!m) return false;
      return core.ruleCoversPosuk(rule, m[1] + '_' + m[2] + '_' + m[3]) && core.ruleCoversPosuk(rule, m[1] + '_' + m[2] + '_' + m[4]);
    }
    if (leaf.indexOf('r:') === 0) return core.ruleCoversRashi(rule, leaf.slice(2));
    return false;
  }
  const isLeafOpen = (view, leaf) => !!(view && (view.all || view.rules.some(r => covers(r, leaf))));

  // Turn single items into as few rules as possible (neighbouring posukim become one range).
  // Rashi passages (r:vayeira-18-1) that fill a whole perek (or the whole book) become r:vayeira-18 (or r:vayeira) when the
  // optional `universe` shows that is exactly what they are.
  function groupRules(leaves, universe) {
    const out = [], ps = [];
    leaves.forEach(l => {
      const m = LEAF_P.exec(l);
      if (m) ps.push({ prefix: m[1], perek: +m[2], a: +m[3], b: +m[4] });
      else if (out.indexOf(l) < 0) out.push(l);
    });
    if (universe && universe.length) {
      const grp = id => { const g = /^r:([a-z]+)-(\d+)-\d+$/.exec(id); return g ? g : null; };
      const perekKey = id => { const g = grp(id); return g ? 'r:' + g[1] + '-' + g[2] : ''; };
      const have = new Set(out);
      const perekSets = {};
      universe.forEach(u => { const k = perekKey(u); if (k) (perekSets[k] = perekSets[k] || []).push(u); });
      const collapsed = [];
      Object.keys(perekSets).forEach(k => { if (perekSets[k].every(u => have.has(u))) { collapsed.push(k); perekSets[k].forEach(u => have.delete(u)); } });
      const rest = out.filter(l => have.has(l));
      const bookSets = {};
      Object.keys(perekSets).forEach(k => { const b = 'r:' + k.slice(2).split('-')[0]; (bookSets[b] = bookSets[b] || []).push(k); });
      let merged = collapsed.slice();
      Object.keys(bookSets).forEach(b => { if (bookSets[b].every(k => merged.indexOf(k) >= 0)) merged = merged.filter(k => bookSets[b].indexOf(k) < 0).concat(b); });
      out.length = 0; Array.prototype.push.apply(out, rest.concat(merged));
    }
    ps.sort((x, y) => x.prefix < y.prefix ? -1 : x.prefix > y.prefix ? 1 : x.perek - y.perek || x.a - y.a);
    let cur = null;
    const flush = () => { if (cur) out.push('p:' + cur.prefix + '_' + cur.perek + '_' + cur.a + '-' + cur.b); };
    ps.forEach(p => {
      if (cur && cur.prefix === p.prefix && cur.perek === p.perek && p.a <= cur.b + 1) cur.b = Math.max(cur.b, p.b);
      else { flush(); cur = Object.assign({}, p); }
    });
    flush();
    return out;
  }

  // The items a stored rule stands for, or null when they cannot be known (a whole parsha of posukim).
  function expand(rule, universe) {
    if (rule.indexOf('p:') === 0) {
      const parts = rule.slice(2).split('_');
      if (parts.length === 3) {
        const r = /^(\d+)-(\d+)$/.exec(parts[2]); if (!r) return null;
        const out = []; for (let n = +r[1]; n <= +r[2]; n++) out.push('p:' + parts[0] + '_' + parts[1] + '_' + n + '-' + n);
        return out;
      }
      if (parts.length === 2) return universe.filter(u => covers(rule, u));
      return null;
    }
    return universe.filter(u => covers(rule, u));
  }

  // What to ask the server for, to make `leaves` open (wantOpen) or locked, for one view {all, rules:[string]}.
  // Returns { ops: [{op, rule}], error }.
  function computeOps(leaves, wantOpen, view, universe) {
    if (wantOpen) {
      if (view.all) return { ops: [] };
      const need = leaves.filter(l => !isLeafOpen(view, l));
      return { ops: groupRules(need, universe).map(rule => ({ op: 'open', rule })) };
    }
    const hit = leaves.filter(l => isLeafOpen(view, l));
    if (!hit.length) return { ops: [] };
    if (view.all) return { ops: [], error: 'Everything is open with "Open all". Press "Lock all" first, then open only what you want.' };
    const ops = [], opens = [];
    const affected = view.rules.filter(r => leaves.some(l => covers(r, l)));
    for (const r of affected) {
      const all = expand(r, universe);
      if (!all) return { ops: [], error: 'This is open as a whole parsha. Press "Lock all", then open only what you want.' };
      const keep = all.filter(e => leaves.indexOf(e) < 0);
      groupRules(keep, universe).forEach(rule => opens.push({ op: 'open', rule }));
      ops.push({ op: 'close', rule: r });
    }
    return { ops: opens.concat(ops) };
  }

  // "Open up to here": every item from the first one shown up to and including `rule`, in display order. [] if `rule` is not shown.
  function leavesUpTo(list, rule) {
    const i = list.indexOf(rule);
    return i < 0 ? [] : list.slice(0, i + 1);
  }

  // The class a teacher page is on: the class named in the link (the class tag moves the page with ?class=), otherwise the class
  // the tag itself reports on <html data-b3-class>. '' when there is none, or when the tag says "all classes".
  function pageClassId(win) {
    const w = win || root, ok = /^[A-Za-z0-9_-]{1,100}$/;
    try {
      const fromLink = new URLSearchParams(w.location.search).get('class') || '';
      if (ok.test(fromLink)) return fromLink;
      const fromTag = w.document.documentElement.getAttribute('data-b3-class') || '';
      if (ok.test(fromTag) && fromTag !== 'all') return fromTag;
    } catch (_e) { /* no page */ }
    return '';
  }

  // Apply one op to a local view (optimistic update).
  function applyOp(view, op) {
    if (op.op === 'openAll') view.all = true;
    else if (op.op === 'closeAll') { view.all = false; view.rules = []; }
    else if (op.op === 'open') { if (view.rules.indexOf(op.rule) < 0) view.rules.push(op.rule); }
    else if (op.op === 'close') view.rules = view.rules.filter(r => r !== op.rule);
  }
  const normView = s => ({ all: !!(s && s.all), rules: ((s && s.rules) || []).map(r => typeof r === 'string' ? r : r && r.rule).filter(Boolean) });

  /* ---------- helpers that build the host inputs from the site's own services ---------- */
  function teacherCall(classId) {
    return function (action, fields) {
      const api = root.B3SiteSettings;
      if (!api || !api.manageClassAccessAction) return Promise.reject(new Error('Teacher tools are not available here.'));
      const teacherMode = api.getCurrentAccess && api.getCurrentAccess().role === 'teacher';
      return api.manageClassAccessAction(classId, action, teacherMode ? fields : Object.assign({ actorMode: 'admin' }, fields));
    };
  }
  async function loadRoster(classId) {
    const db = root.firebase && root.firebase.database && root.firebase.database();
    const ws = root.B3SiteSettings && root.B3SiteSettings.workspaceId;
    if (!db || !ws) return [];
    const members = (await db.ref('b3Games/workspaces/' + ws + '/classes/' + classId + '/members').once('value')).val() || {};
    const ids = Object.keys(members).filter(id => members[id] && members[id].active !== false && /^[A-Za-z0-9_-]{1,100}$/.test(id));
    const rows = await Promise.all(ids.map(async id => {
      let name = String(members[id].name || '');
      try { name = String((await db.ref('b3Games/students/' + id + '/profile/name').once('value')).val() || '') || name; } catch (_e) { /* keep id */ }
      return { id, name: name || id };
    }));
    return rows.sort((a, b) => a.name.localeCompare(b.name));
  }

  /* ---------- browser UI ---------- */
  const CSS = '.ofs-item{position:relative}'
    + '.ofs-ctl{display:flex;gap:3px;justify-content:center;align-items:center;margin-top:3px;direction:ltr;font-family:inherit;font-style:normal}'
    + '.ofs-ctl>span{display:inline-flex;align-items:center;justify-content:center;gap:4px;min-width:22px;height:24px;padding:0 2px;border-radius:8px;border:1.5px solid #64748b;background:#fff;color:#0f172a;font-size:13px;font-weight:800;line-height:1;cursor:pointer;user-select:none;box-sizing:border-box}'
    + '.ofs-ctl>span:hover{background:#f1f5f9}.ofs-ctl>span:focus-visible{outline:3px solid #2563eb;outline-offset:1px}'
    + '.ofs-ctl>span[data-ofs-act="upto"]{border-color:#16a34a;color:#14532d}'
    + '.ofs-ctl.wide{margin:0 0 0 auto;justify-content:flex-end;flex-wrap:wrap}.ofs-ctl.wide>span{height:34px;padding:0 10px;font-size:14px;white-space:nowrap}'
    + '.ofs-item.ofs-open{background:#dcfce7!important;border-color:#16a34a!important;color:#14532d!important}'
    + '.ofs-item.ofs-locked{background:#e5e7eb!important;border-color:#9ca3af!important;color:#4b5563!important}'
    + '.ofs-item[aria-pressed="true"]{box-shadow:0 0 0 3px #1e293b}'
    + '.ofs-badge{position:absolute;top:-6px;right:-6px;min-width:18px;height:18px;line-height:18px;border-radius:9px;font-size:11px;font-weight:900;text-align:center;pointer-events:none;color:#fff;background:#16a34a;font-style:normal}'
    + '.ofs-locked>.ofs-badge{background:#6b7280}'
    + '.ofs-choosing{cursor:copy}.ofs-range-start{outline:3px dashed #2563eb;outline-offset:2px}.ofs-range-in{outline:3px solid #2563eb;outline-offset:1px}'
    + '.ofs-panel{margin:10px 0;padding:10px 12px;background:#fff;border:1px solid #e2e8f0;border-radius:14px;font-family:inherit;color:#0f172a;text-align:left;direction:ltr}'
    + '.ofs-legend{display:flex;gap:14px;flex-wrap:wrap;align-items:center;font-weight:800;font-size:14px}.ofs-key{display:inline-flex;gap:6px;align-items:center}'
    + '.ofs-swatch{width:18px;height:18px;border-radius:6px;display:inline-block;border:2px solid}.ofs-swatch.o{background:#dcfce7;border-color:#16a34a}.ofs-swatch.l{background:#e5e7eb;border-color:#9ca3af}'
    + '.ofs-panel button{font:inherit;font-weight:800;border-radius:12px;border:2px solid #cbd5e1;background:#fff;padding:8px 12px;cursor:pointer;min-height:40px;color:#0f172a}'
    + '.ofs-panel button:disabled{opacity:.5;cursor:default}.ofs-panel button.go{background:#16a34a;border-color:#16a34a;color:#fff}.ofs-panel button.stop{border-color:#dc2626;color:#b91c1c}.ofs-panel button.on{background:#0f172a;border-color:#0f172a;color:#fff}'
    + '.ofs-tools{margin-top:10px;display:grid;gap:10px}.ofs-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}'
    + '.ofs-who label{display:inline-flex;gap:5px;align-items:center;font-weight:700;margin-right:10px}.ofs-boys{max-height:160px;overflow:auto;border:1px solid #cbd5e1;border-radius:10px;padding:6px 10px;margin-top:6px;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr))}'
    + '.ofs-msg{min-height:1.3em;font-weight:700;color:#334155}.ofs-msg.err{color:#b91c1c}.ofs-hint{font-weight:700;color:#1d4ed8}';
  const esc = v => String(v == null ? '' : v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function create(opts) {
    const doc = root.document;
    const teacher = opts.mode === 'teacher';
    const S = { // all of the controller's state
      status: null,                       // student mode: {all, rules}
      data: null,                         // teacher mode: { class: view, boys: {id: view} }
      choosing: false, who: 'class', boys: [], picked: {}, rosterLoaded: false,
      range: null,                        // null | {step:'first'|'last'|'ready', start, leaves}
      busy: false, queue: Promise.resolve(), msg: '', err: false, loadError: '',
      shown: 0                            // goes up each time a change is shown before the server has it
    };
    const items = () => (typeof opts.getItems === 'function' ? opts.getItems() : opts.getItems || []).filter(i => i && i.el && i.rule);
    const inline = teacher && opts.controls !== false;      // the per-item lock/unlock and "Open up to here" controls
    const wide = opts.controlStyle === 'wide';
    const universe = () => (opts.universe ? opts.universe() : items().map(i => i.rule));
    const cls = String(opts.className || opts.classId || '').toUpperCase();
    if (!doc.getElementById('ofsStyle')) { const st = doc.createElement('style'); st.id = 'ofsStyle'; st.textContent = CSS; doc.head.appendChild(st); }
    const panel = doc.createElement('section'); panel.className = 'ofs-panel'; panel.setAttribute('data-ofs-panel', '');
    if (opts.panelHost) opts.panelHost.appendChild(panel);

    /* views */
    const classView = () => (S.data ? S.data.class : { all: false, rules: [] });
    const boyOwn = id => (S.data && S.data.boys[id]) || { all: false, rules: [] };
    const boyEffective = id => { const c = classView(), o = boyOwn(id); return { all: c.all || o.all, rules: c.rules.concat(o.rules) }; };
    const targets = () => (S.who === 'boys' ? Object.keys(S.picked).filter(id => S.picked[id]) : []);
    function viewFor(leaf) { // is this item open for what the teacher is looking at?
      if (!teacher) return isLeafOpen(S.status, leaf);
      const t = targets();
      if (S.who === 'boys' && t.length) return t.every(id => isLeafOpen(boyEffective(id), leaf));
      return isLeafOpen(classView(), leaf);
    }
    const known = () => (teacher ? !!S.data : !!S.status);

    /* painting */
    let observer = null;
    function paint() {
      if (observer) observer.disconnect();
      const list = items(), have = known();
      list.forEach((it, i) => {
        const el = it.el, open = have && viewFor(it.rule);
        el.classList.add('ofs-item');
        el.classList.toggle('ofs-open', have && open);
        el.classList.toggle('ofs-locked', have && !open);
        el.classList.toggle('ofs-choosing', S.choosing);
        const inRange = S.range && S.range.leaves && S.range.leaves.indexOf(it.rule) >= 0;
        el.classList.toggle('ofs-range-in', !!inRange);
        el.classList.toggle('ofs-range-start', !!(S.range && S.range.step === 'last' && S.range.start === it.rule));
        let b = el.querySelector(':scope > .ofs-badge');
        let c = el.querySelector(':scope > .ofs-ctl');
        if (!have) { if (b) b.remove(); if (c) c.remove(); return; }
        if (inline) {
          if (b) b.remove();
          if (!c) {
            c = doc.createElement('span'); c.className = 'ofs-ctl' + (wide ? ' wide' : ''); c.setAttribute('data-ofs-ctl', '');
            c.innerHTML = '<span role="button" tabindex="0" data-ofs-act="toggle"></span><span role="button" tabindex="0" data-ofs-act="upto"></span>';
            el.appendChild(c);
          }
          const t = c.firstChild, u = c.lastChild;
          t.textContent = (open ? '\uD83D\uDD13' : '\uD83D\uDD12') + (wide ? (open ? ' Open' : ' Locked') : '');
          t.setAttribute('aria-label', open ? 'Open for recordings. Tap to close it.' : 'Locked. Tap to open it for recordings.');
          t.title = open ? 'Open for recordings. Tap to close it.' : 'Locked. Tap to open it for recordings.';
          u.textContent = wide ? '\u2912 Open up to here' : '\u2912';
          u.setAttribute('aria-label', 'Open up to here: opens everything from the first one shown up to this one.');
          u.title = 'Open up to here: opens everything from the first one shown up to this one.';
          el.setAttribute('data-ofs', open ? 'open' : 'locked');
          return;
        }
        if (!b) { b = doc.createElement('i'); b.className = 'ofs-badge'; b.setAttribute('aria-hidden', 'true'); el.appendChild(b); }
        b.textContent = open ? '✓' : '🔒';
        const label = open ? 'Open for sending' : 'Practice only';
        el.setAttribute('data-ofs', open ? 'open' : 'locked');
        if (S.choosing) el.title = open ? 'Open for sending. Tap to lock it.' : 'Practice only. Tap to open it for sending.';
        else el.title = label;
      });
      connect();
    }
    function connect() {
      if (!observer || !opts.observe) return;
      opts.observe.forEach(c => { if (c) observer.observe(c, { childList: true, subtree: true }); });
    }
    let queued = false;
    if (opts.observe && root.MutationObserver) {
      observer = new root.MutationObserver(() => {
        if (queued) return; queued = true;
        (root.requestAnimationFrame || (f => setTimeout(f, 16)))(() => { queued = false; paint(); });
      });
      connect();
    }

    /* panel */
    function setMsg(text, isErr) {
      S.msg = text || ''; S.err = !!isErr;
      const box = panel.querySelector('.ofs-msg');
      if (box) { box.textContent = S.msg; box.className = 'ofs-msg' + (S.err ? ' err' : ''); }
    }
    function scopeWord() { return (opts.scopeLabel && opts.scopeLabel()) || 'what is shown'; }
    function whoWord() {
      if (S.who === 'boys') { const n = targets().length; return n ? n + ' chosen boy' + (n === 1 ? '' : 's') : 'chosen boys (none chosen yet)'; }
      return 'the whole class ' + cls;
    }
    function renderPanel() {
      const legend = '<div class="ofs-legend"><span class="ofs-key"><span class="ofs-swatch o"></span>Green = open for sending</span>'
        + '<span class="ofs-key"><span class="ofs-swatch l"></span>Grey with a lock = practice only</span></div>';
      if (!teacher) { panel.innerHTML = legend; return; }
      let html = '<div class="ofs-row">' + legend + '<button type="button" data-ofs-choose class="' + (S.choosing ? 'on' : '') + '">'
        + (S.choosing ? '✅ Choosing what’s open (tap to finish)' : '✏️ Choose what’s open') + '</button></div>';
      if (inline && !S.choosing) html += '<div class="ofs-hint" style="color:#475569">Class ' + esc(cls) + ': tap the lock on any one to open or close it for recordings. The \u2912 button opens everything up to it.</div>';
      if (S.loadError) html += '<div class="ofs-msg err">' + esc(S.loadError) + '</div>';
      if (S.choosing) {
        const busy = S.busy ? ' disabled' : '';
        html += '<div class="ofs-tools"><div class="ofs-who"><b>Apply to:</b> '
          + '<label><input type="radio" name="ofsWho" value="class"' + (S.who === 'class' ? ' checked' : '') + '> The whole class (' + esc(cls) + ')</label>'
          + '<label><input type="radio" name="ofsWho" value="boys"' + (S.who === 'boys' ? ' checked' : '') + '> Chosen boys</label>';
        if (S.who === 'boys') {
          html += '<div class="ofs-boys">' + (S.boys.length ? S.boys.map(b => '<label><input type="checkbox" data-ofs-boy="' + esc(b.id) + '"' + (S.picked[b.id] ? ' checked' : '') + '> ' + esc(b.name) + '</label>').join('') : '<span>' + (S.rosterLoaded ? 'No boys found.' : 'Loading boys…') + '</span>') + '</div>';
        }
        html += '</div><div class="ofs-row"><button type="button" class="go" data-ofs-all="open"' + busy + '>Open all</button>'
          + '<button type="button" class="stop" data-ofs-all="close"' + busy + '>Lock all</button>'
          + '<button type="button" data-ofs-shown="open"' + busy + '>Open all of ' + esc(scopeWord()) + '</button>'
          + '<button type="button" data-ofs-shown="close"' + busy + '>Lock all of ' + esc(scopeWord()) + '</button>'
          + '<button type="button" data-ofs-range' + (S.range && S.range.step !== 'ready' ? ' class="on"' : '') + busy + '>Select range</button></div>';
        if (S.range) {
          if (S.range.step === 'first') html += '<div class="ofs-hint">Tap the first item of the range.</div>';
          else if (S.range.step === 'last') html += '<div class="ofs-hint">Now tap the last item of the range.</div>';
          else html += '<div class="ofs-row"><span class="ofs-hint">' + S.range.leaves.length + ' selected.</span><button type="button" class="go" data-ofs-range-do="open"' + busy + '>Open these</button><button type="button" class="stop" data-ofs-range-do="close"' + busy + '>Lock these</button><button type="button" data-ofs-range-cancel>Cancel</button></div>';
        }
        html += '<div class="ofs-hint" style="color:#475569">Changing: ' + esc(whoWord()) + '. Tap any item to open or lock it.</div></div>';
      }
      html += '<div class="ofs-msg' + (S.err ? ' err' : '') + '" role="status">' + esc(S.msg) + '</div>';
      panel.innerHTML = html;
    }

    /* teacher actions */
    async function refresh() {
      if (!teacher) return;
      // A read that started before a newer change was shown would put the old state back over it (Rashi 3 and 4 snapping
      // back to locked). Such a read is thrown away: the newer change re-reads by itself when its save is done.
      const shownAtStart = S.shown;
      try {
        const out = await opts.call('submissionOpenRead', {});
        if (shownAtStart !== S.shown) return;
        S.data = { class: normView(out), boys: {} };
        Object.keys(out.students || {}).forEach(id => { S.data.boys[id] = normView(out.students[id]); });
        S.loadError = '';
      } catch (err) { S.loadError = (err && err.message) || 'Could not load what is open.'; }
      renderPanel(); paint();
    }
    async function ensureRoster() {
      if (S.rosterLoaded) return;
      try { S.boys = await Promise.resolve(typeof opts.students === 'function' ? opts.students() : opts.students || []); } catch (_e) { S.boys = []; }
      S.rosterLoaded = true; renderPanel();
    }
    function targetList() {
      if (S.who === 'class') return [{ id: '' }];
      return targets().map(id => ({ id }));
    }
    const nameOf = id => (S.boys.find(b => b.id === id) || {}).name || id;
    // Run one change for every target. Shows the result at once, then confirms with the server.
    function perform(label, build) {
      const tl = targetList();
      if (!tl.length) { setMsg('Choose at least one boy first.', true); return Promise.resolve(); }
      if (!S.data) { setMsg(S.loadError || 'Still loading what is open. Try again in a moment.', true); return Promise.resolve(); }
      const plans = [];
      for (const t of tl) {
        const own = t.id ? boyOwn(t.id) : classView();
        const eff = t.id ? boyEffective(t.id) : own;
        const res = build(own, eff, t);
        if (res.error) { setMsg((t.id ? nameOf(t.id) + ': ' : '') + res.error, true); return Promise.resolve(); }
        plans.push({ t, ops: res.ops });
      }
      if (!plans.some(p => p.ops.length)) { setMsg('Already that way ✓'); return Promise.resolve(); }
      // optimistic: show it now
      plans.forEach(p => {
        const v = p.t.id ? (S.data.boys[p.t.id] = S.data.boys[p.t.id] || { all: false, rules: [] }) : S.data.class;
        p.ops.forEach(op => applyOp(v, op));
        if (p.ops.some(op => op.op === 'closeAll') && !p.t.id) S.data.boys = {};
      });
      S.shown += 1;
      paint();
      S.busy = true; renderPanel(); setMsg('Saving…');
      S.queue = S.queue.then(async () => {
        try {
          for (const p of plans) for (const op of p.ops) await opts.call('submissionOpenChange', Object.assign({}, op, p.t.id ? { studentId: p.t.id } : {}));
          await refresh(); S.busy = false; renderPanel(); setMsg(label + ' ✓');
        } catch (err) {
          await refresh(); S.busy = false; renderPanel(); setMsg((err && err.message) || 'Could not save. Try again.', true);
        }
      });
      return S.queue;
    }
    function bulk(open) {
      const word = whoWord();
      const ok = !root.confirm || root.confirm(open ? 'Open EVERYTHING for ' + word + '? They will be able to send anything to you.'
        : 'Lock ALL for ' + word + '? ' + (S.who === 'class' ? 'Everything closes, including items opened for individual boys. ' : '') + 'Recordings already sent stay in your marking list.');
      if (!ok) return;
      perform(open ? 'Everything opened' : 'Everything locked', () => ({ ops: [{ op: open ? 'openAll' : 'closeAll' }] }));
    }
    function setLeaves(leaves, open, label) {
      if (!leaves.length) { setMsg('Nothing to change here.', true); return; }
      perform(label, (own, eff) => {
        if (!open && S.who === 'boys') {
          const r = computeOps(leaves, false, own, universe());
          if (!r.error && leaves.some(l => isLeafOpen(eff, l) && !isLeafOpen(own, l))) return { ops: r.ops, error: 'This is open for the whole class. Switch to "The whole class" to lock it.' };
          return r;
        }
        return computeOps(leaves, open, own, universe());
      });
    }

    /* taps */
    function handleTap(item) {
      if (S.busy) { setMsg('Saving… one moment.'); return; }
      if (S.range && S.range.step !== 'ready') {
        const list = items().map(i => i.rule);
        if (S.range.step === 'first') { S.range.start = item.rule; S.range.step = 'last'; renderPanel(); paint(); return; }
        const a = list.indexOf(S.range.start), b = list.indexOf(item.rule);
        if (a < 0 || b < 0) { S.range = null; renderPanel(); paint(); return; }
        S.range = { step: 'ready', start: S.range.start, leaves: list.slice(Math.min(a, b), Math.max(a, b) + 1) };
        renderPanel(); paint(); return;
      }
      const open = viewFor(item.rule);
      setLeaves([item.rule], !open, open ? 'Locked' : 'Opened');
    }
    function controlAct(item, act, again) {
      // A tap while the last change is still saving waits its turn (it is never dropped).
      if (S.busy && !again) { setMsg('Saving… one moment.'); S.queue.then(() => controlAct(item, act, true)); return; }
      if (S.who !== 'class') { S.who = 'class'; renderPanel(); }
      if (act === 'upto') {
        const leaves = leavesUpTo(items().map(i => i.rule), item.rule);
        setLeaves(leaves, true, 'Opened up to here (' + leaves.length + ')');
      } else {
        const open = viewFor(item.rule);
        setLeaves([item.rule], !open, open ? 'Locked' : 'Opened');
      }
    }
    function onControl(ev) {
      if (!inline) return false;
      const t = ev.target && ev.target.closest && ev.target.closest('[data-ofs-act]');
      if (!t) return false;
      const hit = items().find(i => i.el.contains(t));
      if (!hit) return false;
      ev.preventDefault(); ev.stopPropagation(); if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
      controlAct(hit, t.getAttribute('data-ofs-act'));
      return true;
    }
    function onKeyCapture(ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      const t = ev.target && ev.target.closest && ev.target.closest('[data-ofs-act]');
      if (!t || !inline) return;
      ev.preventDefault(); ev.stopPropagation(); t.click();
    }
    function onClickCapture(ev) {
      if (!teacher) return;
      if (onControl(ev)) return;
      if (!S.choosing) return;
      if (panel.contains(ev.target)) return;
      const hit = items().find(i => i.el === ev.target || i.el.contains(ev.target));
      if (!hit) return;
      ev.preventDefault(); ev.stopPropagation(); if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
      handleTap(hit);
    }
    if (teacher) { doc.addEventListener('click', onClickCapture, true); doc.addEventListener('keydown', onKeyCapture, true); }

    panel.addEventListener('click', ev => {
      const t = ev.target.closest && ev.target.closest('button');
      if (!t) return;
      if (t.hasAttribute('data-ofs-choose')) { S.choosing = !S.choosing; S.range = null; if (S.choosing) ensureRoster(); else S.who = 'class'; renderPanel(); paint(); return; }
      if (t.dataset.ofsAll) return bulk(t.dataset.ofsAll === 'open');
      if (t.dataset.ofsShown) { const open = t.dataset.ofsShown === 'open'; return setLeaves(items().map(i => i.rule), open, (open ? 'Opened ' : 'Locked ') + scopeWord()); }
      if (t.hasAttribute('data-ofs-range')) { S.range = { step: 'first' }; renderPanel(); paint(); return; }
      if (t.hasAttribute('data-ofs-range-cancel')) { S.range = null; renderPanel(); paint(); return; }
      if (t.dataset.ofsRangeDo) { const open = t.dataset.ofsRangeDo === 'open', leaves = S.range.leaves; S.range = null; renderPanel(); paint(); return setLeaves(leaves, open, open ? 'Range opened' : 'Range locked'); }
    });
    panel.addEventListener('change', ev => {
      const t = ev.target;
      if (t.name === 'ofsWho') { S.who = t.value; if (S.who === 'boys') ensureRoster(); renderPanel(); paint(); }
      else if (t.dataset && t.dataset.ofsBoy) { S.picked[t.dataset.ofsBoy] = t.checked; renderPanel(); paint(); }
    });

    renderPanel();
    if (teacher) refresh();
    return {
      el: panel,
      setStatus(status) { S.status = status ? normView(status) : null; paint(); },
      paint, refresh,
      setChoosing(on) { S.choosing = !!on; renderPanel(); paint(); },
      isChoosing: () => S.choosing,
      destroy() { if (observer) observer.disconnect(); doc.removeEventListener('click', onClickCapture, true); doc.removeEventListener('keydown', onKeyCapture, true); panel.remove(); }
    };
  }

  return { create, teacherCall, loadRoster, pageClassId, leavesUpTo, covers, isLeafOpen, groupRules, expand, computeOps, applyOp, normView };
});
