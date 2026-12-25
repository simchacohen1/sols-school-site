/* "Suggest an idea" box for boys. report-bug.js downloads this file only when a boy taps its idea button, and hands over
 * its own helpers (screenshot, sign-in). The boy types his idea and may add a picture of the page; nothing else is taken.
 * The server decides from the sign-in who he is and which class he is in. Only teachers and the owner can read ideas.
 */
(function (win) {
  'use strict';
  var doc = win.document, MAX = 600, MIN = 4;
  var CSS = '#b3-idea-dialog{all:initial;position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483001;display:flex;align-items:center;justify-content:center;background:rgba(15,23,42,.45)}' +
    '#b3-idea-dialog *{box-sizing:border-box;font-family:Arial,Helvetica,sans-serif}' +
    '#b3-idea-dialog .b3id-card{width:min(440px,calc(100vw - 24px));max-height:calc(100vh - 24px);overflow:auto;background:#fff;color:#1f2937;border-radius:16px;padding:16px;box-shadow:0 18px 50px rgba(15,23,42,.35)}' +
    '#b3-idea-dialog h2{margin:0 0 4px;font-size:18px}' +
    '#b3-idea-dialog p{margin:0 0 10px;font-size:13px;color:#475569;line-height:1.35}' +
    '#b3-idea-dialog textarea{display:block;width:100%;height:110px;resize:none;border:1px solid #94a3b8;border-radius:10px;padding:9px 10px;font-size:15px;line-height:1.4;color:#1f2937;background:#fff}' +
    '#b3-idea-dialog textarea:focus{outline:2px solid #2563eb;outline-offset:0}' +
    '#b3-idea-dialog .b3id-row{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 0}' +
    '#b3-idea-dialog button{border:1px solid #cbd5e1;background:#f8fafc;color:#1f2937;border-radius:12px;padding:10px 12px;font-size:14px;font-weight:700;cursor:pointer;min-height:40px}' +
    '#b3-idea-dialog button:hover,#b3-idea-dialog button:focus-visible{background:#e0f2fe;border-color:#38bdf8;outline:none}' +
    '#b3-idea-dialog .b3id-send{background:#166534;border-color:#166534;color:#fff}' +
    '#b3-idea-dialog .b3id-send:hover,#b3-idea-dialog .b3id-send:focus-visible{background:#14532d;border-color:#14532d}' +
    '#b3-idea-dialog button[disabled]{opacity:.55;cursor:default}' +
    '#b3-idea-dialog img{display:block;max-width:100%;max-height:130px;margin:10px 0 0;border:1px solid #cbd5e1;border-radius:8px}' +
    '#b3-idea-dialog .b3id-status{min-height:18px;margin:8px 0 0;font-size:13px;color:#475569}' +
    '#b3-idea-dialog .b3id-err{color:#b91c1c;font-weight:700}' +
    '@media print{#b3-idea-dialog{display:none!important}}';

  function open(o) {
    var el = o.el, shot = '', shooting = false, sending = false, closeTimer = 0;
    if (!doc.getElementById('b3-idea-style')) {
      var style = el('style', { id: 'b3-idea-style' });
      style.textContent = CSS;
      (doc.head || doc.documentElement).appendChild(style);
    }
    var dialog = el('div', { id: 'b3-idea-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'b3id-title', 'data-overlap-ok': 'a box the person opened on purpose' });
    var card = el('div', { class: 'b3id-card' });
    var text = el('textarea', { maxlength: MAX, dir: 'auto', 'aria-label': 'Your idea', placeholder: 'I think it would be good if…' });
    var pic = el('button', { type: 'button', class: 'b3id-pic' }, '📷 Add a picture of this page');
    var cancel = el('button', { type: 'button', class: 'b3id-cancel' }, 'Cancel');
    var go = el('button', { type: 'button', class: 'b3id-send' }, 'Send my idea');
    var status = el('div', { class: 'b3id-status', 'aria-live': 'polite' });
    var row = el('div', { class: 'b3id-row' });
    var img = null;

    function say(message, isError) { status.textContent = message || ''; status.className = 'b3id-status' + (isError ? ' b3id-err' : ''); }
    function close() {
      if (!dialog.parentNode) return;
      win.clearTimeout(closeTimer);
      dialog.parentNode.removeChild(dialog);
      o.onClose();
    }
    function dropPicture() {
      shot = '';
      if (img) { img.parentNode.removeChild(img); img = null; }
      pic.textContent = '📷 Add a picture of this page';
    }
    function buttons() { go.disabled = sending || shooting; pic.disabled = sending || shooting; cancel.disabled = sending; }

    pic.addEventListener('click', function () {
      if (shot) { dropPicture(); say(''); return; }
      shooting = true; buttons(); say('Taking the picture…');
      o.takeShot().then(function (value) {
        shooting = false; buttons();
        if (!value) { say('A picture could not be taken on this page. You can still send your idea.', true); return; }
        shot = value;
        img = el('img', { src: value, alt: 'The picture that will be sent' });
        card.insertBefore(img, row);
        pic.textContent = '✕ Remove the picture';
        say('');
      });
    });

    function send() {
      if (sending || shooting) return;
      if (text.value.trim().length < MIN) { say('Please type your idea first.', true); text.focus(); return; }
      sending = true; buttons(); say('Sending…');
      o.getToken().then(function (auth) {
        if (!auth.token) return { ok: false, data: { error: 'Sign in first, then send your idea.' } };
        return win.fetch(o.url, {
          method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + auth.token },
          body: JSON.stringify({ action: 'idea-submit', text: text.value, page: o.page, screenshot: shot })
        }).then(function (res) { return res.json().catch(function () { return {}; }).then(function (data) { return { ok: res.ok, data: data }; }); });
      }).then(function (res) {
        sending = false; buttons();
        if (!res.ok) { say(res.data.error || 'It could not be sent. Please try again.', true); return; }
        card.textContent = '';
        card.appendChild(el('h2', {}, 'Thank you!'));
        card.appendChild(el('p', {}, 'Your idea was sent.'));
        var ok = el('button', { type: 'button', class: 'b3id-send' }, 'Close');
        ok.addEventListener('click', close);
        card.appendChild(ok);
        ok.focus();
        closeTimer = win.setTimeout(close, 3500);
      }).catch(function () { sending = false; buttons(); say('It could not be sent. Check the internet and try again.', true); });
    }

    go.addEventListener('click', send);
    cancel.addEventListener('click', close);
    // What he types stays in this box: a game underneath must not take the letters as moves. A stray Escape or a tap beside the
    // box never throws away words he already typed.
    ['keydown', 'keyup', 'keypress'].forEach(function (type) {
      dialog.addEventListener(type, function (ev) {
        ev.stopPropagation();
        if (type === 'keydown' && ev.key === 'Escape' && !sending && !text.value.trim()) close();
      });
    });
    dialog.addEventListener('click', function (ev) { if (ev.target === dialog && !sending && !text.value.trim()) close(); });

    card.appendChild(el('h2', { id: 'b3id-title' }, '💡 Suggest an idea'));
    card.appendChild(el('p', {}, 'What would make this site better? Only teachers read it. Your name and class are sent with it.'));
    card.appendChild(text);
    row.appendChild(pic); row.appendChild(cancel); row.appendChild(go);
    card.appendChild(row);
    card.appendChild(status);
    dialog.appendChild(card);
    doc.body.appendChild(dialog);
    text.focus();
  }

  win.B3SuggestIdea = { open: open };
})(window);
