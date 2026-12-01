/* Shorashim practice: "Find the Shoresh" and "Spot the Words".
   Both only ever use shorashim the student has learned (and that the word bank in shoresh-bank.js covers).
   A. Find the Shoresh: one real Chumash word, pick its shoresh from 4 choices.
   B. Spot the Words:   one shoresh, 4 real Chumash words; one to four of them have it. Tap every word that
                        has it, then press Check. Points are partial: one for every word judged right.
   After each answer the shoresh letters are highlighted inside the word.
   Answers count toward mastery (practice stages "shoresh" / "spot") and toward the daily word points.
   The teacher turns each mode on for the class (settings.practiceModes); both are OFF until then.
   Loaded after practice-activities.js, shoresh-bank.js, shorashim-words.js. */
(function () {
  'use strict';
  const B = window.ShorashimBank, P = window.ShorashimPractice;
  if (!B || !P || !window.B3Words) return;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const MODES = { findShoresh: 'Find the Shoresh', spotWords: 'Spot the Words' };

  const modeOn = id => { try { const m = db.settings && db.settings.practiceModes; return !!(m && m[id] === true); } catch (e) { return false; } };

  /* rootId -> { root, keys:[learned item keys] }, only for words the student has learned. */
  function learnedRoots() {
    const out = new Map();
    window.B3Words.groups('shorashim').forEach(g => {
      let r = B.rootOfItem({ front: g.front, english: g.english });
      for (let i = 0; !r && i < g.keys.length; i++) { const it = getItem(g.keys[i]); r = it && B.rootOfItem(it); }
      if (!r) return;
      const e = out.get(r.id) || { root: r, keys: [] };
      e.keys.push(g.keys[0]); out.set(r.id, e);
    });
    return out;
  }
  function rootIdOfKey(key) { for (const [id, e] of learnedRoots()) if (e.keys.includes(key)) return id; return null; }
  const weightOf = key => { try { return window.B3Path ? window.B3Path.weight(key) : 1; } catch (e) { return 1; } };

  /* Which roots to ask about, and how often.
     opts.focusKeys: words being learned now (asked most), opts.reviewKeys: earlier words mixed in. */
  function plan(opts) {
    const roots = learnedRoots(), weights = {};
    if (!roots.size) return null;
    const focusIds = new Set(), reviewIds = new Set();
    ((opts && opts.focusKeys) || []).forEach(k => { for (const [id, e] of roots) if (e.keys.includes(k)) focusIds.add(id); });
    ((opts && opts.reviewKeys) || []).forEach(k => { for (const [id, e] of roots) if (e.keys.includes(k)) reviewIds.add(id); });
    let ids = [...roots.keys()];
    if (focusIds.size) ids = [...new Set([...focusIds, ...reviewIds])];
    ids.forEach(id => { weights[id] = (focusIds.has(id) ? 3 : 1) + (roots.get(id).keys.reduce((m, k) => Math.max(m, weightOf(k) - 1), 0)); });
    return { roots, ids, weights };
  }

  function recordRoot(rootId, roots, stage) {
    const e = roots.get(rootId); if (!e) return;
    e.keys.forEach(k => { try { recordPractice(k, stage); } catch (err) { /* offline preview */ } });
  }
  function emitRoot(rootId, roots, ok, stage) { const e = roots.get(rootId); if (e) e.keys.forEach(k => P.emit(k, ok, stage)); }
  function givePoints(n, spentMs) { const w = window.B3ShorashimWordPoints; if (!w || !w.countWord) return; for (let i = 0; i < n; i++) w.countWord(spentMs); }

  const needLearnMsg = 'Learn a few shorashim first (like רָאָה, שָׁמַע or אָמַר), then come back to find them inside real Chumash words.';

  /* ================= A. Find the Shoresh ================= */
  function startFind(o) {
    P.stop(); P.presence && P.presence("shoresh");
    const opts = o && (o.focusKeys || o.onDone || o.count) ? o : null;
    if (!modeOn('findShoresh')) { alert('Your teacher turned Find the Shoresh off for now.'); return; }
    const pl = plan(opts);
    if (!pl) { if (opts && opts.onDone) { opts.onDone({ right: 0, total: 0, none: true }); return; } alert(needLearnMsg); return; }
    const total = (opts && opts.count) || 10, st = { i: 0, right: 0, score: 0, last: '', locked: false };
    P.claim();
    const renderQ = () => {
      if (st.i >= total) {
        if (opts && opts.onDone) { opts.onDone({ right: st.right, total }); return; }
        P.open(`<div class="game-finish"><div class="finish-icon">🔍</div><h3>Round complete!</h3><p><b>${st.right} of ${total}</b> right.</p><button id="fsAgain" class="primary">Play again</button></div>`);
        $('fsAgain').onclick = () => startFind(); return;
      }
      const q = B.buildFindQuestion({ learned: pl.ids, weights: pl.weights, avoidForm: st.last });
      st.last = q.form.he; st.locked = false; const t0 = performance.now();
      P.open(`<div class="game-head"><div><h3>🔍 Find the Shoresh</h3><span class="muted">Which shoresh is inside this word?</span></div><div class="game-scorebox"><span>${st.i + 1} / ${total}</span></div></div>
        <div class="pa-prompt sh-word" id="fsWord" dir="rtl" lang="he">${esc(q.form.he)}</div>
        <div class="pa-choices" id="fsChoices">${q.choices.map((c, n) => `<div class="pa-choice" data-n="${n}"><button type="button" class="pa-choice-btn sh-rootbtn"><span class="sh-rootletters" dir="rtl" lang="he">${esc(c.disp)}</span><small>${esc(c.gloss)}</small></button></div>`).join('')}</div>
        <div id="fsMsg" class="game-message">Tap the shoresh you think it is.</div>
        <div class="pa-trace-foot"><button id="fsNext" class="primary hidden" type="button">Next →</button></div>`);
      document.querySelectorAll('#fsChoices .pa-choice').forEach(box => {
        const c = q.choices[+box.dataset.n];
        box.querySelector('button').onclick = () => {
          if (st.locked) return; st.locked = true;
          const spent = performance.now() - t0;
          $('fsWord').innerHTML = B.highlightHTML(q.form, esc, 'sh-root');
          document.querySelectorAll('#fsChoices .pa-choice').forEach((b, n) => { const x = q.choices[n]; if (x.correct) b.classList.add('correct'); b.querySelector('button').disabled = true; });
          const m = $('fsMsg');
          if (c.correct) {
            st.right++; st.score += 1; box.classList.add('correct');
            recordRoot(q.rootId, pl.roots, 'shoresh'); emitRoot(q.rootId, pl.roots, true, 'shoresh'); givePoints(1, spent);
            m.textContent = `Correct! ${q.form.he} means “${q.form.gloss}”. The shoresh letters are lit up.`; m.className = 'game-message correct';
          } else {
            box.classList.add('wrong'); emitRoot(q.rootId, pl.roots, false, 'shoresh');
            m.textContent = `Not quite. ${q.form.he} (“${q.form.gloss}”) comes from ${q.root.disp} — ${q.root.gloss}. The shoresh letters are lit up.`; m.className = 'game-message wrong';
          }
          const nb = $('fsNext'); nb.classList.remove('hidden'); nb.onclick = () => { st.i++; renderQ(); }; nb.focus({ preventScroll: true });
        };
      });
    };
    renderQ();
  }

  /* ================= B. Spot the Words ================= */
  function startSpot(o) {
    P.stop(); P.presence && P.presence("spot");
    const opts = o && (o.focusKeys || o.onDone || o.count) ? o : null;
    if (!modeOn('spotWords')) { alert('Your teacher turned Spot the Words off for now.'); return; }
    const pl = plan(opts);
    if (!pl) { if (opts && opts.onDone) { opts.onDone({ right: 0, total: 0, none: true }); return; } alert(needLearnMsg); return; }
    const total = (opts && opts.count) || 5, st = { i: 0, points: 0, possible: 0, perfect: 0, last: '' };
    P.claim();
    const pickRoot = () => {
      const bag = []; pl.ids.forEach(id => { for (let n = 0; n < (pl.weights[id] || 1); n++) bag.push(id); });
      const pool = bag.filter(id => id !== st.last); const from = pool.length ? pool : bag;
      return from[Math.floor(Math.random() * from.length)];
    };
    const renderRound = () => {
      if (st.i >= total) {
        if (opts && opts.onDone) { opts.onDone({ right: st.perfect, total, points: st.points, possible: st.possible }); return; }
        P.open(`<div class="game-finish"><div class="finish-icon">🔎</div><h3>Round complete!</h3><p><b>${st.points} of ${st.possible}</b> points · ${st.perfect} perfect round${st.perfect === 1 ? '' : 's'}.</p><button id="spAgain" class="primary">Play again</button></div>`);
        $('spAgain').onclick = () => startSpot(); return;
      }
      const rootId = pickRoot(); st.last = rootId;
      const round = B.buildSpotRound({ rootId }); if (!round) { st.i++; renderRound(); return; }
      const sel = new Set(); let checked = false; const t0 = performance.now();
      P.open(`<div class="game-head"><div><h3>🔎 Spot the Words</h3><span class="muted">Tap every word that has this shoresh. One, two, three or all four may have it.</span></div><div class="game-scorebox"><span>${st.i + 1} / ${total}</span><span>⭐ ${st.points}</span></div></div>
        <div class="sh-target"><span class="sh-rootletters big" dir="rtl" lang="he">${esc(round.root.disp)}</span><small>${esc(round.root.gloss)}</small></div>
        <div class="sh-tiles" id="spTiles">${round.tiles.map((t, n) => `<button type="button" class="sh-tile" data-n="${n}" aria-pressed="false"><span class="sh-tileword" dir="rtl" lang="he">${esc(t.he)}</span><small class="sh-tilenote"></small></button>`).join('')}</div>
        <div id="spMsg" class="game-message">Tap the words, then press Check.</div>
        <div class="pa-trace-foot"><button id="spCheck" class="primary" type="button">Check ✔</button><button id="spNext" class="primary hidden" type="button">Next →</button></div>`);
      const tiles = [...document.querySelectorAll('#spTiles .sh-tile')];
      tiles.forEach(b => b.onclick = () => {
        if (checked) return; const n = +b.dataset.n;
        if (sel.has(n)) sel.delete(n); else sel.add(n);
        b.classList.toggle('selected', sel.has(n)); b.setAttribute('aria-pressed', sel.has(n) ? 'true' : 'false');
      });
      $('spCheck').onclick = () => {
        if (checked) return; checked = true;
        const spent = performance.now() - t0, res = B.scoreSpot(round.tiles, [...sel]);
        tiles.forEach((b, n) => {
          const t = round.tiles[n], right = res.right[n];
          b.disabled = true; b.classList.remove('selected');
          b.classList.add(right ? 'right' : 'wrong', t.has ? 'has' : 'hasnt');
          b.querySelector('.sh-tileword').innerHTML = t.has ? B.highlightHTML(t, esc, 'sh-root') : B.highlightHTML(t, esc, 'sh-other');
          b.querySelector('.sh-tilenote').textContent = t.has
            ? (sel.has(n) ? '✓ has it' : '✗ you missed this one') + ' · ' + t.gloss
            : (sel.has(n) ? '✗ not this shoresh' : '✓ correctly left out') + ' · from ' + B.BY_ID.get(t.root).disp + ' (' + t.gloss + ')';
        });
        st.points += res.points; st.possible += res.total; if (res.perfect) st.perfect++;
        if (res.perfect) recordRoot(rootId, pl.roots, 'spot');
        emitRoot(rootId, pl.roots, res.perfect, 'spot'); givePoints(res.points, spent);
        const m = $('spMsg');
        m.textContent = res.perfect ? `Perfect! All 4 right (+${res.points} points).` : `${res.points} of 4 right (+${res.points} point${res.points === 1 ? '' : 's'}). Lit-up letters are the shoresh.`;
        m.className = 'game-message ' + (res.perfect ? 'correct' : 'wrong');
        $('spCheck').classList.add('hidden');
        const nb = $('spNext'); nb.classList.remove('hidden'); nb.onclick = () => { st.i++; renderRound(); }; nb.focus({ preventScroll: true });
      };
    };
    renderRound();
  }

  /* ================= teacher on/off + menu ================= */
  function applyModes() {
    [['findShoresh', 'shoresh'], ['spotWords', 'spot']].forEach(([mode, id]) => {
      const on = modeOn(mode);
      document.querySelectorAll(`[data-practice="${id}"],[data-more-practice="${id}"]`).forEach(b => b.classList.toggle('hidden', !on));
    });
  }
  function bind() {
    document.querySelectorAll('[data-practice="shoresh"]').forEach(b => b.addEventListener('click', () => startFind()));
    document.querySelectorAll('[data-practice="spot"]').forEach(b => b.addEventListener('click', () => startSpot()));
    applyModes();
  }
  const origRenderAll = typeof renderAll === 'function' ? renderAll : null;
  if (origRenderAll) renderAll = function modesAwareRenderAll() { const r = origRenderAll.apply(this, arguments); applyModes(); return r; };
  const origGo = goScreen;
  goScreen = function modesAwareGo(id) { const r = origGo.apply(this, arguments); if (id === 'practiceScreen' || id === 'reviewScreen') applyModes(); return r; };

  const style = document.createElement('style');
  style.textContent = `
  .sh-root{color:#e11d48}
  .sh-other{color:#64748b}
  .sh-rootbtn{flex-direction:column;gap:2px}.sh-rootbtn small,.sh-tile small,.sh-target small{font-size:.8rem;font-weight:600;color:#64748b}
  .sh-rootletters{font-size:2rem;font-weight:900;letter-spacing:.08em}.sh-rootletters.big{font-size:3rem}
  .sh-target{display:flex;flex-direction:column;align-items:center;margin:6px 0 14px;padding:10px;border:3px dashed #a5b4fc;border-radius:18px;background:#eef2ff;max-width:420px;margin-left:auto;margin-right:auto}
  .sh-tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;max-width:820px;margin:0 auto}
  .sh-tile{display:flex;flex-direction:column;align-items:center;gap:4px;min-height:96px;padding:12px;border:3px solid #cbd5e1;border-radius:18px;background:#fff;cursor:pointer;color:#172033;font:inherit}
  .sh-tile:hover:not(:disabled){border-color:#818cf8}
  .sh-tile.selected{background:#e0e7ff;border-color:#4f46e5;box-shadow:0 0 0 3px #c7d2fe}
  .sh-tileword{font-size:2.4rem;font-weight:900;direction:rtl}
  .sh-tile.right{background:#dcfce7;border-color:#16a34a}.sh-tile.wrong{background:#fee2e2;border-color:#dc2626}
  .sh-tilenote{min-height:1.2em;text-align:center}
  .sh-tile:disabled{cursor:default;color:#172033}
  @media(max-width:650px){.sh-tiles{grid-template-columns:1fr}.sh-tileword{font-size:2rem}}`;
  document.head.appendChild(style);

  window.B3Shoresh = { startFind, startSpot, rootIdOfKey, learnedRoots, modeOn, MODES, applyModes };
  const init = () => bind();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
