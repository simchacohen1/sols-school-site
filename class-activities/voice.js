/* Class Activities: plays the natural voice for the open activity. The activity runs in a locked box with no network, so when it
 * reads English aloud its words come here (backend/functions/class-activities-voice-frame.js sends them) and this page plays them.
 * Only messages from THIS activity's own frame are heard. An activity that never speaks is not affected. */
(function (root) {
  'use strict';
  function attach(o) {
    var frame = o.frame, win = o.win, voice = o.voice, closed = false, now = 0;
    function tell(id, phase) { if (!closed && frame.contentWindow) frame.contentWindow.postMessage({ type: 'sols-voice-said', id: id, phase: phase }, '*'); }
    function onMessage(e) {
      var d = e.data;
      if (closed || !frame.contentWindow || e.source !== frame.contentWindow || !d || d.type !== 'sols-voice') return;
      if (d.op === 'stop') { now = 0; voice.stop(); return; }
      if (d.op === 'pause') { voice.pause(); return; }
      if (d.op === 'resume') { voice.resume(); return; }
      if (d.op !== 'say' || typeof d.text !== 'string' || d.text.length > 300 || !Number.isInteger(d.id)) return;
      var id = now = d.id;
      tell(id, 'heard');
      // "end" is always sent, also when there was no voice, so an activity that waits for it carries on.
      voice.speak(d.text, { volume: d.volume, onStart: function () { if (now === id) tell(id, 'start'); } }).then(function () { if (now === id) tell(id, 'end'); });
    }
    win.addEventListener('message', onMessage);
    voice.warm();
    return { detach: function () { if (closed) return; closed = true; win.removeEventListener('message', onMessage); voice.stop(); } };
  }
  root.ClassActivitiesVoice = { attach: attach };
})(window);
