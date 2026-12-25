/* Class Activities: the natural voice. This runs first inside the served activity (see class-activities-voice.cjs). When the
 * activity asks the browser to read ENGLISH aloud, the words go to the page around it (class-activities/voice.js), which plays the
 * natural voice. The activity needs no change: its own speechSynthesis calls and start / end events work as before.
 * Hebrew stays with the browser. If the page around it does not answer, the browser speaks as it always did.
 *   activity -> page  { type:'sols-voice', op:'say', id, text, volume } | { type:'sols-voice', op:'stop'|'pause'|'resume' }
 *   page -> activity  { type:'sols-voice-said', id, phase:'heard'|'start'|'end' } */
(function (win) {
  'use strict';
  var S = win.speechSynthesis;
  if (!S || !win.SpeechSynthesisUtterance || !win.parent || win.parent === win) return;
  var speakNow = S.speak.bind(S), cancelNow = S.cancel.bind(S), pauseNow = S.pause && S.pause.bind(S), resumeNow = S.resume && S.resume.bind(S);
  var queue = [], cur = null, n = 0, alone = false, paused = false;
  function post(m) { m.type = 'sols-voice'; try { win.parent.postMessage(m, '*'); } catch (e) { /* the browser speaks instead */ } }
  function english(u) {
    var t = String(u.text || '').trim(), lang = u.lang || (win.document.documentElement && win.document.documentElement.lang) || 'en';
    return t && t.length <= 300 && /^en/i.test(lang) && /[a-z0-9]/i.test(t) && !/[\u0590-\u05ff\ufb1d-\ufb4f]/.test(t);
  }
  function fire(u, type) {
    var ev;
    try { ev = type === 'error' ? new win.SpeechSynthesisErrorEvent(type, { utterance: u, error: 'interrupted' }) : new win.SpeechSynthesisEvent(type, { utterance: u }); } catch (e) { ev = new win.Event(type); }
    try { u.dispatchEvent(ev); } catch (e) { /* the activity's own handler failed; carry on */ }
  }
  function native(item) {
    item.native = true;
    var over = function () { item.u.removeEventListener('end', over); item.u.removeEventListener('error', over); if (cur === item) { cur = null; next(); } };
    item.u.addEventListener('end', over); item.u.addEventListener('error', over);
    speakNow(item.u);
  }
  function next() {
    if (cur || !queue.length) return;
    var item = cur = queue.shift();
    if (alone || !english(item.u)) { native(item); return; }
    item.id = ++n;
    item.timer = win.setTimeout(function () { if (cur === item) { alone = true; native(item); } }, 1500);
    post({ op: 'say', id: item.id, text: String(item.u.text), volume: item.u.volume });
  }
  win.addEventListener('message', function (e) {
    var d = e.data;
    if (e.source !== win.parent || !d || d.type !== 'sols-voice-said' || !cur || cur.native || d.id !== cur.id) return;
    var item = cur;
    win.clearTimeout(item.timer);
    if (d.phase === 'start') fire(item.u, 'start');
    else if (d.phase === 'end') { cur = null; fire(item.u, 'end'); next(); }
  });
  function put(name, value) { Object.defineProperty(S, name, { configurable: true, writable: true, value: value }); }
  function show(name, get) { Object.defineProperty(S, name, { configurable: true, get: get }); }
  try {
    put('speak', function (u) { queue.push({ u: u }); next(); });
    put('cancel', function () {
      var item = cur; queue = []; cur = null; paused = false;
      if (item && !item.native) { win.clearTimeout(item.timer); post({ op: 'stop' }); win.setTimeout(function () { fire(item.u, 'error'); }, 0); }
      cancelNow();
    });
    put('pause', function () { paused = true; if (cur && !cur.native) post({ op: 'pause' }); else if (pauseNow) pauseNow(); });
    put('resume', function () { paused = false; if (cur && !cur.native) post({ op: 'resume' }); else if (resumeNow) resumeNow(); });
    show('speaking', function () { return !!cur; });
    show('pending', function () { return queue.length > 0; });
    show('paused', function () { return paused; });
  } catch (e) { /* this browser does not allow it: the activity keeps the browser's own voice */ }
})(window);
