/* Shorashim practice activities: Tracing, Multiple Choice and Matching.
   Loaded after app.js (uses its student(), eligibleLearnedCards(), getItem(), speakEnglish(),
   recordPractice(), escapeHTML()).  Each correct answer / finished trace is recorded per word
   in student.practice so the teacher's Mastery tab can show it.

   Pictures later: every choice is { key, text, picture }.  Set
   window.SHORASHIM_CHOICE_PICTURE = (word) => 'https://…' and the choices show it. */
(function () {
  'use strict';
  const M = window.ShorashimMastery;
  const $ = id => document.getElementById(id);
  // The Ktav Yad handwriting font: children learn to write script, so they trace script. The stroke arrows
  // (trace-strokes.js) are drawn to follow this font's letter shapes; if the font is swapped, redo the arrows.
  const TRACE_FONT = '"Gveret Levin","Playpen Sans Hebrew","Ktav Yad CLM","Segoe Script","Comic Sans MS",cursive';
  const NIKUD = /[֑-ׇ]/g;
  let run = null; // the running activity, so a new one cleanly replaces it
  // Every answer is announced so the guided path (and anything else) can learn which words were missed.
  const emit = (key, ok, stage) => { try { window.dispatchEvent(new CustomEvent('shorashim-answer', { detail: { key, ok: !!ok, stage } })); } catch (e) { /* old browser */ } };
  const presence = a => { try { window.B3Presence && window.B3Presence.set(a); } catch (e) { /* not loaded */ } };
  const asOpts = o => (o && Array.isArray(o.words) ? o : null); // a click event is not options

  function words() {
    return eligibleLearnedCards().map(c => { const it = getItem(c.itemKey); return it ? { key: c.itemKey, front: it.front, english: it.english } : null; }).filter(Boolean);
  }
  function catalogWords() {
    const out = [];
    ['shorashim', 'prefix', 'suffix'].forEach(t => visibleCatalog(t).forEach(it => out.push({ key: keyFor(t, it.id), front: it.front, english: it.english })));
    return out;
  }
  function picture(word) {
    const f = window.SHORASHIM_CHOICE_PICTURE;
    try { return typeof f === 'function' ? (f(word) || null) : null; } catch (e) { return null; }
  }
  const stage = () => $('practiceStage');
  function open(html) { const st = stage(); st.classList.remove('hidden'); st.innerHTML = html; requestAnimationFrame(() => st.scrollIntoView({ block: 'start' })); return st; }
  function stop() { if (run && run.cleanup) run.cleanup(); run = null; }
  const speakBtn = text => `<button type="button" class="pa-speak" data-speak="${escapeHTML(text)}" aria-label="Hear ${escapeHTML(text)}" title="Hear it">🔊</button>`;
  const picHTML = c => c.picture ? `<img class="pa-pic" src="${escapeHTML(c.picture)}" alt="">` : '';
  function needWords(n, name) {
    const w = words();
    if (w.length < n) { alert(`Learn at least ${n} card${n === 1 ? '' : 's'} before ${name}.`); return null; }
    return w;
  }

  /* ================= Multiple choice ================= */
  function startMultipleChoice(o) {
    stop(); const opts = asOpts(o);
    const learned = needWords(1, 'Multiple Choice'); if (!learned) return;
    presence('mc');
    const pool = learned.concat(catalogWords());
    const rounds = opts ? opts.words.slice() : M.shuffleIn(learned, Math.random).slice(0, 10);
    if (!rounds.length) return;
    if (M.buildChoices(rounds[0], pool, 4, Math.random).length < 2) { alert('This class needs more words in its list before Multiple Choice can start.'); return; }
    const st = { i: 0, right: 0, firstTry: true, locked: false };
    run = { cleanup() {} };
    const renderQ = () => {
      if (st.i >= rounds.length) {
        if (opts && opts.onDone) { opts.onDone({ right: st.right, total: rounds.length }); return; }
        open(`<div class="game-finish"><div class="finish-icon">🅰️</div><h3>Round complete!</h3><p><b>${st.right} of ${rounds.length}</b> right on the first try.</p><button id="paAgain" class="primary">Play again</button></div>`);
        $('paAgain').onclick = () => startMultipleChoice(); return;
      }
      const w = rounds[st.i], choices = M.buildChoices(w, pool, 4, Math.random, picture);
      st.firstTry = true; st.locked = false;
      open(`<div class="game-head"><div><h3>🅰️ Multiple Choice</h3><span class="muted">Which English meaning goes with this word?</span></div><div class="game-scorebox"><span>${st.i + 1} / ${rounds.length}</span></div></div>
        <div class="pa-prompt" dir="rtl" lang="he">${escapeHTML(w.front)}</div>
        <div class="pa-choices" id="paChoices">${choices.map((c, n) => `<div class="pa-choice" data-n="${n}"><button type="button" class="pa-choice-btn">${picHTML(c)}<span>${escapeHTML(c.text)}</span></button>${speakBtn(c.text)}</div>`).join('')}</div>
        <div id="paMsg" class="game-message">Tap an answer. Tap 🔊 to hear it.</div>`);
      document.querySelectorAll('#paChoices .pa-choice').forEach(box => {
        const c = choices[+box.dataset.n], btn = box.querySelector('.pa-choice-btn');
        btn.onclick = () => {
          if (st.locked) return;
          if (c.correct) {
            st.locked = true; box.classList.add('correct');
            if (st.firstTry) recordPractice(w.key, 'mc'); // only a first-try answer counts as gotten right
            emit(w.key, st.firstTry, 'mc');
            if (st.firstTry) st.right++;
            $('paMsg').textContent = 'Correct!'; $('paMsg').className = 'game-message correct';
            setTimeout(() => { st.i++; renderQ(); }, 900);
          } else {
            if (st.firstTry) emit(w.key, false, 'mc');
            st.firstTry = false; box.classList.add('wrong'); btn.disabled = true;
            $('paMsg').textContent = 'Not that one — try again.'; $('paMsg').className = 'game-message wrong';
          }
        };
      });
    };
    renderQ();
  }

  /* ================= Matching ================= */
  const MATCH_PAIRS = 5;
  function startMatching(o) {
    stop(); const opts = asOpts(o);
    const learned = needWords(3, 'Matching'); if (!learned) return;
    presence('match');
    const seen = new Set(), picks = [];
    // A guided session picks its own words first and tops up from the learned words.
    const order = opts ? opts.words.concat(M.shuffleIn(learned, Math.random)) : M.shuffleIn(learned, Math.random);
    order.forEach(w => { const n = String(w.english).toLowerCase(); if (picks.length < MATCH_PAIRS && !seen.has(n)) { seen.add(n); picks.push(w); } });
    if (picks.length < 3) { alert('Learn a few more different words before Matching.'); return; }
    const st = { sel: null, done: new Set(), mistakes: 0, left: M.shuffleIn(picks, Math.random), right: M.shuffleIn(picks, Math.random) };
    run = { cleanup() {} };
    const draw = () => {
      const finished = st.done.size === picks.length;
      open(`<div class="game-head"><div><h3>🔗 Matching</h3><span class="muted">Tap a Hebrew word, then its English meaning. Tap 🔊 to hear the English.</span></div><div class="game-scorebox"><span>${st.done.size} / ${picks.length}</span></div></div>
        <div class="pa-match">
          <div class="pa-col" id="paLeft">${st.left.map(w => `<button type="button" class="pa-tile he${st.done.has(w.key) ? ' matched' : ''}${st.sel && st.sel.side === 'L' && st.sel.key === w.key ? ' selected' : ''}" data-key="${escapeHTML(w.key)}" dir="rtl" lang="he" ${st.done.has(w.key) ? 'disabled' : ''}>${escapeHTML(w.front)}</button>`).join('')}</div>
          <div class="pa-col" id="paRight">${st.right.map(w => { const c = { picture: picture(w) }; return `<div class="pa-tile-row"><button type="button" class="pa-tile en${st.done.has(w.key) ? ' matched' : ''}${st.sel && st.sel.side === 'R' && st.sel.key === w.key ? ' selected' : ''}" data-key="${escapeHTML(w.key)}" ${st.done.has(w.key) ? 'disabled' : ''}>${picHTML(c)}<span>${escapeHTML(w.english)}</span></button>${speakBtn(w.english)}</div>`; }).join('')}</div>
        </div>
        ${finished ? `<div class="game-result-banner"><h3>🎉 All matched!</h3><p>${st.mistakes} mistake${st.mistakes === 1 ? '' : 's'}.</p>${opts && opts.onDone ? '' : '<button id="paAgain" class="primary">Another round</button>'}</div>` : '<div id="paMsg" class="game-message">Pick a word on the left.</div>'}`);
      if (finished) { if (opts && opts.onDone) { if (!st.reported) { st.reported = true; setTimeout(() => opts.onDone({ right: picks.length - (st.missed ? st.missed.size : 0), total: picks.length }), 900); } return; } $('paAgain').onclick = () => startMatching(); return; }
      document.querySelectorAll('#paLeft .pa-tile').forEach(b => b.onclick = () => pick('L', b.dataset.key));
      document.querySelectorAll('#paRight .pa-tile').forEach(b => b.onclick = () => pick('R', b.dataset.key));
    };
    const pick = (side, key) => {
      if (!st.sel || st.sel.side === side) { st.sel = { side, key }; draw(); return; }
      if (st.sel.key === key) {
        const clean = !st.missed || !st.missed.has(key);
        st.done.add(key); st.sel = null; if (clean) recordPractice(key, 'match'); emit(key, clean, 'match'); draw();
        const m = $('paMsg'); if (m) { m.textContent = 'Match!'; m.className = 'game-message correct'; }
      } else {
        st.mistakes++; (st.missed = st.missed || new Set()).add(st.sel.key); emit(st.sel.key, false, 'match');
        const wrong = [...document.querySelectorAll('.pa-tile')].filter(b => b.dataset.key === key || b.dataset.key === st.sel.key);
        wrong.forEach(b => b.classList.add('wrong'));
        st.sel = null;
        setTimeout(() => draw(), 450);
      }
    };
    draw();
  }

  /* ================= Tracing ================= */
  const W = 900, H = 360, SCALE = 0.5, BRUSH = 30;
  function traceLetters(front) {
    const first = String(front || '').split('/')[0];
    return Array.from(first.normalize('NFC').replace(NIKUD, '')).filter(ch => /[א-ת]/.test(ch));
  }
  function startTracing(o) {
    stop(); const opts = asOpts(o);
    const learned = needWords(1, 'Tracing'); if (!learned) return;
    presence('trace');
    const deck = opts ? opts.words.filter(w => traceLetters(w.front).length) : M.shuffleIn(learned.filter(w => traceLetters(w.front).length), Math.random);
    if (!deck.length) { if (opts && opts.onDone) { opts.onDone({ right: 0, total: 0, none: true }); return; } alert('No words can be traced yet.'); return; }
    let idx = 0, skipped = 0;
    run = { cleanup() { window.__shorashimTrace = null; } };
    const showWord = async () => {
      if (opts && idx >= deck.length) { if (opts.onDone) opts.onDone({ right: deck.length - skipped, total: deck.length }); return; }
      const w = deck[idx % deck.length], letters = traceLetters(w.front);
      open(`<div class="game-head"><div><h3>✍️ Tracing</h3><span class="muted">Trace every letter with your finger or the mouse. Follow the orange arrows (and numbers).</span></div><div class="game-scorebox"><span>Word ${idx + 1}</span><button id="trClear" class="ghost" type="button">Clear</button><button id="trSkip" class="ghost" type="button">Skip →</button></div></div>
        <div class="pa-trace-label" dir="rtl" lang="he">${escapeHTML(w.front)}</div>
        <div class="pa-trace-wrap" id="trWrap"><canvas id="trBase" width="${W}" height="${H}"></canvas><canvas id="trInk" width="${W}" height="${H}"></canvas></div>
        <div id="trMsg" class="game-message">Start on the first letter (right side) and follow the arrows.</div>
        <div class="pa-trace-foot"><span class="muted">${escapeHTML(w.english)}</span> ${speakBtn(w.english)}<button id="trNext" class="primary hidden" type="button">Next word →</button></div>`);
      $('trSkip').onclick = () => { skipped++; emit(w.key, false, 'trace'); idx++; showWord(); };
      try { await Promise.race([document.fonts.load(`200px ${TRACE_FONT}`, letters.join('')), new Promise(r => setTimeout(r, 1800))]); } catch (e) { /* fall back to whatever font is available */ }
      if (!$('trBase')) return; // the student left meanwhile
      setupTrace(w, letters, () => { idx++; showWord(); });
    };
    showWord();
  }

  function setupTrace(w, letters, onNext) {
    const base = $('trBase'), ink = $('trInk'), bctx = base.getContext('2d'), ictx = ink.getContext('2d');
    // Size and place the word from its real measured height, so tall letters (lamed) and low ones (final kaf, nun,
    // pe, tsadi) fit fully with room above and below.
    const REF = 300, GAP = 0.04, TS = window.ShorashimTraceStrokes;
    bctx.font = `${REF}px ${TRACE_FONT}`; bctx.textBaseline = 'alphabetic'; bctx.direction = 'ltr';
    const inkOf = l => { const m = bctx.measureText(l); return { w: m.width, asc: m.actualBoundingBoxAscent != null ? m.actualBoundingBoxAscent : REF * 0.85, desc: m.actualBoundingBoxDescent != null ? m.actualBoundingBoxDescent : REF * 0.25 }; };
    const refInk = letters.map(inkOf);
    const refWord = { width: refInk.reduce((a, m) => a + m.w, 0) + (letters.length - 1) * REF * GAP, ascent: Math.max(...refInk.map(m => m.asc)), descent: Math.max(0, ...refInk.map(m => m.desc)) };
    const fit = TS.fitWord(refWord, REF, W, H, 40, 56), size = fit.size, baseline = fit.baseline;
    bctx.font = `${size}px ${TRACE_FONT}`;
    const widths = letters.map(l => bctx.measureText(l).width), gap = size * GAP, total = widths.reduce((a, b) => a + b, 0) + (letters.length - 1) * gap;
    // Hebrew reads right to left: the first letter sits at the right.
    let x = (W + total) / 2;
    const pos = letters.map((l, i) => {
      x -= widths[i]; const m = bctx.measureText(l);
      const p = { l, x, w: widths[i], box: { left: x - (m.actualBoundingBoxLeft || 0), right: x + (m.actualBoundingBoxRight != null ? m.actualBoundingBoxRight : widths[i]), top: baseline - (m.actualBoundingBoxAscent != null ? m.actualBoundingBoxAscent : size * 0.85), bottom: baseline + (m.actualBoundingBoxDescent != null ? m.actualBoundingBoxDescent : size * 0.25) } };
      x -= gap; return p;
    });
    const arrows = pos.map(p => TS.arrowsFor(p.l, p.box, 44));

    const smallW = Math.round(W * SCALE), smallH = Math.round(H * SCALE);
    const sm = document.createElement('canvas'); sm.width = smallW; sm.height = smallH;
    const sctx = sm.getContext('2d', { willReadFrequently: true });
    const alphaMask = (draw) => {
      sctx.setTransform(SCALE, 0, 0, SCALE, 0, 0); sctx.clearRect(0, 0, W, H); draw(sctx);
      const d = sctx.getImageData(0, 0, smallW, smallH).data, out = new Uint8Array(smallW * smallH);
      for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3] > 40 ? 1 : 0;
      return out;
    };
    const setFont = c => { c.font = `${size}px ${TRACE_FONT}`; c.textBaseline = 'alphabetic'; c.direction = 'ltr'; };
    const letterMasks = pos.map(p => alphaMask(c => { setFont(c); c.fillStyle = '#000'; c.fillText(p.l, p.x, baseline); }));
    const tolerance = alphaMask(c => { setFont(c); c.fillStyle = '#000'; c.strokeStyle = '#000'; c.lineJoin = 'round'; c.lineWidth = BRUSH * 0.9; pos.forEach(p => { c.fillText(p.l, p.x, baseline); c.strokeText(p.l, p.x, baseline); }); });

    let done = pos.map(() => false), finished = false;
    const paintBase = () => {
      bctx.clearRect(0, 0, W, H); setFont(bctx); bctx.lineJoin = 'round';
      pos.forEach((p, i) => {
        bctx.fillStyle = done[i] ? '#bbf7d0' : '#f8fafc'; bctx.fillText(p.l, p.x, baseline);
        bctx.lineWidth = 3; bctx.strokeStyle = done[i] ? '#16a34a' : '#64748b'; bctx.setLineDash(done[i] ? [] : [9, 7]); bctx.strokeText(p.l, p.x, baseline);
      });
      bctx.setLineDash([]);
      pos.forEach((p, i) => { if (!done[i]) drawArrows(arrows[i]); });
    };
    // Short orange arrows that follow the start of each stroke: where it starts and which way it goes; numbered when a
    // letter has several strokes.
    const drawArrows = list => {
      list.forEach(a => {
        const pth = a.path; if (!pth || pth.length < 2) return;
        const tip = pth[pth.length - 1], back = pth[Math.max(0, pth.length - 7)];
        const dx = tip.x - back.x, dy = tip.y - back.y, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
        bctx.save(); bctx.strokeStyle = '#ea580c'; bctx.fillStyle = '#ea580c'; bctx.lineWidth = 5; bctx.lineCap = 'round'; bctx.lineJoin = 'round'; bctx.setLineDash([]);
        bctx.beginPath(); bctx.arc(a.from.x, a.from.y, 5, 0, Math.PI * 2); bctx.fill();
        bctx.beginPath(); bctx.moveTo(pth[0].x, pth[0].y); pth.forEach(q => bctx.lineTo(q.x, q.y)); bctx.stroke();
        bctx.beginPath(); bctx.moveTo(tip.x + ux * 10, tip.y + uy * 10); bctx.lineTo(tip.x - uy * 8, tip.y + ux * 8); bctx.lineTo(tip.x + uy * 8, tip.y - ux * 8); bctx.closePath(); bctx.fill();
        if (a.numbered) {
          bctx.beginPath(); bctx.arc(a.badge.x, a.badge.y, 13, 0, Math.PI * 2); bctx.fillStyle = '#fff'; bctx.fill(); bctx.lineWidth = 3; bctx.stroke();
          bctx.fillStyle = '#c2410c'; bctx.font = 'bold 18px sans-serif'; bctx.textAlign = 'center'; bctx.textBaseline = 'middle'; bctx.fillText(String(a.n), a.badge.x, a.badge.y + 1);
        }
        bctx.restore();
      });
    };
    paintBase();

    const userMask = () => { sctx.setTransform(SCALE, 0, 0, SCALE, 0, 0); sctx.clearRect(0, 0, W, H); sctx.drawImage(ink, 0, 0); const d = sctx.getImageData(0, 0, smallW, smallH).data, out = new Uint8Array(smallW * smallH); for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3] > 40 ? 1 : 0; return out; };
    const msg = (t, k) => { const m = $('trMsg'); if (m) { m.textContent = t; m.className = 'game-message ' + (k || ''); } };
    const evaluate = () => {
      const tp = M.traceProgress(letterMasks, userMask(), tolerance);
      // A letter that was completed stays completed even if the child keeps scribbling.
      tp.done.forEach((d, i) => { if (d && !tp.scribbled) done[i] = true; });
      paintBase();
      const n = done.filter(Boolean).length;
      if (tp.scribbled && n < done.length) { msg('Stay on the letters — tap Clear and trace slowly.', 'wrong'); return; }
      if (done.every(Boolean) && !finished) {
        finished = true; recordPractice(w.key, 'trace'); emit(w.key, true, 'trace');
        msg('✓ Traced every letter!', 'correct');
        const nb = $('trNext'); nb.classList.remove('hidden'); nb.onclick = onNext;
      } else if (!finished) msg(`${n} of ${done.length} letters traced.`, '');
    };

    let drawing = false, last = null;
    const pt = e => { const r = ink.getBoundingClientRect(); return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height }; };
    ictx.lineCap = 'round'; ictx.lineJoin = 'round'; ictx.lineWidth = BRUSH; ictx.strokeStyle = 'rgba(37,99,235,.55)';
    ink.addEventListener('pointerdown', e => { if (finished) return; e.preventDefault(); drawing = true; last = pt(e); try { ink.setPointerCapture(e.pointerId); } catch (x) { /* synthetic events */ } ictx.beginPath(); ictx.moveTo(last.x, last.y); ictx.lineTo(last.x + 0.01, last.y); ictx.stroke(); });
    ink.addEventListener('pointermove', e => { if (!drawing) return; e.preventDefault(); const p = pt(e); ictx.beginPath(); ictx.moveTo(last.x, last.y); ictx.lineTo(p.x, p.y); ictx.stroke(); last = p; });
    const end = e => { if (!drawing) return; drawing = false; evaluate(); };
    ink.addEventListener('pointerup', end); ink.addEventListener('pointercancel', end);
    $('trClear').onclick = () => { ictx.clearRect(0, 0, W, H); if (!finished) { done = pos.map(() => false); paintBase(); msg('Start on the first letter (right side) and follow the arrows.'); } };
    // Test hook: where the letters are, in canvas pixels.
    window.__shorashimTrace = { size, baseline, boxes: pos.map(p => p.box), arrows, width: W, height: H, scale: SCALE, smallW, letterMasks, letters: pos.map(p => p.l), isDone: () => done.slice(), finished: () => finished };
  }

  /* ================= menu ================= */
  function bind() {
    const tiles = { mc: startMultipleChoice, match: startMatching, trace: startTracing };
    document.querySelectorAll('[data-practice]').forEach(b => b.addEventListener('click', () => { const f = tiles[b.dataset.practice]; if (f) f(); }));
  }
  // Other activity files (Find the Shoresh, Spot the Words) share the stage and the replace-the-running-one rule.
  const claim = cleanup => { stop(); run = { cleanup: cleanup || (() => {}) }; };
  window.ShorashimPractice = { presence, startMultipleChoice, startMatching, startTracing, traceLetters, open, claim, stop, speakBtn, emit, needWords, words };
  bind();
})();
