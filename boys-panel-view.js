/* Read-only copy of the 🔒 "What can the boys use?" panel, for the owner's "View as teacher" preview.
   Same look as the real panel (multiplayer/center.js): lock banner, coloured sections, icon + name + Open/Closed badge per item.
   Nothing here can be changed: the badges are disabled and a "Read-only preview" note says so. Keep the CSS in step with center.js. */
(function (root) {
  'use strict';
  // The school's clock (school-clock.js, the server's time), never this computer's own clock.
  function schoolNow() { return root.B3SchoolClock ? root.B3SchoolClock.now() : new Date().getTime(); }
  var IMG = ['class-pointer', 'game-show', 'posuk-practice-scroll', 'mishnayos-practice', 'rashi-letters', 'shorashim', 'chazara', 'gematria', 'halacha', 'yiddish', 'sefer-hamitzvos', 'daily-checklist', 'student-rewards', 'weekly-quiz', 'class-gallery', 'chayus-meter', 'davening', 'homework', 'chavrusa', 'word-bank', 'work-timer', 'class-activities', 'my-island'];
  var ICONS = { 'connect-four': '🔴', 'tic-tac-toe': '❌', 'memory-match': '🃏', 'checkers': '♟️', 'reversi': '⚫', 'bingo': '🎱', 'math-race': '➕', 'set': '🔷', 'ludo': '🎲', 'dominoes': '🁣', 'go-fish': '🐟', 'uno-style': '🂡', 'tag': '🏃', 'manhunt': '🔍', 'rashi-letters': 'אב' };
  var SECTIONS = [['tool', 'Student tools', '#2f80ed'], ['learning', 'Learning Games', '#8b5cf6'], ['recess', 'Recess Games', '#22a447']];
  var CSS = '.bpv-sec{border-radius:16px;margin:0 0 12px;overflow:hidden;border:1px solid #dbe4f0}'
    + '.bpv-sec>h3{margin:0;padding:8px 14px;color:#fff;font-size:20px}'
    + '.bpv-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:8px;padding:8px;background:#f1f5fb}'
    + '.bpv-item{display:flex;align-items:center;gap:10px;background:#fff;border:1px solid #d4deec;border-radius:14px;padding:8px 10px;font-weight:800;font-size:16px;box-shadow:0 1px 2px #0001}'
    + '.bpv-item .bpv-ic{width:34px;text-align:center;font-size:26px;flex:none}.bpv-item .bpv-nm{flex:1;min-width:0}'
    + '.bpv-item .bpv-sw{min-width:72px;border:0;border-radius:16px;color:#fff;font-weight:800;font-size:14px;padding:5px 12px;opacity:.9;cursor:default}'
    + '.bpv-note{margin:8px 16px;padding:6px 12px;border-radius:12px;background:#eef2ff;border:1px solid #c7d2fe;color:#3730a3;font-weight:800;font-size:14px}'
    + '.bpv-banner{display:flex;gap:14px;align-items:center;margin:4px 16px 8px;padding:10px 14px;border-radius:16px;border:2px solid}'
    + '.bpv-banner strong{display:block;font-size:20px;line-height:1.2}.bpv-banner span.s{display:block;font-weight:700;font-size:15px}';
  var settings = null, asked = false;

  function el(tag, text, css) { var n = document.createElement(tag); if (text != null) n.textContent = text; if (css) n.style.cssText = css; return n; }

  function banner(classId, rerender) {
    var core = root.B3ClassLockBar;
    if (!core || ['et', 'wt'].indexOf(classId) < 0) return null;   // only B3 ET / WT have a site-wide lock
    if (!settings && !asked && root.B3SiteSettings && root.B3SiteSettings.readOnce) {
      asked = true;
      root.B3SiteSettings.readOnce().then(function (s) { settings = s; if (rerender) rerender(); }, function () {});
    }
    if (!settings) return null;
    var s = core.summarize(settings, classId, schoolNow());
    var open = s.open && s.state !== 'site-off';
    var box = el('div', null, 'background:' + (s.open ? '#dcfce7' : '#fee2e2') + ';border-color:' + (s.open ? '#86efac' : '#fca5a5'));
    box.className = 'bpv-banner'; box.id = 'classLockBar'; box.setAttribute('data-state', s.state);
    box.appendChild(el('span', s.open ? '🔓' : '🔒', 'font-size:38px;line-height:1;flex:none'));
    var t = el('div'); var h = el('strong'), sub = el('span'); sub.className = 's';
    var until = s.until ? core.clock(s.until) : '';
    var color = s.open ? '#14532d' : '#991b1b'; h.style.color = color; sub.style.color = color;
    if (s.state === 'site-off') { h.textContent = 'The whole school is locked right now'; sub.textContent = 'Only the owner can lift this.'; }
    else if (!s.open) { h.textContent = "Class is locked — boys can't use anything right now"; sub.textContent = s.state === 'locked-manual' ? '(locked by a teacher)' : '(schedule)'; }
    else if (s.state === 'timed-open') { h.textContent = 'Class is open until ' + until; sub.textContent = 'Boys can use what is switched on below.'; }
    else { h.textContent = 'Class is open'; sub.textContent = s.state === 'open' ? '(kept open by a teacher)' : ''; }
    t.append(h, sub); box.appendChild(t);
    void open;
    return box;
  }

  // items: [{id, name, open, section}]; opts: {classId, rerender}
  function render(container, items, opts) {
    opts = opts || {};
    if (!document.getElementById('bpvStyle')) { var st = el('style', CSS); st.id = 'bpvStyle'; document.head.appendChild(st); }
    var wrap = el('div'); wrap.className = 'bpv'; wrap.id = 'boysPanelView';
    var note = el('div', 'Read-only preview: nothing here can be changed.'); note.className = 'bpv-note'; wrap.appendChild(note);
    var b = banner(opts.classId, opts.rerender); if (b) wrap.appendChild(b);
    SECTIONS.forEach(function (sec) {
      var list = items.filter(function (i) { return i.section === sec[0]; });
      if (!list.length) return;
      var box = el('section'); box.className = 'bpv-sec';
      var h = el('h3', sec[1]); h.style.background = sec[2]; h.setAttribute('data-section', sec[0]); box.appendChild(h);
      var grid = el('div'); grid.className = 'bpv-grid';
      list.forEach(function (item) {
        var card = el('div'); card.className = 'bpv-item'; card.setAttribute('data-item', item.id); card.setAttribute('data-open', item.open ? '1' : '0');
        var ic = el('span'); ic.className = 'bpv-ic'; ic.setAttribute('aria-hidden', 'true');
        if (IMG.indexOf(item.id) > -1) { var im = el('img'); im.src = (opts.base || '') + 'assets/item-icons/' + item.id + '.webp'; im.alt = ''; im.width = 34; im.height = 34; ic.appendChild(im); }
        else ic.textContent = ICONS[item.id] || (item.id.indexOf('dreidel') === 0 ? '🪀' : '🎮');
        var nm = el('span', item.name); nm.className = 'bpv-nm';
        var sw = el('button', item.open ? 'Open' : 'Closed'); sw.type = 'button'; sw.disabled = true; sw.className = 'bpv-sw';
        sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', item.open ? 'true' : 'false'); sw.setAttribute('aria-disabled', 'true');
        sw.style.background = item.open ? '#16a34a' : '#8b95a5';
        card.append(ic, nm, sw); grid.appendChild(card);
      });
      box.appendChild(grid); wrap.appendChild(box);
    });
    container.appendChild(wrap);
    return wrap;
  }
  root.B3BoysPanelView = { render: render, IMG: IMG };
})(typeof window !== 'undefined' ? window : globalThis);
