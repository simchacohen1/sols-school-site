/* Workbook homework: one place for every page (student.html and teacher.html).
   Boy: each page has its own tile. He taps it, takes or chooses a photo or PDF, sees it, then sends all of them at once.
   Several photos chosen together fill the next empty pages, and one PDF can count for all the pages.
   Teacher: the same pages in order, with what he sent for each one and the pages that are still missing.
   Each file goes to the homework service like any other photo (fileAdd) and also says which pages it is for. */
(function (root) {
  'use strict';
  var PAGE_MAX = 3; // files for one page in one hand-in (the server checks it again)
  var pending = {}, notices = {}, sending = {}, seq = 0, styled = false;
  function HI() { return root.HomeworkItems; }
  function HF() { return root.HomeworkFiles; }
  function el(tag, text, cls) {
    var n = document.createElement(tag);
    if (text !== undefined && text !== null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }
  function button(text, cls) { var b = el('button', text, cls); b.type = 'button'; return b; }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function isPdf(f) { return f.type === 'application/pdf'; }
  function covers(f, itemId, page) { return f.itemId === itemId && f.pages.indexOf(page) !== -1; }

  // Files that belong to a hand-in the teacher already sent back: { fileId: 1 }.
  function earlierIds(record) {
    var out = {};
    ((record && record.handIns) || []).forEach(function (h) { (h.fileIds || []).forEach(function (id) { out[id] = 1; }); });
    return out;
  }
  // Files that are not shown on any page: ordinary photos, and files of a page the teacher has since taken out.
  function otherFiles(items, files) {
    return (files || []).filter(function (f) {
      return !(items || []).some(function (i) { return f.itemId === i.id && HI().pagesOf(i).some(function (p) { return (f.pages || []).indexOf(p) !== -1; }); });
    });
  }
  function busy() {
    return Object.keys(pending).some(function (k) { return pending[k].length; }) || Object.keys(sending).some(function (k) { return sending[k]; });
  }

  // The picture on a tile: a photo, or a PDF sign.
  function thumb(f, page, read, onOpen) {
    var b = button(null, 'hwf-thumb');
    b.setAttribute('aria-label', 'Open page ' + page + ' large');
    if (isPdf(f)) b.append(el('span', '📄', 'hwf-icon'), el('span', 'PDF', 'hwf-kind'));
    else {
      var put = function (u) { var i = el('img'); i.alt = ''; i.src = u; b.replaceChildren(i); };
      if (f.localDataURL) put(f.localDataURL);
      else { b.append(el('span', '🖼️', 'hwf-icon')); HF().thumbFor(f, read).then(put, function () { /* a tap tries again */ }); }
    }
    b.onclick = onOpen;
    return b;
  }

  // ---- the boy's pages ----------------------------------------------------------
  // options: { key, items (workbook items), files (all he sent), earlier, canRemove, send(body) -> Promise, onSent() }
  function pagesBox(options) {
    HF().addStyles(); addStyles();
    var key = String(options.key), sent = (options.files || []).slice(), earlier = options.earlier || {};
    var box = el('section', null, 'home-files hwp'); box.setAttribute('data-workbook-box', key);
    var read = function (fileId) { return options.send({ action: 'fileRead', fileId: fileId }); };
    var feedback = el('p', null, 'conversation-feedback'); feedback.setAttribute('aria-live', 'polite');
    var touch = !!(root.matchMedia && root.matchMedia('(pointer:coarse)').matches);
    function picked() { return pending[key] || (pending[key] = []); }
    function tell(text, tone) {
      feedback.textContent = text || '';
      feedback.classList.toggle('is-error', tone === 'error'); feedback.classList.toggle('is-good', tone === 'good');
    }
    // The page may have redrawn while the camera or file window was open: always talk to the box on screen.
    function live() { return document.querySelector('[data-workbook-box="' + key.replace(/"/g, '') + '"]') || box; }
    function redraw(text, tone) { var b = live(); b._draw(); b._tell(text, tone); }
    function sentFor(item, page) { return HI().pageFiles(sent, item.id, page); }
    function readyFor(item, page) { return picked().filter(function (f) { return covers(f, item.id, page); }); }
    function empty(item, page) { return !sentFor(item, page).length && !readyFor(item, page).length; }

    async function add(item, page, fileList) {
      var files = Array.prototype.slice.call(fileList || []);
      if (!files.length || sending[key]) return;
      var pages = HI().pagesOf(item);
      // The first photo is for the page he tapped, the others for the next pages that have nothing yet.
      var spots = [page].concat(pages.filter(function (p) { return p > page && empty(item, p); }), pages.filter(function (p) { return p < page && empty(item, p); }));
      var left = Math.max(0, files.length - spots.length), problems = [];
      tell('Getting ' + plural(Math.min(files.length, spots.length), 'page', 'pages') + ' ready…');
      for (var i = 0; i < files.length && i < spots.length; i++) {
        try {
          var f = await HF().prepare(files[i]);
          f.id = 'w' + (++seq); f.localDataURL = f.dataURL; f.itemId = item.id; f.pages = [spots[i]];
          picked().push(f);
        } catch (e) { problems.push(e.message); }
      }
      if (left) problems.push(plural(left, 'photo was', 'photos were') + ' left out: every page already has one.');
      redraw(problems.length ? problems.join(' ') : 'Check your pages, then press Send.', problems.length ? 'error' : '');
    }
    function chooser(item, page, text, cls, camera) {
      var input = el('input'), b = button(text, cls); input.type = 'file'; input.hidden = true;
      if (camera) { input.accept = 'image/*'; input.setAttribute('capture', 'environment'); }
      else { input.accept = HF().ACCEPT; input.multiple = true; input.setAttribute('data-page-input', page); }
      b.setAttribute('aria-label', (camera ? 'Take a photo of page ' : 'Add a photo or file of page ') + page);
      b.disabled = !!sending[key];
      b.onclick = function () { input.click(); };
      input.onchange = function () { add(item, page, input.files); input.value = ''; };
      return [b, input];
    }
    function tile(item, page) {
      var ready = readyFor(item, page), done = sentFor(item, page), f = ready[0] || done[0];
      var now = done.filter(function (x) { return !earlier[x.id]; });
      var kind = ready.length ? 'ready' : now.length ? 'sent' : done.length ? 'before' : 'empty';
      var t = el('div', null, 'hwp-page is-' + kind); t.setAttribute('data-page', page); t.setAttribute('data-page-item', item.id);
      t.append(el('strong', 'Page ' + page));
      if (f) {
        var wrap = el('div', null, 'hwp-pic'), all = ready.concat(done);
        wrap.append(thumb(f, page, read, function () { HF().openViewer(all, 0, read); }));
        if (ready.length || (options.canRemove && !earlier[f.id])) {
          var x = button('✕', 'hwf-remove'); x.setAttribute('aria-label', (ready.length ? 'Take out page ' : 'Remove page ') + page); x.setAttribute('data-page-remove', page);
          x.setAttribute('data-overlap-ok', 'the small remove button sits on the corner of its own photo');
          x.disabled = !!sending[key];
          x.onclick = function () { if (ready.length) { picked().splice(picked().indexOf(f), 1); redraw(''); } else removeSent(f, x); };
          wrap.append(x);
        }
        t.append(wrap);
      } else {
        var addNow = chooser(item, page, '＋', 'hwp-add'); t.append(addNow[0], addNow[1]);
        if (touch) { var cam = chooser(item, page, '📷 Photo', 'sec hwp-again', true); t.append(cam[0], cam[1]); }
      }
      t.append(el('span', { ready: 'Ready to send', sent: 'Sent ✓', before: 'Sent before', empty: 'Not sent yet' }[kind], 'hwp-state'));
      if (f && !ready.length && now.length < PAGE_MAX) { var again = chooser(item, page, now.length ? '＋ Another' : '＋ New photo', 'sec hwp-again', touch); t.append(again[0], again[1]); }
      return t;
    }
    function draw() {
      box.replaceChildren();
      var count = HI().pagesSent(options.items, sent), list = picked();
      var head = el('div', null, 'hwf-head');
      head.append(el('strong', '📒 Send your workbook pages', 'hwf-title'), el('span', count.sent + ' of ' + plural(count.total, 'page', 'pages') + ' sent', 'hwp-count' + (count.sent === count.total ? ' all' : '')),
        el('span', 'Tap ＋ on a page. You can choose all your photos at once.', 'hwf-hint'));
      box.append(head);
      options.items.forEach(function (item) {
        box.append(el('strong', item.details.workbook, 'hwf-sub'));
        var grid = el('div', null, 'hwp-grid');
        HI().pagesOf(item).forEach(function (p) { grid.append(tile(item, p)); });
        box.append(grid);
      });
      // One PDF of the whole homework counts for every page.
      list.filter(isPdf).forEach(function (f) {
        var item = options.items.find(function (i) { return i.id === f.itemId; }), pages = item ? HI().pagesOf(item) : [];
        if (pages.length < 2) return;
        var l = el('label', null, 'hwp-all'), c = el('input'); c.type = 'checkbox'; c.checked = f.pages.length === pages.length; c.disabled = !!sending[key];
        f.first = f.first || f.pages[0];
        c.onchange = function () { f.pages = c.checked ? pages.slice() : [f.first]; redraw(''); };
        l.append(c, el('span', '“' + f.name + '” has all the pages (' + HI().pagesText(pages) + ')')); box.append(l);
      });
      if (list.length) {
        var covered = {}, actions = el('div', null, 'hwf-actions');
        list.forEach(function (f) { f.pages.forEach(function (p) { covered[f.itemId + '|' + p] = 1; }); });
        var go = button('Send ' + plural(Object.keys(covered).length, 'page', 'pages') + ' to my teacher', 'hwf-send'), cancel = button('Cancel', 'sec');
        go.setAttribute('data-pages-send', key);
        if (sending[key]) { go.disabled = cancel.disabled = true; go.textContent = 'Sending…'; }
        cancel.onclick = function () { delete pending[key]; redraw('Nothing was sent.'); };
        go.onclick = function () { upload(); };
        actions.append(go, cancel); box.append(actions);
      }
      box.append(feedback);
    }
    async function upload() {
      var list = picked(); if (!list.length || sending[key]) return;
      sending[key] = true; redraw('');
      var total = list.length, done = 0, note = '', bad = false;
      try {
        while (list.length) {
          var f = list[0], b = live(); b._tell('Sending ' + (done + 1) + ' of ' + total + '…');
          var r = await options.send({ action: 'fileAdd', name: HI().pagesLabel(f.pages).replace('p', 'P'), dataURL: f.dataURL, itemId: f.itemId, pages: f.pages });
          if (r && r.file) { HF().remember(r.file.id, f.dataURL); sent.push(r.file); }
          list.shift(); done++;
        }
        note = 'Sent to your teacher ✓';
      } catch (e) {
        bad = true; note = (done ? plural(done, 'file', 'files') + ' sent. ' : '') + (e.message || 'The page could not be sent.') + ' Press Send to try again.';
      } finally { sending[key] = false; if (!list.length) delete pending[key]; }
      await after(note, bad ? 'error' : 'good');
    }
    // Shows the note on the box that is on screen after the page took in the change.
    async function after(note, tone) {
      notices[key] = [note, tone];
      if (options.onSent) { try { await options.onSent(); } catch (e) { /* the next refresh shows it */ } }
      if (live() === box) { draw(); tell(note, tone); delete notices[key]; }
    }
    async function removeSent(f, x) {
      if (!root.confirm('Remove ' + HI().pagesLabel(f.pages) + '? Your teacher will not see it any more.')) return;
      x.disabled = true; tell('Removing…');
      try { await options.send({ action: 'fileRemove', fileId: f.id }); }
      catch (e) { x.disabled = false; tell(e.message || 'Could not remove it.', 'error'); return; }
      sent = sent.filter(function (y) { return y.id !== f.id; });
      await after('Removed.', 'good');
    }
    box._draw = draw; box._tell = tell; draw();
    if (notices[key]) { tell(notices[key][0], notices[key][1]); delete notices[key]; }
    return box;
  }

  // ---- the teacher's view: every page in order (null when the assignment has no workbook pages) ----
  // options: { studentName, items, files, earlier, finished, read(fileId) -> Promise<{dataURL}> }
  function pagesView(options) {
    var items = (options.items || []).filter(function (i) { return HI().pagesOf(i).length; }), files = options.files || [], earlier = options.earlier || {};
    var count = HI().pagesSent(items, files);
    // Finished without sending pages (he showed it on paper): nothing is missing.
    if (!count || (options.finished && !count.sent)) return null;
    HF().addStyles(); addStyles();
    var box = el('section', null, 'home-files teacher hwp'), all = [];
    box.setAttribute('data-workbook-view', '');
    items.forEach(function (i) { HI().pagesOf(i).forEach(function (p) { HI().pageFiles(files, i.id, p).forEach(function (f) { if (all.indexOf(f) === -1) all.push(f); }); }); });
    var head = el('div', null, 'hwf-head');
    head.append(el('strong', '📒 Workbook pages', 'hwf-title'), el('span', count.sent + ' of ' + count.total + ' sent', 'hwp-count' + (count.sent === count.total ? ' all' : '')));
    box.append(head);
    items.forEach(function (item) {
      box.append(el('strong', item.details.workbook, 'hwf-sub'));
      var grid = el('div', null, 'hwp-grid');
      HI().pagesOf(item).forEach(function (page) {
        var mine = HI().pageFiles(files, item.id, page), f = mine[0], old = f && earlier[f.id];
        var t = el('div', null, 'hwp-page is-' + (!f ? 'missing' : old ? 'before' : 'sent')); t.setAttribute('data-page', page);
        t.append(el('strong', 'Page ' + page));
        if (f) t.append(thumb(f, page, options.read, function () { HF().openViewer(all, all.indexOf(f), options.read); }));
        else t.append(el('span', '—', 'hwp-none'));
        t.append(el('span', !f ? 'Not sent' : old ? 'Sent before' : mine.length > 1 ? mine.length + ' files' : 'Sent ✓', 'hwp-state'));
        grid.append(t);
      });
      box.append(grid);
    });
    if (all.length) box.append(el('p', 'Tap a page to see it large.', 'hwf-hint'));
    return box;
  }

  function addStyles() {
    if (styled || !root.document) return; styled = true;
    var s = document.createElement('style');
    s.textContent = [
      '.hwp-count{padding:3px 10px;border-radius:999px;background:#fff4d6;color:#7b5700;font-size:14px;font-weight:800}',
      '.hwp-count.all{background:#dcf5e5;color:#13643a}',
      '.hwp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:10px}',
      '.hwp.teacher .hwp-grid{grid-template-columns:repeat(auto-fill,minmax(84px,1fr));gap:8px}',
      '.hwp-page{display:flex;flex-direction:column;align-items:stretch;gap:5px;min-width:0;padding:8px;border:2px solid #c9dbef;border-radius:14px;background:#fff;text-align:center}',
      '.hwp-page>strong{font-size:15px;color:#1a2744}',
      '.hwp-page.is-empty{border-style:dashed}',
      '.hwp-page.is-missing{border:2px dashed #e05252;background:#fff5f5}',
      '.hwp-page.is-ready{border-color:#f0b429;background:#fffaeb}',
      '.hwp-page.is-sent{border-color:#7fd3a0;background:#f4fdf7}',
      '.hwp-pic{position:relative}',
      '.home-files .hwp-add{width:100%;aspect-ratio:1/1;margin:0!important;padding:0!important;border:0!important;border-radius:12px!important;background:#e8f3fd!important;color:#1d63c9!important;font-size:38px;font-weight:800;line-height:1}',
      '.home-files .hwp-again{width:100%;margin:0!important;padding:5px 4px!important;min-height:36px!important;font-size:13px!important;border-radius:9px!important}',
      '.hwp-state{font-size:13px;font-weight:800;color:#4b5f7a}',
      '.is-missing .hwp-state{color:#a32b2b}.is-ready .hwp-state{color:#7b5700}.is-sent .hwp-state{color:#13643a}',
      '.hwp-none{display:grid;place-items:center;aspect-ratio:1/1;color:#c98a8a;font-size:24px}',
      '.home-files .hwp-all{display:flex;align-items:center;gap:8px;margin:10px 0 0;font-size:15px;cursor:pointer}',
      '.home-files .hwp-all input{width:20px;height:20px;margin:0;flex:none}'
    ].join('\n');
    document.head.append(s);
  }

  root.HomeworkWorkbook = { pagesBox: pagesBox, pagesView: pagesView, otherFiles: otherFiles, earlierIds: earlierIds, busy: busy };
  if (typeof module === 'object' && module.exports) module.exports = root.HomeworkWorkbook;
})(typeof window !== 'undefined' ? window : globalThis);
