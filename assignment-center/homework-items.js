/* Homework checklist items (shared by teacher.html and student.html).
   One homework can hold several items. Each item is an activity plus its exact
   details, e.g. Posuk Practice, Bereishis perek 18, pesukim 12-14. Students open
   an item in the real activity in "homework mode" (see homework-mode.js); the
   activity reports back when the item is done.
   The server re-checks everything (backend/functions/homework-items-core.cjs). */
(function (root) {
  'use strict';
  var MAX_ITEMS = 12;
  var TYPES = {
    posuk: { name: 'Posuk Practice', icon: '📖', url: '../record_pesukim/student.html' },
    mishnayos: { name: 'Mishnayos', icon: '📚', url: '../record-mishnayos/student.html' },
    rashiLetters: { name: 'Rashi Letters', icon: '🔤', url: '../rashi-letters/student.html' },
    chazara: { name: 'Chazara', icon: '🔁', url: '../chazara/index.html' },
    shorashim: { name: 'Shorashim', icon: '🌱', url: '../shorashim/revamp/index.html' },
    weeklyQuiz: { name: 'Quiz Center', icon: '❓', url: '../weekly-quiz/index.html' },
    workbook: { name: 'Workbook', icon: '📒', url: '' },
    other: { name: 'Other', icon: '⭐', url: '' }
  };
  // The order teachers see on Create Assignment.
  var ORDER = ['posuk', 'mishnayos', 'workbook', 'rashiLetters', 'shorashim', 'weeklyQuiz', 'chazara', 'other'];
  var SEFORIM = [['Bereishis', 'בראשית'], ['Shemos', 'שמות'], ['Vayikra', 'ויקרא'], ['Bamidbar', 'במדבר'], ['Devarim', 'דברים']];
  var SKILLS = [['reading', 'Reading'], ['translate', 'Translate'], ['understand', 'Understand']];
  var RASHI = [['zayin', 'ז'], ['bet', 'בּ / ב'], ['tsadi', 'צ'], ['alef', 'א'], ['tsadisofit', 'ץ'], ['memsofit', 'ם'],
    ['shin', 'שׁ / שׂ'], ['samech', 'ס'], ['finalreview', 'שׁ / שׂ review']];

  // ---- workbook pages: [31, 32, 33] <-> "31–33" ----
  var WORKBOOK_PAGES_MAX = 20;
  function parsePages(text) {
    var out = [], parts = String(text || '').replace(/pages?|pg\.?/gi, ' ').replace(/\s*(?:[-\u2010-\u2015]|\bto\b)\s*/gi, '-').split(/[\s,;&+]+|\band\b/i).filter(Boolean);
    if (!parts.length) throw new Error('Write the pages, for example 31-33.');
    parts.forEach(function (p) {
      var m = /^(\d{1,3})(?:-(\d{1,3}))?$/.exec(p);
      if (!m || !Number(m[1])) throw new Error('Write the pages like this: 31-33, or 31, 35.');
      var from = Number(m[1]), to = m[2] ? Number(m[2]) : from;
      if (to < from) throw new Error('The last page must come after the first.');
      for (var n = from; n <= to; n++) if (out.indexOf(n) === -1) out.push(n);
    });
    if (out.length > WORKBOOK_PAGES_MAX) throw new Error('Choose ' + WORKBOOK_PAGES_MAX + ' pages or fewer.');
    return out.sort(function (a, b) { return a - b; });
  }
  function pagesText(pages) {
    var runs = [];
    (pages || []).forEach(function (n) { var r = runs[runs.length - 1]; if (r && r[1] === n - 1) r[1] = n; else runs.push([n, n]); });
    return runs.map(function (r) { return r[0] === r[1] ? String(r[0]) : r[0] + '\u2013' + r[1]; }).join(', ');
  }
  function pagesLabel(pages) { return (pages.length === 1 ? 'page ' : 'pages ') + pagesText(pages); }
  // The pages of a workbook item; empty for every other item and for old "Workbook page" items.
  function pagesOf(item) { var d = item && item.type === 'workbook' && item.details; return d && Array.isArray(d.pages) ? d.pages : []; }
  // The files sent for one page, newest first.
  function pageFiles(files, itemId, page) {
    return (files || []).filter(function (f) { return f.itemId === itemId && (f.pages || []).indexOf(page) !== -1; })
      .sort(function (a, b) { return (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0); });
  }
  // { sent, total } over every workbook page of an assignment, or null when it has none.
  function pagesSent(items, files) {
    var out = { sent: 0, total: 0 };
    (items || []).forEach(function (item) { pagesOf(item).forEach(function (p) { out.total++; if (pageFiles(files, item.id, p).length) out.sent++; }); });
    return out.total ? out : null;
  }

  function el(tag, text, cls) {
    var n = document.createElement(tag);
    if (text !== undefined && text !== null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }
  function hebNum(n) {
    n = Number(n);
    var ones = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'], tens = ['', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'], hundreds = ['', 'ק', 'ר', 'ש', 'ת'];
    var s = (hundreds[Math.floor(n / 100)] || ''), r = n % 100;
    s += r === 15 ? 'טו' : r === 16 ? 'טז' : (tens[Math.floor(r / 10)] || '') + (ones[r % 10] || '');
    return s.length === 1 ? s + '׳' : s.slice(0, -1) + '״' + s.slice(-1);
  }
  // Keeps Hebrew pieces from scrambling the English around them (Unicode first-strong isolate).
  function iso(text) { return '\u2068' + text + '\u2069'; }
  function lookup(list, key) { for (var i = 0; i < list.length; i++) if (list[i][0] === key) return list[i][1]; return key; }
  function rangeText(d) {
    return iso('פרק ' + hebNum(d.perek)) + ' · ' + (d.to && d.to !== d.from
      ? 'pesukim ' + iso(hebNum(d.from) + '–' + hebNum(d.to)) + ' (' + d.from + '–' + d.to + ')'
      : 'posuk ' + iso(hebNum(d.from)) + ' (' + d.from + ')');
  }
  // One line a teacher or student can read, e.g. "Bereishis · פרק י״ח · pesukim י״ב–י״ד (12–14) · Reading, Translate".
  function describe(item) {
    var d = (item && item.details) || {};
    if (item.type === 'posuk' && d.perek) {
      return (d.sefer || 'Bereishis') + ' · ' + rangeText(d) + ' · ' + (d.skills || ['reading']).map(function (s) { return lookup(SKILLS, s); }).join(', ');
    }
    if (item.type === 'chazara' && d.perek) return rangeText(d) + ' · ' + (d.times > 1 ? d.times + ' times each' : 'once each');
    if (item.type === 'mishnayos' && d.perek) return d.masechta + ' · perek ' + d.perek + ' · ' + (d.to && d.to !== d.from ? 'mishnayos ' + d.from + '–' + d.to : 'mishna ' + d.from);
    if (item.type === 'weeklyQuiz' && d.quizTitle) return d.quizTitle;
    if (pagesOf(item).length) return iso(d.workbook) + ' · ' + pagesLabel(d.pages);
    if (item.type === 'rashiLetters' && d.letters && d.letters.length) return 'Letters: ' + d.letters.map(function (l) { return iso(lookup(RASHI, l)); }).join('  ');
    return '';
  }
  // Name of the parsha a perek belongs to when it is only in one parsha (Bereishis 18 is Vayeira); otherwise the sefer.
  function parshaFor(sefer, perek) {
    var books = root.B3ChumashParshiyos || [], found = [];
    books.forEach(function (b) { if (b.name !== sefer) return; b.parshiyos.forEach(function (p) { if (p.perakim.indexOf(Number(perek)) !== -1) found.push(p.name); }); });
    return found.length === 1 ? found[0] : sefer;
  }
  function span(d) { return d.perek + ':' + d.from + (d.to && d.to !== d.from ? '\u2013' + d.to : ''); }
  // Short plain line for one item, e.g. "Posuk Practice: Vayeira 18:1\u20135".
  function shortLine(item) {
    var d = item.details || {}, t = title(item);
    if (item.type === 'posuk' && d.perek) return t + ': ' + parshaFor(d.sefer || 'Bereishis', d.perek) + ' ' + span(d);
    if (item.type === 'chazara' && d.perek) return t + ': ' + span(d);
    if (item.type === 'mishnayos' && d.perek) return t + ': ' + d.masechta + ' ' + span(d);
    if (item.type === 'rashiLetters' && d.letters && d.letters.length) return t + ': ' + d.letters.map(function (l) { return lookup(RASHI, l); }).join(', ');
    if (item.type === 'weeklyQuiz' && d.quizTitle) return t + ': ' + d.quizTitle;
    if (pagesOf(item).length) return t + ': ' + pagesLabel(d.pages);
    if (item.type === 'other' && item.note) return t + ': ' + item.note;
    return t;
  }
  var SUBJECTS = { posuk: 'Chumash', chazara: 'Chumash', rashiLetters: 'Chumash', mishnayos: 'Mishnayos', shorashim: 'Shorashim', weeklyQuiz: 'Quiz Center' };
  // Name, subject and instructions filled in from the chosen activities and parts. The teacher's note is added to the instructions.
  function autoText(list, note) {
    list = list || [];
    var lines = list.map(shortLine), name = lines.length > 2 ? lines.slice(0, 2).join(' + ') + ' + ' + (lines.length - 2) + ' more' : lines.join(' + ');
    if (name.length > 120) name = name.slice(0, 117) + '\u2026';
    var subjects = []; list.forEach(function (i) { var s = SUBJECTS[i.type] || ''; if (subjects.indexOf(s) === -1) subjects.push(s); });
    // The name stays short; the instructions also say which workbook.
    var details = list.map(function (i, n) { return '\u2022 ' + lines[n] + (pagesOf(i).length ? ' (' + i.details.workbook + ')' : ''); }).join('\n');
    if (note && note.trim()) details += (details ? '\n\n' : '') + note.trim();
    return { title: name, subject: subjects.length === 1 ? subjects[0] : '', details: details.slice(0, 1200) };
  }
  function title(item) { var t = TYPES[item.type]; return t ? t.name : 'Activity'; }

  // Link that opens the real activity in homework mode at the assigned spot.
  function itemUrl(assignment, item, base) {
    var t = TYPES[item.type];
    if (!t || !t.url) return '';
    var u = new URL(t.url, base || root.location.href), d = item.details || {}, p = u.searchParams;
    p.set('hw', assignment.id); p.set('hwItem', item.id);
    p.set('hwTitle', String(assignment.title || '').slice(0, 80));
    if (assignment.assignedAt != null) p.set('hwSince', String(assignment.assignedAt));
    if (item.type === 'posuk') {
      p.set('sefer', d.sefer || 'Bereishis'); p.set('perek', d.perek); p.set('posuk', d.from);
      if (d.to && d.to > d.from) p.set('endPosuk', d.to);
      var skills = d.skills && d.skills.length ? d.skills : ['reading'];
      p.set('hwSkills', skills.join(','));
      p.set('tab', skills[0] === 'understand' ? 'comprehension' : skills[0]);
    } else if (item.type === 'chazara') {
      p.set('hwPerek', d.perek); p.set('hwFrom', d.from); p.set('hwTo', d.to || d.from); p.set('hwTimes', d.times || 1);
    } else if (item.type === 'mishnayos') {
      p.set('hwMasechta', d.masechtaKey || d.masechta); p.set('hwPerek', d.perek); p.set('hwFrom', d.from); p.set('hwTo', d.to || d.from);
    } else if (item.type === 'weeklyQuiz') {
      if (d.quizId) p.set('hwQuiz', d.quizId);
    } else if (item.type === 'rashiLetters') {
      p.set('hwLetters', (d.letters || []).join(','));
    }
    return u.href;
  }

  function addStyles() {
    if (document.getElementById('homework-items-styles')) return;
    var s = document.createElement('style'); s.id = 'homework-items-styles';
    s.textContent = [
      '.hwi-chips{display:flex;flex-wrap:wrap;gap:8px;margin:6px 0 10px}',
      '.hwi-chip{margin:0!important;min-height:46px;padding:10px 16px!important;border-radius:999px!important;font-size:16px!important;background:#fff!important;color:#1a2744!important;border:2px solid #b8d8f7!important}',
      '.hwi-chip:hover{background:#e8f3fd!important;border-color:#4a9eed!important}',
      '.hwi-chip[hidden]{display:none}',
      '.hwi-link{margin:6px 12px 0 0!important;padding:0!important;min-height:0!important;background:none!important;border:0!important;color:#1f5f9e!important;font-size:14px!important;font-weight:700;text-decoration:underline}',
      '.hwi-addname{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}',
      '.hwi-addname input{flex:1 1 200px;width:auto}',
      '.hwi-addname button{margin:0!important}',
      '.hwi-addname[hidden],.hwi-link[hidden]{display:none}',
      '.hwi-wait{color:#7b5700;font-size:14px;font-weight:700}',
      '.hwi-list{list-style:none;margin:10px 0;padding:0;display:grid;gap:8px}',
      '.hwi-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;border:1.5px solid #d6e4f5;border-radius:12px;padding:10px 12px;background:#fff}',
      '.hwi-row.done{background:#f0fbf4;border-color:#8fd8ac}',
      '.hwi-num{flex:none;width:28px;height:28px;border-radius:50%;display:grid;place-items:center;background:#e8f0fb;color:#1f4f8a;font-weight:800}',
      '.hwi-row.done .hwi-num{background:#1f9d55;color:#fff}',
      '.hwi-main{flex:1 1 200px;min-width:0}',
      '.hwi-main strong{display:block}',
      '.hwi-main small{display:block;color:#5b6b80;font-size:14px;line-height:1.4;overflow-wrap:anywhere}',
      '.hwi-main small.hwi-left{color:#8a5a00;font-weight:700}',
      '.hwi-main em{display:block;color:#7b5700;font-style:normal;font-size:14px}',
      '.hwi-tools{display:flex;gap:6px;flex-wrap:wrap}',
      '.hwi-tools button{margin:0;padding:6px 10px;min-height:36px;font-size:14px}',
      '.hwi-editor{border:2px solid #7fb2ef;border-radius:14px;padding:14px;background:#f6faff;margin-top:10px;display:grid;gap:10px}',
      '.hwi-editor label{font-weight:700;margin:0}',
      '.hwi-editor .hwi-grid label{margin-bottom:6px}', // room for the yellow ring around the box in use
      '.hwi-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:10px}',
      '.hwi-checks{display:flex;flex-wrap:wrap;gap:8px}',
      '.hwi-checks label{display:inline-flex;align-items:center;gap:6px;border:1.5px solid #d6e4f5;border-radius:10px;padding:6px 10px;background:#fff;font-weight:600;cursor:pointer}',
      '.hwi-checks input{width:auto;margin:0}',
      '.hwi-letter{font-size:20px;direction:rtl}',
      '.hwi-empty{color:#5b6b80;border:2px dashed #d6e4f5;border-radius:12px;padding:12px;text-align:center}',
      '.hwi-msg{color:#b42318;font-weight:700;min-height:1em}',
      '.hwi-open{display:inline-flex;align-items:center;justify-content:center;min-height:42px;padding:8px 16px;border-radius:11px;background:#1d63c9;color:#fff;font-weight:800;text-decoration:none}',
      '.hwi-open.again{background:#e8f0fb;color:#1f4f8a}',
      '.hwi-progress{display:inline-block;margin-left:6px;padding:1px 8px;border-radius:999px;background:#e8f0fb;color:#1f4f8a;font-size:12px;font-weight:800}',
      '.hwi-progress.all{background:#dcf5e5;color:#13643a}'
    ].join('\n');
    document.head.append(s);
  }

  // ---------- Teacher: build, edit, reorder and remove items ----------
  // options.chips: show one tap-to-add button per activity (the simple Create Assignment screen).
  // options.loaders: { mishnayos(): Promise<[{key, english, hebrew}]>, mishnayosCounts(key): Promise<[mishnayos per perek]>,
  //                    weeklyQuiz(): Promise<[{id, title}]>,
  //                    workbooks(): [names], saveWorkbook({add|remove}): Promise<[names]> }  (all optional)
  // options.available(type): false hides that activity's button (an older server that does not know it yet).
  function builder(container, options) {
    addStyles();
    options = options || {};
    var items = [], editing = -1, loaders = options.loaders || {}, chipMode = !!options.chips;
    var chipRow = el('div', null, 'hwi-chips'), list = el('ol', null, 'hwi-list'), editorBox = el('div'), msg = el('p', null, 'hwi-msg');
    var add = el('button', '＋ Add an item', 'sec'); add.type = 'button';
    msg.setAttribute('aria-live', 'polite');
    chipRow.setAttribute('role', 'group'); chipRow.setAttribute('aria-label', 'Choose an activity');
    container.replaceChildren(chipRow, list, editorBox, add, msg);
    chipRow.hidden = !chipMode; add.hidden = chipMode;
    function changed() { render(); if (options.onChange) options.onChange(items.slice()); }
    function quickAdd(type) {
      if (editing !== -1) { msg.textContent = 'Finish the part you are adding first, or press Cancel.'; return; }
      if (items.length >= MAX_ITEMS) { msg.textContent = 'You can add up to ' + MAX_ITEMS + ' parts.'; return; }
      msg.textContent = '';
      if (type === 'shorashim') { items.push({ type: 'shorashim', details: {} }); changed(); return; }
      openEditor(-1, type);
    }
    ORDER.forEach(function (k) {
      var b = el('button', TYPES[k].icon + ' ' + TYPES[k].name, 'hwi-chip'); b.type = 'button'; b.dataset.activity = k;
      b.onclick = function () { quickAdd(k); };
      chipRow.append(b);
    });
    function render() {
      chipRow.querySelectorAll('[data-activity]').forEach(function (b) { b.hidden = !!options.available && !options.available(b.dataset.activity); });
      list.replaceChildren();
      if (!items.length) list.append(el('li', chipMode ? 'Tap an activity above to add it.' : 'No items yet. Add the first thing students should do.', 'hwi-empty'));
      items.forEach(function (item, i) {
        var row = el('li', null, 'hwi-row'), main = el('div', null, 'hwi-main'), tools = el('div', null, 'hwi-tools');
        row.append(el('span', String(i + 1), 'hwi-num'));
        main.append(el('strong', (TYPES[item.type] ? TYPES[item.type].icon + ' ' : '') + title(item)));
        var line = describe(item); if (line) main.append(el('small', line));
        if (item.note) main.append(el('em', item.note));
        function tool(text, label, fn, disabled) { var b = el('button', text, 'sec'); b.type = 'button'; b.setAttribute('aria-label', label); b.disabled = !!disabled; b.onclick = fn; tools.append(b); }
        tool('↑', 'Move item ' + (i + 1) + ' up', function () { var x = items[i]; items[i] = items[i - 1]; items[i - 1] = x; changed(); }, i === 0);
        tool('↓', 'Move item ' + (i + 1) + ' down', function () { var x = items[i]; items[i] = items[i + 1]; items[i + 1] = x; changed(); }, i === items.length - 1);
        if (item.type !== 'shorashim') tool('Edit', 'Edit item ' + (i + 1), function () { openEditor(i); });
        tool('Remove', 'Remove item ' + (i + 1), function () { items.splice(i, 1); if (editing === i) closeEditor(); changed(); });
        row.append(main, tools); list.append(row);
      });
      add.hidden = chipMode || editing !== -1 || items.length >= MAX_ITEMS;
    }
    function closeEditor() { editing = -1; editorBox.replaceChildren(); msg.textContent = ''; render(); }
    function field(labelText, input) { var w = el('div'), l = el('label', labelText); var id = 'hwi-' + Math.random().toString(36).slice(2); input.id = id; l.htmlFor = id; w.append(l, input); return w; }
    function number(value, min, max) { var i = el('input'); i.type = 'number'; i.min = min; i.max = max; i.inputMode = 'numeric'; if (value != null) i.value = value; return i; }
    function openEditor(index, forcedType) {
      editing = index;
      var start = index >= 0 ? items[index] : { type: forcedType || 'posuk', details: {} };
      var box = el('div', null, 'hwi-editor'), detailBox = el('div');
      var type = el('select');
      ORDER.forEach(function (k) { var o = el('option', TYPES[k].icon + ' ' + TYPES[k].name); o.value = k; type.append(o); });
      if (ORDER.indexOf(start.type) === -1) { var legacy = el('option', TYPES[start.type] ? TYPES[start.type].name : start.type); legacy.value = start.type; type.append(legacy); }
      type.value = start.type;
      if (chipMode) box.append(el('strong', (TYPES[start.type] ? TYPES[start.type].icon + ' ' : '') + title(start) + (index >= 0 ? ' — change' : '')), detailBox);
      else { box.append(el('strong', index >= 0 ? 'Change item ' + (index + 1) : 'New item'), field('Activity', type), detailBox); }
      var note = el('input'); note.maxLength = 200; note.value = start.note || '';
      var noteWrap = null;
      var read = function () { return {}; };
      function showNote() {
        if (noteWrap) noteWrap.remove();
        noteWrap = null;
        if (chipMode && type.value !== 'other') return;
        var required = type.value === 'other';
        note.placeholder = required ? 'For example: Finish page 12 in the workbook' : 'Optional: a short instruction for this item';
        noteWrap = field(required ? 'What should he do?' : 'Note for students (optional)', note);
        detailBox.after(noteWrap);
      }
      function drawDetails() {
        detailBox.replaceChildren();
        var d = type.value === start.type ? (start.details || {}) : {};
        if (type.value === 'posuk' || type.value === 'chazara') {
          var grid = el('div', null, 'hwi-grid'), sefer = null;
          if (type.value === 'posuk') {
            sefer = el('select');
            SEFORIM.forEach(function (s) { var o = el('option', s[0] + ' · ' + s[1]); o.value = s[0]; sefer.append(o); });
            sefer.value = d.sefer || 'Bereishis';
            grid.append(field('Sefer', sefer));
          }
          var perek = number(d.perek, 1, 150), from = number(d.from, 1, 200), to = number(d.to, 1, 200);
          perek.placeholder = 'e.g. 18'; from.placeholder = 'e.g. 12'; to.placeholder = 'same';
          grid.append(field('Perek', perek), field('From posuk', from), field('To posuk', to));
          detailBox.append(grid);
          var hint = el('small', '', 'muted'); detailBox.append(hint);
          var hintNow = function () { hint.textContent = perek.value && from.value ? 'Students will see: ' + rangeText({ perek: +perek.value, from: +from.value, to: +(to.value || from.value) }) : ''; };
          [perek, from, to].forEach(function (i) { i.addEventListener('input', hintNow); }); hintNow();
          var extra = null;
          if (type.value === 'posuk') {
            extra = el('div', null, 'hwi-checks'); extra.setAttribute('role', 'group'); extra.setAttribute('aria-label', 'What to practice');
            var chosen = d.skills && d.skills.length ? d.skills : ['reading'];
            SKILLS.forEach(function (s) { var l = el('label'), c = el('input'); c.type = 'checkbox'; c.value = s[0]; c.checked = chosen.indexOf(s[0]) !== -1; l.append(c, document.createTextNode(s[1])); extra.append(l); });
            detailBox.append(el('label', 'What to practice'), extra);
          } else {
            var times = number(d.times || 1, 1, 5);
            detailBox.append(field('How many times for each posuk', times));
            extra = times;
          }
          read = function () {
            var out = { perek: Number(perek.value), from: Number(from.value), to: Number(to.value || from.value) };
            if (!out.perek) throw new Error('Choose a perek.');
            if (!out.from) throw new Error('Choose the first posuk.');
            if (out.to < out.from) throw new Error('The last posuk must come after the first.');
            if (out.to - out.from > 39) throw new Error('Choose 40 pesukim or fewer in one item.');
            if (sefer) {
              out.sefer = sefer.value;
              out.skills = Array.prototype.filter.call(extra.querySelectorAll('input'), function (c) { return c.checked; }).map(function (c) { return c.value; });
              if (!out.skills.length) throw new Error('Choose at least one thing to practice.');
            } else out.times = Math.max(1, Math.min(5, Number(extra.value) || 1));
            return out;
          };
        } else if (type.value === 'mishnayos') {
          var mas = el('select'), mperek = number(d.perek, 1, 60), mfrom = number(d.from, 1, 60), mto = number(d.to, 1, 60), mText = el('input');
          var mgrid = el('div', null, 'hwi-grid'), mhint = el('small', '', 'muted'), catalog = null, counts = null;
          mText.maxLength = 40; mText.placeholder = 'e.g. Berachos'; mText.value = d.masechta || '';
          mperek.placeholder = 'e.g. 2'; mfrom.placeholder = 'e.g. 1'; mto.placeholder = 'same';
          var masBox = el('div'); masBox.append(field('Masechta', mText));
          mgrid.append(field('Perek', mperek), field('From mishna', mfrom), field('To mishna', mto));
          detailBox.append(masBox, mgrid, mhint);
          var mHint = function () {
            var n = counts && counts[(+mperek.value || 0) - 1];
            mhint.textContent = n ? 'This perek has ' + n + ' mishnayos.' : '';
          };
          var loadCounts = function () {
            counts = null; mHint();
            var entry = catalog && catalog.find(function (c) { return c.english === mas.value; });
            if (entry && loaders.mishnayosCounts) loaders.mishnayosCounts(entry.key).then(function (c) { counts = c; mHint(); }).catch(function () {});
          };
          if (loaders.mishnayos) loaders.mishnayos().then(function (all) {
            if (!all || !all.length || !masBox.isConnected) return;
            catalog = all; mas.replaceChildren();
            all.forEach(function (c) { var o = el('option', c.english + (c.hebrew ? ' · ' + c.hebrew : '')); o.value = c.english; mas.append(o); });
            mas.value = all.some(function (c) { return c.english === d.masechta; }) ? d.masechta : all[0].english;
            masBox.replaceChildren(field('Masechta', mas));
            mas.addEventListener('change', loadCounts); loadCounts();
          }).catch(function () { /* the typed field stays */ });
          mperek.addEventListener('input', mHint);
          read = function () {
            var out = { masechta: (catalog ? mas.value : mText.value).trim(), perek: Number(mperek.value), from: Number(mfrom.value), to: Number(mto.value || mfrom.value) };
            if (!out.masechta) throw new Error('Choose a masechta.');
            if (!out.perek) throw new Error('Choose a perek.');
            if (!out.from) throw new Error('Choose the first mishna.');
            if (out.to < out.from) throw new Error('The last mishna must come after the first.');
            if (out.to - out.from > 39) throw new Error('Choose 40 mishnayos or fewer in one item.');
            var n = counts && counts[out.perek - 1];
            if (counts && !n) throw new Error('That masechta has no perek ' + out.perek + '.');
            if (n && out.to > n) throw new Error('That perek only has ' + n + ' mishnayos.');
            return out;
          };
        } else if (type.value === 'weeklyQuiz') {
          var quizSel = el('select'), quizBox = el('div'), quizzes = null;
          quizBox.append(el('small', 'Loading quizzes…', 'muted')); detailBox.append(quizBox);
          if (loaders.weeklyQuiz) loaders.weeklyQuiz().then(function (all) {
            if (!quizBox.isConnected) return;
            quizzes = all || [];
            if (!quizzes.length) { quizBox.replaceChildren(el('small', 'No quizzes were found. Boys will open the Quiz Center and do the current one.', 'muted')); return; }
            quizSel.replaceChildren(); quizzes.forEach(function (q) { var o = el('option', q.title || q.id); o.value = q.id; quizSel.append(o); });
            if (d.quizId && quizzes.some(function (q) { return q.id === d.quizId; })) quizSel.value = d.quizId;
            quizBox.replaceChildren(field('Which quiz', quizSel));
          }).catch(function () { quizBox.replaceChildren(el('small', 'Quizzes could not load. Boys will open the Quiz Center and do the current one.', 'muted')); });
          else quizBox.replaceChildren(el('small', 'Boys will open the Quiz Center and do the current one.', 'muted'));
          read = function () {
            if (!quizzes || !quizzes.length || !quizSel.value) return {};
            var q = quizzes.find(function (x) { return x.id === quizSel.value; });
            return { quizId: quizSel.value, quizTitle: (q && q.title) || '' };
          };
        } else if (type.value === 'workbook') {
          var names = (loaders.workbooks ? loaders.workbooks() : []).slice(), book = el('select'), pagesIn = el('input'), phint = el('small', '', 'muted');
          if (d.workbook && names.indexOf(d.workbook) === -1) names.push(d.workbook);
          var fillBooks = function (pick) {
            book.replaceChildren();
            if (!names.length) { var none = el('option', 'Add a workbook name first'); none.value = ''; book.append(none); }
            names.forEach(function (n) { var o = el('option', n); o.value = n; book.append(o); });
            book.value = names.indexOf(pick) !== -1 ? pick : names[0] || '';
            dropName.hidden = !names.length;
          };
          var newName = el('input'), saveName = el('button', 'Save name', 'sec'), addRow = el('div', null, 'hwi-addname');
          var showAdd = el('button', '＋ Add a workbook name', 'hwi-link'), dropName = el('button', 'Remove this name', 'hwi-link');
          saveName.type = showAdd.type = dropName.type = 'button';
          newName.maxLength = 60; newName.placeholder = 'e.g. B3 Vayeira Workbook 1'; newName.setAttribute('aria-label', 'New workbook name');
          addRow.append(newName, saveName); addRow.hidden = true;
          showAdd.hidden = !loaders.saveWorkbook;
          showAdd.onclick = function () { addRow.hidden = !addRow.hidden; if (!addRow.hidden) newName.focus(); };
          var changeNames = async function (change, button, pick) {
            button.disabled = true; msg.textContent = '';
            try { names = await loaders.saveWorkbook(change); fillBooks(pick); return true; }
            catch (e) { msg.textContent = e.message; return false; }
            finally { button.disabled = false; }
          };
          saveName.onclick = async function () {
            var want = newName.value.trim().replace(/\s+/g, ' ');
            if (!want) { msg.textContent = 'Write the name of the workbook.'; newName.focus(); return; }
            if (!await changeNames({ add: want }, saveName, want)) return;
            var kept = names.find(function (n) { return n.toLowerCase() === want.toLowerCase(); });
            if (kept) book.value = kept;
            newName.value = ''; addRow.hidden = true; pagesIn.focus();
          };
          newName.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); saveName.click(); } });
          dropName.onclick = function () {
            if (book.value && root.confirm('Take “' + book.value + '” off this class’s list? Homework you already gave stays as it is.')) changeNames({ remove: book.value }, dropName, '');
          };
          fillBooks(d.workbook);
          if (!loaders.saveWorkbook) dropName.hidden = true;
          pagesIn.placeholder = 'e.g. 31-33'; pagesIn.maxLength = 80; pagesIn.value = pagesText(d.pages);
          var bookGrid = el('div', null, 'hwi-grid'); bookGrid.append(field('Workbook', book), field('Pages', pagesIn));
          detailBox.append(bookGrid, showAdd, dropName, addRow, phint);
          var pageHint = function () {
            var list = [];
            try { list = parsePages(pagesIn.value); } catch (e) { /* said when he presses Add */ }
            phint.textContent = list.length ? 'Boys send a photo or file of ' + (list.length === 1 ? 'page ' + list[0] : 'each page: ' + list.join(', ')) + '. You check them.' : 'Boys send a photo or file of each page. You check them.';
          };
          pagesIn.addEventListener('input', pageHint); pageHint();
          read = function () {
            // An old "Workbook page" item (only a note) can be saved again as it was.
            if (index >= 0 && start.type === 'workbook' && !pagesOf(start).length && !pagesIn.value.trim()) return {};
            if (!addRow.hidden && newName.value.trim()) throw new Error('Press “Save name” first, so the new workbook is on your list.');
            if (!book.value) throw new Error('Add the name of the workbook first.');
            return { workbook: book.value, pages: parsePages(pagesIn.value) };
          };
        } else if (type.value === 'rashiLetters') {
          var checks = el('div', null, 'hwi-checks'), have = d.letters || [];
          checks.setAttribute('role', 'group'); checks.setAttribute('aria-label', 'Which letters');
          RASHI.forEach(function (r) { var l = el('label'), c = el('input'); c.type = 'checkbox'; c.value = r[0]; c.checked = have.indexOf(r[0]) !== -1; l.append(c, el('span', r[1], 'hwi-letter')); checks.append(l); });
          detailBox.append(el('label', 'Which letters'), checks);
          read = function () {
            var letters = Array.prototype.filter.call(checks.querySelectorAll('input'), function (c) { return c.checked; }).map(function (c) { return c.value; });
            if (!letters.length) throw new Error('Choose at least one letter.');
            return { letters: letters };
          };
        } else {
          if (!chipMode) detailBox.append(el('small', type.value === 'workbook' || type.value === 'other'
            ? 'You mark this one done yourself when a boy finishes it.'
            : 'Opens ' + TYPES[type.value].name + ' in homework mode and is marked done automatically.', 'muted'));
          read = function () { return {}; };
        }
        showNote();
      }
      type.onchange = drawDetails; drawDetails();
      var actions = el('div', null, 'hwi-tools'), save = el('button', index >= 0 ? 'Save' : chipMode ? 'Add' : 'Add to homework'), cancel = el('button', 'Cancel', 'sec');
      save.type = cancel.type = 'button';
      save.onclick = function () {
        try {
          var item = { id: index >= 0 ? items[index].id : '', type: type.value, details: read() };
          if (type.value === 'other' && !note.value.trim()) throw new Error('Say what he should do.');
          if (noteWrap && note.value.trim()) item.note = note.value.trim();
          else if (!noteWrap && type.value === 'workbook' && start.note) item.note = start.note;
          if (!item.id) delete item.id;
          if (index >= 0) items[index] = item; else items.push(item);
          closeEditor(); changed();
        } catch (e) { msg.textContent = e.message; }
      };
      cancel.onclick = closeEditor;
      actions.append(save, cancel); box.append(actions);
      editorBox.replaceChildren(box); msg.textContent = ''; render();
      if (!chipMode) type.focus();
    }
    add.onclick = function () { openEditor(-1); };
    render();
    return {
      get: function () { return items.map(function (x) { return JSON.parse(JSON.stringify(x)); }); },
      set: function (next) { items = (next || []).map(function (x) { return JSON.parse(JSON.stringify(x)); }); closeEditor(); },
      isEditing: function () { return editing !== -1; },
      refresh: render
    };
  }

  // ---------- Student: checklist ----------
  function doneCount(items, done) { return (items || []).filter(function (i) { return done && done[i.id]; }).length; }
  function checklist(assignment, options) {
    addStyles();
    options = options || {};
    var items = assignment.items || [], done = assignment.itemsDone || {};
    var box = el('div', null, 'hwi-checklist');
    var n = doneCount(items, done);
    // Accepted as a whole (e.g. the teacher's Mark done): one clear Done. The rows below still show only what he really did (#347).
    var accepted = assignment.status === 'approved';
    box.append(el('p', accepted ? '✅ Done' + (n < items.length ? ' — your teacher accepted the whole assignment.' : '!') : n === items.length ? '✅ All ' + items.length + ' items done! Now press Hand In.' : 'Done: ' + n + ' of ' + items.length, 'hwi-count'));
    var list = el('ol', null, 'hwi-list');
    items.forEach(function (item, i) {
      var isDone = !!done[item.id], row = el('li', null, 'hwi-row' + (isDone ? ' done' : '')), main = el('div', null, 'hwi-main');
      row.append(el('span', isDone ? '✓' : String(i + 1), 'hwi-num'));
      main.append(el('strong', (TYPES[item.type] ? TYPES[item.type].icon + ' ' : '') + title(item) + (isDone ? ' — done' : '')));
      var line = describe(item); if (line) main.append(el('small', line));
      if (item.note) main.append(el('em', item.note));
      // Ticked by itself from his saved work (#1574), also when he practiced straight from the tool. Until then: what is left.
      var left = !isDone && assignment.itemsLeft && assignment.itemsLeft[item.id] && assignment.itemsLeft[item.id].left;
      if (left) { var still = el('small', 'Still to do: ' + left, 'hwi-left'); still.setAttribute('data-homework-left', item.id); main.append(still); }
      row.append(main);
      if (options.canOpen) {
        var url = itemUrl(assignment, item);
        if (url) {
          var a = el('a', isDone ? 'Practice again' : 'Open', 'hwi-open' + (isDone ? ' again' : ''));
          a.href = url; a.target = '_blank'; a.rel = 'opener';
          a.setAttribute('data-homework-item', item.id);
          a.setAttribute('aria-label', (isDone ? 'Practice again: ' : 'Open: ') + title(item) + (line ? ', ' + line : ''));
          row.append(a);
        } else if (!isDone && pagesOf(item).length) {
          var sent = pagesSent([item], assignment.files);
          row.append(el('span', sent.sent + ' of ' + sent.total + (sent.total === 1 ? ' page' : ' pages') + ' sent', 'hwi-wait'));
        } else if (!isDone && options.teacherMarks && (item.type === 'other' || item.type === 'workbook')) {
          row.append(el('span', 'Your teacher marks this one done', 'hwi-wait'));
        } else if (!isDone && options.markDone) {
          var b = el('button', 'I finished this', 'sec'); b.type = 'button';
          b.onclick = async function () { b.disabled = true; try { await options.markDone(item); } catch (e) { b.disabled = false; alert(e.message); } };
          row.append(b);
        }
      }
      list.append(row);
    });
    box.append(list);
    return box;
  }
  // Teacher table: "2/3 items".
  function progressTag(assignment, student) {
    var total = (assignment.items || []).length, n = doneCount(assignment.items, student && student.itemsDone);
    // Only workbook pages: "2/3 pages" says more than "0/1 items".
    var pages = n < total && assignment.items.every(function (i) { return pagesOf(i).length; }) ? pagesSent(assignment.items, student && student.files) : null;
    if (pages) {
      var pt = el('span', pages.sent + '/' + pages.total + ' pages', 'hwi-progress' + (pages.sent === pages.total ? ' all' : ''));
      pt.title = pages.sent + ' of ' + pages.total + ' pages sent';
      return pt;
    }
    var tag = el('span', n + '/' + total + ' items', 'hwi-progress' + (n === total ? ' all' : ''));
    tag.title = n + ' of ' + total + ' checklist items done';
    return tag;
  }

  root.HomeworkItems = { MAX_ITEMS: MAX_ITEMS, TYPES: TYPES, describe: describe, title: title, shortLine: shortLine, autoText: autoText, itemUrl: itemUrl, hebNum: hebNum,
    parsePages: parsePages, pagesText: pagesText, pagesLabel: pagesLabel, pagesOf: pagesOf, pageFiles: pageFiles, pagesSent: pagesSent,
    builder: builder, checklist: checklist, progressTag: progressTag, doneCount: doneCount, addStyles: addStyles };
})(typeof window !== 'undefined' ? window : globalThis);
