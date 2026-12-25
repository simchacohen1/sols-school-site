/* Teacher Home screen: draws the sidebar, the sections of tiles and the edit mode.
 * The logic (what goes where) lives in shared/teacher-home-layout.js; this file only draws it and wires the buttons.
 *
 * B3TeacherHomeUI.create({ side, home, inner, editBar, drawer, body, pane, frame, layoutLib, save })
 *   -> { setClass({tiles, sideItems, layout, canEdit, admin, deepLink}), destroy() }
 * tiles: { id: {title, icon, iconKind, href} } for the tiles THIS class has (already limited by the class's tool grants).
 * sideItems: { id: {title, icon, href | action, newTab} } the sidebar tools this teacher has.
 * save(layout) -> Promise<'cloud'|'device'>  (the page decides where it is stored).
 * setWaiting(view|null): the red counts (view from shared/teacher-home-waiting.js): totals of the teacher's own classes on the tiles
 * and menu items that are on the screen, each class's own numbers on its "All classes" card; hidden tiles and edit mode show none.
 * Everything is drawn with DOM calls (no HTML strings), so a tool name can never inject markup.
 */
(function (root) {
  'use strict';
  var doc = root.document;
  var SEC_DRAWN = { live: 'sec-live', learning: 'sec-learning', 'class': 'sec-class', reports: 'sec-reports' };
  var SEC_ICON = { live: '📡', learning: '📖', 'class': '👥', reports: '📊' };

  function h(tag, attrs, kids) {
    var el = doc.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'text') el.textContent = v;
      else if (k === 'class') el.className = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    (kids || []).forEach(function (c) { if (c) el.appendChild(typeof c === 'string' ? doc.createTextNode(c) : c); });
    return el;
  }
  var ICONS = root.B3TeacherHomeIcons || null;
  function drawn(id, cls, fallback) {
    var g = ICONS && id ? ICONS.svg(id, doc) : null;
    if (!g) return fallback;
    var span = h('span', { class: cls + ' drawn', 'aria-hidden': 'true' }); span.appendChild(g); return span;
  }
  var PHOTO_IDS = ['class-pointer', 'game-show', 'name-picker', 'chavrusa', 'posuk-practice-scroll', 'record-mishnayos', 'rashi-letters', 'shorashim', 'chazara', 'gematria', 'halacha', 'yiddish', 'sefer-hamitzvos', 'chayus-meter', 'davening', 'daily-checklist', 'student-rewards', 'weekly-quiz', 'class-activities', 'class-gallery', 'multiplayer-center', 'class-dashboard', 'activity-history'];
  function iconNode(t, id) {
    if (id && PHOTO_IDS.indexOf(id) >= 0) { var ps = h('span', { class: 'th-ic photo', 'aria-hidden': 'true' }); ps.appendChild(h('img', { src: (window.B3TeacherHomeLook ? window.B3TeacherHomeLook.iconSrc(id) : 'assets/teacher-icons/' + id + '.webp'), 'data-th-icon': id, alt: '', width: '256', height: '256', decoding: 'async' })); return ps; }
    var d = drawn(id, 'th-ic', null); if (d) return d;
    if (t.iconKind === 'img') { var s = h('span', { class: 'th-ic', 'aria-hidden': 'true' }); s.appendChild(h('img', { src: t.icon, alt: '', loading: 'lazy' })); return s; }
    if (t.iconKind === 'rashi') return h('span', { class: 'th-ic rashi', lang: 'he', 'aria-hidden': 'true', text: t.icon });
    return h('span', { class: 'th-ic', 'aria-hidden': 'true', text: t.icon });
  }

  function create(o) {
    var L = o.layoutLib, st = { raw: null, edit: false, drawer: false, more: false, tiles: {}, side: {}, overview: null, canEdit: false, admin: null, drag: null, armed: false, saveText: '', wait: null };
    var saveTimer = null, fitTimer = null, adminBtns = [], homeBtn = null;

    function resolved() { return L.resolve(st.raw, Object.keys(st.tiles)); }
    function apply(fn) { // every edit: change the resolved layout, keep it, save it, redraw
      var r = resolved();
      st.raw = fn(r.layout);
      st.armed = false;
      queueSave();
      draw();
    }
    function queueSave() {
      st.saveText = 'Saving…';
      clearTimeout(saveTimer);
      saveTimer = setTimeout(function () {
        var snapshot = st.raw;
        Promise.resolve(o.save(snapshot)).then(function (where) {
          st.saveText = where === 'cloud' ? 'Saved' : 'Saved on this device only';
          paintSaveState();
        }).catch(function () { st.saveText = 'Could not save'; paintSaveState(); });
      }, 400);
    }
    function paintSaveState() { var el = o.editBar.querySelector('.th-savestate'); if (el) el.textContent = st.saveText; }

    /* ---------------- sidebar ---------------- */
    function closePane() { st.paneId = null; o.body.classList.remove('pane-open'); o.frame.removeAttribute('src'); adminBtns.forEach(function (b) { b.classList.remove('on'); }); if (homeBtn) homeBtn.classList.remove('off'); }
    function openPane(item, btn) {
      st.paneId = item.id;
      o.frame.src = item.href + (item.hash || '');
      o.body.classList.add('pane-open');
      adminBtns.forEach(function (b) { b.classList.toggle('on', b === btn); });
      if (homeBtn) homeBtn.classList.add('off');
    }
    function navRow(id, item, pinnable) {
      var inner = [drawn(id, 'th-ni', h('span', { class: 'th-ni', 'aria-hidden': 'true', text: item.icon })), h('span', { text: item.title })];
      var el = item.href
        ? h('a', Object.assign({ class: 'th-nav', href: item.href, target: item.newTab ? '_blank' : null, rel: item.newTab ? 'noopener' : null, 'data-side': id }, item.attrs || {}), inner)
        : h('button', Object.assign({ class: 'th-nav', type: 'button', 'data-side': id, onclick: function () { item.action && item.action(); } }, item.attrs || {}), inner);
      var kids = [el];
      if (pinnable && st.edit) {
        var pinned = (resolved().layout.pinned || []).indexOf(id) >= 0;
        kids.push(h('button', {
          class: 'th-pin' + (pinned ? ' on' : ''), type: 'button', 'data-pin': id, 'aria-pressed': pinned ? 'true' : 'false',
          title: pinned ? 'Unpin from the top' : 'Pin to the top', 'aria-label': (pinned ? 'Unpin ' : 'Pin ') + item.title,
          text: '📌', onclick: function () { apply(function (l) { return L.setPinned(l, id, !pinned); }); }
        }));
      }
      return h('div', { class: 'th-nav-row' }, kids);
    }
    function drawSide() {
      o.side.replaceChildren();
      adminBtns = [];
      var scroll = h('div', { class: 'th-side-scroll' }), foot = h('div', { class: 'th-side-foot' });
      homeBtn = h('button', { class: 'th-nav-home', type: 'button', id: 'thHomeBtn', onclick: closePane }, [h('span', { 'aria-hidden': 'true', text: '🏠' }), h('span', { text: 'Teacher Home' })]);
      scroll.appendChild(homeBtn);
      if (st.admin) {
        scroll.appendChild(h('div', { class: 'th-nav-h', id: 'thAdminHeading', text: 'Admin' }));
        if (st.admin.listTeachers) {
          var v = h('button', { class: 'th-nav', type: 'button', 'data-b3-view-as': '1', onclick: openViewAs }, [drawn('view-as', 'th-ni', h('span', { class: 'th-ni', 'aria-hidden': 'true', text: '👀' })), h('span', { text: 'View as teacher' })]);
          scroll.appendChild(h('div', { class: 'th-nav-row' }, [v]));
        }
        st.admin.items.forEach(function (item) {
          var b = h('button', { class: 'th-nav', type: 'button', 'data-admin': item.id }, [drawn(item.id, 'th-ni', h('span', { class: 'th-ni', 'aria-hidden': 'true', text: item.icon })), h('span', { text: item.title })]);
          b.addEventListener('click', function () { openPane(item, b); });
          item.__btn = b; adminBtns.push(b); if (st.paneId === item.id) { b.classList.add('on'); }
          scroll.appendChild(h('div', { class: 'th-nav-row' }, [b]));
        });
        scroll.appendChild(h('div', { class: 'th-nav-h', text: 'Class tools' }));
      }
      var split = L.sidebarSplit(st.raw, Object.keys(st.side));
      split.top.forEach(function (id) { scroll.appendChild(navRow(id, st.side[id], true)); });
      if (split.more.length) {
        var open = st.more || st.edit;
        scroll.appendChild(h('button', { class: 'th-more', type: 'button', id: 'thMoreBtn', 'aria-expanded': open ? 'true' : 'false', onclick: function () { st.more = !st.more; drawSide(); paintWaiting(); fit(); } },
          [h('span', { 'aria-hidden': 'true', text: open ? '▾' : '▸' }), h('span', { text: 'More' })]));
        if (open) split.more.forEach(function (id) { scroll.appendChild(navRow(id, st.side[id], true)); });
      }
      if (st.canEdit) {
        foot.appendChild(h('button', { class: 'th-btn th-edit-btn', type: 'button', id: 'thEditBtn', 'aria-pressed': st.edit ? 'true' : 'false', onclick: toggleEdit,
          text: st.edit ? '✔ Done editing' : '✏️ Edit home' }));
      }
      if (o.boysHref) foot.appendChild(h('a', { class: 'th-boys-link', id: 'thBoysHome', href: o.boysHref, text: 'See the boys’ home page' }));
      o.side.append(scroll, foot);
      if (st.pendingPane) { var it = st.admin && st.admin.items.filter(function (i) { return i.id === st.pendingPane.panel; })[0]; if (it) openPane(Object.assign({}, it, { hash: st.pendingPane.hash || '' }), it.__btn); st.pendingPane = null; }
    }
    function openViewAs() {
      var old = doc.getElementById('b3ViewAsDialog'); if (old) old.remove();
      var dlg = doc.createElement('dialog'); dlg.id = 'b3ViewAsDialog';
      var list = h('div', { id: 'b3ViewAsList', text: 'Loading teachers…' });
      var close = h('button', { type: 'button', id: 'b3ViewAsClose', text: 'Close', onclick: function () { dlg.close(); } });
      dlg.append(h('h2', { text: 'View as teacher' }), h('p', { text: 'See a teacher’s classes and tools. You stay signed in as the owner and the view is read-only.' }), list, close);
      doc.body.appendChild(dlg);
      dlg.addEventListener('close', function () { dlg.remove(); });
      if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
      Promise.resolve().then(function () { return st.admin.listTeachers(); }).then(function (teachers) {
        list.replaceChildren();
        if (!teachers.length) { list.textContent = 'No other active teachers yet. Add a teacher in Owner Admin first.'; return; }
        teachers.forEach(function (t) {
          var n = (t.classIds || []).length;
          list.appendChild(h('button', { type: 'button', onclick: function () { root.location.href = st.admin.viewAsHref(t); } },
            [h('strong', { text: t.name }), h('span', { text: n + ' class' + (n === 1 ? '' : 'es') })]));
        });
      }).catch(function () { list.textContent = 'Could not load teachers. Please try again.'; });
    }

    /* ---------------- edit mode ---------------- */
    function toggleEdit() {
      st.edit = !st.edit;
      if (!st.edit) { st.drawer = false; st.armed = false; }
      closePane();
      draw();
    }
    function drawEditBar() {
      var bar = o.editBar;
      bar.classList.toggle('hidden', !st.edit);
      bar.replaceChildren();
      if (!st.edit) return;
      var r = resolved();
      bar.append(
        h('span', { text: '✏️ Editing your home' }),
        h('span', { class: 'grow', text: 'Drag tiles to move them. ✕ hides a tile (it stays on your class).' }),
        h('span', { class: 'th-savestate', role: 'status', text: st.saveText }),
        h('button', { type: 'button', id: 'thAddSection', onclick: function () { apply(function (l) { return L.addSection(l, 'New section'); }); } , text: '＋ Add section' }),
        h('button', { type: 'button', class: 'alt', id: 'thAllTools', 'aria-pressed': st.drawer ? 'true' : 'false', onclick: function () { st.drawer = !st.drawer; draw(); }, text: 'All tools (' + r.drawer.length + ')' }),
        h('button', { type: 'button', class: 'warn' + (st.armed ? ' sure' : ''), id: 'thReset', onclick: function () {
          if (!st.armed) { st.armed = true; drawEditBar(); setTimeout(function () { if (st.armed) { st.armed = false; drawEditBar(); } }, 4000); return; }
          st.armed = false; st.raw = null; queueSave(); draw();
        }, text: st.armed ? 'Click again to reset everything' : '↺ Reset to default' }),
        h('button', { type: 'button', id: 'thDone', onclick: toggleEdit, text: 'Done' })
      );
    }
    function drawDrawer() {
      var show = st.edit && st.drawer;
      o.drawer.classList.toggle('hidden', !show);
      o.body.classList.toggle('drawer-open', show);
      o.drawer.replaceChildren();
      if (!show) return;
      var r = resolved();
      var list = h('div', { class: 'th-drawer-list', id: 'thDrawerList' });
      r.drawer.forEach(function (id) {
        var t = st.tiles[id]; if (!t) return;
        var chip = h('div', { class: 'th-chip', draggable: 'true', 'data-chip': id }, [iconNode(t, id), h('span', { class: 'nm', text: t.title }),
          h('button', { type: 'button', 'data-add': id, 'aria-label': 'Add ' + t.title + ' to my home', onclick: function () { apply(function (l) { return L.showTool(l, id); }); }, text: 'Add' })]);
        chip.addEventListener('dragstart', function (e) { st.drag = { type: 'tool', id: id }; try { e.dataTransfer.setData('text/plain', id); e.dataTransfer.effectAllowed = 'move'; } catch (x) {} });
        chip.addEventListener('dragend', function () { st.drag = null; });
        list.appendChild(chip);
      });
      if (!r.drawer.length) list.appendChild(h('p', { text: 'Every tool your class has is already on your home screen.' }));
      o.drawer.append(h('h2', { text: 'All tools' }), h('p', { text: 'Hidden tools and tools not on your screen. Drag one to a section, or press Add. Hiding never removes a tool from your class.' }), list);
      o.drawer.ondragover = function (e) { if (st.drag && st.drag.type === 'tool') { e.preventDefault(); o.drawer.classList.add('drop-ok'); } };
      o.drawer.ondragleave = function () { o.drawer.classList.remove('drop-ok'); };
      o.drawer.ondrop = function (e) { e.preventDefault(); o.drawer.classList.remove('drop-ok'); var d = st.drag; st.drag = null; if (d && d.type === 'tool') apply(function (l) { return L.hideTool(l, d.id); }); };
    }

    /* ---------------- sections and tiles ---------------- */
    function tileEl(id, secId) {
      var t = st.tiles[id];
      var kids = [iconNode(t, id), h('span', { class: 'th-name', text: t.title })];
      if (!st.edit) return h('a', { class: 'th-tile', href: t.href, 'data-tool': id, target: t.newTab ? '_blank' : null, rel: t.newTab ? 'noopener' : null }, kids);
      var vis = Object.keys(st.tiles);
      kids.push(h('div', { class: 'th-tile-tools' }, [
        h('button', { type: 'button', 'aria-label': 'Move ' + t.title + ' earlier', title: 'Move earlier', text: '‹', onclick: function () { apply(function (l) { return L.nudgeTool(l, id, -1, vis); }); } }),
        h('button', { type: 'button', 'aria-label': 'Move ' + t.title + ' later', title: 'Move later', text: '›', onclick: function () { apply(function (l) { return L.nudgeTool(l, id, 1, vis); }); } }),
        h('button', { type: 'button', class: 'x', 'data-hide': id, 'aria-label': 'Hide ' + t.title, title: 'Hide (it stays on your class)', text: '✕', onclick: function () { apply(function (l) { return L.hideTool(l, id); }); } })
      ]));
      var el = h('div', { class: 'th-tile editing', draggable: 'true', 'data-tool': id }, kids);
      el.addEventListener('dragstart', function (e) { st.drag = { type: 'tool', id: id }; el.classList.add('dragging'); try { e.dataTransfer.setData('text/plain', id); e.dataTransfer.effectAllowed = 'move'; } catch (x) {} });
      el.addEventListener('dragend', function () { st.drag = null; el.classList.remove('dragging'); });
      el.addEventListener('dragover', function (e) { if (st.drag && st.drag.type === 'tool' && st.drag.id !== id) { e.preventDefault(); e.stopPropagation(); el.classList.add('drop-before'); } });
      el.addEventListener('dragleave', function () { el.classList.remove('drop-before'); });
      el.addEventListener('drop', function (e) {
        e.preventDefault(); e.stopPropagation(); el.classList.remove('drop-before');
        var d = st.drag; st.drag = null;
        if (d && d.type === 'tool' && d.id !== id) apply(function (l) { return L.placeTool(l, d.id, secId, id); });
      });
      return el;
    }
    function moveSectionBefore(dragId, targetId) {
      apply(function (l) {
        var a = l.sections, from = -1, to = -1;
        a.forEach(function (s, i) { if (s.id === dragId) from = i; if (s.id === targetId) to = i; });
        if (from < 0 || to < 0 || from === to) return l;
        var s = a.splice(from, 1)[0]; to = a.findIndex(function (x) { return x.id === targetId; }); a.splice(to, 0, s);
        return l;
      });
    }
    function sectionEl(s, span, perRow, index, total) {
      var per = Math.max(1, Math.min(perRow, s.tools.length || 1));
      var head = [drawn(SEC_DRAWN[s.id] || 'sec-other', 'th-sec-ic', h('span', { class: 'th-sec-ic', 'aria-hidden': 'true', text: SEC_ICON[s.id] || '🗂️' }))];
      if (!st.edit) head.push(h('h2', { class: 'th-sec-title', text: s.title }));
      else {
        var inp = h('input', { class: 'th-sec-title-in', type: 'text', maxlength: '40', value: s.title, 'aria-label': 'Section name', 'data-rename': s.id });
        inp.addEventListener('change', function () { apply(function (l) { return L.renameSection(l, s.id, inp.value); }); });
        inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') inp.blur(); });
        head.push(inp);
        var handle = h('button', { class: 'th-handle', type: 'button', title: 'Drag to move this section', 'aria-label': 'Drag ' + s.title + ' to move it', text: '⠿' });
        var secNode;
        handle.addEventListener('mousedown', function () { secNode.draggable = true; });
        head.push(h('span', { class: 'th-sec-tools' }, [
          handle,
          h('button', { type: 'button', 'data-sec-up': s.id, title: 'Move section up', 'aria-label': 'Move ' + s.title + ' up', text: '▲', disabled: index === 0 ? true : null, onclick: function () { apply(function (l) { return L.moveSection(l, s.id, -1); }); } }),
          h('button', { type: 'button', 'data-sec-down': s.id, title: 'Move section down', 'aria-label': 'Move ' + s.title + ' down', text: '▼', disabled: index === total - 1 ? true : null, onclick: function () { apply(function (l) { return L.moveSection(l, s.id, 1); }); } }),
          h('button', { type: 'button', class: 'del', 'data-sec-del': s.id, title: 'Delete section (its tiles go to All tools)', 'aria-label': 'Delete ' + s.title, text: '🗑', onclick: function () { apply(function (l) { return L.deleteSection(l, s.id); }); } })
        ]));
      }
      var grid = h('div', { class: 'th-grid', style: '--per:' + per + ';--cols:' + Math.min(11, Math.max(span >= 8 ? 4 : 1, s.tools.length)) }, s.tools.map(function (id) { return tileEl(id, s.id); }));
      if (st.edit && !s.tools.length) grid.appendChild(h('div', { class: 'th-empty-sec', text: 'Drag tiles here, or add them from All tools.' }));
      var sec = h('section', { class: 'th-sec c-' + s.color, 'data-sec': s.id, style: 'grid-column:span ' + span }, [h('div', { class: 'th-sec-head' }, head), grid]);
      secNode = sec;
      if (st.edit) {
        sec.addEventListener('dragstart', function (e) { if (st.drag) return; if (e.target !== sec) return; st.drag = { type: 'sec', id: s.id }; sec.classList.add('dragging'); try { e.dataTransfer.setData('text/plain', 'section:' + s.id); } catch (x) {} });
        sec.addEventListener('dragend', function () { st.drag = null; sec.draggable = false; sec.classList.remove('dragging'); });
        sec.addEventListener('dragover', function (e) { if (st.drag && (st.drag.type === 'tool' || (st.drag.type === 'sec' && st.drag.id !== s.id))) { e.preventDefault(); sec.classList.add('drop-ok'); } });
        sec.addEventListener('dragleave', function (e) { if (!sec.contains(e.relatedTarget)) sec.classList.remove('drop-ok'); });
        sec.addEventListener('drop', function (e) {
          e.preventDefault(); sec.classList.remove('drop-ok');
          var d = st.drag; st.drag = null; if (!d) return;
          if (d.type === 'tool') apply(function (l) { return L.placeTool(l, d.id, s.id, null); });
          else moveSectionBefore(d.id, s.id);
        });
      }
      return sec;
    }
    /* "All classes": one card per class with that class's tools, each opening that class. */
    function drawOverview() {
      o.inner.replaceChildren();
      var cards = st.overview || [];
      if (!cards.length) { o.inner.appendChild(h('div', { class: 'th-empty', text: 'No classes yet.' })); return; }
      o.inner.appendChild(h('div', { class: 'th-ov', 'data-all-classes': '1' }, cards.map(function (c) {
        var shown = c.tools.slice(0, 8);
        var chips = shown.map(function (t) { return h('a', { class: 'th-ov-chip', href: t.href, 'data-tool': t.id, title: t.title }, [iconNode(t, t.id), h('span', { text: t.title })]); });
        if (c.tools.length > shown.length) chips.push(h('button', { type: 'button', class: 'th-ov-more', text: '+' + (c.tools.length - shown.length) + ' more', onclick: function () { c.open(); } }));
        if (!c.tools.length) chips.push(h('span', { class: 'th-ov-none', text: 'No tools enabled yet.' }));
        return h('section', { class: 'th-ov-card', 'data-class': c.id }, [
          h('div', { class: 'th-ov-head' }, [h('b', { text: c.name }), h('button', { type: 'button', class: 'th-ov-open', 'data-open-class': c.id, text: 'Open class', onclick: function () { c.open(); } })]),
          h('div', { class: 'th-ov-chips' }, chips)
        ]);
      })));
    }
    function drawHome() {
      if (st.overview) { drawOverview(); return; }
      var r = resolved();
      var secs = r.sections.filter(function (s) { return st.edit || s.tools.length; });
      o.inner.replaceChildren();
      if (!secs.length) { o.inner.appendChild(h('div', { class: 'th-empty', text: st.edit ? 'No sections yet. Press “Add section”.' : 'No tools have been enabled for this class yet.' })); return; }
      var rows = L.packRows(secs.map(function (s) { return { id: s.id, count: Math.max(s.tools.length, st.edit ? 3 : 0) }; }));
      var byId = {}; secs.forEach(function (s, i) { byId[s.id] = { s: s, i: i }; });
      rows.forEach(function (row) {
        o.inner.appendChild(h('div', { class: 'th-row' }, row.map(function (c) { var e = byId[c.id]; return sectionEl(e.s, c.span, c.perRow, e.i, secs.length); })));
      });
    }

    /* Tiles shrink a little when there are many, so the page fits one screen without scrolling. */
    function fit() {
      var rootEl = doc.documentElement;
      if (st.overview) { rootEl.style.setProperty('--th-s', '1'); return; }
      if (!root.innerWidth || root.innerWidth <= 760) { rootEl.style.setProperty('--th-s', '0.95'); return; }
      for (var s = 1.3; s >= 0.45; s -= 0.05) {
        rootEl.style.setProperty('--th-s', s.toFixed(2));
        if (o.inner.scrollHeight <= o.home.clientHeight + 1 && o.home.scrollHeight <= o.home.clientHeight + 1) return;
      }
    }
    function fitSoon() { clearTimeout(fitTimer); fitTimer = setTimeout(fit, 60); }

    /* ---------------- waiting counts ---------------- */
    function badge(host, key, count, label, prefix) {
      var b = host.querySelector(':scope > .th-badge[data-wait="' + key + '"]'), text = (prefix || '') + (count > 99 ? '99+' : count);
      if (!count) { if (b) b.remove(); return; }
      if (!b) { b = h('span', { class: 'th-badge', role: 'img', 'data-wait': key }); host.appendChild(b); }
      if (b.textContent !== text) b.textContent = text;
      b.title = count + ' ' + label;
      b.setAttribute('aria-label', count + ' ' + label);
    }
    // While something waits, the tile opens the list where it is (for example Shorashim's Recordings), so the teacher sees the same number.
    function goesTo(a, n) {
      if (!o.waitHref) return;
      if (!a.hasAttribute('data-plain')) a.setAttribute('data-plain', a.getAttribute('href'));
      var href = n ? o.waitHref(a.getAttribute('data-tool'), a.getAttribute('data-plain')) : a.getAttribute('data-plain');
      if (a.getAttribute('href') !== href) a.setAttribute('href', href);
    }
    /* "All classes": each class card shows that class's own counts. Work in a tool that is not on the card counts on "+N more". */
    function paintOverview(w) {
      o.inner.querySelectorAll('.th-ov-card').forEach(function (card) {
        var v = (w.byClass || {})[card.getAttribute('data-class')] || { tiles: {}, total: 0 }, rest = 0, on = {};
        card.querySelectorAll('.th-ov-chip').forEach(function (a) { var id = a.getAttribute('data-tool'); on[id] = true; goesTo(a, v.tiles[id]); badge(a, 'tile', v.tiles[id] || 0, 'waiting for you'); });
        Object.keys(v.tiles).forEach(function (id) { if (!on[id]) rest += v.tiles[id]; });
        var more = card.querySelector('.th-ov-more'), open = card.querySelector('.th-ov-open');
        if (more) badge(more, 'more', rest, 'waiting for you');
        if (open) badge(open, 'class', v.total, 'waiting for you in this class');
      });
    }
    function paintWaiting() {
      var w = (!st.edit && st.wait) || { tiles: {}, side: {} };
      o.inner.querySelectorAll('a.th-tile').forEach(function (t) {
        var n = w.tiles[t.getAttribute('data-tool')] || 0;
        t.classList.toggle('has-wait', !!n);
        t.style.setProperty('--badge-w', n > 99 ? '36px' : n > 9 ? '26px' : '22px'); // a fixed width: the tool's name must never squeeze the picture
        goesTo(t, n);
        badge(t, 'tile', n, 'waiting for you');
      });
      o.side.querySelectorAll('[data-side],[data-admin="bug-reports"]').forEach(function (a) {
        var list = w.side[a.getAttribute('data-side') || a.getAttribute('data-admin')] || [], by = {};
        list.forEach(function (x) { by[x.key] = x.count; });
        a.querySelectorAll(':scope > .th-badge').forEach(function (b) { if (!by[b.getAttribute('data-wait')]) b.remove(); });
        list.forEach(function (x) { badge(a, x.key, x.count, x.key === 'messages' ? 'unread messages' : 'waiting for you', x.key === 'messages' ? '💬 ' : ''); });
      });
      if (st.overview) paintOverview(w);
      // Something waiting inside the folded "More" list shows on More itself.
      var more = o.side.querySelector('#thMoreBtn');
      if (more) badge(more, 'more', more.getAttribute('aria-expanded') === 'true' ? 0 : L.sidebarSplit(st.raw, Object.keys(st.side)).more.reduce(function (n, id) {
        return n + (w.side[id] || []).reduce(function (m, x) { return m + x.count; }, 0);
      }, 0), 'waiting for you');
    }

    function draw() { doc.body.classList.toggle('editing', st.edit); drawSide(); drawEditBar(); drawHome(); drawDrawer(); paintWaiting(); fit(); }

    root.addEventListener('resize', fitSoon);
    /* Something above the tiles can appear or disappear later (the weekly-marks strip, a staging notice): refit when the room changes. */
    var ro = null, lastH = -1;
    if (root.ResizeObserver) { ro = new root.ResizeObserver(function () { var hh = o.home.clientHeight + "/" + o.inner.scrollHeight; if (hh !== lastH) { lastH = hh; fitSoon(); } }); ro.observe(o.home); ro.observe(o.inner); }
    return {
      setOverview: function (cards) { st.overview = cards; st.edit = false; st.drawer = false; closePane(); draw(); },
      setClass: function (c) {
        st.overview = null; st.wait = null;
        st.tiles = c.tiles || {}; st.side = c.sideItems || {}; st.canEdit = !!c.canEdit; st.admin = c.admin || null;
        if (c.layout !== undefined) st.raw = c.layout;
        if (!st.canEdit) { st.edit = false; st.drawer = false; }
        if (c.deepLink && c.deepLink.panel) st.pendingPane = c.deepLink;
        draw();
      },
      setWaiting: function (view) { st.wait = view || null; paintWaiting(); fitSoon(); },
      setLayout: function (raw) { st.raw = raw; draw(); },
      openAdmin: function (id) { var it = st.admin && st.admin.items.filter(function (i) { return i.id === id; })[0]; if (it && it.__btn) openPane(it, it.__btn); return !!it; },
      destroy: function () { root.removeEventListener('resize', fitSoon); if (ro) ro.disconnect(); clearTimeout(saveTimer); clearTimeout(fitTimer); },
      fit: fit,
      _state: st
    };
  }
  root.B3TeacherHomeUI = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
