/* Homework photos and files (student.html and teacher.html).
   Boy: "📎 Upload photos/files" on every homework. He takes or chooses photos or PDFs (several at once),
   sees them before sending, can take one out, then sends them to his teacher. Sent files stay listed;
   he can remove one until the homework is finished. He can still send more after it is finished.
   Teacher: the boy's photos and files on that homework, opened large in a viewer.
   Limits (the server checks them again): JPG, PNG, WebP photos and PDF files, up to 4 MB each,
   12 per boy per homework. Photos are made smaller in the browser before sending. */
(function (root) {
  'use strict';
  var MAX_BYTES = 4 * 1000 * 1000, MAX_FILES = 12, MAX_SIDE = 2000;
  var SEND_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  var ACCEPT = 'image/*,application/pdf,.pdf';
  var pending = {}, notices = {}, sending = {}, thumbs = {};
  var seq = 0;

  function el(tag, text, cls) {
    var n = document.createElement(tag);
    if (text !== undefined && text !== null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function mb(bytes) { return (Math.max(0.1, Math.round(bytes / 100000) / 10)) + ' MB'; }
  function isPdf(file) { return file && (file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '')); }
  function isImage(file) { return file && /^image\//.test(file.type || '') || /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i.test(file.name || ''); }

  function readDataURL(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result)); };
      r.onerror = function () { reject(new Error('That file could not be read. Please choose it again.')); };
      r.readAsDataURL(blob);
    });
  }
  function loadImage(blob) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob), img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('cannot open')); };
      img.src = url;
    });
  }
  function toJpeg(img, side, quality) {
    var w = img.naturalWidth, h = img.naturalHeight, scale = Math.min(1, side / Math.max(w, h));
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(h * scale));
    var ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return new Promise(function (resolve) { c.toBlob(resolve, 'image/jpeg', quality); });
  }
  // One chosen file, ready to send: { name, type, size, dataURL }. Photos become a smaller JPG.
  async function prepare(file) {
    if (isPdf(file)) {
      if (file.size > MAX_BYTES) throw new Error('“' + file.name + '” is too big (' + mb(file.size) + '). A PDF can be up to 4 MB.');
      var pdf = await readDataURL(file);
      pdf = pdf.replace(/^data:[^;,]*/, 'data:application/pdf');
      return { name: file.name, type: 'application/pdf', size: file.size, dataURL: pdf };
    }
    if (!isImage(file)) throw new Error('“' + file.name + '” can’t be sent. Send photos or PDF files only.');
    var img = null;
    try { img = await loadImage(file); } catch (e) { img = null; }
    if (img) {
      var tries = [[MAX_SIDE, 0.85], [1600, 0.75], [1200, 0.7]];
      for (var i = 0; i < tries.length; i++) {
        var blob = await toJpeg(img, tries[i][0], tries[i][1]);
        if (blob && blob.size <= MAX_BYTES) return { name: file.name, type: 'image/jpeg', size: blob.size, dataURL: await readDataURL(blob) };
      }
    }
    // The browser could not open it (for example an iPhone HEIC photo on a computer): send it as it is if allowed.
    if (SEND_TYPES.indexOf(file.type) !== -1 && file.size <= MAX_BYTES)
      return { name: file.name, type: file.type, size: file.size, dataURL: await readDataURL(file) };
    throw new Error('“' + file.name + '” can’t be opened here. Take the photo again, or save it as a JPG.');
  }

  function busy() {
    return Object.keys(pending).some(function (k) { return pending[k] && pending[k].length; }) ||
      Object.keys(sending).some(function (k) { return sending[k]; });
  }

  // ---- large viewer (one dialog, reused) ------------------------------------
  var viewer = null;
  function dataToBlobURL(dataURL) {
    var m = String(dataURL).match(/^data:([^;,]+);base64,(.*)$/);
    if (!m) return '';
    var bin = atob(m[2]), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: m[1] }));
  }
  function ensureViewer() {
    if (viewer) return viewer;
    var d = el('dialog', null, 'hwf-viewer'); d.id = 'hwFileViewer'; d.setAttribute('aria-label', 'Photo or file');
    var bar = el('div', null, 'hwf-viewer-bar');
    var title = el('strong', '', 'hwf-viewer-title'), count = el('span', '', 'hwf-viewer-count');
    var prev = el('button', '← Back', 'sec hwf-prev'), next = el('button', 'Next →', 'sec hwf-next');
    var open = el('a', 'Open in new tab', 'hwf-open'); open.target = '_blank'; open.rel = 'noopener';
    var close = el('button', '✕ Close', 'hwf-close');
    [prev, next, close].forEach(function (b) { b.type = 'button'; });
    bar.append(title, count, prev, next, open, close);
    var stage = el('div', null, 'hwf-stage');
    d.append(bar, stage); document.body.append(d);
    viewer = { d: d, title: title, count: count, prev: prev, next: next, open: open, close: close, stage: stage, list: [], at: 0, read: null, url: '' };
    close.onclick = function () { d.close(); };
    prev.onclick = function () { show(viewer.at - 1); };
    next.onclick = function () { show(viewer.at + 1); };
    d.addEventListener('close', function () { if (viewer.url) URL.revokeObjectURL(viewer.url); viewer.url = ''; stage.replaceChildren(); });
    d.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { e.preventDefault(); show(viewer.at + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); show(viewer.at - 1); }
    });
    d.addEventListener('click', function (e) { if (e.target === d) d.close(); });
    return viewer;
  }
  async function show(i) {
    var v = viewer, list = v.list;
    if (!list.length) return;
    v.at = (i + list.length) % list.length;
    var f = list[v.at], mine = ++seq;
    v.title.textContent = f.name || 'File';
    v.count.textContent = list.length > 1 ? (v.at + 1) + ' of ' + list.length : '';
    v.prev.hidden = v.next.hidden = list.length < 2;
    v.open.hidden = true;
    v.stage.replaceChildren(el('p', 'Opening…', 'hwf-loading'));
    try {
      var dataURL = f.localDataURL || await thumbFor(f, v.read);
      if (mine !== seq) return;
      if (v.url) URL.revokeObjectURL(v.url);
      v.url = dataToBlobURL(dataURL);
      v.open.href = v.url; v.open.hidden = !v.url;
      v.stage.replaceChildren();
      if (/^data:application\/pdf/.test(dataURL)) {
        var frame = el('iframe', null, 'hwf-pdf'); frame.title = f.name || 'PDF file'; frame.src = v.url; v.stage.append(frame);
      } else {
        var img = el('img', null, 'hwf-big'); img.alt = f.name || 'Photo'; img.src = dataURL; v.stage.append(img);
      }
    } catch (e) {
      if (mine === seq) v.stage.replaceChildren(el('p', e.message || 'This file could not be opened.', 'hwf-loading is-error'));
    }
  }
  function openViewer(list, index, read) {
    var v = ensureViewer();
    v.list = list; v.read = read;
    if (!v.d.open) { if (v.d.showModal) v.d.showModal(); else v.d.setAttribute('open', ''); }
    show(index);
    v.close.focus();
  }

  // Sent files are read once per page and kept, so a redraw never fetches them again.
  function thumbFor(f, read) {
    if (!thumbs[f.id]) thumbs[f.id] = read(f.id).then(function (r) { return r.dataURL; }, function (e) { delete thumbs[f.id]; throw e; });
    return thumbs[f.id];
  }
  var observer = root.IntersectionObserver ? new IntersectionObserver(function (entries) {
    entries.forEach(function (e) { if (e.isIntersecting) { observer.unobserve(e.target); if (e.target._load) e.target._load(); } });
  }, { rootMargin: '200px' }) : null;
  // One square tile: a photo thumbnail (loaded when it comes into view) or a PDF icon, plus the name.
  function tile(f, opts) {
    var t = el('div', null, 'hwf-tile' + (opts.pending ? ' pending' : ''));
    var open = el('button', null, 'hwf-thumb'); open.type = 'button';
    open.setAttribute('aria-label', 'Open ' + (f.name || 'file') + ' large');
    var pdf = f.type === 'application/pdf';
    if (pdf) open.append(el('span', '📄', 'hwf-icon'), el('span', 'PDF', 'hwf-kind'));
    else if (f.localDataURL) { var im = el('img'); im.alt = ''; im.src = f.localDataURL; open.append(im); }
    else {
      open.append(el('span', '🖼️', 'hwf-icon'));
      open._load = function () {
        thumbFor(f, opts.read).then(function (u) { var i2 = el('img'); i2.alt = ''; i2.src = u; open.replaceChildren(i2); }, function () { /* tap still tries again */ });
      };
      if (observer) observer.observe(open); else open._load();
    }
    open.onclick = opts.onOpen;
    t.append(open, el('span', f.name || 'File', 'hwf-name'));
    if (opts.onRemove) {
      var x = el('button', '✕', 'hwf-remove'); x.type = 'button';
      x.setAttribute('aria-label', (opts.pending ? 'Take out ' : 'Remove ') + (f.name || 'this file'));
      x.setAttribute(opts.pending ? 'data-files-unpick' : 'data-file-remove', f.id);
      x.setAttribute('data-overlap-ok', 'the small remove button sits on the corner of its own photo');
      x.onclick = opts.onRemove; t.append(x);
    }
    t.setAttribute(opts.pending ? 'data-files-pending' : 'data-file-id', f.id);
    return t;
  }

  // ---- the boy's box ----------------------------------------------------------
  // options: { key, files (already sent), canChange (may send), canRemove (default: canChange), send(body) -> Promise, onSent(), studentName,
  //            handedIn: he handed it in already, so the button says that he can still send more }
  function uploader(options) {
    addStyles();
    var key = String(options.key), sent = (options.files || []).slice();
    var canRemove = options.canRemove === undefined ? options.canChange : options.canRemove;
    var box = el('section', null, 'home-files'); box.setAttribute('data-files-box', key);
    var read = function (fileId) { return options.send({ action: 'fileRead', fileId: fileId }); };
    var feedback = el('p', null, 'conversation-feedback'); feedback.setAttribute('aria-live', 'polite');
    function tell(text, tone) {
      feedback.textContent = text || '';
      feedback.classList.toggle('is-error', tone === 'error');
      feedback.classList.toggle('is-good', tone === 'good');
    }
    function draw() {
      box.replaceChildren();
      var picked = pending[key] || [];
      var head = el('div', null, 'hwf-head');
      head.append(el('strong', '📎 Photos & files', 'hwf-title'));
      if (options.canChange) {
        var input = el('input'); input.type = 'file'; input.multiple = true; input.accept = ACCEPT; input.hidden = true;
        input.setAttribute('data-files-input', key);
        var pick = el('button', options.handedIn ? '📎 Forgot a page? Send more' : '📎 Upload photos/files', 'hwf-pick'); pick.type = 'button'; pick.setAttribute('data-files-pick', key);
        pick.onclick = function () { input.click(); };
        input.onchange = function () { add(input.files); input.value = ''; };
        head.append(pick, input);
        if (root.matchMedia && root.matchMedia('(pointer:coarse)').matches) {
          var cam = el('input'); cam.type = 'file'; cam.accept = 'image/*'; cam.setAttribute('capture', 'environment'); cam.hidden = true;
          var snap = el('button', '📷 Take a photo', 'sec hwf-camera'); snap.type = 'button';
          snap.onclick = function () { cam.click(); };
          cam.onchange = function () { add(cam.files); cam.value = ''; };
          head.append(snap, cam);
        }
        head.append(el('span', 'Photos or PDF · up to 4 MB each · up to ' + MAX_FILES, 'hwf-hint'));
      }
      box.append(head);
      if (picked.length) {
        var ready = el('div', null, 'hwf-ready');
        ready.append(el('strong', 'Check before sending · ' + plural(picked.length, 'file', 'files') + ' (tap ✕ to take one out)', 'hwf-sub'));
        var grid = el('div', null, 'hwf-grid');
        picked.forEach(function (f, i) {
          grid.append(tile(f, { pending: true,
            onOpen: function () { openViewer(picked, i, null); },
            onRemove: function () { picked.splice(i, 1); if (!picked.length) delete pending[key]; tell(''); draw(); } }));
        });
        var actions = el('div', null, 'hwf-actions');
        var go = el('button', 'Send ' + plural(picked.length, 'file', 'files') + ' to my teacher', 'hwf-send'); go.type = 'button';
        go.setAttribute('data-files-send', key);
        var cancel = el('button', 'Cancel', 'sec'); cancel.type = 'button';
        cancel.onclick = function () { delete pending[key]; tell('Nothing was sent.'); draw(); };
        go.onclick = function () { upload(go, cancel); };
        if (sending[key]) { go.disabled = cancel.disabled = true; go.textContent = 'Sending…'; }
        actions.append(go, cancel); ready.append(grid, actions); box.append(ready);
      }
      if (sent.length) {
        box.append(el('strong', (options.canChange ? 'Sent to your teacher · ' : 'You sent · ') + sent.length, 'hwf-sub'));
        var sg = el('div', null, 'hwf-grid');
        sent.forEach(function (f, i) {
          sg.append(tile(f, { read: read, onOpen: function () { openViewer(sent, i, read); },
            onRemove: canRemove ? function (e) { removeSent(f, e.currentTarget); } : null }));
        });
        box.append(sg);
      } else if (!options.canChange) return null;
      box.append(feedback);
      return box;
    }
    async function add(fileList) {
      var files = Array.prototype.slice.call(fileList || []);
      if (!files.length) return;
      var picked = pending[key] || (pending[key] = []);
      var room = MAX_FILES - sent.length - picked.length;
      if (room <= 0) { tell('You can send up to ' + MAX_FILES + ' files for one homework.' + (canRemove ? ' Remove one first.' : ''), 'error'); return; }
      var skipped = files.length > room ? files.length - room : 0;
      files = files.slice(0, room);
      tell('Getting ' + plural(files.length, 'file', 'files') + ' ready…');
      var problems = [];
      for (var i = 0; i < files.length; i++) {
        try { var p = await prepare(files[i]); p.id = 'p' + (++seq); p.localDataURL = p.dataURL; picked.push(p); }
        catch (e) { problems.push(e.message); }
      }
      if (!picked.length) delete pending[key];
      if (skipped) problems.push(plural(skipped, 'file was', 'files were') + ' left out: up to ' + MAX_FILES + ' files for one homework.');
      redrawLive();
      if (problems.length) tellLive(problems.join(' '), 'error');
      else tellLive('Check your ' + (picked.length === 1 ? 'file' : 'files') + ', then press Send.');
    }
    // The page may have redrawn while the picker was open (phones leave the page for the camera).
    function live() { return document.querySelector('[data-files-box="' + key.replace(/"/g, '') + '"]'); }
    function redrawLive() { var b = live(); if (b && b !== box && b._redraw) b._redraw(); else draw(); }
    function tellLive(text, tone) { var b = live(); if (b && b !== box && b._tell) b._tell(text, tone); else tell(text, tone); }
    async function upload(go, cancel) {
      var picked = pending[key] || [];
      if (!picked.length || sending[key]) return;
      sending[key] = true; go.disabled = cancel.disabled = true;
      var total = picked.length, done = 0;
      try {
        while (picked.length) {
          go.textContent = 'Sending ' + (done + 1) + ' of ' + total + '…';
          tell('Sending ' + (done + 1) + ' of ' + total + '…');
          var f = picked[0];
          var r = await options.send({ action: 'fileAdd', name: f.name, dataURL: f.dataURL });
          if (r && r.file) { thumbs[r.file.id] = Promise.resolve(f.dataURL); sent.push(r.file); }
          picked.shift(); done++;
        }
        delete pending[key];
        notices[key] = (done === 1 ? 'Sent to your teacher ✓' : plural(done, 'file', 'files') + ' sent to your teacher ✓');
      } catch (e) {
        notices[key] = (done ? plural(done, 'file', 'files') + ' sent. ' : '') + (e.message || 'The file could not be sent.') + ' Press Send to try again.';
        notices[key + ':error'] = true;
      } finally { sending[key] = false; }
      var note = notices[key], bad = notices[key + ':error'];
      if (options.onSent) { try { await options.onSent(); } catch (e) { /* the next refresh will show it */ } }
      if (live() === box || !live()) { draw(); tell(note, bad ? 'error' : 'good'); delete notices[key]; delete notices[key + ':error']; }
    }
    async function removeSent(f, button) {
      if (!root.confirm('Remove “' + (f.name || 'this file') + '”? Your teacher will not see it any more.')) return;
      button.disabled = true; tell('Removing…');
      try {
        await options.send({ action: 'fileRemove', fileId: f.id });
        sent = sent.filter(function (x) { return x.id !== f.id; });
        notices[key] = 'Removed.';
        if (options.onSent) { try { await options.onSent(); } catch (e) { /* next refresh */ } }
        if (live() === box || !live()) { draw(); tell('Removed.', 'good'); delete notices[key]; }
      } catch (e) { button.disabled = false; tell(e.message || 'Could not remove it.', 'error'); }
    }
    box._redraw = draw; box._tell = tell;
    var out = draw();
    if (out && notices[key]) { tell(notices[key], notices[key + ':error'] ? 'error' : 'good'); delete notices[key]; delete notices[key + ':error']; }
    return out;
  }

  // ---- the teacher's view of one boy's files (null when he sent none) ---------
  // options: { studentName, files, read(fileId) -> Promise<{dataURL}> }
  function gallery(options) {
    addStyles();
    var files = options.files || [];
    if (!files.length) return null;
    var box = el('section', null, 'home-files teacher');
    box.append(el('strong', '📎 Photos & files from ' + (options.studentName || 'this student') + ' · ' + files.length, 'hwf-sub'));
    var grid = el('div', null, 'hwf-grid');
    files.forEach(function (f, i) {
      grid.append(tile(f, { read: options.read, onOpen: function () { openViewer(files, i, options.read); } }));
    });
    box.append(grid, el('p', 'Tap a photo to see it large.', 'hwf-hint'));
    return box;
  }

  var styled = false;
  function addStyles() {
    if (styled || !root.document) return; styled = true;
    var s = document.createElement('style');
    s.textContent = [
      '.home-files{border:1.5px solid #bcd7f2;border-radius:16px;background:#f3f8fe;padding:14px;margin:14px 0}',
      '.hwf-head{display:flex;align-items:center;flex-wrap:wrap;gap:10px}',
      '.hwf-title{color:#1a2744;font-size:16px}',
      '.home-files .hwf-pick{margin:0!important;min-height:54px;padding:12px 22px;border-radius:14px;font-size:18px;font-weight:800}',
      '.home-files .hwf-camera{margin:0!important;min-height:54px;padding:12px 18px;border-radius:14px;font-size:17px;font-weight:800}',
      '.hwf-hint{color:#4b5f7a;font-size:13.5px}',
      '.hwf-sub{display:block;margin:12px 0 6px;color:#1a2744}',
      '.hwf-ready{margin-top:10px;padding:10px;border:2px dashed #4a9eed;border-radius:14px;background:#fff}',
      '.hwf-ready .hwf-sub{margin-top:0}',
      '.hwf-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:10px;max-height:260px;overflow-y:auto;padding:2px}',
      '.hwf-tile{position:relative;display:flex;flex-direction:column;gap:4px;min-width:0}',
      '.home-files .hwf-thumb{display:flex;flex-direction:column;align-items:center;justify-content:center;width:100%;aspect-ratio:1/1;margin:0!important;padding:0!important;border:1.5px solid #c9dbef!important;border-radius:12px!important;background:#fff!important;color:#1a2744!important;overflow:hidden;cursor:zoom-in}',
      '.hwf-thumb img{width:100%;height:100%;object-fit:cover;display:block}',
      '.hwf-icon{font-size:34px;line-height:1}',
      '.hwf-kind{font-size:12px;font-weight:800;color:#c03030}',
      '.hwf-name{font-size:12px;color:#4b5f7a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding-right:2px}',
      '.home-files .hwf-remove{position:absolute;top:4px;right:4px;width:30px;height:30px;min-height:0!important;margin:0!important;padding:0!important;border-radius:50%!important;border:0!important;background:rgba(26,39,68,.85)!important;color:#fff!important;font-size:15px;font-weight:800;line-height:30px;cursor:pointer}',
      '.hwf-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}',
      '.hwf-actions button{margin:0!important;min-height:46px}',
      '.home-files .hwf-send{background:#17834a!important;border-color:#17834a!important;color:#fff!important;font-weight:800}',
      '.home-files.teacher .hwf-hint{margin:6px 0 0}',
      '.hwf-viewer{width:min(96vw,1200px);height:min(94vh,900px);max-width:none;max-height:none;padding:0;border:0;border-radius:16px;background:#111827;color:#fff;overflow:hidden}',
      '.hwf-viewer[open]{display:flex;flex-direction:column}',
      '.hwf-viewer::backdrop{background:rgba(0,0,0,.75)}',
      '.hwf-viewer-bar{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:10px 12px;background:#1f2937}',
      '.hwf-viewer-title{flex:1 1 160px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.hwf-viewer-count{color:#cbd5e1;font-size:14px}',
      '.hwf-viewer-bar button,.hwf-open{margin:0!important;min-height:40px;padding:6px 14px;border-radius:10px;font-weight:700}',
      '.hwf-open{display:inline-flex;align-items:center;color:#bfdbfe;text-decoration:underline}',
      '.hwf-open[hidden],.hwf-viewer-bar button[hidden]{display:none}',
      '.hwf-close{background:#fff!important;color:#111827!important;border:0!important}',
      '.hwf-stage{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;padding:10px}',
      '.hwf-big{max-width:100%;max-height:100%;object-fit:contain;background:#fff;border-radius:6px}',
      '.hwf-pdf{width:100%;height:100%;border:0;background:#fff;border-radius:6px}',
      '.hwf-loading{color:#e5e7eb;font-size:18px}',
      '.hwf-loading.is-error{color:#fca5a5}'
    ].join('\n');
    document.head.append(s);
  }

  // homework-workbook.js uses the same viewer, thumbnails and photo shrinking.
  function remember(id, dataURL) { thumbs[id] = Promise.resolve(dataURL); }
  root.HomeworkFiles = { ACCEPT: ACCEPT, addStyles: addStyles, thumbFor: thumbFor, remember: remember,
    MAX_BYTES: MAX_BYTES, MAX_FILES: MAX_FILES, uploader: uploader, gallery: gallery, busy: busy, prepare: prepare, openViewer: openViewer };
  if (typeof module === 'object' && module.exports) module.exports = root.HomeworkFiles;
})(typeof window !== 'undefined' ? window : globalThis);
