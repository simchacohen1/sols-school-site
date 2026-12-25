/* The natural voice (Shorashim and Class Activities): window.SolsVoice.
 *   speak(text, { volume, onStart, buttons }) -> Promise 'played' | 'stopped' | 'none'
 *   stop(), pause(), resume(), warm()
 * 1. The natural male voice from our server (spokenWord). A word is made once for everyone, and this browser keeps its own copy,
 *    so the next press plays at once.
 * 2. If that fails or takes more than WAIT_MS: the best natural voice this browser has, a man's voice first.
 * 3. Never the browser's robotic default. With no natural voice it waits a little longer for the server, then the button shows 🔇.
 * It only speaks when a page asks it to (a boy pressed 🔊). English only. */
(function (root) {
  'use strict';
  var URL_ = 'https://us-central1-b3-games.cloudfunctions.net/spokenWord';
  var WAIT_MS = 2500, LONG_MS = 8000, REST_MS = 20000, STORE = 'sols-voice-v1';
  var SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
  // Best first. Matched against the names browsers really use.
  var MEN = [/Microsoft Andrew.*Natural/i, /Microsoft Guy.*Natural/i, /Microsoft (Brian|Christopher|Eric|Roger|Steffan|Davis|Ryan|Thomas).*Natural/i,
    /Google UK English Male/i, /^(Evan|Nathan|Tom|Aaron|Daniel|Oliver|Arthur|Alex)\b.*(Enhanced|Premium)/i, /^(Aaron|Alex|Daniel|Arthur)\b/i];
  var OTHER = [/natural|neural|premium|enhanced/i, /^Google .*English/i];
  var clips = {}, seq = 0, player = null, giveUp = null, restUntil = 0;

  function clean(raw) { return String(raw == null ? '' : raw).replace(/\s*\/\s*/g, ', ').replace(/\s+/g, ' ').trim(); }
  function pick(voices) {
    var en = (voices || []).filter(function (v) { return /^en/i.test(v.lang || ''); });
    var lists = MEN.concat(OTHER);
    for (var i = 0; i < lists.length; i++) for (var j = 0; j < en.length; j++) if (lists[i].test(en[j].name || '')) return en[j];
    return null;
  }
  function voices() { try { return root.speechSynthesis.getVoices() || []; } catch (e) { return []; } }
  function after(ms, value) { return new Promise(function (r) { setTimeout(function () { r(value); }, ms); }); }
  function audio() { if (!player && root.Audio) player = new root.Audio(); return player; }

  function kept(text) {
    var key = root.location.origin + '/_voice/' + encodeURIComponent(text);
    return {
      read: function () { return root.caches ? root.caches.open(STORE).then(function (c) { return c.match(key); }).then(function (r) { return r ? r.text() : null; }).catch(function () { return null; }) : Promise.resolve(null); },
      write: function (data) { if (root.caches) root.caches.open(STORE).then(function (c) { return c.put(key, new root.Response(data)); }).catch(function () { /* no room: it is fetched again */ }); }
    };
  }
  function fetchClip(text) {
    if (Date.now() < restUntil) return Promise.reject(new Error('resting'));
    var user = null;
    try { user = root.firebase.auth().currentUser; } catch (e) { /* not signed in */ }
    if (!user) return Promise.reject(new Error('not signed in'));
    return user.getIdToken().then(function (token) {
      return root.fetch(URL_, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ text: text }) });
    }).then(function (r) {
      if (!r.ok) { if (r.status === 429 || r.status >= 500) restUntil = Date.now() + REST_MS; throw new Error('voice ' + r.status); }
      return r.json();
    }).then(function (d) { if (!d || !d.audioContent) throw new Error('no sound'); return 'data:audio/mpeg;base64,' + d.audioContent; });
  }
  // One request per word, however often it is pressed. A failed one is forgotten, so the next press tries again.
  function clip(text) {
    if (!clips[text]) {
      var box = kept(text), p = box.read().then(function (data) { return data || fetchClip(text).then(function (d) { box.write(d); return d; }); });
      clips[text] = { p: p.then(function (d) { clips[text].data = d; return d; }, function () { delete clips[text]; return null; }), data: null };
    }
    return clips[text];
  }

  function playClip(data, mine, o) {
    return new Promise(function (resolve) {
      var a = audio();
      if (!a) return resolve('none');
      function over(result) { if (giveUp === stopped) giveUp = null; a.onended = a.onerror = null; resolve(result); }
      function stopped() { a.onended = a.onerror = null; try { a.pause(); } catch (e) { /* nothing playing */ } resolve('stopped'); }
      giveUp = stopped;
      a.onended = function () { over('played'); };
      a.onerror = function () { over('none'); };
      a.src = data; a.volume = o.volume;
      Promise.resolve(a.play()).then(function () { if (mine === seq && o.onStart) o.onStart('natural'); }, function () { if (mine === seq) over('none'); });
    });
  }
  function playBrowser(text, voice, mine, o) {
    return new Promise(function (resolve) {
      var S = root.speechSynthesis, u = new root.SpeechSynthesisUtterance(text), timer = 0;
      function over(result) { clearTimeout(timer); if (giveUp === stopped) giveUp = null; u.onend = u.onerror = null; resolve(result); }
      function stopped() { over('stopped'); try { S.cancel(); } catch (e) { /* nothing speaking */ } }
      giveUp = stopped;
      u.voice = voice; u.lang = voice.lang; u.rate = .95; u.volume = o.volume;
      u.onend = function () { over('played'); };
      u.onerror = function () { over('none'); };
      timer = setTimeout(function () { over('played'); }, 4000 + text.length * 120); // some browsers never say they finished
      try { S.cancel(); S.speak(u); if (o.onStart) o.onStart('browser'); } catch (e) { over('none'); }
    });
  }

  function stop() { seq += 1; var g = giveUp; giveUp = null; if (g) g(); }
  function speak(raw, options) {
    stop();
    var text = clean(raw), mine = seq, op = options || {};
    var o = { volume: typeof op.volume === 'number' && op.volume >= 0 && op.volume <= 1 ? op.volume : 1, onStart: op.onStart };
    if (!text || /[\u0590-\u05ff\ufb1d-\ufb4f]/.test(text)) return Promise.resolve('none');
    try { root.document.dispatchEvent(new root.CustomEvent('sols-voice', { detail: { text: String(raw) } })); } catch (e) { /* only for tests */ }
    var c = clip(text), a = audio();
    // iPads only allow sound that starts inside the press itself, so the player is started now and given the word when it arrives.
    if (!c.data && a) { try { a.src = SILENCE; Promise.resolve(a.play()).catch(function () { /* replaced by the word */ }); } catch (e) { /* no sound yet */ } }
    function gone() { return mine !== seq; }
    function browser(more) {
      if (gone()) return 'stopped';
      var v = root.speechSynthesis && root.SpeechSynthesisUtterance ? pick(voices()) : null;
      if (v) return playBrowser(text, v, mine, o).then(function (r) { return r === 'none' ? more() : r; });
      return more();
    }
    function late() { return Promise.race([c.p, after(LONG_MS, null)]).then(function (d) { return gone() ? 'stopped' : d ? playClip(d, mine, o) : 'none'; }); }
    var ready = c.data ? Promise.resolve(c.data) : Promise.race([c.p, after(WAIT_MS, null)]);
    return ready.then(function (data) {
      if (gone()) return 'stopped';
      if (!data) return browser(late);
      return playClip(data, mine, o).then(function (r) { return r === 'none' ? browser(function () { return 'none'; }) : r; });
    }).then(function (r) { if (r === 'none' && op.buttons) mute(op.buttons); return r; });
  }
  function mute(buttons) {
    Array.prototype.forEach.call(buttons, function (b) {
      if (b.textContent.indexOf('🔊') < 0) return;
      var title = b.title;
      b.innerHTML = b.innerHTML.replace('🔊', '🔇'); b.title = 'The voice is not available right now. Try again soon.';
      setTimeout(function () { b.innerHTML = b.innerHTML.replace('🔇', '🔊'); b.title = title; }, 2500);
    });
  }
  function pause() { try { if (player) player.pause(); root.speechSynthesis.pause(); } catch (e) { /* nothing playing */ } }
  function resume() { try { if (player && giveUp && player.paused) player.play(); root.speechSynthesis.resume(); } catch (e) { /* nothing playing */ } }
  // Wake the server when the page opens, so the first word of the day is quick. Browsers also load their voice list late.
  function warm() { voices(); try { root.fetch(URL_, { cache: 'no-store' }).catch(function () { /* the press itself will try */ }); } catch (e) { /* same */ } }

  root.SolsVoice = { speak: speak, stop: stop, pause: pause, resume: resume, warm: warm, pick: pick };
})(window);
