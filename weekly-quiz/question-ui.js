/* Weekly Quiz question renderer — shared by the student page and the teacher's "Try it out".
 * Plain browser script, global WQUI. Needs WQTypes (question-types.js) loaded first.
 *
 *   var h = WQUI.mount(containerEl, view, opts)
 *     view  a PUBLIC question (WQTypes.publicQuestion output, pub:true)
 *     opts  response  saved response (shows what was answered) or null
 *           locked    true when already answered / not open (read-only)
 *           reveal    true to show the key and right/wrong marks (view needs key fields)
 *           draft     restore an earlier h.getDraft()
 *           onChange(answer|null)  fires on every change; null = not ready to submit
 *           onSubmit()             Enter pressed in a gap while the answer is complete
 *           speak(text, el)        optional: adds 🔊 buttons
 *           renderText(el, text, prefix)  optional: custom (audio-aware) text rendering
 *   returns {getAnswer(), getDraft(), destroy()}
 * Answers: mc/truefalse {choiceIndex} • checkbox {choiceIndexes} • highlight {words} •
 *          gap {gaps} • sorter {order} • categorizer {assign}  (indexes = positions as SENT).
 */
(function (root) {
  'use strict';
  var CSS = [
    '.wq-hint{text-align:center;color:var(--muted,#5f7184);font-weight:700;font-size:15px;margin:0 0 12px}',
    '.wq-choices,.wq-stack{display:grid;gap:12px}',
    '.wq-tf{display:grid;grid-template-columns:1fr 1fr;gap:12px}',
    '.wq-choice-row{display:grid;grid-template-columns:1fr auto;gap:10px;align-items:stretch}',
    '.wq-choice{width:100%;text-align:left;background:#fff;border:2px solid var(--line2,#c6d4e2);color:var(--ink,#1b2b3a);font:inherit;font-size:20px;padding:16px 18px;border-radius:16px;font-weight:600;min-height:62px;cursor:pointer}',
    '.wq-choice.tf{text-align:center;font-size:26px;font-weight:800}',
    '.wq-choice:hover:not(:disabled){border-color:var(--blue,#2563a8);background:#fafcff}',
    '.wq-choice.selected,.wq-choice.selected:hover:not(:disabled){border-color:var(--blue,#2563a8);background:var(--light,#e8f1fb);box-shadow:0 0 0 3px rgba(37,99,168,.18)}',
    '.wq-choice.correct-reveal{border-color:var(--good,#1f8a52);background:var(--good-bg,#e5f5ec)}',
    '.wq-choice.wrong-reveal{border-color:var(--bad,#c9434b);background:var(--bad-bg,#fbe8e9)}',
    '.wq-choice:disabled{opacity:1;cursor:default}',
    '.wq-audio{min-width:58px;padding:0 12px;background:var(--sun,#fff3b8);color:#5b4a00;border:1.5px solid var(--sun-line,#ecd270);border-radius:16px;font-size:22px;cursor:pointer}',
    '.wq-audio:hover{background:#ffec8f}',
    '.wq-hintwrap{text-align:center;margin:0 0 12px}',
    '.wq-hintbtn{background:#fff8e1;color:#7a5200;border:1.5px solid #ecd270;border-radius:999px;padding:7px 16px;font:inherit;font-size:15px;font-weight:700;cursor:pointer}',
    '.wq-hintbtn:hover{background:#ffefb0}',
    '.wq-hintbox,.wq-explain{margin-top:10px;padding:10px 14px;border-radius:12px;background:#fff8e1;border:1px solid #ecd270;color:#5b4a00;font-size:17px;text-align:left}',
    '.wq-explain{background:#eef6ff;border-color:#b5d3f0;color:#1d4f86;margin-top:14px}',
    '.wq-audio.mini{min-width:40px;height:40px;padding:0 8px;font-size:18px;border-radius:12px;flex:none;align-self:center}',
    '.wq-hintrow{display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap}',
    '.wq-audiorow{display:flex;justify-content:center;gap:8px;flex-wrap:wrap;margin-top:8px}',
    '.wq-chipwrap{display:inline-flex;align-items:center;gap:4px}',
    '.wq-zone h4{display:flex;align-items:center;gap:8px}',
    '.wq-box{display:inline-block;width:26px;height:26px;border:2px solid var(--line2,#c6d4e2);border-radius:8px;margin-right:12px;vertical-align:-6px;text-align:center;line-height:22px;font-size:18px;background:#fff;color:#fff}',
    '.wq-choice.selected .wq-box{background:var(--blue,#2563a8);border-color:var(--blue,#2563a8)}',
    '.wq-hl{direction:rtl;display:flex;flex-wrap:wrap;gap:6px 10px;justify-content:center;font-family:"SBL Hebrew","Ezra SIL","Frank Ruehl CLM","Times New Roman",serif;font-size:36px;line-height:1.9;padding:14px;border:2px solid var(--line,#dbe4ee);border-radius:16px;background:#fffdf5}',
    '.wq-word{font:inherit;color:inherit;background:transparent;border:2px solid transparent;border-radius:12px;padding:0 9px;cursor:pointer;min-height:48px}',
    '.wq-word:hover:not(:disabled){border-color:var(--sun-line,#ecd270)}',
    '.wq-word.on{background:var(--sun,#fff3b8);border-color:var(--sun-line,#ecd270)}',
    '.wq-word.ok{background:var(--good-bg,#e5f5ec);border-color:var(--good,#1f8a52)}',
    '.wq-word.no{background:var(--bad-bg,#fbe8e9);border-color:var(--bad,#c9434b)}',
    '.wq-word.miss{border:2px dashed var(--good,#1f8a52)}',
    '.wq-word:disabled{cursor:default;opacity:1}',
    '.wq-sentence{font-size:26px;line-height:2.3;text-align:center;unicode-bidi:plaintext}',
    '.wq-gap{font:inherit;font-size:22px;border:2px solid var(--line2,#c6d4e2);border-bottom-width:4px;border-radius:10px;padding:4px 10px;min-width:130px;max-width:100%;text-align:center;background:#fff;margin:0 4px;color:var(--ink,#1b2b3a)}',
    '.wq-sentence .wq-gap,.wq-sentence input.wq-gap[type=text]{display:inline-block;width:8em;min-width:6em;max-width:100%;vertical-align:baseline;margin:0 6px;padding:2px 10px;font-size:22px;line-height:1.3}',
    '.wq-sentence select.wq-gap{width:auto;min-width:8em}',
    '.wq-sentence{line-height:2.4}',
    '.wq-gap:focus{outline:3px solid rgba(37,99,168,.3);border-color:var(--blue,#2563a8)}',
    '.wq-gap.ok{border-color:var(--good,#1f8a52);background:var(--good-bg,#e5f5ec)}',
    '.wq-gap.no{border-color:var(--bad,#c9434b);background:var(--bad-bg,#fbe8e9)}',
    '.wq-gapkey{font-size:15px;color:#17683d;font-weight:700}',
    '.wq-free{display:block;width:100%;box-sizing:border-box;font:inherit;font-size:20px;line-height:1.4;min-height:130px;max-height:34vh;resize:vertical;border:2px solid var(--line2,#c6d4e2);border-radius:14px;padding:12px 14px;background:#fff}',
    '.wq-free:focus{outline:3px solid rgba(37,99,168,.3);border-color:var(--blue,#2563a8)}',
    '.wq-free:disabled{background:#f4f7fb;color:inherit;opacity:1}',
    '.wq-freecount{text-align:right;font-size:13px;color:#5b6b7b;margin-top:4px}',
    '.wq-sort{list-style:none;margin:0;padding:0;display:grid;gap:10px}',
    '.wq-row{display:flex;align-items:center;gap:10px;border:2px solid var(--line2,#c6d4e2);border-radius:14px;background:#fff;padding:10px 12px;font-size:20px;font-weight:600}',
    '.wq-row.dragging{border-color:var(--blue,#2563a8);box-shadow:0 6px 18px rgba(37,99,168,.25);background:var(--light,#e8f1fb)}',
    '.wq-row.ok{border-color:var(--good,#1f8a52);background:var(--good-bg,#e5f5ec)}',
    '.wq-row.no{border-color:var(--bad,#c9434b);background:var(--bad-bg,#fbe8e9)}',
    '.wq-pos{flex:none;width:30px;height:30px;border-radius:50%;background:var(--soft,#f1f5f9);display:inline-flex;align-items:center;justify-content:center;font-size:15px;font-weight:800;color:var(--muted,#5f7184)}',
    '.wq-grip{flex:none;touch-action:none;cursor:grab;background:var(--soft,#f1f5f9);border:1px solid var(--line2,#c6d4e2);border-radius:10px;width:44px;height:44px;font-size:22px;padding:0;color:var(--muted,#5f7184)}',
    '.wq-txt{flex:1;min-width:0;overflow-wrap:anywhere}',
    '.wq-mv{flex:none;width:40px;height:40px;border:1px solid var(--line2,#c6d4e2);background:#fff;border-radius:10px;padding:0;font-size:16px;cursor:pointer;color:var(--ink,#1b2b3a)}',
    '.wq-mv:disabled{opacity:.3;cursor:default}',
    '.wq-tray,.wq-zone{border:2px dashed var(--line2,#c6d4e2);border-radius:16px;padding:10px;min-height:64px;display:flex;flex-wrap:wrap;gap:8px;align-content:flex-start}',
    '.wq-tray{background:var(--soft,#f1f5f9)}',
    '.wq-zones{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-top:12px}',
    '.wq-zone{background:#fff;flex-direction:column;flex-wrap:nowrap;cursor:pointer}',
    '.wq-zone.armed{border-color:var(--blue,#2563a8);background:#fafcff}',
    '.wq-zone.over,.wq-tray.over{border-color:var(--blue,#2563a8);background:var(--light,#e8f1fb)}',
    '.wq-zone h4{margin:0 0 4px;font-size:17px;color:var(--blue2,#1d4f86)}',
    '.wq-zone .wq-items{display:flex;flex-wrap:wrap;gap:8px}',
    '.wq-chip{touch-action:none;font:inherit;font-size:19px;font-weight:600;background:#fff;color:var(--ink,#1b2b3a);border:2px solid var(--line2,#c6d4e2);border-radius:12px;padding:9px 14px;cursor:grab;user-select:none;-webkit-user-select:none}',
    '.wq-chip.sel{border-color:var(--blue,#2563a8);background:var(--light,#e8f1fb);box-shadow:0 0 0 3px rgba(37,99,168,.18)}',
    '.wq-chip.ok{border-color:var(--good,#1f8a52);background:var(--good-bg,#e5f5ec)}',
    '.wq-chip.no{border-color:var(--bad,#c9434b);background:var(--bad-bg,#fbe8e9)}',
    '.wq-chip.dim{opacity:.35}',
    '.wq-chip:disabled{cursor:default}',
    '.wq-ghost{position:fixed;z-index:99999;pointer-events:none;transform:translate(-50%,-50%);box-shadow:0 8px 22px rgba(0,0,0,.25);opacity:.95}',
    '.wq-key{margin-top:14px;padding:12px 14px;border-radius:14px;background:var(--good-bg,#e5f5ec);color:#17683d;font-weight:700;text-align:center;overflow-wrap:anywhere}',
    '@media(max-width:600px){.wq-choice{font-size:18px;padding:14px}.wq-hl{font-size:30px}.wq-sentence{font-size:22px}.wq-row{font-size:18px}}'
  ].join('\n');
  var cssDone = false;
  function injectCss() {
    if (cssDone || !root.document) return; cssDone = true;
    var s = root.document.createElement('style'); s.setAttribute('data-wqui', ''); s.textContent = CSS; root.document.head.appendChild(s);
  }
  function el(tag, cls, text) { var n = root.document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function arr(v) { return root.WQTypes.arr(v); }
  var HINT = { checkbox: 'Select all that apply.', highlight: 'Tap the correct word(s). Tap again to undo.', gap: '', sorter: 'Drag the items (or use the arrows) into the right order.', categorizer: 'Drag each item into its group — or tap an item, then tap a group.', truefalse: '' };

  function newDraft(v) {
    switch (v.type) {
      case 'checkbox': return { sel: [] };
      case 'highlight': return { words: [] };
      case 'gap': return { gaps: Array.apply(null, Array(v.gapCount || 0)).map(function () { return ''; }) };
      case 'freetext': return { text: '' };
      case 'sorter': return { order: arr(v.items).map(function (_, i) { return i; }) };
      case 'categorizer': return { assign: arr(v.items).map(function () { return -1; }), selected: -1 };
      default: return { choice: null };
    }
  }

  function mount(container, view, opts) {
    injectCss(); opts = opts || {};
    var W = root.WQTypes, t = view.type || 'mc', resp = opts.response || null;
    var ans = resp ? W.answerOf(resp) : null, locked = !!(opts.locked || resp), reveal = !!opts.reveal;
    var draft = opts.draft || newDraft(view), cleanups = [], destroyed = false;
    var rootEl = el('div', 'wq-' + t); container.innerHTML = ''; container.appendChild(rootEl);
    function text(node, s, prefix) {
      if (opts.renderText) opts.renderText(node, s, prefix || ''); else node.textContent = (prefix || '') + s;
    }
    function audio(s, target, label, mini) {
      var b = el('button', 'wq-audio' + (mini ? ' mini' : ''), '🔊'); b.type = 'button'; b.title = 'Hear this'; b.setAttribute('aria-label', label || 'Hear this');
      b.onclick = function () { opts.speak(s, target); }; return b;
    }
    function isComplete() {
      if (t === 'mc' || t === 'truefalse') return draft.choice !== null && draft.choice !== undefined;
      if (t === 'checkbox') return draft.sel.length > 0;
      if (t === 'highlight') return draft.words.length > 0;
      if (t === 'gap') return draft.gaps.length === (view.gapCount || 0) && draft.gaps.every(function (g) { return String(g).trim(); });
      if (t === 'freetext') return String(draft.text).trim().length > 0;
      if (t === 'sorter') return true;
      return draft.assign.every(function (a) { return a >= 0; });
    }
    function getAnswer() {
      if (!isComplete()) return null;
      var s = function (a) { return a.slice().sort(function (x, y) { return x - y; }); };
      if (t === 'mc' || t === 'truefalse') return { choiceIndex: draft.choice };
      if (t === 'checkbox') return { choiceIndexes: s(draft.sel) };
      if (t === 'highlight') return { words: s(draft.words) };
      if (t === 'gap') return { gaps: draft.gaps.map(String) };
      if (t === 'freetext') return { text: String(draft.text) };
      if (t === 'sorter') return { order: draft.order.slice() };
      return { assign: draft.assign.slice() };
    }
    function emit() { if (!locked && opts.onChange && !destroyed) opts.onChange(getAnswer()); }
    function keyBox() {
      if (!reveal || t === 'mc' || t === 'truefalse') return;
      var k = W.keyText(view); if (!k) return;
      var kb = el('div', 'wq-key'); kb.appendChild(el('span', null, 'Correct answer: ' + k));
      if (opts.speak) { kb.appendChild(root.document.createTextNode(' ')); kb.appendChild(audio('Correct answer: ' + k, kb, 'Hear the correct answer', true)); }
      rootEl.appendChild(kb);
    }
    function hint() {
      var h = HINT[t]; if (!h || locked) return;
      var d = el('div', 'wq-hint' + (opts.speak ? ' wq-hintrow' : '')); d.appendChild(el('span', null, h));
      if (opts.speak) d.appendChild(audio(h, d, 'Hear the instructions', true));
      rootEl.appendChild(d);
    }
    function redraw() { rootEl.innerHTML = ''; draw(); }

    /* ----- multiple choice / true-false / checkboxes ----- */
    function drawChoices() {
      var multi = t === 'checkbox', tf = t === 'truefalse';
      hint();
      var box = el('div', tf ? 'wq-tf' : 'wq-choices'), buttons = [];
      var chosen = locked ? (multi ? arr(ans && ans.choiceIndexes) : (ans && ans.choiceIndex !== undefined ? [Number(ans.choiceIndex)] : [])) : (multi ? draft.sel : (draft.choice === null ? [] : [draft.choice]));
      var key = multi ? arr(view.correctIndexes) : [Number(view.correctIndex)];
      arr(view.choices).forEach(function (c, i) {
        var row = el('div', 'wq-choice-row'), b = el('button', 'wq-choice' + (tf ? ' tf' : '')); b.type = 'button'; b.dir = 'auto';
        if (multi) { var bx = el('span', 'wq-box', '✓'); bx.style.visibility = 'visible'; b.appendChild(bx); var tx = el('span'); text(tx, c, ''); b.appendChild(tx); }
        else text(b, c, tf ? '' : String.fromCharCode(65 + i) + '. ');
        var sel = chosen.indexOf(i) >= 0;
        if (sel) b.classList.add('selected');
        if (reveal) { if (key.indexOf(i) >= 0) b.classList.add('correct-reveal'); else if (sel) b.classList.add('wrong-reveal'); }
        b.disabled = locked || reveal;
        b.onclick = function () {
          if (multi) { var at = draft.sel.indexOf(i); if (at >= 0) draft.sel.splice(at, 1); else draft.sel.push(i); b.classList.toggle('selected', at < 0); }
          else { draft.choice = i; buttons.forEach(function (x, k) { x.classList.toggle('selected', k === i); }); }
          emit();
        };
        buttons.push(b); row.appendChild(b);
        if (opts.speak) row.appendChild(audio(c, b, tf ? 'Hear ' + c : 'Hear answer ' + String.fromCharCode(65 + i), tf));
        box.appendChild(row);
      });
      rootEl.appendChild(box);
    }

    /* ----- highlight text ----- */
    function drawHighlight() {
      hint();
      var picked = locked ? arr(ans && ans.words).map(Number) : draft.words, want = arr(view.correctWords).map(Number);
      var hl = el('div', 'wq-hl'); hl.dir = 'rtl'; var chips = [];
      arr(view.words).forEach(function (w, i) {
        var b = el('button', 'wq-word', w); b.type = 'button'; b.dir = 'rtl';
        var on = picked.indexOf(i) >= 0;
        if (reveal) { var right = want.indexOf(i) >= 0; if (on && right) b.classList.add('ok'); else if (on) b.classList.add('no'); else if (right) b.classList.add('miss'); }
        else if (on) b.classList.add('on');
        b.disabled = locked || reveal; b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.onclick = function () {
          var at = draft.words.indexOf(i); if (at >= 0) draft.words.splice(at, 1); else draft.words.push(i);
          b.classList.toggle('on', at < 0); b.setAttribute('aria-pressed', at < 0 ? 'true' : 'false'); emit();
        };
        chips.push(b); hl.appendChild(b);
      });
      rootEl.appendChild(hl);
      if (opts.speak) { var wrap = el('div'); wrap.style.cssText = 'text-align:center;margin-top:10px'; var sp = audio(view.text, hl, 'Hear the pasuk'); wrap.appendChild(sp); rootEl.appendChild(wrap); }
    }

    function gapReadText() { return W.gapParts(view.text).join(' blank ').replace(/s+/g, ' ').trim(); }
    /* ----- fill in the gap ----- */
    function drawGap() {
      hint();
      var parts = W.gapParts(view.text), vals = locked ? arr(ans && ans.gaps).map(String) : draft.gaps, drop = view.gapMode === 'dropdown';
      var sent = el('div', 'wq-sentence'); sent.dir = 'auto';
      parts.forEach(function (p, i) {
        if (p) sent.appendChild(root.document.createTextNode(p));
        if (i >= parts.length - 1) return;
        var field;
        if (drop) {
          field = el('select', 'wq-gap'); var ph = el('option', null, 'Choose…'); ph.value = ''; field.appendChild(ph);
          arr(view.options).forEach(function (o) { var op = el('option', null, o); op.value = o; field.appendChild(op); });
          field.value = vals[i] || '';
        } else {
          field = el('input', 'wq-gap'); field.type = 'text'; field.dir = 'auto'; field.value = vals[i] || '';
          field.setAttribute('autocomplete', 'off'); field.setAttribute('autocapitalize', 'off'); field.setAttribute('autocorrect', 'off'); field.spellcheck = false;
          field.setAttribute('aria-label', 'Answer ' + (i + 1));
        }
        field.disabled = locked || reveal;
        if (reveal && view.answers) {
          var ok = view.meanings ? W.meaningScore(vals[i], view.answers[i]) > 0 : arr(view.answers[i]).some(function (a) { return W.norm(a) === W.norm(vals[i]); });
          field.classList.add(ok ? 'ok' : 'no');
        }
        field.addEventListener('input', function () { draft.gaps[i] = field.value; emit(); });
        field.addEventListener('change', function () { draft.gaps[i] = field.value; emit(); });
        field.addEventListener('keydown', function (e) { if (e.key === 'Enter' && isComplete() && opts.onSubmit) { e.preventDefault(); opts.onSubmit(); } });
        sent.appendChild(field);
      });
      rootEl.appendChild(sent);
      if (opts.speak) {
        var ar = el('div', 'wq-audiorow');
        ar.appendChild(audio(gapReadText(), sent, 'Hear the sentence', true));
        if (drop && arr(view.options).length) { var hb = audio('Choices: ' + arr(view.options).join(', '), null, 'Hear the choices', true); hb.appendChild(root.document.createTextNode(' choices')); hb.style.fontSize = '15px'; ar.appendChild(hb); }
        rootEl.appendChild(ar);
      }
      keyBox();
    }

    /* ----- free text: the boy TYPES his answer (keyboard only, no microphone); his teacher marks it ----- */
    function drawFreetext() {
      hint();
      var max = Number(view.maxLength) || 1000, shown = locked ? String(ans && ans.text || '') : String(draft.text || '');
      var box = el('textarea', 'wq-free'); box.rows = 5; box.maxLength = max; box.dir = 'auto'; box.value = shown;
      box.placeholder = 'Type your answer here'; box.setAttribute('aria-label', 'Your answer');
      box.setAttribute('autocomplete', 'off'); box.spellcheck = true;
      box.disabled = locked || reveal;
      var count = el('div', 'wq-freecount', shown.length + ' / ' + max);
      box.addEventListener('input', function () { draft.text = box.value; count.textContent = box.value.length + ' / ' + max; emit(); });
      rootEl.appendChild(box); if (!locked && !reveal) rootEl.appendChild(count);
      if (reveal && view.modelAnswer) { var kb = el('div', 'wq-gapkey'); kb.dir = 'auto'; text(kb, view.modelAnswer, 'Model answer: '); rootEl.appendChild(kb); }
    }

    /* ----- sorter ----- */
    function drawSorter() {
      hint();
      var order = locked ? arr(ans && ans.order).map(Number) : draft.order, list = el('ol', 'wq-sort');
      if (locked && order.length !== arr(view.items).length) order = arr(view.items).map(function (_, i) { return i; });
      function numbers() { Array.prototype.forEach.call(list.children, function (li, k) { li.querySelector('.wq-pos').textContent = k + 1; var ups = li.querySelector('.up'), dn = li.querySelector('.down'); if (ups) ups.disabled = k === 0; if (dn) dn.disabled = k === list.children.length - 1; }); }
      function sync() { draft.order = Array.prototype.map.call(list.children, function (li) { return Number(li.dataset.idx); }); numbers(); emit(); }
      order.forEach(function (idx, pos) {
        var li = el('li', 'wq-row'); li.dataset.idx = idx;
        li.appendChild(el('span', 'wq-pos', String(pos + 1)));
        var tx = el('span', 'wq-txt'); tx.dir = 'auto'; text(tx, view.items[idx], ''); li.appendChild(tx);
        if (opts.speak) li.appendChild(audio(view.items[idx], tx, 'Hear item', true));
        if (reveal && view.solution) li.classList.add(Number(view.solution[pos]) === idx ? 'ok' : 'no');
        if (!locked) {
          var grip = el('button', 'wq-grip', '⠿'); grip.type = 'button'; grip.setAttribute('aria-label', 'Drag to reorder'); li.insertBefore(grip, tx);
          var up = el('button', 'wq-mv up', '▲'), dn = el('button', 'wq-mv down', '▼'); up.type = dn.type = 'button';
          up.setAttribute('aria-label', 'Move up'); dn.setAttribute('aria-label', 'Move down');
          up.onclick = function () { var p = li.previousElementSibling; if (p) { list.insertBefore(li, p); sync(); up.focus(); } };
          dn.onclick = function () { var n = li.nextElementSibling; if (n) { list.insertBefore(n, li); sync(); dn.focus(); } };
          li.appendChild(up); li.appendChild(dn);
          grip.addEventListener('pointerdown', function (e) {
            if (e.button > 0) return; e.preventDefault(); li.classList.add('dragging');
            function move(ev) {
              var others = Array.prototype.filter.call(list.children, function (x) { return x !== li; });
              var slot = others.filter(function (x) { var r = x.getBoundingClientRect(); return r.top + r.height / 2 < ev.clientY; }).length;
              if (Array.prototype.indexOf.call(list.children, li) === slot) return;
              others.forEach(function (x, k) { if (k < slot) list.insertBefore(x, li); else list.appendChild(x); });
              numbers();
            }
            function stop() { root.document.removeEventListener('pointermove', move); root.document.removeEventListener('pointerup', stop); root.document.removeEventListener('pointercancel', stop); li.classList.remove('dragging'); sync(); }
            root.document.addEventListener('pointermove', move); root.document.addEventListener('pointerup', stop); root.document.addEventListener('pointercancel', stop);
            cleanups.push(function () { root.document.removeEventListener('pointermove', move); root.document.removeEventListener('pointerup', stop); root.document.removeEventListener('pointercancel', stop); });
          });
        }
        list.appendChild(li);
      });
      rootEl.appendChild(list); numbers(); keyBox();
    }

    /* ----- categorizer ----- */
    function drawCategorizer() {
      hint();
      var assign = locked ? arr(ans && ans.assign).map(Number) : draft.assign, items = arr(view.items), cats = arr(view.categories);
      if (locked && assign.length !== items.length) assign = items.map(function () { return -1; });
      var sol = reveal && view.solution ? arr(view.solution).map(Number) : null;
      var tray = el('div', 'wq-tray'); tray.dataset.zone = 'tray';
      var zonesWrap = el('div', 'wq-zones'), zones = [tray];
      function setAssign(k, c) { draft.assign[k] = c; draft.selected = -1; redraw(); emit(); }
      function tap(k) { if (draft.assign[k] >= 0) setAssign(k, -1); else { draft.selected = draft.selected === k ? -1 : k; redraw(); } }
      function zoneAt(ev) { var e = root.document.elementFromPoint(ev.clientX, ev.clientY); var z = e && e.closest && e.closest('[data-zone]'); return z && rootEl.contains(z) ? z : null; }
      function chip(k) {
        var b = el('button', 'wq-chip'); b.type = 'button'; b.dir = 'auto'; text(b, items[k].t, '');
        if (sol) b.classList.add(assign[k] === sol[k] ? 'ok' : 'no');
        if (!locked && draft.selected === k) b.classList.add('sel');
        var wrapC = el('span', 'wq-chipwrap'); wrapC.appendChild(b);
        if (opts.speak) wrapC.appendChild(audio(items[k].t, b, 'Hear item', true));
        if (locked) { b.disabled = true; return wrapC; }
        var dragged = false;
        b.addEventListener('pointerdown', function (e) {
          if (e.button > 0) return; var sx = e.clientX, sy = e.clientY, ghost = null; dragged = false;
          function move(ev) {
            if (!ghost && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 6) { dragged = true; ghost = b.cloneNode(true); ghost.className = 'wq-chip wq-ghost'; root.document.body.appendChild(ghost); b.classList.add('dim'); }
            if (ghost) { ghost.style.left = ev.clientX + 'px'; ghost.style.top = ev.clientY + 'px'; var z = zoneAt(ev); zones.forEach(function (x) { x.classList.toggle('over', x === z); }); }
          }
          function up(ev) {
            off();
            if (ghost) { ghost.remove(); var z = zoneAt(ev); if (z) setAssign(k, z.dataset.zone === 'tray' ? -1 : Number(z.dataset.zone)); else redraw(); }
            else tap(k);
          }
          function off() { root.document.removeEventListener('pointermove', move); root.document.removeEventListener('pointerup', up); root.document.removeEventListener('pointercancel', off); }
          root.document.addEventListener('pointermove', move); root.document.addEventListener('pointerup', up); root.document.addEventListener('pointercancel', off);
          cleanups.push(function () { off(); if (ghost) ghost.remove(); });
        });
        b.addEventListener('click', function (e) { if (e.detail === 0) tap(k); });
        return wrapC;
      }
      items.forEach(function (_, k) { if (assign[k] < 0) tray.appendChild(chip(k)); });
      if (!tray.children.length) tray.appendChild(el('span', 'wq-hint', locked ? 'No items left here.' : 'All items placed — check your groups.'));
      cats.forEach(function (name, ci) {
        var z = el('div', 'wq-zone'); z.dataset.zone = ci; if (!locked) { z.tabIndex = 0; z.setAttribute('role', 'button'); z.setAttribute('aria-label', 'Put the selected item in ' + name); }
        if (!locked && draft.selected >= 0) z.classList.add('armed');
        var h = el('h4'); h.dir = 'auto'; var hn = el('span'); text(hn, name, ''); h.appendChild(hn); if (opts.speak) h.appendChild(audio(name, hn, 'Hear group name', true)); z.appendChild(h);
        var its = el('div', 'wq-items'); items.forEach(function (_, k) { if (assign[k] === ci) its.appendChild(chip(k)); }); z.appendChild(its);
        if (!locked) {
          var go = function (e) { if (e.target.closest && e.target.closest('.wq-chip')) return; if (draft.selected >= 0) setAssign(draft.selected, ci); };
          z.addEventListener('click', go); z.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(e); } });
        }
        zones.push(z); zonesWrap.appendChild(z);
      });
      rootEl.appendChild(tray); rootEl.appendChild(zonesWrap); keyBox();
    }

    function draw() {
      if (t === 'checkbox' || t === 'mc' || t === 'truefalse') drawChoices();
      else if (t === 'highlight') drawHighlight();
      else if (t === 'gap') drawGap();
      else if (t === 'sorter') drawSorter();
      else if (t === 'categorizer') drawCategorizer();
      else if (t === 'freetext') drawFreetext();
      if (t === 'checkbox' || t === 'highlight') keyBox();
      extras();
    }
    // The teacher's optional hint (open it before answering) and explanation (with the answer).
    function extras() {
      if (view.hint && !locked && !reveal) {
        var wrap = el('div', 'wq-hintwrap'), btn = el('button', 'wq-hintbtn', '💡 Show hint'), box = el('div', 'wq-hintbox');
        btn.type = 'button'; btn.setAttribute('aria-expanded', 'false'); box.style.display = 'none'; box.dir = 'auto';
        var tx = el('span'); text(tx, view.hint, 'Hint: '); box.appendChild(tx);
        if (opts.speak) { box.appendChild(root.document.createTextNode(' ')); box.appendChild(audio(view.hint, tx, 'Hear the hint', true)); }
        btn.onclick = function () { var open = box.style.display === 'none'; box.style.display = open ? '' : 'none'; btn.textContent = open ? '💡 Hide hint' : '💡 Show hint'; btn.setAttribute('aria-expanded', open ? 'true' : 'false'); };
        wrap.appendChild(btn); wrap.appendChild(box); rootEl.insertBefore(wrap, rootEl.firstChild);
      }
      if (view.explanation && (reveal || locked)) {
        var eb = el('div', 'wq-explain'), et = el('span'); et.dir = 'auto'; text(et, view.explanation, 'Explanation: '); eb.appendChild(et);
        if (opts.speak) { eb.appendChild(root.document.createTextNode(' ')); eb.appendChild(audio(view.explanation, et, 'Hear the explanation', true)); }
        rootEl.appendChild(eb);
      }
    }
    // What "Read question aloud" says after the question: the choices / items, in order.
    function getReadList() {
      var items = arr(view.items), L = String.fromCharCode;
      if (t === 'mc') return arr(view.choices).map(function (c, i) { return L(65 + i) + '. ' + c; });
      if (t === 'truefalse' || t === 'checkbox') return arr(view.choices).slice();
      if (t === 'highlight') return [view.text];
      if (t === 'gap') { var out = [gapReadText()]; if (view.gapMode === 'dropdown' && arr(view.options).length) out.push('Choices: ' + arr(view.options).join(', ')); return out; }
      if (t === 'sorter') return items.map(function (x, i) { return (i + 1) + '. ' + x; });
      if (t === 'categorizer') return ['Groups: ' + arr(view.categories).join(', ')].concat(items.map(function (x) { return x.t; }));
      return [];
    }
    draw(); emit();
    return {
      getReadList: getReadList,
      getAnswer: getAnswer,
      getDraft: function () { return draft; },
      destroy: function () { destroyed = true; cleanups.forEach(function (f) { try { f(); } catch (e) { /* ignore */ } }); cleanups = []; }
    };
  }
  root.WQUI = { mount: mount };
})(typeof window !== 'undefined' ? window : this);
