'use strict';
/* Teacher side of "Redo" (Posuk Practice, Mishnayos Practice, Rashi Letters).
   When a teacher grades a recording AND asks for a redo, the boy gets a message in his Messages tab (the existing
   teacher-to-student messages): "Please record <what> again", the optional short note, and an optional voice note.
   The grade itself is saved first, by the server; a failure here only shows a warning.
     B3RedoTeacher.sendMessage({ classId, studentId, what, note, voice })   -> Promise
     B3RedoTeacher.wireVoice(card)  -> { get(), clear() }   (a "🎙 Voice note" button inside [data-redovoice], up to 60 seconds)
     B3RedoTeacher.cleanNote(text)  -> the note as it is sent (no angle brackets, at most 300 characters) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(null);
  else root.B3RedoTeacher = factory(root);
})(typeof self !== 'undefined' ? self : this, function (win) {
  const PORTAL = 'https://us-central1-b3-games.cloudfunctions.net/homeworkPortal';
  const cleanNote = text => [...String(text == null ? '' : text)].filter(c => c >= ' ' && c !== '<' && c !== '>').join('').trim().slice(0, 300);
  const messageText = (what, note) => '↩ Please record ' + what + ' again.' + (cleanNote(note) ? ' ' + cleanNote(note) : '');

  async function sendMessage({ classId, studentId, what, note, voice }) {
    const user = win && win.firebase && win.firebase.auth().currentUser;
    if (!user) throw new Error('Please sign in again.');
    if (!classId) throw new Error('Could not tell which class he is in.');
    const body = { action: 'dmSend', classId, studentId, text: messageText(what, note) };
    if (voice) { body.voiceDataURL = voice.dataURL; body.durationMs = voice.durationMs; }
    const res = await fetch(PORTAL, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await user.getIdToken() }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || ('The service returned ' + res.status));
  }

  function wireVoice(card) {
    const btn = card.querySelector('[data-redovoice]'), msg = card.querySelector('[data-field="redoVoiceMsg"]');
    const state = { voice: null, rec: null, stream: null, chunks: [], timer: null, started: 0 };
    const say = t => { if (msg) msg.textContent = t; };
    const reset = () => { btn.classList.remove('rec'); btn.textContent = state.voice ? '🎙 Voice note ✓ (tap to record again)' : '🎙 Voice note'; };
    const finish = () => {
      clearTimeout(state.timer);
      if (state.stream) state.stream.getTracks().forEach(t => t.stop());
      const mime = ((state.rec && state.rec.mimeType) || 'audio/webm').split(';')[0], blob = new Blob(state.chunks, { type: mime });
      const durationMs = Date.now() - state.started;
      state.rec = null; state.stream = null;
      if (!blob.size) { say('Nothing was recorded.'); reset(); return; }
      const fr = new FileReader();
      fr.onload = () => { state.voice = { dataURL: String(fr.result).replace(/^data:[^;,]*/, 'data:' + mime), durationMs }; say('Voice note ready. It is sent with the grade.'); reset(); };
      fr.readAsDataURL(blob);
    };
    btn.onclick = async () => {
      if (state.rec) { try { state.rec.stop(); } catch (_e) { /* already stopped */ } return; }
      if (!win || !win.navigator.mediaDevices || !win.MediaRecorder) { say('This browser cannot record. Type a note instead.'); return; }
      try {
        state.stream = await win.navigator.mediaDevices.getUserMedia({ audio: true });
        state.chunks = []; state.voice = null;
        state.rec = new win.MediaRecorder(state.stream);
        state.rec.ondataavailable = ev => { if (ev.data && ev.data.size) state.chunks.push(ev.data); };
        state.rec.onstop = finish;
        state.started = Date.now(); state.rec.start();
        btn.classList.add('rec'); btn.textContent = '⏹ Stop'; say('Recording…');
        state.timer = setTimeout(() => { try { state.rec && state.rec.stop(); } catch (_e) { /* already stopped */ } }, 60000);
      } catch (err) { console.warn(err); say('Could not use the microphone.'); state.rec = null; }
    };
    reset();
    return { get: () => state.voice, clear: () => { state.voice = null; reset(); say(''); } };
  }

  return { sendMessage, wireVoice, cleanNote, messageText };
});
