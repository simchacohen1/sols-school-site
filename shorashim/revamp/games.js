/* Shorashim revamp: the games, drawn into a box. Tap or drag only, no typing.
   Every game gets (box, data, o) and returns a stop() function. o = { say(text, cls), onDone(result), B (the shoresh bank, for the shoresh games) }.
   result = { ok } for a scored game (ok = no mistakes), or { effort: true, points? } for the practice games (flashcard, tracing, memory flip): points and practice credit, never right or wrong.
   Sound: no game plays a sound by itself; English words only have a 🔊 button he presses. Hebrew words never need one. */
(function (root) {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const shuffle = a => { const r = a.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };
  const NIKUD = /[֑-ׇ]/g;
  const timers = () => { const t = { ids: [], raf: 0, on: true }; t.set = (f, ms) => { const id = setTimeout(() => { if (t.on) f(); }, ms); t.ids.push(id); return id; }; t.stop = () => { t.on = false; t.ids.forEach(clearTimeout); cancelAnimationFrame(t.raf); }; return t; };
  /* the picture of a Hebrew word, or '' (app.js decides: only while the word is new) */
  const hpic = (o, id) => (o.heb ? o.heb(id) : ''), withPic = p => (p ? ' hepic' : '');
  const prompt = (q, o) => q.prompt.he ? `<div class="gprompt he" dir="rtl" lang="he">${esc(q.prompt.he)}${hpic(o, q.target)}</div>` : `<div class="gprompt"><span class="en">${esc(q.prompt.en)}</span><button type="button" class="btn ghost speak" data-say="${esc(q.prompt.en)}" aria-label="Hear ${esc(q.prompt.en)}">🔊 Hear it</button></div>`;

  /* ----- Memory flip: 6 numbered cards face down. For fun only: a wrong flip means he forgot where the card was, not the word,
     so it ends with points (more for fewer wrong flips) and practice credit, never a right or wrong. ----- */
  function memory(box, q, o) {
    let open = [], matched = new Set(), busy = false, mistakes = 0, done = false; const T = timers();
    const paint = () => {
      box.innerHTML = '<div class="mgrid">' + q.cards.map(c => {
        const p = q.pairs.find(x => x.id === c.id), up = matched.has(c.n) || open.includes(c.n);
        const face = c.side === 'he' ? `<button type="button" class="mc up he${withPic(hpic(o, p.id))}${matched.has(c.n) ? ' ok' : ''}" dir="rtl" lang="he" disabled>${esc(p.he)}${hpic(o, p.id)}</button>`
          : `<button type="button" class="mc up${matched.has(c.n) ? ' ok' : ''}" disabled>${esc(p.en)}</button>` + o.say(p.en, 'tiny');
        return `<div class="mcell${up ? ' faceup' : ''}">` + (up ? face : `<button type="button" class="mc down" data-n="${c.n}" aria-label="Card ${c.n}"><span class="mnum">${c.n}</span></button>`) + '</div>';
      }).join('') + '</div>';
      box.querySelectorAll('.mc.down').forEach(b => b.onclick = () => flip(Number(b.dataset.n)));
    };
    const flip = n => {
      if (busy || done || open.includes(n) || matched.has(n)) return;
      open.push(n); paint();
      if (open.length < 2) return;
      const [a, b] = open.map(k => q.cards.find(c => c.n === k));
      if (a.id === b.id && a.side !== b.side) {
        open.forEach(k => matched.add(k)); open = []; paint();
        if (matched.size === q.cards.length) { done = true; T.set(() => o.onDone({ effort: true, points: mistakes <= 2 ? 6 : 4, pairs: q.pairs.map(p => ({ id: p.id })) }), 700); }
      } else { mistakes++; busy = true; T.set(() => { open = []; busy = false; paint(); }, 1100); }
    };
    paint();
    return T.stop;
  }

  /* ----- Drag and drop (owner 2026-12-23): he drags each of 5 Hebrew words onto its English meaning. Right: it snaps in with a green check and its English is read (English only, owner 2026-12-27).
     Wrong: it goes back to its place, and that is a miss for that word. It ends when all 5 are in. Mouse, finger and pen alike; he can also tap a word and
     then its meaning (and the same with the keyboard). ----- */
  function drag(box, q, o) {
    const T = timers(), get = id => q.pairs.find(p => p.id === id), missed = new Set(), placed = new Set(); let held = null, picked = null, done = false;
    box.innerHTML = '<div class="dd"><div class="ddrow ddhe">' + q.hebOrder.map(id => `<div class="ddhome"><button type="button" class="ddword he${withPic(hpic(o, id))}" data-id="${esc(id)}" dir="rtl" lang="he"><span>${esc(get(id).he)}</span>${hpic(o, id)}</button></div>`).join('')
      + '</div><div class="ddrow dden">' + q.enOrder.map(id => `<div class="ddslot" data-id="${esc(id)}"><button type="button" class="ddplace" aria-label="Put the word on: ${esc(get(id).en)}"><span class="dddrop"></span><span class="ddmean">${esc(get(id).en)}</span></button>${o.say(get(id).en, 'tiny')}</div>`).join('')
      + '</div><p class="tfmsg" aria-live="polite"></p></div>';
    const msg = box.querySelector('.tfmsg'), slots = Array.from(box.querySelectorAll('.ddslot')), wordsEl = Array.from(box.querySelectorAll('.ddword'));
    const pick = b => { if (picked) picked.classList.remove('sel'); picked = b; if (b) b.classList.add('sel'); };
    const home = b => { b.classList.remove('held'); b.classList.add('back'); b.style.transform = ''; T.set(() => b.classList.remove('back'), 320); };
    const drop = (b, slot) => {
      if (done || placed.has(b.dataset.id) || slot.classList.contains('ok')) return home(b);
      pick(null);
      if (slot.dataset.id !== b.dataset.id) {
        missed.add(b.dataset.id); home(b); msg.textContent = '✗ Not that one. Try another meaning.';
        [b, slot].forEach(x => x.classList.add('miss')); T.set(() => [b, slot].forEach(x => x.classList.remove('miss')), 600); return;
      }
      placed.add(b.dataset.id); slot.classList.add('ok'); slot.querySelector('.ddplace').disabled = true;
      slot.querySelector('.dddrop').innerHTML = '<b class="ddcheck" aria-label="Right">✓</b><span class="he" dir="rtl" lang="he">' + esc(get(b.dataset.id).he) + '</span>';
      b.classList.remove('held'); b.style.transform = ''; b.disabled = true; b.classList.add('gone');
      msg.textContent = '✓ Right!'; if (o.play) o.play(b.dataset.id);
      if (placed.size === q.pairs.length) { done = true; T.set(() => o.onDone({ ok: !missed.has(q.target), pairs: q.pairs.map(p => ({ id: p.id, ok: !missed.has(p.id) })) }), 900); }
    };
    // the meaning under the pointer, else the one the word covers most: he does not have to be exact
    const under = (b, x, y) => {
      const open = slots.filter(s => !s.classList.contains('ok')), r = b.getBoundingClientRect(), at = open.find(s => { const t = s.getBoundingClientRect(); return x >= t.left && x <= t.right && y >= t.top && y <= t.bottom; });
      if (at) return at;
      const cover = s => { const t = s.getBoundingClientRect(); return Math.max(0, Math.min(r.right, t.right) - Math.max(r.left, t.left)) * Math.max(0, Math.min(r.bottom, t.bottom) - Math.max(r.top, t.top)); };
      const best = open.slice().sort((a, c) => cover(c) - cover(a))[0]; return best && cover(best) > r.width * r.height * 0.2 ? best : null;
    };
    const light = s => slots.forEach(x => x.classList.toggle('over', x === s));
    wordsEl.forEach(b => {
      b.onpointerdown = e => { if (done || held || b.disabled || e.button > 0) return; held = { b, id: e.pointerId, x: e.clientX, y: e.clientY, moved: false }; try { b.setPointerCapture(e.pointerId); } catch (x) { /* an old browser */ } };
      b.onpointermove = e => {
        if (!held || held.b !== b || held.id !== e.pointerId) return; const dx = e.clientX - held.x, dy = e.clientY - held.y;
        if (!held.moved && Math.hypot(dx, dy) < 7) return;
        if (!held.moved) { held.moved = true; pick(null); b.classList.remove('back'); b.classList.add('held'); b.setAttribute('data-overlap-ok', 'the word he is dragging'); }
        b.style.transform = `translate(${dx}px,${dy}px) scale(1.05)`; light(under(b, e.clientX, e.clientY)); e.preventDefault();
      };
      const end = (e, cancelled) => {
        if (!held || held.b !== b || held.id !== e.pointerId) return; const was = held; held = null; light(null); if (!was.moved) return;
        b.dataset.dragged = String(Date.now()); const s = cancelled ? null : under(b, e.clientX, e.clientY); b.removeAttribute('data-overlap-ok'); if (s) drop(b, s); else home(b);
      };
      b.onpointerup = e => end(e, false); b.onpointercancel = e => end(e, true);
      b.onclick = () => { if (done || b.disabled || Date.now() - Number(b.dataset.dragged || 0) < 300) return; pick(picked === b ? null : b); if (picked) msg.textContent = 'Now tap its meaning.'; };
    });
    slots.forEach(s => { s.querySelector('.ddplace').onclick = () => { if (picked) drop(picked, s); }; });
    return () => { done = true; held = null; T.stop(); };
  }

  /* ----- True or false: "does this Hebrew word mean this?" ----- */
  function truefalse(box, q, o) {
    let i = 0, wrong = 0, locked = false; const T = timers();
    const show = () => {
      const r = q.rounds[i];
      box.innerHTML = `<div class="tfround"><p class="tfcount">${i + 1} of ${q.rounds.length}</p>`
        + `<div class="tfpair"><span class="he" dir="rtl" lang="he">${esc(r.he)}</span>${hpic(o, r.id)}<span class="tfeq">means</span><span class="en">${esc(r.en)}</span>${o.say(r.en, 'big')}</div>`
        + '<div class="row"><button type="button" class="btn tfyes" data-a="1">✓ Yes</button><button type="button" class="btn tfno" data-a="0">✗ No</button></div><p class="tfmsg" aria-live="polite"></p></div>';
      locked = false; box.querySelectorAll('[data-a]').forEach(b => b.onclick = () => answer(b.dataset.a === '1'));
    };
    const answer = said => {
      if (locked) return; locked = true;
      const r = q.rounds[i], ok = said === r.yes; if (!ok) wrong++;
      box.querySelectorAll('[data-a]').forEach(b => { b.disabled = true; if ((b.dataset.a === '1') === r.yes) b.classList.add('right'); else if ((b.dataset.a === '1') === said) b.classList.add('wrong'); });
      box.querySelector('.tfmsg').textContent = ok ? '✓ Right!' : (r.yes ? '✗ Not quite. Yes, it does mean that.' : '✗ Not quite. No, it does not mean that.');
      T.set(() => { i++; if (i < q.rounds.length) show(); else o.onDone({ ok: wrong === 0 }); }, 1100);
    };
    show();
    return T.stop;
  }

  /* ----- Word race (owner 2026-12-27): ONE race over n words. The robot drives from start to finish at one steady pace; the car moves one step for each
     word he gets right (a wrong tap does not move it, he tries again), so only the last word brings it to the finish. The track stays as it is between the words.
     A right answer is right even when the robot is already there. Returns { ask(q, o), stop(), state() }; ask shows the next word on the same track.
     The robot's time counts only while the page is really moving: a hidden tab stops it, and stop() ends everything. ----- */
  /* drawn, not an emoji: it faces the finish and is the same size on every computer */
  const CAR = '<svg viewBox="0 0 120 60" aria-hidden="true"><path d="M4 14h20v9H4z" fill="#7f1d1d"/><path d="M8 22h8v12H8z" fill="#7f1d1d"/><path d="M8 34q22-6 36-8l10-12h16l8 11q24 3 36 12v8H8z" fill="#ef4444" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/><path d="M52 24l6-8h9l6 8z" fill="#bfe3ff"/><circle cx="62" cy="13" r="7" fill="#ffc21a" stroke="#7a4a00" stroke-width="2"/><path d="M80 34h22" stroke="#ffd98a" stroke-width="5" stroke-linecap="round"/><g fill="#1f2937" stroke="#fff" stroke-width="2.5"><circle cx="28" cy="45" r="13"/><circle cx="92" cy="45" r="13"/></g><g fill="#cbd5e1"><circle cx="28" cy="45" r="5"/><circle cx="92" cy="45" r="5"/></g></svg>';
  function race(box, n) {
    const T = timers(), limit = n * RACE.perWordMs, el = document.createElement('div'); el.className = 'rcgame';
    let hold = 0, ran = 0, last = performance.now(), right = 0, asked = 0, over = false, said = '';
    el.innerHTML = '<div class="rcword"></div><p class="rcpos" aria-live="polite"></p><div class="racetrack"><div class="lane"><span class="racer you" id="rcYou">' + CAR + '</span></div><div class="lane"><span class="racer bot" id="rcBot">🤖</span></div></div><div class="rcanswers"></div>';
    const get = c => el.querySelector(c), you = get('.you'), bot = get('.bot'), pos = get('.rcpos');
    const at = (x, p) => { x.style.setProperty('--p', String(p)); };
    const where = () => { const p = Math.min(1, ran / limit), t = right / n > p ? '🏎️ You are ahead!' : p >= 1 ? '🤖 The robot is at the finish. Keep going!' : ran < 900 ? 'Ready, set, go!' : '🤖 The robot is ahead. Catch up!'; if (hold > performance.now()) said = ''; else if (t !== said) pos.textContent = said = t; at(bot, p); return p; };
    const frame = () => { if (over) return; const now = performance.now(); ran += Math.min(250, now - last); last = now; if (where() < 1) T.raf = requestAnimationFrame(frame); };
    at(you, 0); frame();
    function ask(q, o) {
      const he = q.type === 'meaning_to_heb'; let mistakes = 0, done = false; asked++;
      const pics = !he && o.choicePics ? o.choicePics(q) : null, hp = he && o.hebPics ? o.hebPics(q) : null;   // English answers: each with its own word's picture, or none at all (app.js)
      if (el.parentNode !== box) box.appendChild(el);
      get('.rcword').innerHTML = prompt(q, o); hold = 0;
      get('.rcanswers').innerHTML = '<div class="choices rc">' + q.choices.map(c => (!he && o.enChoice) ? o.enChoice(c, pics) : `<div class="cw${he ? '' : ' hasSay'}"><button type="button" class="choice${he ? ' he' : ''}${withPic(hp && hp[c.id])}" data-id="${esc(c.id)}"${he ? ' dir="rtl" lang="he"' : ''}>${esc(c.label)}${(hp && hp[c.id]) || ''}</button>${he ? '' : o.say(c.label)}</div>`).join('') + '</div>';
      if (!he && o.markPics) o.markPics(box.querySelector('.choices.rc'), pics);
      if (!he) el.querySelectorAll('.choice').forEach(b => { b.classList.toggle('long', b.textContent.trim().length > 8); });   // a long meaning in smaller letters, so all of it fits
      el.querySelectorAll('.choice').forEach(b => b.onclick = () => {
        if (done || over) return;
        if (b.dataset.id !== q.answer) { mistakes++; b.classList.add('wrong'); b.disabled = true; pos.textContent = '✗ Not that one. Try another.'; hold = performance.now() + 1800; return; }
        done = true; right++; at(you, right / n); b.classList.add('right'); el.querySelectorAll('.choice').forEach(x => { x.disabled = true; });
        const end = right === n, won = end && ran < limit; hold = 0; where();
        if (end) { over = true; pos.textContent = won ? '🏁 You won the race!' : '🏁 You finished! The robot was faster this time.'; el.dataset.end = won ? 'won' : 'lost'; }
        T.set(() => o.onDone({ ok: mistakes === 0, bonus: won ? RACE.winBonus : 0, race: { end, won } }), end ? 900 : 450);
      });
    }
    return { ask, stop() { over = true; T.stop(); }, state: () => ({ n, asked, right, over, robot: Math.min(1, ran / limit), moving: T.on && !over }) };
  }
  const RACE = Object.assign({}, root.ShorashimRounds ? root.ShorashimRounds.RACE : { perWordMs: 9000, winBonus: 5 });   // a copy, so a browser test can make the robot faster or slower

  /* Whack-a-word: a tap this soon after a sign comes up is ignored (neither right nor wrong): it was still moving */
  const WHACK_GRACE = 450;
  const tapTooSoon = (movedAt, now) => !!movedAt && now - movedAt >= 0 && now - movedAt < WHACK_GRACE;

  /* moving or popping Hebrew words (English meaning shown above with Hear it): shared answer handling */
  function hebTargets(box, q, o, cls, layout) {
    const T = timers(), hp = (o.hebPics && o.hebPics(q)) || {}; let mistakes = 0, done = false;
    box.innerHTML = `${prompt(q, o)}<div class="arena ${cls}" id="arena">` + q.choices.map(c => `<button type="button" class="target he${withPic(hp[c.id])}" data-id="${esc(c.id)}" dir="rtl" lang="he">${esc(c.label)}${hp[c.id] || ''}</button>`).join('') + '</div><p class="tfmsg" aria-live="polite"></p>';
    const arena = box.querySelector('#arena'), msg = box.querySelector('.tfmsg'), items = Array.from(arena.querySelectorAll('.target'));
    items.forEach(b => b.onclick = () => {
      if (done || b.disabled) return;
      if (b.dataset.id === q.answer) { done = true; b.classList.add('right'); items.forEach(x => { x.disabled = true; }); msg.textContent = '✓ Got it!'; T.set(() => o.onDone({ ok: mistakes === 0 }), 900); }
      else { mistakes++; b.classList.add('wrong'); b.disabled = true; msg.textContent = '✗ Not that one. Try another.'; }
    });
    layout(arena, items, T, () => done);
    return () => { done = true; T.stop(); };
  }

  /* ----- Target shoot: the Hebrew words drift around the arena; tap the right one ----- */
  function shoot(box, q, o) {
    return hebTargets(box, q, o, 'shoot', (arena, items, T, isDone) => {
      const W = () => arena.clientWidth, H = () => arena.clientHeight;
      const st = items.map(b => ({ b, x: 20 + Math.random() * (W() - 200), y: 10 + Math.random() * (H() - 90), vx: (Math.random() < .5 ? -1 : 1) * (1.1 + Math.random() * .9), vy: (Math.random() < .5 ? -1 : 1) * (.7 + Math.random() * .7) }));
      const step = () => {
        if (isDone()) return;
        st.forEach(t => { const w = t.b.offsetWidth, h = t.b.offsetHeight; t.x += t.vx; t.y += t.vy; if (t.x < 4 || t.x + w > W() - 4) t.vx *= -1; if (t.y < 4 || t.y + h > H() - 4) t.vy *= -1; t.x = Math.max(4, Math.min(W() - w - 4, t.x)); t.y = Math.max(4, Math.min(H() - h - 4, t.y)); t.b.style.transform = `translate(${t.x}px,${t.y}px)`; });
        T.raf = requestAnimationFrame(step);
      };
      step();
    });
  }

  /* ----- Whack-a-word: a grassy field of holes; each Hebrew word (with nekudos) is a wooden sign that pops up and down in ITS OWN hole.
     The English word to whack is on the banner (with 🔊). Which hole a word is in is shuffled only between questions (a new game each question),
     never while he plays. Fair taps: a sign can be whacked only once it is fully up (WHACK_GRACE after it rose) and before it starts going down,
     so a tap as a sign moves is ignored, neither right nor wrong. Score = his points; hearts = wrong whacks left (a wrong whack is still a
     miss for this question, like every meaning game); the timer bar only gives a speed bonus, running out is never a miss. ----- */
  const WHACK = Object.freeze({ holes: 6, up: 2600, down: 900, jitter: 500, time: 15000, bonus: 5, bonk: 340 });
  /* a short wooden "bonk" when the mallet lands on a sign (made here, no sound file; only ever after his own tap) */
  let bonkCtx = null;
  function bonk(loud) {
    try {
      const AC = root.AudioContext || root.webkitAudioContext; if (!AC) return;
      bonkCtx = bonkCtx || new AC(); const c = bonkCtx, t = c.currentTime, osc = c.createOscillator(), g = c.createGain();
      osc.type = 'triangle'; osc.frequency.setValueAtTime(loud ? 320 : 240, t); osc.frequency.exponentialRampToValueAtTime(70, t + 0.16);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(loud ? 0.5 : 0.35, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      osc.connect(g); g.connect(c.destination); osc.start(t); osc.stop(t + 0.22);
    } catch (x) { /* no sound is fine */ }
  }
  /* how big the Hebrew is on a sign: as big as fits the board (short words biggest) */
  const signSize = he => { const n = String(he).replace(NIKUD, '').replace(/\s/g, '').length; return n <= 2 ? 1 : n <= 3 ? 0.92 : n <= 5 ? 0.78 : n <= 7 ? 0.62 : 0.5; };
  function whack(box, q, o) {
    const T = timers(); let mistakes = 0, done = false, lives = 3; const t0 = Date.now();
    const words = q.choices.slice(0, WHACK.holes);
    if (!words.some(c => c.id === q.answer)) words[0] = q.choices.find(c => c.id === q.answer);
    const spots = shuffle(Array.from({ length: WHACK.holes }, (_, i) => i)), at = new Array(WHACK.holes).fill(null);
    words.forEach((c, i) => { at[spots[i]] = c; });   // shuffled once, for this question only
    const hp = (o.hebPics && o.hebPics(q)) || {};
    const pts = typeof o.points === 'function' ? Number(o.points()) || 0 : 0;
    const hearts = () => Array.from({ length: 3 }, (_, i) => `<i class="${i < lives ? 'on' : 'off'}">${i < lives ? '❤️' : '🤍'}</i>`).join('');
    box.innerHTML = '<div class="wk"><div class="arena whack wkfield" id="arena">' + at.map((c, i) => `<div class="hole r${i < 3 ? 1 : 2} c${(i % 3) + 1}" data-h="${i}" data-overlap-ok="a sign pops in and out of its own hole"><span class="slot">` + (c ? `<span class="pop"><button type="button" class="target he sign${withPic(hp[c.id])}" data-id="${esc(c.id)}" dir="rtl" lang="he" tabindex="-1" style="--k:${signSize(c.label)}">${esc(c.label)}${hp[c.id] || ''}</button></span>` : '') + '</span><span class="lip"></span></div>').join('')
      + `<div class="wktop"><div class="wkscore" aria-label="Score">🏆<span>Score<b>${pts.toLocaleString('en-US')}</b></span></div>`
      + `<div class="wkbanner gprompt">${o.say(q.prompt.en, 'wksay')}<span class="wklabel">Whack the word:</span><span class="en">${esc(String(q.prompt.en).toUpperCase())}</span></div>`
      + `<div class="wkside"><div class="wklives" aria-label="Wrong whacks left">${hearts()}</div><div class="wktime" aria-label="Time for a bonus"><span>⏱</span><div class="wkbar"><i id="wkBar"></i></div></div></div></div>`
      + '<span class="mallet rest" aria-hidden="true"></span></div>'
      + '<p class="tfmsg" aria-live="polite"></p></div>';
    const arena = box.querySelector('#arena'), msg = box.querySelector('.tfmsg'), bar = box.querySelector('#wkBar'), mallet = arena.querySelector('.mallet');
    const holes = Array.from(arena.querySelectorAll('.hole')).filter(h => h.querySelector('.sign'));   // the empty holes stay empty
    const state = new Map(holes.map(h => [h, { up: false, upAt: 0 }]));
    const rise = h => { if (done) return; const s = state.get(h), b = h.querySelector('.sign'); if (b.disabled) return; s.up = true; s.upAt = Date.now(); h.classList.add('up'); b.tabIndex = 0; T.set(() => sink(h), WHACK.up + Math.random() * WHACK.jitter); };
    const sink = h => { if (done) return; const s = state.get(h), b = h.querySelector('.sign'); s.up = false; h.classList.remove('up'); b.tabIndex = -1; if (!b.disabled) T.set(() => rise(h), WHACK.down + Math.random() * WHACK.jitter); };
    shuffle(holes).forEach((h, i) => T.set(() => rise(h), 150 + i * 320));   // they come up one after another, then each keeps its own rhythm
    const tick = () => { if (done) return; const left = Math.max(0, 1 - (Date.now() - t0) / WHACK.time); bar.style.width = (left * 100) + '%'; if (left > 0) T.raf = requestAnimationFrame(tick); else { bar.parentNode.classList.add('over'); if (!msg.textContent) msg.textContent = 'No bonus this time, but take your time.'; } };
    tick();
    // the mallet follows the mouse (or jumps to a finger) over the field and swings down on every tap
    const aim = e => { const f = arena.getBoundingClientRect(); mallet.classList.remove('rest'); mallet.style.left = (e.clientX - f.left) + 'px'; mallet.style.top = (e.clientY - f.top) + 'px'; };
    const swing = () => { mallet.classList.remove('hit'); void mallet.offsetWidth; mallet.classList.add('hit'); };
    arena.addEventListener('pointermove', aim);
    arena.addEventListener('pointerdown', e => { aim(e); swing(); });
    arena.addEventListener('pointerleave', () => { mallet.classList.add('rest'); mallet.style.left = ''; mallet.style.top = ''; });
    // a real whack: the sign squashes and drops into its hole (a right one with a little star burst)
    const knock = (h, right) => {
      const s = state.get(h); s.up = false; h.classList.add('bonk'); h.querySelector('.sign').tabIndex = -1; bonk(right);
      if (right) { const st = document.createElement('span'); st.className = 'wkstars'; st.setAttribute('aria-hidden', 'true'); st.setAttribute('data-overlap-ok', 'a quick star burst over the whacked sign');
        st.style.left = (parseFloat(getComputedStyle(h).left) + h.offsetWidth / 2) + 'px'; st.style.top = (h.offsetTop + h.offsetHeight * 0.1) + 'px';
        st.innerHTML = Array.from({ length: 8 }, (_, i) => `<i style="--a:${i * 45}deg">★</i>`).join(''); arena.appendChild(st); }
      T.set(() => { h.classList.remove('up', 'bonk'); }, WHACK.bonk);
    };
    // the whole sign, and some room around it, counts as a hit (the hole's .hit area), so he does not have to find an exact spot
    holes.forEach(h => {
      const b = h.querySelector('.sign');
      h.addEventListener('click', () => {
        const s = state.get(h);
        if (done || b.disabled || !s.up || tapTooSoon(s.upAt, Date.now())) return;   // only a sign that is fully up: a tap as it moves is ignored
        if (!mallet.classList.contains('hit')) swing();   // a keyboard whack swings the mallet too
        if (b.dataset.id === q.answer) {
          done = true; b.classList.add('right'); h.classList.add('hit'); holes.forEach(x => { x.querySelector('.sign').disabled = true; });
          const won = Date.now() - t0 < WHACK.time;
          msg.textContent = won ? '🔨 Whacked it! Speed bonus!' : '🔨 Whacked it!';
          knock(h, true);
          T.set(() => o.onDone({ ok: mistakes === 0, bonus: won && mistakes === 0 ? WHACK.bonus : 0 }), 900);
        } else {
          mistakes++; lives = Math.max(0, lives - 1); b.classList.add('wrong'); b.disabled = true;
          box.querySelector('.wklives').innerHTML = hearts();
          msg.textContent = '✗ Not that one. Try another.';
          knock(h, false);   // a wrong sign is knocked down too, and stays down
        }
      });
    });
    return () => { done = true; T.stop(); };
  }

  /* ----- Catch the falling word: three Hebrew words fall; tap the right one. A word that lands stays on the ground and can still be tapped:
     being slow is not a miss, only tapping a wrong word is. ----- */
  function catchGame(box, q, o) {
    const T = timers(), hp = (o.hebPics && o.hebPics(q)) || {}, three = q.choices.slice(0, 3); let mistakes = 0, done = false; const t0 = Date.now();
    if (!three.some(c => c.id === q.answer)) three[0] = q.choices.find(c => c.id === q.answer);   // the right word is always among the three
    box.innerHTML = `${prompt(q, o)}<div class="arena fall" id="arena">` + three.map((c, i) => `<button type="button" class="target he${withPic(hp[c.id])}" data-id="${esc(c.id)}" dir="rtl" lang="he" style="left:${4 + i * 33}%">${esc(c.label)}${hp[c.id] || ''}</button>`).join('') + '</div><p class="tfmsg" aria-live="polite"></p>';
    const arena = box.querySelector('#arena'), msg = box.querySelector('.tfmsg'), items = Array.from(arena.querySelectorAll('.target'));
    const dur = items.map((_, i) => 8000 + i * 1600 + Math.random() * 800);
    const frame = () => {
      if (done) return; const H = arena.clientHeight; let falling = 0;
      items.forEach((b, i) => { if (b.disabled) return; const p = Math.min(1, (Date.now() - t0) / dur[i]); b.style.transform = `translateY(${p * (H - b.offsetHeight - 6)}px)`; if (p < 1) falling++; else b.classList.add('landed'); });
      if (!falling) { if (!msg.textContent) msg.textContent = 'They landed. You can still tap the right one.'; return; }   // nothing moves any more: wait for his tap
      T.raf = requestAnimationFrame(frame);
    };
    frame();
    items.forEach(b => b.onclick = () => {
      if (done || b.disabled) return;
      if (b.dataset.id === q.answer) { done = true; b.classList.add('right'); items.forEach(x => { x.disabled = true; }); msg.textContent = '✓ Caught it!'; T.set(() => o.onDone({ ok: mistakes === 0 }), 900); }
      else { mistakes++; b.classList.add('wrong'); b.disabled = true; msg.textContent = '✗ Not that one. Keep looking.'; }
    });
    return () => { done = true; T.stop(); };
  }

  /* ----- Find the shoresh: a real word is shown, pick its shoresh ----- */
  function findshoresh(box, fq, o) {
    let done = false, mistakes = 0; const T = timers(), B = o.B;
    box.innerHTML = `<p class="qsub">Which shoresh is inside this word?</p><div class="gprompt he" id="fsWord" dir="rtl" lang="he">${esc(fq.form.he)}</div>`
      + '<div class="choices">' + fq.choices.map((c, i) => `<div class="cw hasSay"><button type="button" class="choice" data-i="${i}"><span class="he" dir="rtl" lang="he">${esc(c.disp)}</span> <small>${esc(c.gloss)}</small></button>${o.say(c.gloss)}</div>`).join('') + '</div><p class="tfmsg" aria-live="polite"></p>';
    const msg = box.querySelector('.tfmsg');
    box.querySelectorAll('.choice').forEach(b => b.onclick = () => {
      if (done || b.disabled) return; const c = fq.choices[Number(b.dataset.i)];
      if (c.correct) {
        done = true; b.classList.add('right'); box.querySelectorAll('.choice').forEach(x => { x.disabled = true; });
        box.querySelector('#fsWord').innerHTML = B.highlightHTML(fq.form, esc, 'sh-root'); msg.textContent = '✓ Yes! The shoresh letters are marked: ' + fq.form.gloss;
        T.set(() => o.onDone({ ok: mistakes === 0 }), 1800);
      } else { mistakes++; b.classList.add('wrong'); b.disabled = true; msg.textContent = '✗ Not that one. Try another.'; }
    });
    return () => { done = true; T.stop(); };
  }

  /* ----- Spot the words: tap every word that has the shoresh, then Check ----- */
  function spotwords(box, sr, o) {
    const sel = new Set(), T = timers(), B = o.B; let checked = false;
    box.innerHTML = `<p class="qsub">Tap every word that has the shoresh <b class="he" dir="rtl" lang="he">${esc(sr.root.disp)}</b> (${esc(sr.root.gloss)}) ${o.say(sr.root.gloss, 'tiny')}</p>`
      + '<div class="choices spot">' + sr.tiles.map((t, i) => `<button type="button" class="choice he" data-i="${i}" dir="rtl" lang="he">${esc(t.he.replace(/[\[\]]/g, ''))}</button>`).join('') + '</div><div class="row"><button type="button" class="btn primary" id="spotCheck">Check</button></div><p class="tfmsg" aria-live="polite"></p>';
    box.querySelectorAll('.choice').forEach(b => b.onclick = () => { if (checked) return; const i = Number(b.dataset.i); if (sel.has(i)) sel.delete(i); else sel.add(i); b.classList.toggle('sel', sel.has(i)); b.setAttribute('aria-pressed', sel.has(i)); });
    box.querySelector('#spotCheck').onclick = () => {
      if (checked) return; checked = true; const sc = B.scoreSpot(sr.tiles, Array.from(sel));
      T.set(() => o.onDone({ ok: sc.perfect }), 2200);   // set first: showing the marks can never stop it from going on
      box.querySelectorAll('.choice').forEach((b, i) => { b.disabled = true; b.classList.remove('sel'); const t = sr.tiles[i]; const mark = t.has ? 'right' : (sel.has(i) ? 'wrong' : ''); if (mark) b.classList.add(mark); if (t.has) b.innerHTML = B.highlightHTML(t, esc, 'sh-root'); });
      box.querySelector('.tfmsg').textContent = sc.perfect ? '✓ All of them right!' : '✗ ' + sc.points + ' of ' + sc.total + ' right. The words with the shoresh are marked ✓.';
      box.querySelector('#spotCheck').disabled = true;
    };
    return T.stop;
  }

  /* ----- Tracing: the word in script (ksav), every letter drawn from its own strokes the way the Aleph Bet board shows them
     (ksav.js), each letter in its own space, right to left. A number at the start of every stroke and an arrow right along it.
     A stroke counts only when his pen starts at its number and follows it, in its direction, staying on it. The dots
     (dagesh, shin / sin dot) are shown as on the board but are not strokes. A pen line that wanders off is wiped. ----- */
  function trace(box, d, o) {
    const W = 900, H = 300, T = timers(), K = root.ShorashimKsav;
    let dead = false, finished = false;
    const parts = K ? K.marksOf(d.he).filter(p => K.LETTERS[p.l]) : [];
    box.innerHTML = '<p class="qsub">Trace every letter. Start at 1 and follow the arrow.</p>'
      + `<div class="trword he" dir="rtl" lang="he">${esc(d.he)}${d.pic || ''}</div>`
      + `<div class="tracewrap"><canvas id="trBase" width="${W}" height="${H}"></canvas><canvas id="trInk" width="${W}" height="${H}"></canvas></div>`
      + `<div class="row"><span class="en">${esc(d.en)}</span>${o.say(d.en, 'big')}<button type="button" class="btn ghost" id="trClear">Clear</button></div><p class="tfmsg" id="trMsg" aria-live="polite">Start on the first letter (right side) at the number 1.</p>`;
    const stop = () => { dead = true; T.stop(); if (root.__shorashimTrace) root.__shorashimTrace = null; };
    const msg = (t, k) => { const m = box.querySelector('#trMsg'); if (m) { m.textContent = t; m.className = 'tfmsg ' + (k || ''); } };
    if (!K || !parts.length) { msg('✓ Nice!'); T.set(() => o.onDone({ effort: true }), 800); return stop; }
    const base = box.querySelector('#trBase'), ink = box.querySelector('#trInk'), bctx = base.getContext('2d'), ictx = ink.getContext('2d');
    const L = K.layout(parts, W, H), u = L.u, off = Math.max(12, u * 0.95);
    const guides = L.letters.map(lt => K.guide(lt, off));
    const BRUSH = Math.max(14, L.pen * 1.05), TOL = Math.max(16, u * 1.15);
    // progress: for every letter, each stroke is 0..1 followed (in order). The dots are only shown.
    let reach, kept;   // kept: the pen lines that counted (the others are wiped)
    const reset = () => { reach = guides.map(g => g.strokes.map(() => 0)); kept = []; };
    reset();
    const strokeOk = (i, k) => reach[i][k] >= 1;
    const letterDone = i => reach[i].every(r => r >= 1);
    const current = () => { for (let i = 0; i < guides.length; i++) { const k = reach[i].findIndex(r => r < 1); if (k >= 0) return { i, k, dot: false }; } return null; };
    const line = (c, pts) => { c.beginPath(); c.moveTo(pts[0].x, pts[0].y); pts.forEach(q => c.lineTo(q.x, q.y)); c.stroke(); };
    const badge = (b, n, on) => { bctx.beginPath(); bctx.arc(b.x, b.y, 13, 0, Math.PI * 2); bctx.fillStyle = on ? '#ea580c' : '#fff'; bctx.fill(); bctx.lineWidth = 2.5; bctx.strokeStyle = on ? '#c2410c' : '#64748b'; bctx.stroke(); bctx.fillStyle = on ? '#fff' : '#334155'; bctx.font = 'bold 17px sans-serif'; bctx.textAlign = 'center'; bctx.textBaseline = 'middle'; bctx.fillText(String(n), b.x, b.y + 1); };
    const arrow = (st, look) => {
      const a = st.arrow, h = st.head; bctx.save(); bctx.strokeStyle = bctx.fillStyle = look.c; bctx.lineWidth = look.w; bctx.lineCap = bctx.lineJoin = 'round'; line(bctx, a);
      const n = 7 + look.w * 2; bctx.beginPath(); bctx.moveTo(h.x + h.ux * n, h.y + h.uy * n); bctx.lineTo(h.x - h.uy * n * 0.75, h.y + h.ux * n * 0.75); bctx.lineTo(h.x + h.uy * n * 0.75, h.y - h.ux * n * 0.75); bctx.closePath(); bctx.fill(); bctx.restore();
    };
    const paintBase = () => {
      bctx.clearRect(0, 0, W, H); const cur = current();
      bctx.save(); bctx.strokeStyle = '#fecaca'; bctx.lineWidth = 2; [L.top, L.base].forEach(y => line(bctx, [{ x: 8, y }, { x: W - 8, y }])); bctx.restore();   // the two ruled lines of the board
      L.letters.forEach((lt, i) => {
        const dn = letterDone(i); bctx.save(); bctx.lineCap = bctx.lineJoin = 'round';
        lt.strokes.forEach((pth, k) => { bctx.strokeStyle = dn ? '#22c55e' : strokeOk(i, k) ? '#93c5fd' : '#d1d5db'; bctx.lineWidth = L.pen; line(bctx, pth); });
        lt.dots.forEach((dt, k) => { bctx.fillStyle = dn ? '#16a34a' : '#9ca3af'; bctx.beginPath(); bctx.arc(dt.x, dt.y, dt.r, 0, Math.PI * 2); bctx.fill(); });
        bctx.restore();
      });
      if (cur && !cur.dot) { const pth = L.letters[cur.i].strokes[cur.k]; bctx.save(); bctx.strokeStyle = 'rgba(250,204,21,.55)'; bctx.lineWidth = L.pen * 1.7; bctx.lineCap = bctx.lineJoin = 'round'; line(bctx, pth); bctx.strokeStyle = '#d1d5db'; bctx.lineWidth = L.pen; line(bctx, pth); bctx.restore(); }   // the stroke he is on glows
      guides.forEach((g, i) => { if (letterDone(i)) return;
        g.strokes.forEach((st, k) => { const on = cur && cur.i === i && !cur.dot && cur.k === k; arrow(st, on ? { c: '#ea580c', w: 4 } : strokeOk(i, k) ? { c: '#22c55e', w: 2.5 } : { c: '#64748b', w: 2.5 }); badge(st.badge, st.n, on); }); });
    };
    const paintInk = () => { ictx.clearRect(0, 0, W, H); ictx.lineCap = ictx.lineJoin = 'round'; ictx.lineWidth = BRUSH; ictx.strokeStyle = 'rgba(37,99,235,.55)'; kept.forEach(({ i, pen: pts }) => { if (letterDone(i)) return; if (pts.length === 1) { ictx.beginPath(); ictx.arc(pts[0].x, pts[0].y, BRUSH / 2, 0, Math.PI * 2); ictx.fillStyle = ictx.strokeStyle; ictx.fill(); } else line(ictx, pts); }); };
    paintBase();
    /* one pen line, start to lift: does it do the next part of the letter? */
    const judge = pen => {
      const cur = current(); if (!cur) return;
      const pth = L.letters[cur.i].strokes[cur.k], had = reach[cur.i][cur.k], from = Math.min(pth.length - 1, Math.floor(had * 0.85 * pth.length));
      // he may go on from where his last line stopped, or start the stroke again from its number
      const tries = [0].concat(from > 0 ? [from] : []).map(f0 => { const f = K.follow(pth.slice(f0), pen, TOL); return { f, got: f.start && f.near >= 0.85 ? Math.min(1, (f0 + f.reach * (pth.length - f0)) / pth.length / 0.85) : 0 }; });   // 85% of the stroke, followed in order, is the whole stroke
      const best = tries.reduce((a, b) => (b.got > a.got ? b : a));
      if (!tries.some(t => t.f.start)) return 'start';
      if (!best.got) return 'off';
      const got = Math.max(had, best.got);
      if (got <= had + 0.02) return 'off';
      reach[cur.i][cur.k] = got; kept.push({ i: cur.i, pen }); return got >= 1 ? 'ok' : 'more';
    };
    const after = r => {
      paintInk(); paintBase();
      const n = guides.filter((g, i) => letterDone(i)).length, cur = current();
      if (!cur && !finished) { finished = true; msg('✓ Traced every letter!', 'right'); T.set(() => o.onDone({ effort: true, points: 5 }), 1100); return; }   // practice: points, never right or wrong
      const nm = 'number ' + guides[cur.i].strokes[cur.k].n;
      if (r === 'start') msg(`Start on ${nm}, on the glowing line.`, 'wrong');
      else if (r === 'off') msg('Stay on the line and follow the arrow. Try again.', 'wrong');
      else if (r === 'more') msg('Keep going along the arrow.');
      else msg(`${n} of ${guides.length} letters traced. Now ${nm}.`);
    };
    let pen = null;
    const pt = e => { const r = ink.getBoundingClientRect(); return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height }; };
    ink.onpointerdown = e => { if (finished) return; e.preventDefault(); pen = [pt(e)]; try { ink.setPointerCapture(e.pointerId); } catch (x) { /* synthetic events */ } paintInk(); ictx.beginPath(); ictx.arc(pen[0].x, pen[0].y, BRUSH / 2, 0, Math.PI * 2); ictx.fillStyle = 'rgba(37,99,235,.55)'; ictx.fill(); };
    ink.onpointermove = e => { if (!pen) return; e.preventDefault(); const p = pt(e), q = pen[pen.length - 1]; pen.push(p); ictx.lineCap = 'round'; ictx.lineWidth = BRUSH; ictx.strokeStyle = 'rgba(37,99,235,.55)'; line(ictx, [q, p]); };
    ink.onpointerup = ink.onpointercancel = () => { if (!pen) return; const p = pen; pen = null; after(judge(p)); };
    box.querySelector('#trClear').onclick = () => { if (finished) return; reset(); paintInk(); paintBase(); msg('Start on the first letter (right side) at the number 1.'); };
    root.__shorashimTrace = {   // for the browser tests: where every stroke and dot is, in page order
      width: W, height: H, u, tol: TOL, letters: L.letters.map(lt => lt.l), boxes: L.letters.map(lt => lt.box), guides, current,
      plan: () => L.letters.map(lt => lt.strokes.map(s => s.filter((q, j) => j % 2 === 0 || j === s.length - 1))),
      strokeDone: () => reach.map(r => r.map(x => x >= 1)), dots: () => L.letters.map(lt => lt.dots.length),
      isDone: () => guides.map((g, i) => letterDone(i)), finished: () => finished };
    return stop;
  }

  /* ----- Flashcard: the front shows the Hebrew (decorate it, with a picture spot); tap to turn it and see the meaning. Used for a new word and as a quiet game. ----- */
  const COLORS = ['#4f46e5', '#dc2626', '#16a34a', '#f59e0b', '#0ea5e9'], STICKERS = ['⭐', '❤️', '🌈', '🔥', '🎈'];
  /* the Hebrew fonts of the live tool's card design (installed fonts; the boy's choice is kept on this device) */
  const FONTS = [{ name: 'Default', css: '' }, { name: 'David', css: 'David,"David CLM","Times New Roman",serif' }, { name: 'Gisha', css: 'Gisha,"Segoe UI",sans-serif' }, { name: 'FrankRuehl', css: 'FrankRuehl,"Frank Ruehl CLM","Times New Roman",serif' }, { name: 'Aharoni', css: 'Aharoni,"Arial Hebrew",sans-serif' }];
  function flash(box, d, o) {
    const W = 560, H = 250; let flipped = false, color = COLORS[0], sticker = '', drawing = false, last = null;
    box.innerHTML = `<div class="fcard" id="fcard"><div class="face front" id="fcFront"><span class="he" dir="rtl" lang="he">${esc(d.he)}</span><div class="picspot hidden" id="fcPic"></div><canvas id="fcInk" width="${W}" height="${H}"></canvas></div>`
      + `<div class="face back hidden" id="fcBack"><span class="en">${esc(d.en)}</span>${o.say(d.en, 'big')}</div></div>`
      + '<div class="decobar" id="decoBar">' + COLORS.map((c, i) => `<button type="button" class="dot${i === 0 ? ' on' : ''}" data-c="${c}" style="background:${c}" aria-label="Pen colour ${i + 1}"></button>`).join('') + STICKERS.map(s => `<button type="button" class="stk" data-s="${s}" aria-label="Sticker ${s}">${s}</button>`).join('') + '<select id="fcFont" class="fontsel" aria-label="Hebrew font">' + FONTS.map(f => `<option value="${esc(f.css)}">${esc(f.name)}</option>`).join('') + '</select><button type="button" class="btn ghost small" id="decoClear">Clear</button></div>'
      + '<div class="row"><button type="button" class="btn ghost" id="fcFlip">Turn the card</button>' + (d.buttons || []).map((b, i) => `<button type="button" class="btn ${b.cls || 'primary'}" data-bi="${i}">${esc(b.label)}</button>`).join('') + '</div>';
    const fsel = box.querySelector('#fcFont'), heEl = box.querySelector('#fcFront .he');
    try { fsel.value = localStorage.getItem('shorashimCardFont') || ''; } catch (e) { /* no storage */ }
    if (fsel.value === '' && fsel.selectedIndex < 0) fsel.selectedIndex = 0;
    heEl.style.fontFamily = fsel.value;
    fsel.onchange = () => { heEl.style.fontFamily = fsel.value; try { localStorage.setItem('shorashimCardFont', fsel.value); } catch (e) { /* no storage */ } };
    const ink = box.querySelector('#fcInk'), ix = ink.getContext('2d'), front = box.querySelector('#fcFront'), back = box.querySelector('#fcBack');
    ix.lineCap = 'round'; ix.lineJoin = 'round'; ix.lineWidth = 6;
    if (d.deco) { const img = new Image(); img.onload = () => ix.drawImage(img, 0, 0); img.src = d.deco; }
    const picHtml = d.pic && window.ShorashimPics ? window.ShorashimPics.html(d.pic, '') : '';
    if (picHtml) { const pb = box.querySelector('#fcPic'); pb.classList.remove('hidden'); pb.innerHTML = picHtml; }   // only an owner-approved picture ever gets here
    const pos = e => { const r = ink.getBoundingClientRect(); return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height }; };
    const save = () => { if (d.onDeco) { try { d.onDeco(ink.toDataURL('image/png')); } catch (e) { /* too big or blocked */ } } };
    ink.onpointerdown = e => { const p = pos(e); if (sticker) { ix.font = '44px sans-serif'; ix.textAlign = 'center'; ix.textBaseline = 'middle'; ix.fillText(sticker, p.x, p.y); save(); return; } drawing = true; last = p; ink.setPointerCapture && ink.setPointerCapture(e.pointerId); e.preventDefault(); };
    ink.onpointermove = e => { if (!drawing) return; const p = pos(e); ix.strokeStyle = color; ix.beginPath(); ix.moveTo(last.x, last.y); ix.lineTo(p.x, p.y); ix.stroke(); last = p; };
    ink.onpointerup = ink.onpointercancel = () => { if (drawing) { drawing = false; save(); } };
    box.querySelectorAll('.dot').forEach(b => b.onclick = () => { color = b.dataset.c; sticker = ''; box.querySelectorAll('.dot,.stk').forEach(x => x.classList.remove('on')); b.classList.add('on'); });
    box.querySelectorAll('.stk').forEach(b => b.onclick = () => { sticker = sticker === b.dataset.s ? '' : b.dataset.s; box.querySelectorAll('.dot,.stk').forEach(x => x.classList.remove('on')); if (sticker) b.classList.add('on'); });
    box.querySelector('#decoClear').onclick = () => { ix.clearRect(0, 0, W, H); save(); };
    box.querySelector('#fcFlip').onclick = () => { flipped = !flipped; front.classList.toggle('hidden', flipped); back.classList.toggle('hidden', !flipped); box.querySelector('#decoBar').classList.toggle('hidden', flipped); box.querySelector('#fcFlip').textContent = flipped ? 'Turn it back' : 'Turn the card'; };
    box.querySelectorAll('[data-bi]').forEach(b => b.onclick = () => { const bt = d.buttons[Number(b.dataset.bi)]; o.onDone(bt.res || { effort: true }); });
    return () => {};
  }

  root.ShorashimGames = { RACE, WHACK_GRACE, WHACK, tapTooSoon, memory, drag, truefalse, race, shoot, whack, catch: catchGame, findshoresh, spotwords, trace, flash };
})(typeof window !== 'undefined' ? window : globalThis);
