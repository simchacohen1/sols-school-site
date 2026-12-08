/* Owner-only sidebar for Teacher Home: "Teacher Home" plus an "Admin" section.
 *
 * The owner lands on their own Teacher Home after signing in. This sidebar holds
 * every admin tool. A tool opens in a panel on the same page (same tab, same
 * Google sign-in), so the owner never leaves teacher view and never signs in a
 * second time. "Teacher Home" in the sidebar closes the panel.
 *
 * Under the "Admin" heading comes "View as teacher": a picker that opens the read-only teacher view
 * (teacher-home.html?previewTeacher=...). That button used to live in the Admin
 * menu (admin.html); the owner no longer lands there, so it moved here.
 *
 * The sidebar can be resized by dragging its right edge and collapsed to icons
 * only (resizable-sidebar.js remembers the choice). Sign out sits at its bottom.
 *
 * It is only a menu. It is mounted for the verified owner only and never for any
 * other account; what each tool may do is still decided by the database rules and
 * the Firebase functions, not by this file.
 */
(function (root) {
  'use strict';
  const BASE_ITEMS = [
    // embedded=1 hides Owner Admin's own header (and its "Back to B3" link): this panel already has the sidebar.
    { id: 'owner-admin', icon: '🛠️', title: 'Owner Admin', href: 'owner-admin.html?embedded=1' },
    { id: 'tool-access', icon: '🧮', title: 'Tool access overview', href: 'owner-admin.html?embedded=1#tool-access-overview/' },
    { id: 'class-access', icon: '🔐', title: 'Class Access', href: 'admin.html?tab=access&panel=1' },
    { id: 'student-tools', icon: '🎛️', title: 'Student tool access', href: 'admin.html?tab=students&panel=1' },
    { id: 'class-activities', icon: '🧩', title: 'Class Activities', href: 'class-activities/teacher.html' },
    { id: 'school-usage-report', icon: '📊', title: 'School usage report', href: 'school-usage-report/index.html?embed=1' },
    { id: 'bug-reports', icon: '🐞', title: 'Bug reports', href: 'bug-reports/index.html?embed=1' }
  ];

  // The admin-only tools from the shared registry (the same list the old owner home used).
  function registryItems(R, classId) {
    if (!R || !Array.isArray(R.teacherTools)) return [];
    return R.teacherTools
      .filter(t => t.audiences && t.audiences.indexOf('admin') >= 0 && t.audiences.indexOf('teacher') < 0 && !t.special && t.href)
      .map(t => ({
        id: t.id, icon: t.icon || '•', title: t.title, newTab: !!t.newTab,
        href: classId && R.withClass ? R.withClass(t.href, classId) : t.href
      }));
  }

  function items(R, classId) {
    const seen = new Set(), out = [];
    BASE_ITEMS.concat(registryItems(R, classId)).forEach(item => { if (!seen.has(item.id)) { seen.add(item.id); out.push(item); } });
    return out;
  }

  function viewAsHref(t) {
    return 'teacher-home.html?previewTeacher=' + encodeURIComponent(t.id) + '&previewType=' + encodeURIComponent(t.type || 'teacher');
  }

  const CSS = '' +
    ':root{--b3-sb-w:224px}' +
    'body.b3-owner-sidebar{padding-left:calc(var(--b3-sb-w) + 12px)}' +
    '#b3OwnerSidebar{position:fixed;left:0;top:0;bottom:0;width:var(--b3-sb-w);z-index:99990;background:#1e293b;color:#e2e8f0;display:flex;flex-direction:column;font:700 14px/1.3 system-ui,sans-serif;box-shadow:2px 0 14px rgba(0,0,0,.2)}' +
    '#b3OwnerSidebar .b3-sb-scroll{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;padding:14px 0}' +
    '#b3OwnerSidebar .b3-sb-foot{flex:none;border-top:1px solid rgba(148,163,184,.35)}' +
    '#b3OwnerSidebar h2{margin:4px 16px 8px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#94a3b8}' +
    '#b3OwnerSidebar button:not(.b3-rs-toggle){display:block;width:100%;text-align:left;border:0;border-left:3px solid transparent;background:transparent;color:#cbd5e1;padding:10px 16px;font:inherit;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '#b3OwnerSidebar button:not(.b3-rs-toggle):hover{background:#2d3f55;color:#fff}' +
    '#b3OwnerSidebar button.on{background:#2d3f55;color:#fff;border-left-color:#3b82f6}' +
    '#b3OwnerSidebar button.b3-viewas{color:#cbd5e1}' +
    '#b3OwnerSidebar button:focus-visible{outline:3px solid #60a5fa;outline-offset:-3px}' +
    '#b3OwnerSidebar.b3-collapsed button:not(.b3-rs-toggle){padding-left:0;padding-right:0;text-align:center}' +
    /* One screen at 1366x768: the page never scrolls; the hero is compact and only the class area below it scrolls inside its own box. */
    '@media(min-width:761px){html:has(body.b3-owner-sidebar){overflow:hidden}' +
    'body.b3-owner-sidebar{height:100vh;box-sizing:border-box;overflow:hidden;display:flex;flex-direction:column}' +
    'body.b3-owner-sidebar>*{flex:none}body.b3-owner-sidebar>#app{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden}' +
    'body.b3-owner-sidebar>#homeTitle{font-size:34px!important;padding:60px 16px 0!important;line-height:1.1}' +
    'body.b3-owner-sidebar>.subtitle{padding:0 16px 34px!important;font-size:15px!important}body.b3-owner-sidebar>.subtitle::after{height:22px}}' +
    '@media(min-width:761px){body.b3-owner-sidebar>h1,body.b3-owner-sidebar>.subtitle{margin-left:-12px!important;margin-right:calc(-1*clamp(12px,2vw,30px))!important}' +
    'body.b3-owner-sidebar>.signout-pill{display:none!important}}' +
    '#b3OwnerPane{position:fixed;left:var(--b3-sb-w);right:0;top:0;bottom:0;z-index:99985;background:#fff;display:none;flex-direction:column}' +
    '#b3OwnerPane.open{display:flex}' +
    '#b3OwnerPane iframe{flex:1;border:0;width:100%;background:#fff}' +
    '#b3ViewAsDialog{border:0;border-radius:14px;padding:20px 22px;max-width:min(440px,92vw);width:100%;box-shadow:0 20px 60px rgba(0,0,0,.35);font:600 15px/1.4 system-ui,sans-serif;color:#0f172a}' +
    '#b3ViewAsDialog::backdrop{background:rgba(15,23,42,.55)}' +
    '#b3ViewAsDialog h2{margin:0 0 6px;font-size:20px}#b3ViewAsDialog p{margin:0 0 12px;color:#475569;font-weight:500}' +
    '#b3ViewAsList{display:grid;gap:8px;max-height:50vh;overflow:auto;margin-bottom:14px}' +
    '#b3ViewAsList button{display:flex;justify-content:space-between;align-items:center;gap:12px;text-align:left;border:1px solid #cbd5e1;border-radius:10px;background:#f8fafc;padding:11px 14px;font:inherit;cursor:pointer;color:#0f172a}' +
    '#b3ViewAsList button:hover{background:#e0f2fe;border-color:#38bdf8}#b3ViewAsList span{color:#64748b;font-size:13px;font-weight:500}' +
    '#b3ViewAsClose{border:0;border-radius:10px;background:#1f2937;color:#fff;padding:10px 18px;font:inherit;font-weight:700;cursor:pointer}' +
    '@media(max-width:760px){body.b3-owner-sidebar{padding-left:0;padding-top:48px}#b3OwnerSidebar{position:fixed;right:112px;bottom:auto;width:auto!important;height:48px;flex-direction:row;overflow:visible}' +
    '#b3OwnerSidebar .b3-sb-scroll{display:flex;flex-direction:row;align-items:center;overflow-x:auto;overflow-y:hidden;padding:0}#b3OwnerSidebar .b3-sb-foot,#b3OwnerSidebar .b3-rs-toggle{display:none}' +
    '#b3OwnerSidebar h2{display:none}#b3OwnerSidebar button:not(.b3-rs-toggle){width:auto;white-space:nowrap;border-left:0;border-bottom:3px solid transparent;padding:14px 12px}#b3OwnerSidebar button.b3-viewas{margin:0}#b3OwnerSidebar button.on{border-bottom-color:#3b82f6}#b3OwnerPane{left:0;top:48px}}';

  function openViewAs(doc, opts) {
    const old = doc.getElementById('b3ViewAsDialog');
    if (old) old.remove();
    const dlg = doc.createElement('dialog');
    dlg.id = 'b3ViewAsDialog';
    dlg.setAttribute('aria-labelledby', 'b3ViewAsTitle');
    const h = doc.createElement('h2'); h.id = 'b3ViewAsTitle'; h.textContent = 'View as teacher';
    const p = doc.createElement('p'); p.textContent = 'See a teacher’s classes and tools. You stay signed in as the owner and the view is read-only.';
    const list = doc.createElement('div'); list.id = 'b3ViewAsList'; list.textContent = 'Loading teachers…';
    const close = doc.createElement('button'); close.type = 'button'; close.id = 'b3ViewAsClose'; close.textContent = 'Close';
    close.onclick = () => dlg.close();
    dlg.append(h, p, list, close);
    doc.body.appendChild(dlg);
    dlg.addEventListener('close', () => dlg.remove());
    if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
    Promise.resolve().then(() => opts.listTeachers()).then(teachers => {
      list.replaceChildren();
      if (!teachers.length) { list.textContent = 'No other active teachers yet. Add a teacher in Owner Admin first.'; return; }
      teachers.forEach(t => {
        const b = doc.createElement('button'); b.type = 'button';
        const n = doc.createElement('strong'); n.textContent = t.name;
        const c = doc.createElement('span'); c.textContent = t.classIds.length + ' class' + (t.classIds.length === 1 ? '' : 'es');
        b.append(n, c);
        b.onclick = () => { root.location.href = viewAsHref(t); };
        list.appendChild(b);
      });
    }).catch(() => { list.textContent = 'Could not load teachers. Please try again.'; });
  }

  function mount(opts) {
    const doc = root.document;
    if (!doc || !doc.body || doc.getElementById('b3OwnerSidebar')) return;
    const view = root.B3OwnerTeacherView;
    // Owner only: the verified owner email, nobody else.
    if (!view || !view.isOwnerUser(opts && opts.user)) return;

    const style = doc.createElement('style');
    style.id = 'b3OwnerSidebarStyle';
    style.textContent = CSS;
    doc.head.appendChild(style);

    const nav = doc.createElement('nav');
    nav.id = 'b3OwnerSidebar';
    nav.setAttribute('aria-label', 'Teacher Home and Admin');
    const scroll = doc.createElement('div');
    scroll.className = 'b3-sb-scroll';
    const foot = doc.createElement('div');
    foot.className = 'b3-sb-foot';
    nav.append(scroll, foot);
    const pane = doc.createElement('div');
    pane.id = 'b3OwnerPane';
    const frame = doc.createElement('iframe');
    frame.title = 'Admin tool';
    pane.appendChild(frame);

    const buttons = [];
    let homeBtn = null;
    function select(btn) { buttons.forEach(b => b.classList.toggle('on', b === btn)); }
    function home() { pane.classList.remove('open'); frame.removeAttribute('src'); select(homeBtn); }

    function add(label, onclick, parent, track) {
      const b = doc.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.onclick = () => onclick(b);
      (parent || scroll).appendChild(b);
      if (track !== false) buttons.push(b);
      return b;
    }
    // One home page: "Teacher Home" first (the owner's own classes and tools), then the "Admin" section below it.
    // There is no owner/teacher switch; the Admin section is simply more of the same page.
    homeBtn = add('🏠 Teacher Home', home);
    const heading = doc.createElement('h2');
    heading.className = 'b3-hide-collapsed';
    heading.id = 'b3AdminHeading';
    heading.textContent = 'Admin';
    scroll.appendChild(heading);
    // "View as teacher" (a read-only look at another teacher's page) belongs to the Admin section too.
    if (opts && typeof opts.listTeachers === 'function') {
      const v = add('👀 View as teacher', () => openViewAs(doc, opts), scroll, false);
      v.className = 'b3-viewas';
      v.dataset.b3ViewAs = '1';
    }
    const rows = {};
    // The core owner tools stay in view; the long list of the other admin-only tools folds into "More admin tools",
    // so the whole sidebar fits one screen at 1366x768 without scrolling.
    const baseIds = new Set(BASE_ITEMS.map(b => b.id));
    const more = doc.createElement('div');
    more.id = 'b3AdminMore';
    more.hidden = true;
    let moreBtn = null, moreIc = null, moreLb = null;
    function setMore(open) {
      more.hidden = !open;
      if (moreBtn) { moreBtn.setAttribute('aria-expanded', open ? 'true' : 'false'); moreLb.textContent = open ? 'Fewer admin tools' : 'More admin tools'; moreIc.textContent = open ? '▴' : '▾'; }
    }
    const list = items(opts.registry, opts.classId);
    list.forEach((item, idx) => {
      if (idx === BASE_ITEMS.length && !moreBtn && list.slice(idx).some(i => !baseIds.has(i.id))) {
        moreBtn = add('', () => setMore(more.hidden), scroll, false);
        moreBtn.id = 'b3AdminMoreBtn';
        moreBtn.dataset.b3Ic = '1';
        moreBtn.title = 'More admin tools';
        moreBtn.setAttribute('aria-controls', 'b3AdminMore');
        moreIc = doc.createElement('span'); moreIc.className = 'b3-ic'; moreIc.setAttribute('aria-hidden', 'true');
        moreLb = doc.createElement('span'); moreLb.className = 'b3-lb';
        moreBtn.append(moreIc, moreLb);
        scroll.appendChild(more);
        setMore(false);
      }
      const row = add(item.icon + ' ' + item.title, btn => {
        if (item.newTab) { root.open(item.href, '_blank', 'noopener'); return; }
        frame.src = item.href;
        pane.classList.add('open');
        select(btn);
      }, idx >= BASE_ITEMS.length && moreBtn ? more : scroll);
      // The registry's own icon is the icon part (so every row lines up and the icons-only view shows it), the title is the label.
      row.textContent = '';
      row.dataset.b3Ic = '1';
      row.title = item.title;
      const ic = doc.createElement('span'); ic.className = 'b3-ic'; ic.setAttribute('aria-hidden', 'true'); ic.textContent = item.icon;
      const lb = doc.createElement('span'); lb.className = 'b3-lb'; lb.textContent = item.title;
      row.append(ic, lb);
      rows[item.id] = row;
    });
    // Sign out lives here, not as a floating pill over the tool panel's top-right corner.
    const out = add('🚪 Sign out', () => { const pill = doc.getElementById('signOut'); if (pill) pill.click(); }, foot, false);
    out.dataset.b3SignOut = '1';

    doc.body.classList.add('b3-owner-sidebar');
    doc.body.append(nav, pane);
    select(homeBtn);
    // A deep link (?adminPanel=<id>) opens that Admin tool at once, e.g. when an old Owner Admin address is opened.
    // Only tools that stay inside this page (not new-tab ones) can be opened this way.
    const wanted = opts && opts.openPanel && rows[opts.openPanel] ? items(opts.registry, opts.classId).find(i => i.id === opts.openPanel) : null;
    if (wanted && !wanted.newTab) {
      if (!baseIds.has(wanted.id)) setMore(true);
      frame.src = wanted.href + (opts.openPanelHash || '');
      pane.classList.add('open');
      select(rows[wanted.id]);
    }
    if (root.B3Resizable) {
      root.B3Resizable.iconize(nav);
      root.B3Resizable.attach(nav, {
        key: 'owner-sidebar', def: 224, min: 170, max: 420, collapsedW: 60,
        onChange: w => doc.documentElement.style.setProperty('--b3-sb-w', w + 'px')
      });
    }
  }

  function unmount() {
    const doc = root.document;
    if (!doc) return;
    ['b3OwnerSidebar', 'b3OwnerPane', 'b3OwnerSidebarStyle', 'b3ViewAsDialog'].forEach(id => { const el = doc.getElementById(id); if (el) el.remove(); });
    if (doc.documentElement) doc.documentElement.style.removeProperty('--b3-sb-w');
    if (doc.body) doc.body.classList.remove('b3-owner-sidebar');
  }

  const api = { items, registryItems, mount, unmount, viewAsHref, BASE_ITEMS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.B3OwnerSidebar = api;
})(typeof window === 'undefined' ? globalThis : window);
