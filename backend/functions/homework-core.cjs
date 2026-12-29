'use strict';
// Homework Portal service. Every read and write is authorized here with the
// Admin SDK; the browser never touches the assignmentCenter database tree
// (it has no client rules, so clients are denied by default).
// Students prove who they are with their own passcode (same check as the other
// student tools). Teachers prove who they are with a verified Google sign-in
// and must be assigned to the class (or be the owner/admin).
const crypto = require('node:crypto');
const policy = require('./homework-policy.cjs');
const { resolveStudent } = require('./student-login-core.cjs');
const { guarded } = require('./auth-attempts.cjs');
const DM = require('./homework-messages.cjs');
const hwItems = require('./homework-items-core.cjs');
const HF = require('./homework-files-core.cjs');
const TE = require('./homework-tool-evidence.cjs');

const WS = 'b3-2026';
const NOTE_VOICE_BYTES = 3 * 1000 * 1000; // a recorded note on an assignment: up to 5 minutes, same as Messages voice notes
const OWNER_EMAIL = 'simcha5770@gmail.com';
const key = s => typeof s === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(s);
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };
// Assignment label shown to teachers: 'homework' (default) or 'classwork' (Class Assignment).
const LABELS = ['homework', 'classwork'];
const labelOf = def => (def && def.label === 'classwork' ? 'classwork' : 'homework');
const cleanLabel = (value, fallback) => {
  if (value === undefined || value === null || value === '') return fallback;
  if (!LABELS.includes(value)) fail(400, 'Choose Homework or Class Assignment.');
  return value;
};
const text = (s, n) => String(s == null ? '' : s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f<>]/g, '').trim().slice(0, n);
const base = classId => 'assignmentCenter/workspaces/' + WS + '/classes/' + classId;
const OPEN = ['assigned', 'in_progress', 'returned'];

async function teacherAccess(store, identity, classId) {
  if (!identity || !identity.uid || identity.email_verified !== true ||
      !identity.firebase || identity.firebase.sign_in_provider !== 'google.com')
    fail(403, 'Verified Google teacher sign-in required.');
  if (!key(classId)) fail(400, 'Choose a class.');
  const cls = await store.get('b3Games/workspaces/' + WS + '/classes/' + classId);
  if (!cls || cls.active === false) fail(403, 'This class is not available.');
  if (cls.toolGrants?.homework !== true) fail(403, 'Homework is not turned on for this class.');
  const admin = await store.get('b3Games/admins/' + identity.uid);
  const owner = String(identity.email || '').toLowerCase() === OWNER_EMAIL || !!(admin && admin.active !== false);
  if (!owner) {
    const row = await store.get('b3Games/workspaces/' + WS + '/teachers/' + identity.uid);
    if (!row || row.active === false || row.classIds?.[classId] !== true)
      fail(403, 'This class is not assigned to your teacher account.');
  }
  return { cls, id: identity.uid };
}

async function authorizedClasses(store, identity) {
  if (!identity || !identity.uid || identity.email_verified !== true ||
      !identity.firebase || identity.firebase.sign_in_provider !== 'google.com')
    fail(403, 'Verified Google teacher sign-in required.');
  const admin = await store.get('b3Games/admins/' + identity.uid);
  let rows = {};
  const isOwner = String(identity.email || '').toLowerCase() === OWNER_EMAIL || !!(admin && admin.active !== false);
  if (isOwner) {
    rows = await store.get('b3Games/workspaces/' + WS + '/classes') || {};
  } else {
    const teacher = await store.get('b3Games/workspaces/' + WS + '/teachers/' + identity.uid);
    if (!teacher || teacher.active === false) fail(403, 'No classes are assigned to this teacher account.');
    const ids = Object.keys(teacher.classIds || {}).filter(id => key(id) && teacher.classIds[id] === true);
    const values = await Promise.all(ids.map(id => store.get('b3Games/workspaces/' + WS + '/classes/' + id)));
    ids.forEach((id, i) => { if (values[i]) rows[id] = values[i]; });
  }
  const classes = Object.keys(rows).filter(id => key(id) && rows[id] && rows[id].active !== false && rows[id].toolGrants?.homework === true)
    .map(id => ({ id, name: String(rows[id].name || id) }));
  return { ok: true, classes };
}
async function activeMembers(store, cls) {
  const out = {};
  for (const [sid, m] of Object.entries(cls.members || {})) {
    if (!key(sid) || m?.active === false) continue;
    const profile = await store.get('b3Games/students/' + sid + '/profile');
    if (profile?.active === false) continue;
    out[sid] = { name: profile?.name || m?.name || sid };
  }
  return out;
}

function ctxFor(classId, studentId, actorId, role) {
  return {
    workspaceId: WS, classId, classActive: true, studentActive: true, membershipActive: true,
    studentVerifiedId: role === 'student' ? actorId : studentId,
    teacherVerifiedId: role === 'teacher' ? actorId : null,
    teacherAuthorized: role === 'teacher', teacherAssignedToClass: role === 'teacher'
  };
}
const scopeOf = (classId, studentId) => ({ workspaceId: WS, classId, studentId });
const recordPath = (classId, sid, aid) => policy.assignmentPath(scopeOf(classId, sid), aid);
const newRecord = (def, now) => ({ assignmentId: def.id, status: 'assigned', draft: '', progress: 0, createdAt: now, updatedAt: now });
// A boy the teacher marked Absent or Excused for this assignment is never late or missing: it just does not count for him.
const EXCUSE_WHY = ['absent', 'excused'];
const excusedWhy = rec => (rec && rec.excused && EXCUSE_WHY.includes(rec.excused.why) ? rec.excused.why : '');
const isLate = (def, rec, now) => def.dueAt != null && now > def.dueAt && !['submitted', 'approved'].includes(rec.status) && !excusedWhy(rec);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const targets = (def, members) => def.audience === 'all' ? Object.keys(members) : (def.audience || []).filter(s => has(members, s));
const publicationState = def => def.publicationState || 'published'; // older definitions stay visible
// ---- sent back by the teacher ------------------------------------------------
// Each time a teacher sends work back, what the boy had handed in is kept as one entry in rec.handIns, together with the
// teacher's note: { at, answer, fileIds, voiceIds, returnedAt, by, note, noteVoiceId }. The files and recordings stay
// where they are; the entry only remembers which ones belonged to that hand-in. Everything newer is his next hand-in.
const HAND_INS_MAX = 10, SENT_BACK_VOICES = 5;
const handInsOf = rec => (Array.isArray(rec?.handIns) ? rec.handIns.filter(Boolean) : []);
const studentVoices = rec => (Array.isArray(rec?.messages) ? rec.messages.filter(m => m && m.role === 'student' && m.voice) : []);
function earlierWork(rec) {
  const files = new Set(), voices = new Set();
  for (const h of handInsOf(rec)) { (h.fileIds || []).forEach(id => files.add(id)); (h.voiceIds || []).forEach(id => voices.add(id)); }
  return { files, voices };
}
const publicHandIns = rec => handInsOf(rec).map(h => ({ at: h.at || null, answer: h.answer || '', fileIds: h.fileIds || [],
  voiceIds: h.voiceIds || [], returnedAt: h.returnedAt || null, note: h.note || '', noteVoiceId: h.noteVoiceId || null }));
// The hand-in that is being sent back now. While the status is still "returned" the answer belongs to the one before.
function closeHandIn(rec, { now, by, note, noteVoiceId }) {
  const before = earlierWork(rec);
  const files = HF.publicFiles(rec).filter(f => !before.files.has(f.id)), voices = studentVoices(rec).filter(m => !before.voices.has(m.id));
  const submitted = rec.status !== 'returned';
  const at = Math.max(submitted ? Number(rec.submittedAt) || 0 : 0, ...files.map(f => Number(f.createdAt) || 0), ...voices.map(m => Number(m.createdAt) || 0));
  return { at: at || now, answer: submitted ? rec.answer || '' : '', fileIds: files.map(f => f.id), voiceIds: voices.map(m => m.id),
    returnedAt: now, by, note, ...(noteVoiceId ? { noteVoiceId } : {}) };
}
// Work waiting for the teacher: handed in (older hand-in homework), or, on a simple assignment (nothing to hand in),
// photos, files or a recording the boy sent while he is not Done yet. A photo or file he sends after he was Done waits too
// (he stays Done). Drafts never count (boys cannot see them).
// Work he sent before it was sent back to him belongs to that earlier hand-in and does not count again.
const sentWork = rec => { const before = earlierWork(rec);
  return HF.publicFiles(rec).some(f => !before.files.has(f.id)) || studentVoices(rec).some(m => !before.voices.has(m.id)); };
const isWaiting = (def, rec) => publicationState(def) !== 'draft' &&
  (rec.status === 'submitted' || HF.newFilesSinceDone(rec) || (def.autoDone === true && rec.status !== 'approved' && sentWork(rec)));
// Simple assignments (def.autoDone) finish by themselves: once every part is done the boy is Done, with no hand-in
// and no check. Older assignments only move to "in progress" here and still use hand-in and teacher approval.
// Sent-back work is not finished by the boy here (see itemDone): he hands it in again. Only the teacher’s own tick can.
function finishIfComplete(def, rec, now) {
  const next = { ...rec };
  if (def.autoDone === true) {
    if (hwItems.allDone(def, next)) {
      if (next.status !== 'approved') { next.status = 'approved'; next.completedAt = now; next.autoCompleted = true; }
    } else if (next.autoCompleted === true && next.status === 'approved') {
      // A part was un-ticked by the teacher: he is back to Started (or Not started).
      next.status = Object.keys(hwItems.doneMap(def, next)).length ? 'in_progress' : 'assigned';
      delete next.completedAt; delete next.autoCompleted;
    } else if (next.status === 'assigned' && Object.keys(hwItems.doneMap(def, next)).length) next.status = 'in_progress';
  } else if (next.status === 'assigned') next.status = 'in_progress';
  return next;
}

// ---- automatic ticks from saved work (#1574) ----------------------------------
// A part a tool can see (Posuk Practice for now) is ticked from the boy's own saved work, checked against the assignment's own
// settings, wherever he did it: from the homework link or straight from the tool. Nothing is ever un-ticked here, and work
// that is handed in, Done, sent back or excused is left exactly as it is.
const SETTLED = ['submitted', 'approved', 'returned'];
const settled = rec => !rec || SETTLED.includes(rec.status) || !!excusedWhy(rec);
function untickedParts(def, rec) {
  if (settled(rec)) return [];
  const done = hwItems.doneMap(def, rec);
  return hwItems.itemsOf(def).filter(item => TE.tracked(item) && !done[item.id]);
}
// Work counts from when the homework was given; a part the teacher un-ticked counts only work saved after that.
const sinceFor = (def, rec, item) => Math.max(Number(def.assignedAt ?? def.createdAt) || 0, Number(rec?.itemsUnmarked?.[item.id]) || 0);
// His only class, from his membership list (the same one sign-in uses), or null when that list is missing, empty or names more
// than one class. Older work saved without a class counts only when this is exactly the homework's class: a boy in two classes is
// never credited twice for it, and a boy whose classes cannot be read gets no automatic tick from it (the teacher can still tick).
async function soleClassOf(store, sid) {
  const m = (await store.get('b3Games/students/' + sid + '/memberships')) || {};
  const ids = new Set(Object.values(m).filter(x => x && x.active !== false && x.workspaceId === WS && key(x.classId)).map(x => x.classId));
  return ids.size === 1 ? [...ids][0] : null;
}
// The boy's sent recordings first (small, written only by the server); his practice tries only when they are still needed.
// Each result keeps the cut-off ("since") it was measured with, so the save can refuse it if the teacher un-ticked since.
function toolEvidence(store, sid, now) {
  const ev = { submissions: null, attempts: null, soleClass: undefined };
  return {
    async measure(def, rec, item, classId) {
      if (ev.submissions === null) ev.submissions = (await store.get('posukPractice/submissions/' + sid)) || {};
      if (ev.soleClass === undefined) ev.soleClass = await soleClassOf(store, sid);
      const since = sinceFor(def, rec, item);
      const args = { item, since, now, classId, soleClass: ev.soleClass, submissions: ev.submissions, attempts: ev.attempts };
      let r = TE.posukProgress(args);
      if (!r.complete && ev.attempts === null) { ev.attempts = (await store.get('posukPractice/attempts/' + sid)) || {}; r = TE.posukProgress({ ...args, attempts: ev.attempts }); }
      return { ...r, since };
    }
  };
}
// What a measurement depended on in the assignment: the part itself and when the homework was given.
const basisOf = (def, item) => JSON.stringify([item.type, item.details || null, def.assignedAt ?? def.createdAt ?? null]);
// A tick was saved from a measurement of `def`. If the teacher changed or withdrew the assignment while it was being measured,
// the measurement was for the old version: take back only this tick (and the Done it made), and let the next check measure again.
// Once this re-read has passed, a later change came after the tick, the same as for any tick made before an edit.
async function undoIfRevised(store, classId, sid, def, items, before, now, mine) {
  const fresh = await store.get(base(classId) + '/definitions/' + def.id);
  const stale = items.filter(item => {
    const cur = fresh && mine(fresh) ? hwItems.itemsOf(fresh).find(x => x.id === item.id) : null;
    return !cur || basisOf(fresh, cur) !== basisOf(def, item);
  }).map(item => item.id);
  if (!stale.length) return null;
  let out = null;
  await store.tx(recordPath(classId, sid, def.id), cur => {
    if (!cur) return cur;
    const ours = stale.filter(id => cur.itemsAuto?.[id] === now);
    if (!ours.length) { out = cur; return cur; }
    // Nothing else happened to the record since this tick: put it back exactly as it was.
    if (cur.updatedAt === now && before) { out = before; return before; }
    const itemsDone = { ...(cur.itemsDone || {}) }, itemsAuto = { ...(cur.itemsAuto || {}) };
    ours.forEach(id => { delete itemsDone[id]; delete itemsAuto[id]; });
    out = { ...cur, itemsDone, itemsAuto, updatedAt: now };
    if (out.autoCompleted === true && out.completedAt === now) {
      out.status = Object.keys(itemsDone).length ? 'in_progress' : 'assigned';
      delete out.completedAt; delete out.autoCompleted;
    }
    return out;
  });
  return out;
}
// pairs: [{ def, rec }] of one boy in one class. Ticks every finished part; returns { assignmentId: { itemId: { left } } }
// for the parts still to do, so the boy sees exactly what is missing.
async function syncToolParts(store, classId, sid, pairs, now, mine) {
  const progress = {}, ev = toolEvidence(store, sid, now);
  for (const p of pairs) {
    const finished = [];
    for (const item of untickedParts(p.def, p.rec)) {
      const r = await ev.measure(p.def, p.rec, item, classId);
      if (r.complete) finished.push({ item, since: r.since });
      else (progress[p.def.id] = progress[p.def.id] || {})[item.id] = { left: r.left };
    }
    if (!finished.length) continue;
    let result = null, before = null;
    const ticked = [];
    await store.tx(recordPath(classId, sid, p.def.id), cur => {
      const rec = cur || newRecord(p.def, now);
      before = cur; ticked.length = 0;
      if (settled(rec)) { result = rec; return rec; } // changed in the meantime: leave it
      const itemsDone = { ...(rec.itemsDone || {}) }, itemsAuto = { ...(rec.itemsAuto || {}) };
      // A teacher un-tick saved after the measurement moved the cut-off: that measurement no longer counts (the next check redoes it).
      finished.forEach(f => { if (!itemsDone[f.item.id] && sinceFor(p.def, rec, f.item) <= f.since) { itemsDone[f.item.id] = now; itemsAuto[f.item.id] = now; ticked.push(f.item); } });
      result = ticked.length ? finishIfComplete(p.def, { ...rec, itemsDone, itemsAuto, updatedAt: now }, now) : rec;
      return result;
    });
    if (result) p.rec = result;
    if (ticked.length) { const undone = await undoIfRevised(store, classId, sid, p.def, ticked, before, now, mine); if (undone) p.rec = undone; }
  }
  return progress;
}

// Messages as one side sees them. "unread" = sent by the other side after this side last read the thread.
function publicMessages(rec, viewer) {
  const readAt = Number(rec?.readAt?.[viewer]) || 0;
  // A voice note that goes with sent-back work is shown there, not in the notes thread.
  return Array.isArray(rec?.messages) ? rec.messages.filter(message => message && !message.sentBack).map(message => ({ id: message.id, role: message.role,
    text: message.text || '', voice: !!message.voice, createdAt: message.createdAt,
    unread: message.role !== viewer && Number(message.createdAt) > readAt })) : [];
}
function present(def, rec, now) {
  return {
    id: def.id, type: def.type, title: def.title, details: def.details, subject: def.subject || '', assignedAt: def.assignedAt ?? def.createdAt,
    dueAt: def.dueAt ?? null, targetAmount: def.targetAmount ?? def.targetMinutes ?? null,
    targetUnit: def.targetUnit || (def.targetMinutes ? 'minutes' : ''),
    status: rec.status, late: isLate(def, rec, now), excused: excusedWhy(rec) || null,
    draft: rec.draft || '', progress: rec.progress || 0, answer: rec.answer || '',
    submittedAt: rec.submittedAt || null, feedback: rec.feedback || '', stars: rec.stars ?? null,
    updatedAt: rec.updatedAt || null, teacherId: def.createdBy || null,
    items: hwItems.itemsOf(def), itemsDone: hwItems.doneMap(def, rec),
    autoDone: def.autoDone === true, completedAt: rec.completedAt || null,
    instructionVoice: !!def.instructionVoice,
    messages: publicMessages(rec, 'student'),
    files: HF.publicFiles(rec), handIns: publicHandIns(rec)
  };
}
// ---- recorded instructions (one voice message per assignment) -------------
// The audio lives outside the definition so lists never carry it; it is read only through
// instructionVoiceRead. Only the teacher who created the assignment can add, replace or remove it.
const instructionVoicePath = (classId, aid) => base(classId) + '/instructionVoice/' + aid;
const workbooksPath = classId => base(classId) + '/workbooks';
const ownsAssignment = (def, actorId) => !!def.createdBy && def.createdBy === actorId;
function instructionVoiceChange(body) {
  if (body.voiceDataURL != null) return { set: cleanVoiceData(body.voiceDataURL, NOTE_VOICE_BYTES) };
  if (body.removeVoice === true) return { remove: true };
  return null;
}
async function readInstructionVoice(store, classId, def) {
  if (!def.instructionVoice) fail(404, 'This assignment has no recorded instructions.');
  const voiceDataURL = await store.get(instructionVoicePath(classId, def.id));
  if (!voiceDataURL) fail(404, 'The recorded instructions are no longer available.');
  return { ok: true, voiceDataURL };
}

function cleanVoiceData(value, maxBytes = 100000) {
  if (typeof value !== 'string') fail(400, 'Record a short voice note first.');
  const match = value.match(/^data:(audio\/(?:webm|ogg|mp4|mpeg));base64,([A-Za-z0-9+/]+={0,2})$/i);
  if (!match) fail(400, 'Use a supported audio recording.');
  const audio = Buffer.from(match[2], 'base64');
  if (!audio.length || audio.length > maxBytes || audio.toString('base64') !== match[2])
    fail(413, maxBytes > 100000 ? 'That recording is too long. Please record a shorter note (up to 5 minutes).' : 'Voice notes must be shorter than 15 seconds. Please record a shorter note.');
  const mime = match[1].toLowerCase();
  const validAudio = mime === 'audio/webm' ? audio.subarray(0, 4).equals(Buffer.from('1a45dfa3', 'hex'))
    : mime === 'audio/ogg' ? audio.subarray(0, 4).toString('ascii') === 'OggS'
      : mime === 'audio/mp4' ? audio.subarray(4, 8).toString('ascii') === 'ftyp'
        : audio.length > 1 && audio[0] === 0xff && (audio[1] & 0xe0) === 0xe0;
  if (!validAudio) fail(400, 'That file is not a valid voice recording. Please record it again.');
  return value;
}
function messageInput(body, role, now, newId) {
  const messageText = text(body.text, 500);
  const voiceData = body.voiceDataURL == null ? null : cleanVoiceData(body.voiceDataURL);
  if (!messageText && !voiceData) fail(400, 'Write a note or record a voice note before sending.');
  const id = newId();
  if (!key(id)) fail(500, 'Could not send the note.');
  return { id, role, text: messageText, voice: !!voiceData, voiceData, createdAt: now };
}
async function addMessage(store, path, message) {
  let limit = false;
  const tx = await store.tx(path, cur => {
    const messages = Array.isArray(cur?.messages) ? cur.messages : [];
    // Notes that went with sent-back work, and recordings of an earlier hand-in, do not use up this round's room.
    const before = earlierWork(cur).voices, counted = messages.filter(item => item && !item.sentBack && !before.has(item.id));
    if (counted.length >= 30 || (message.voiceData && counted.filter(item => item.voice).length >= 6)) { limit = true; return undefined; }
    return { ...(cur || {}),
    messages: [...messages,
      { id: message.id, role: message.role, text: message.text, voice: message.voice, createdAt: message.createdAt }],
    readAt: { ...(cur?.readAt || {}), [message.role]: message.createdAt },
    ...(message.voiceData ? { voiceNotes: { ...(cur?.voiceNotes || {}), [message.id]: message.voiceData } } : {})
  };
  });
  if (limit) fail(429, message.voiceData ? 'This homework has reached its voice-note limit.' : 'This homework has reached its comment limit.');
  if (!tx || tx.committed === false) fail(409, 'The note could not be saved. Please try again.');
}
// ---- standalone messages (not tied to an assignment) -----------------------
// One thread per student per class. It keeps the newest 30 messages and newest 6 voice notes
// (older ones roll off, audio included), so it never fills up the way an assignment thread does.
const GENERAL_MAX = 30, GENERAL_VOICE_MAX = 6, GENERAL_BURST = 10, GENERAL_BURST_MS = 10 * 60 * 1000;
const generalPath = (classId, sid) => base(classId) + '/messages/' + sid;
const isGeneral = body => body.assignmentId === undefined || body.assignmentId === null || body.assignmentId === '';
async function addGeneralMessage(store, path, message) {
  let busy = false;
  const tx = await store.tx(path, cur => {
    const recent = (Array.isArray(cur?.messages) ? cur.messages : []).filter(item =>
      item.role === message.role && message.createdAt - Number(item.createdAt) < GENERAL_BURST_MS);
    if (recent.length >= GENERAL_BURST) { busy = true; return undefined; }
    let messages = [...(Array.isArray(cur?.messages) ? cur.messages : []),
      { id: message.id, role: message.role, text: message.text, voice: message.voice, createdAt: message.createdAt }];
    while (messages.filter(item => item.voice).length > GENERAL_VOICE_MAX) {
      const oldest = messages.findIndex(item => item.voice);
      messages = messages.filter((item, i) => i !== oldest);
    }
    if (messages.length > GENERAL_MAX) messages = messages.slice(-GENERAL_MAX);
    const voiceNotes = {};
    for (const item of messages) {
      if (!item.voice) continue;
      const audio = item.id === message.id ? message.voiceData : cur?.voiceNotes?.[item.id];
      if (audio) voiceNotes[item.id] = audio;
    }
    return { messages, readAt: { ...(cur?.readAt || {}), [message.role]: message.createdAt },
      ...(Object.keys(voiceNotes).length ? { voiceNotes } : {}) };
  });
  if (busy) fail(429, 'That is a lot of messages in a few minutes. Please wait a little and try again.');
  if (!tx || tx.committed === false) fail(409, 'The note could not be saved. Please try again.');
}
// comment / voiceRead / markRead on the standalone thread. Same size limits and checks as assignment notes.
async function generalAction(store, path, body, role, now, newId) {
  if (body.action === 'markRead') return markRead(store, path, role, now);
  if (body.action === 'comment') {
    const message = messageInput(body, role, now, newId);
    await addGeneralMessage(store, path, message);
    return { ok: true, message: { id: message.id, role: message.role, text: message.text, voice: message.voice, createdAt: now } };
  }
  if (body.action === 'voiceRead') return readVoice(store, path, body.messageId);
  fail(400, 'Unknown action.');
}
async function readVoice(store, path, messageId) {
  if (!key(messageId)) fail(404, 'That voice note is no longer available.');
  const rec = await store.get(path + '/messages'), message = (Array.isArray(rec) ? rec : []).find(item => item.id === messageId && item.voice);
  if (!message) fail(404, 'That voice note is no longer available.');
  const voiceDataURL = await store.get(path + '/voiceNotes/' + message.id);
  if (!voiceDataURL) fail(404, 'That voice note is no longer available.');
  return { ok: true, voiceDataURL };
}
// Thread metadata only (never the audio), as one side sees it.
async function generalThread(store, path, viewer) {
  const [messages, readAt] = await Promise.all([store.get(path + '/messages'), store.get(path + '/readAt')]);
  return publicMessages({ messages: Array.isArray(messages) ? messages : [], readAt }, viewer);
}

async function markRead(store, path, role, now) {
  await store.tx(path, cur => cur ? { ...cur, readAt: { ...(cur.readAt || {}), [role]: now } } : undefined);
  return { ok: true };
}

// ---- teacher actions -------------------------------------------------------
async function teacherDo(store, identity, body, now, newId) {
  const classId = body.classId;
  const { cls, id: actorId } = await teacherAccess(store, identity, classId);
  const members = await activeMembers(store, cls);
  const defs = (await store.get(base(classId) + '/definitions')) || {};
  const allRecords = (await store.get(base(classId) + '/students')) || {};
  const teacher = { id: actorId, role: 'teacher', authenticated: true };

  if (body.action === 'teacherList') {
    const rows = [];
    for (const def of Object.values(defs).sort((a, b) => b.createdAt - a.createdAt)) {
      const students = {};
      const counts = { assigned: 0, in_progress: 0, submitted: 0, approved: 0, returned: 0, missing: 0, waiting: 0, excused: 0 };
      for (const sid of targets(def, members)) {
        const rec = allRecords[sid]?.assignments?.[def.id] || newRecord(def, now);
        counts[rec.status]++;
        if (isWaiting(def, rec)) counts.waiting++;
        const late = isLate(def, rec, now);
        if (late) counts.missing++;
        if (excusedWhy(rec)) counts.excused++;
        students[sid] = { name: members[sid].name, status: rec.status, late, answer: rec.answer || '',
          progress: rec.progress || 0, submittedAt: rec.submittedAt || null, feedback: rec.feedback || '', stars: rec.stars ?? null,
          itemsDone: hwItems.doneMap(def, rec), completedAt: rec.completedAt || null, updatedAt: rec.updatedAt || null,
          messages: publicMessages(rec, 'teacher'), files: HF.publicFiles(rec), newFiles: HF.newFilesSinceDone(rec), handIns: publicHandIns(rec),
          teacherDone: rec.teacherDone ? { at: rec.teacherDone.at || null, note: rec.teacherDone.note || '' } : null,
          excused: excusedWhy(rec) || null };
      }
      rows.push({ id: def.id, type: def.type, label: labelOf(def), title: def.title, details: def.details, subject: def.subject || '',
        assignedAt: def.assignedAt ?? def.createdAt, dueAt: def.dueAt ?? null,
        targetAmount: def.targetAmount ?? def.targetMinutes ?? null,
        targetUnit: def.targetUnit || (def.targetMinutes ? 'minutes' : ''),
        publicationState: publicationState(def), createdAt: def.createdAt, publishedAt: def.publishedAt ?? null,
        items: hwItems.itemsOf(def), autoDone: def.autoDone === true, instructionVoice: !!def.instructionVoice, ownedByMe: ownsAssignment(def, actorId), counts, students });
    }
    const workbooks = hwItems.workbookNames(await store.get(workbooksPath(classId)));
    const sids = Object.keys(members);
    const threads = await Promise.all(sids.map(sid => generalThread(store, generalPath(classId, sid), 'teacher')));
    const messages = {};
    sids.forEach((sid, i) => { messages[sid] = threads[i]; });
    // features tells the page this server supports recorded instructions (older servers leave it out).
    return { ok: true, students: members, assignments: rows, messages, workbooks, features: { instructionVoice: true, simpleAssignments: true, files: true, sendBack: true, workbooks: true } };
  }

  // The class's workbook names, picked from on Create Assignment. Any teacher of the class can add or remove one.
  // Homework that was already given keeps its workbook's name.
  if (body.action === 'workbookSave') {
    if ((body.add == null) === (body.remove == null)) fail(400, 'Write the name of the workbook.');
    let names = null, problem = null;
    const tx = await store.tx(workbooksPath(classId), cur => {
      problem = null;
      try { names = hwItems.changeWorkbooks(cur, body); } catch (e) { problem = e; return undefined; }
      return { names, updatedAt: now, updatedBy: actorId };
    });
    if (problem) throw problem;
    if (!tx || tx.committed === false) fail(409, 'Could not save. Please try again.');
    return { ok: true, workbooks: names };
  }

  if (body.action === 'create') {
    const items = hwItems.cleanItems(body.items, newId);
    let def;
    try { def = policy.cleanDefinition({ type: items ? items[0].type : body.type, title: body.title, details: body.details || '', dueAt: body.dueAt ?? null }); }
    catch (e) { fail(400, 'Check the type, title (up to 120 letters) and instructions.'); }
    const rawTarget = body.targetAmount == null || body.targetAmount === '' ? body.targetMinutes : body.targetAmount;
    const targetAmount = rawTarget == null || rawTarget === '' ? null : Number(rawTarget);
    if (targetAmount !== null && !(Number.isInteger(targetAmount) && targetAmount >= 1 && targetAmount <= 240)) fail(400, 'Target must be 1 to 240.');
    const targetUnit = String(body.targetUnit || (body.type === 'shorashim' ? 'minutes' : body.type === 'weeklyQuiz' ? 'questions' : ''));
    if (targetAmount !== null && !['minutes', 'questions', 'rounds', 'items'].includes(targetUnit)) fail(400, 'Choose a supported target unit.');
    const label = cleanLabel(body.label, 'homework');
    const subject = text(body.subject, 60); // optional, e.g. Chumash, Mishnayos
    const assignedAt = body.assignedAt == null ? now : Number(body.assignedAt);
    if (!Number.isSafeInteger(assignedAt) || assignedAt < 0) fail(400, 'Choose a valid assigned date.');
    if (def.dueAt != null && def.dueAt < assignedAt) fail(400, 'Due date must be on or after the assigned date.');
    if (Object.keys(defs).length >= 300) fail(429, 'Too many assignments in this class. Delete old ones first.');
    let audience = 'all';
    if (Array.isArray(body.studentIds) && body.studentIds.length) {
      audience = [...new Set(body.studentIds)].filter(s => key(s) && has(members, s));
      if (!audience.length) fail(400, 'Choose students who are in this class.');
    }
    const voice = body.voiceDataURL == null ? null : cleanVoiceData(body.voiceDataURL, NOTE_VOICE_BYTES);
    const id = newId();
    if (!key(id)) fail(500, 'Could not create the assignment.');
    // autoDone: the site marks each boy done by itself (see itemDone / markDone). Older assignments keep hand-in and check.
    // publishNow: one-step "Send" from the simple Create Assignment screen.
    const publishNow = body.publishNow === true;
    const full = { id, ...def, ...(items ? { items } : {}), label, subject, assignedAt, targetAmount, targetUnit,
      targetMinutes: targetUnit === 'minutes' ? targetAmount : null,
      ...(body.autoDone === true && items ? { autoDone: true } : {}),
      audience, publicationState: publishNow ? 'published' : 'draft', ...(publishNow ? { publishedAt: now, publishedBy: actorId } : {}),
      createdAt: now, createdBy: actorId };
    if (voice) {
      // Audio first, so the definition never points at a recording that is not there.
      await store.set(instructionVoicePath(classId, id), voice);
      full.instructionVoice = { at: now, by: actorId };
    }
    await store.set(base(classId) + '/definitions/' + id, full);
    if (publishNow) for (const sid of targets(full, members)) await store.set(recordPath(classId, sid, id), newRecord(full, now));
    return { ok: true, id };
  }

  if (['comment', 'voiceRead', 'markRead'].includes(body.action) && isGeneral(body)) {
    const sid = body.studentId;
    if (!key(sid) || !has(members, sid)) fail(404, 'That student is not in this class.');
    return generalAction(store, generalPath(classId, sid), body, 'teacher', now, newId);
  }
  const def = key(body.assignmentId) && has(defs, body.assignmentId) ? defs[body.assignmentId] : null;
  if (!def) fail(404, 'That assignment was not found.');

  if (body.action === 'instructionVoiceRead') return readInstructionVoice(store, classId, def);

  // A photo or file the boy sent with this homework, opened large by his teacher.
  if (body.action === 'fileRead') {
    const sid = body.studentId;
    if (!key(sid) || !has(allRecords, sid)) fail(404, 'That file is no longer there.');
    return HF.readFile(store, { path: recordPath(classId, sid, def.id), classId, sid, aid: def.id }, body);
  }

  if (body.action === 'comment' || body.action === 'voiceRead' || body.action === 'markRead') {
    const sid = body.studentId;
    if (!key(sid) || !has(members, sid) || !targets(def, members).includes(sid)) fail(404, 'That student is not assigned this homework.');
    const path = recordPath(classId, sid, def.id);
    if (body.action === 'markRead') return markRead(store, path, 'teacher', now);
    if (body.action === 'comment') {
      const message = messageInput(body, 'teacher', now, newId);
      await addMessage(store, path, message);
      return { ok: true, message: { id: message.id, role: message.role, text: message.text, voice: message.voice, createdAt: now } };
    }
    const rec = await store.get(path), message = (rec?.messages || []).find(item => item.id === body.messageId && item.voice);
    if (!message) fail(404, 'That voice note is no longer available.');
    const voiceDataURL = await store.get(path + '/voiceNotes/' + message.id);
    if (!voiceDataURL) fail(404, 'That voice note is no longer available.');
    return { ok: true, voiceDataURL };
  }

  if (body.action === 'publish') {
    if (publicationState(def) === 'archived') fail(409, 'Archived assignments must be restored before publishing.');
    const next = { ...def, publicationState: 'published', publishedAt: now, publishedBy: actorId };
    await store.set(base(classId) + '/definitions/' + def.id, next);
    for (const sid of targets(next, members)) {
      const path = recordPath(classId, sid, def.id);
      if (!(await store.get(path))) await store.set(path, newRecord(next, now));
    }
    return { ok: true };
  }
  if (body.action === 'unpublish') {
    if (publicationState(def) === 'archived') fail(409, 'Archived assignments cannot be unpublished.');
    await store.set(base(classId) + '/definitions/' + def.id,
      { ...def, publicationState: 'draft', unpublishedAt: now, unpublishedBy: actorId });
    return { ok: true };
  }
  if (body.action === 'archive') {
    await store.set(base(classId) + '/definitions/' + def.id,
      { ...def, publicationState: 'archived', archivedAt: now, archivedBy: actorId });
    return { ok: true };
  }

  if (body.action === 'deletePermanently') {
    // Explicit, teacher-confirmed removal of one homework from THIS class only (def came from this
    // class's own definitions, and teacherAccess already proved the teacher belongs to the class).
    // Removes the student records (answers, notes, voice recordings, feedback, stars) first and the
    // assignment last, so a failed half-way run can simply be repeated.
    if (body.confirm !== true) fail(400, 'Please confirm the delete.');
    for (const sid of Object.keys(allRecords)) {
      if (!key(sid)) continue;
      if (allRecords[sid]?.assignments && has(allRecords[sid].assignments, def.id))
      {
        await HF.deleteAllFiles(store, allRecords[sid].assignments[def.id], classId, sid, def.id);
        await store.set(recordPath(classId, sid, def.id), null);
      }
    }
    await store.set(base(classId) + '/definitions/' + def.id, null);
    return { ok: true };
  }

  if (body.action === 'delete') {
    // Unpublishing does not undo publication: preserve every student's work and history.
    // The record check also covers legacy definitions without a publishedAt marker,
    // including records belonging to students since removed from the class roster.
    const hasStudentRecord = Object.values(allRecords).some(row =>
      row?.assignments && Object.prototype.hasOwnProperty.call(row.assignments, def.id));
    if (publicationState(def) !== 'draft' || def.publishedAt != null || hasStudentRecord)
      fail(409, 'Archive homework that was published or has student work, so nothing is lost.');
    await store.set(base(classId) + '/definitions/' + def.id, null);
    await store.set(instructionVoicePath(classId, def.id), null);
    return { ok: true };
  }
  if (body.action === 'edit') {
    if (publicationState(def) === 'archived') fail(409, 'Archived assignments are read only.');
    // items: undefined keeps the current list, an empty list removes it (back to a plain assignment).
    const items = body.items === undefined ? hwItems.itemsOf(def) : hwItems.cleanItems(body.items, newId) || [];
    if ((body.voiceDataURL != null || body.removeVoice === true) && !ownsAssignment(def, actorId))
      fail(403, 'Only the teacher who created this assignment can change its recorded instructions.');
    const voiceChange = instructionVoiceChange(body);
    let next;
    try {
      next = policy.cleanDefinition({ type: items.length ? items[0].type : def.type, title: body.title ?? def.title, details: body.details ?? def.details,
        dueAt: body.dueAt === undefined ? def.dueAt : body.dueAt });
    } catch (e) { fail(400, 'Check the title, instructions and due date.'); }
    const label = cleanLabel(body.label, labelOf(def));
    const subject = body.subject === undefined ? def.subject || '' : text(body.subject, 60);
    const assignedAt = body.assignedAt === undefined ? def.assignedAt : Number(body.assignedAt);
    if (assignedAt != null && (!Number.isSafeInteger(assignedAt) || assignedAt < 0)) fail(400, 'Choose a valid assigned date.');
    if (next.dueAt != null && assignedAt != null && next.dueAt < assignedAt) fail(400, 'Due date must be on or after the assigned date.');
    const rawTarget = body.targetAmount === undefined ? def.targetAmount ?? def.targetMinutes : body.targetAmount;
    const targetAmount = rawTarget == null || rawTarget === '' ? null : Number(rawTarget);
    if (targetAmount !== null && !(Number.isInteger(targetAmount) && targetAmount >= 1 && targetAmount <= 240)) fail(400, 'Target must be 1 to 240.');
    const targetUnit = String(body.targetUnit === undefined ? def.targetUnit || (def.targetMinutes ? 'minutes' : '') : body.targetUnit);
    if (targetAmount !== null && !['minutes', 'questions', 'rounds', 'items'].includes(targetUnit)) fail(400, 'Choose a supported target unit.');
    let instructionVoice = def.instructionVoice || null;
    if (voiceChange?.set) {
      await store.set(instructionVoicePath(classId, def.id), voiceChange.set);
      instructionVoice = { at: now, by: actorId };
    }
    const kept = { ...def };
    delete kept.items;
    await store.set(base(classId) + '/definitions/' + def.id, { ...kept, ...next, ...(items.length ? { items } : {}), label, subject, assignedAt, targetAmount,
      targetUnit, targetMinutes: targetUnit === 'minutes' ? targetAmount : null,
      instructionVoice: voiceChange?.remove ? null : instructionVoice, editedAt: now, editedBy: actorId });
    // Remove the audio only after the definition stops pointing at it.
    if (voiceChange?.remove) await store.set(instructionVoicePath(classId, def.id), null);
    return { ok: true };
  }
  if (body.action === 'approve' || body.action === 'return') {
    const sid = body.studentId;
    if (!key(sid) || !has(members, sid)) fail(404, 'That student is not in this class.');
    const feedback = text(body.feedback, 500);
    // Sending back needs a note, typed or spoken, so the boy knows what to fix.
    const spoken = body.action === 'return' && body.voiceDataURL != null ? messageInput({ voiceDataURL: body.voiceDataURL }, 'teacher', now, newId) : null;
    if (body.action === 'return' && !feedback && !spoken) fail(400, 'Write a short note so the student knows what to fix.');
    let stars = null;
    if (body.action === 'approve' && body.stars != null && body.stars !== '') {
      stars = Number(body.stars);
      if (!Number.isInteger(stars) || stars < 1 || stars > 5) fail(400, 'Stars must be 1 to 5.');
    }
    let error = null, limit = '';
    const tx = await store.tx(recordPath(classId, sid, def.id), cur => {
      error = null; limit = '';
      if (!cur) { error = true; return undefined; }
      try {
        if (body.action === 'return') {
          // Anything that is waiting for a check can go back: handed-in work, or photos and recordings on a simple assignment.
          if (cur.status !== 'submitted' && !isWaiting(def, cur)) { error = true; return undefined; }
          if (handInsOf(cur).length >= HAND_INS_MAX) { limit = 'This was already sent back ' + HAND_INS_MAX + ' times. Please talk to him about it.'; return undefined; }
          const messages = Array.isArray(cur.messages) ? cur.messages : [];
          if (spoken && messages.filter(m => m && m.voice && m.sentBack).length >= SENT_BACK_VOICES) { limit = 'There are already ' + SENT_BACK_VOICES + ' voice notes here. Please type your note.'; return undefined; }
          const back = { ...policy.transition({ ...cur, status: 'submitted' }, 'return', teacher, scopeOf(classId, sid), ctxFor(classId, sid, actorId, 'teacher'), now),
            feedback, stars: null, reviewedAt: now,
            handIns: [...handInsOf(cur), closeHandIn(cur, { now, by: actorId, note: feedback, noteVoiceId: spoken && spoken.id })] };
          // He is not done any more.
          delete back.teacherDone; delete back.completedAt; delete back.autoCompleted;
          if (spoken) {
            back.messages = [...messages, { id: spoken.id, role: 'teacher', text: '', voice: true, sentBack: true, createdAt: now }];
            back.voiceNotes = { ...(cur.voiceNotes || {}), [spoken.id]: spoken.voiceData };
          }
          return back;
        }
        const next = policy.transition(cur, body.action, teacher, scopeOf(classId, sid), ctxFor(classId, sid, actorId, 'teacher'), now);
        return { ...next, feedback, stars, reviewedAt: now };
      } catch (e) { error = e; return undefined; }
    });
    if (limit) fail(429, limit);
    if (error || !tx || tx.committed === false) fail(409, 'That work is not waiting for review.');
    return { ok: true };
  }
  if (body.action === 'markComplete') {
    // The teacher marks one boy's whole assignment done, e.g. he handed it in on paper. It is stored as Done
    // (status approved), so it counts as done everywhere: reports, Teacher Home counts and the boy's own page.
    // Undo (done:false) works only on a Mark done and puts the boy back where he was.
    const sid = body.studentId;
    if (!key(sid) || !has(members, sid) || !targets(def, members).includes(sid)) fail(404, 'That student is not assigned this assignment.');
    if (publicationState(def) === 'draft') fail(409, 'Send this assignment to the boys first.');
    const done = body.done !== false, note = text(body.note, 200);
    let problem = null, result = null;
    const tx = await store.tx(recordPath(classId, sid, def.id), cur => {
      const rec = cur || newRecord(def, now);
      if (done) {
        // He was already done and sent something new: the teacher has now seen it. Everything else stays as it is.
        if (HF.newFilesSinceDone(rec)) { result = { ...rec, checkedAt: now, updatedAt: now }; return result; }
        if (rec.status === 'approved' && !rec.teacherDone) { problem = 'He is already done.'; return undefined; }
        const prev = rec.teacherDone ? rec.teacherDone.prevStatus : rec.status;
        const next = { ...rec, status: 'approved', completedAt: rec.completedAt || now, updatedAt: now,
          teacherDone: { at: now, by: actorId, note, prevStatus: ['assigned', 'in_progress', 'submitted', 'returned'].includes(prev) ? prev : 'assigned' } };
        delete next.autoCompleted;
        result = next; return next;
      }
      if (!rec.teacherDone) { problem = 'Only a teacher’s Mark done can be undone here.'; return undefined; }
      const next = { ...rec, status: rec.teacherDone.prevStatus || 'assigned', updatedAt: now };
      delete next.teacherDone; delete next.completedAt;
      // Work that was sent back goes back to exactly where it was; it never finishes by itself.
      result = def.autoDone === true && !['returned', 'submitted'].includes(next.status) ? finishIfComplete(def, next, now) : next;
      return result;
    });
    if (problem) fail(409, problem);
    if (!tx || tx.committed === false || !result) fail(409, 'Could not save. Please try again.');
    return { ok: true, status: result.status };
  }
  if (body.action === 'markExcused') {
    // One tap per boy: Absent or Excused for this assignment (why ''/missing = undo). Nothing else about his work changes;
    // he is just not late or missing for it, and the teacher's screen shows it.
    const sid = body.studentId, why = String(body.why || '');
    if (!key(sid) || !has(members, sid) || !targets(def, members).includes(sid)) fail(404, 'That student is not assigned this assignment.');
    if (why && !EXCUSE_WHY.includes(why)) fail(400, 'Choose Absent or Excused.');
    let result = null;
    const tx = await store.tx(recordPath(classId, sid, def.id), cur => {
      const rec = { ...(cur || newRecord(def, now)), updatedAt: now };
      if (why) rec.excused = { why, at: now, by: actorId }; else delete rec.excused;
      result = rec; return rec;
    });
    if (!tx || tx.committed === false || !result) fail(409, 'Could not save. Please try again.');
    return { ok: true, excused: excusedWhy(result) || null };
  }
  if (body.action === 'markDone') {
    // The teacher ticks (or un-ticks) one part for one boy, e.g. an "Other" item the site cannot see being finished.
    const sid = body.studentId;
    if (!key(sid) || !has(members, sid) || !targets(def, members).includes(sid)) fail(404, 'That student is not assigned this assignment.');
    const item = hwItems.itemsOf(def).find(x => x.id === body.itemId);
    if (!item) fail(404, 'That part of the assignment was not found.');
    const done = body.done !== false;
    let result = null;
    const tx = await store.tx(recordPath(classId, sid, def.id), cur => {
      const rec = cur || newRecord(def, now);
      const itemsDone = { ...(rec.itemsDone || {}) };
      const itemsUnmarked = { ...(rec.itemsUnmarked || {}) }, itemsAuto = { ...(rec.itemsAuto || {}) };
      if (done) { if (!itemsDone[item.id]) itemsDone[item.id] = now; delete itemsUnmarked[item.id]; delete itemsAuto[item.id]; }
      // Un-ticked by the teacher: older saved work no longer ticks it by itself, only work saved after now.
      else { delete itemsDone[item.id]; delete itemsAuto[item.id]; itemsUnmarked[item.id] = now; }
      result = finishIfComplete(def, { ...rec, itemsDone, itemsUnmarked, itemsAuto, updatedAt: now }, now);
      return result;
    });
    if (!tx || tx.committed === false || !result) fail(409, 'Could not save. Please try again.');
    return { ok: true, status: result.status, itemsDone: hwItems.doneMap(def, result) };
  }
  fail(400, 'Unknown action.');
}

// ---- one-on-one messages (#647) ----------------------------------------------
// Teacher side: the inbox lists the students of every class this account may open.
// A single conversation needs the class check and that the student is on its roster.
async function teacherDm(store, identity, body, now, newId) {
  if (body.action === 'dmInbox' || body.action === 'dmUnread') {
    const { classes } = await authorizedClasses(store, identity);
    if (body.action === 'dmUnread') return DM.teacherUnread(store, WS, identity.uid, classes.map(c => c.id));
    return DM.teacherInbox(store, { ws: WS, uid: identity.uid, classes,
      members: async classId => activeMembers(store, (await store.get('b3Games/workspaces/' + WS + '/classes/' + classId)) || {}) });
  }
  const classId = body.classId, sid = body.studentId;
  const { cls, id: uid } = await teacherAccess(store, identity, classId);
  const member = key(sid) ? cls.members?.[sid] : null;
  const profile = member && member.active !== false ? await store.get('b3Games/students/' + sid + '/profile') : null;
  if (!member || member.active === false || profile?.active === false) fail(404, 'That student is not in this class.');
  const row = await store.get('b3Games/workspaces/' + WS + '/teachers/' + uid);
  const onList = row && row.active !== false && row.classIds?.[classId] === true;
  const kind = onList ? (row.accountType === 'principal' || row.role === 'principal' ? 'principal' : 'teacher') : 'admin';
  const adult = { kind, name: DM.adultName(onList ? row : { displayName: identity.name, email: identity.email }, kind === 'principal' ? 'Principal' : 'Teacher') };
  const defs = {};
  if (body.action === 'dmSend' && key(body.assignmentId)) {
    const def = await store.get(base(classId) + '/definitions/' + body.assignmentId);
    if (def && publicationState(def) === 'published' && targets(def, { [sid]: true }).includes(sid)) defs[body.assignmentId] = def;
  }
  const t = { ws: WS, classId, sid, uid, viewer: 'teacher', adult, studentName: profile?.name || member.name || sid };
  return DM.teacherThreadApi(store, t, body, now, newId, defs);
}
async function studentDm(store, body, now, ip, newId) {
  const s = await studentContext(store, body, now, ip);
  return DM.studentApi(store, { ws: WS, classId: s.classId, sid: s.sid, defs: s.defs, mine: s.mine }, body, now, newId);
}

// ---- student actions -------------------------------------------------------
// Proves who the student is and loads their class's homework definitions.
async function studentContext(store, body, now, ip) {
  const student = await guarded(store, { ip, studentKey: body.studentName || body.studentId }, now,
    () => resolveStudent(store.get, { b3StudentId: body.studentId, name: body.studentName, pin: body.pin, classId: body.classId }));
  const sid = student.id, classId = student.classId;
  // A class named by the browser must be the student's own active class (checked here so shared sign-in code stays untouched).
  if (body.classId && String(body.classId) !== classId) fail(403, 'Choose an active class on the main site first.');
  if (!key(sid) || !key(classId)) fail(403, 'Choose your class and sign in again.');
  const actor = { id: sid, role: 'student', authenticated: true };
  const ctx = ctxFor(classId, sid, sid, 'student');
  const scope = scopeOf(classId, sid);
  if (!policy.authorized(actor, scope, ctx, 'read')) fail(403, 'Not allowed.');
  const cls = await store.get('b3Games/workspaces/' + WS + '/classes/' + classId);
  if (!cls || cls.active === false || cls.toolGrants?.homework !== true) fail(403, 'Homework is not turned on for your class.');
  const defs = (await store.get(base(classId) + '/definitions')) || {};
  const mine = def => (def.audience === 'all' || (Array.isArray(def.audience) && def.audience.includes(sid))) &&
    publicationState(def) === 'published' && (def.assignedAt == null || def.assignedAt <= now);
  return { student, sid, classId, actor, ctx, scope, defs, mine };
}
async function studentDo(store, body, now, ip, newId) {
  const { student, sid, classId, actor, ctx, scope, defs, mine } = await studentContext(store, body, now, ip);

  if (body.action === 'studentList') {
    const pairs = [];
    for (const def of Object.values(defs)) {
      if (!mine(def)) continue;
      let rec = await store.get(recordPath(classId, sid, def.id));
      if (!rec) { rec = newRecord(def, now); await store.set(recordPath(classId, sid, def.id), rec); }
      pairs.push({ def, rec });
    }
    // Work he did straight from a tool (not from the homework link) is ticked here too.
    const left = await syncToolParts(store, classId, sid, pairs, now, mine);
    const out = pairs.map(p => ({ ...present(p.def, p.rec, now), ...(left[p.def.id] ? { itemsLeft: left[p.def.id] } : {}) }));
    const order = { returned: 0, assigned: 1, in_progress: 1, submitted: 2, approved: 3 };
    out.sort((a, b) => order[a.status] - order[b.status] || (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity));
    return { ok: true, name: student.profile?.name || '', assignments: out,
      openCount: out.filter(a => OPEN.includes(a.status)).length,
      general: { messages: await generalThread(store, generalPath(classId, sid), 'student') } };
  }
  if (['comment', 'voiceRead', 'markRead'].includes(body.action) && isGeneral(body))
    return generalAction(store, generalPath(classId, sid), body, 'student', now, newId);
  // Sent by a tool page (Posuk Practice) after the boy saves work, also when he did not open it from his homework.
  // It only reads his own saved work and his own homework, and ticks what is really finished.
  if (body.action === 'syncTools') {
    const pairs = [];
    for (const def of Object.values(defs)) {
      if (!mine(def) || !hwItems.itemsOf(def).some(TE.tracked)) continue;
      let rec = await store.get(recordPath(classId, sid, def.id));
      if (!rec) { rec = newRecord(def, now); await store.set(recordPath(classId, sid, def.id), rec); } // same as opening his list
      pairs.push({ def, rec });
    }
    const left = await syncToolParts(store, classId, sid, pairs, now, mine);
    return { ok: true, itemsLeft: left, done: pairs.filter(p => !untickedParts(p.def, p.rec).length && hwItems.itemsOf(p.def).some(TE.tracked)).map(p => p.def.id) };
  }

  const def = key(body.assignmentId) && has(defs, body.assignmentId) && mine(defs[body.assignmentId]) ? defs[body.assignmentId] : null;
  if (!def || !mine(def)) fail(404, 'That assignment was not found.');
  if (body.action === 'instructionVoiceRead') return readInstructionVoice(store, classId, def);
  const path = recordPath(classId, sid, def.id);
  if (body.action === 'comment') {
    const message = messageInput(body, 'student', now, newId);
    await addMessage(store, path, message);
    return { ok: true, message: { id: message.id, role: message.role, text: message.text, voice: message.voice, createdAt: now } };
  }
  if (body.action === 'markRead') return markRead(store, path, 'student', now);
  // Photos and files for this homework (pictures of the workbook, a PDF).
  const fileWhere = { path, classId, sid, aid: def.id };
  const earlier = rec => earlierWork(rec).files; // files of a hand-in that was sent back: kept for the teacher
  if (body.action === 'fileAdd') return HF.addFile(store, { ...fileWhere, earlier, slot: hwItems.fileSlot(def, body) }, body, now, newId, () => newRecord(def, now));
  if (body.action === 'fileRemove') return HF.removeFile(store, { ...fileWhere, earlier }, body, now);
  if (body.action === 'fileRead') return HF.readFile(store, fileWhere, body);
  if (body.action === 'itemDone') {
    // Sent by the activity page (homework mode) when the student finishes one checklist item.
    const item = hwItems.itemsOf(def).find(x => x.id === body.itemId);
    if (!item) fail(404, 'That homework item was not found.');
    // On a simple assignment, parts the site cannot watch (Other, workbook) are marked done by the teacher only.
    if (def.autoDone === true && hwItems.teacherMarked(item)) fail(403, 'Your teacher will mark this one done.');
    // A part the site can see is ticked only when his saved work really covers it (not because the page says so).
    let measured = null;
    if (TE.tracked(item)) {
      const was = await store.get(path);
      if (!hwItems.doneMap(def, was)[item.id]) {
        measured = await toolEvidence(store, sid, now).measure(def, was, item, classId);
        if (!measured.complete) fail(409, 'Not finished yet: ' + measured.left + '.');
      }
    }
    let result = null, before = null, stale = false, autoTick = false;
    const tx = await store.tx(path, cur => {
      const rec = cur || newRecord(def, now);
      before = cur; stale = false; autoTick = false;
      const itemsDone = { ...(rec.itemsDone || {}) }, itemsAuto = { ...(rec.itemsAuto || {}) };
      if (!itemsDone[item.id]) {
        // A part the site can see is never ticked without a measurement: it was ticked when we looked (so nothing was measured)
        // and the teacher un-ticked it since, or the teacher un-ticked it after the measurement. Either way: ask him to try again.
        if (TE.tracked(item) && (!measured || sinceFor(def, rec, item) > measured.since)) { stale = true; return undefined; }
        itemsDone[item.id] = now;
        if (measured) { itemsAuto[item.id] = now; autoTick = true; }
      }
      let next = { ...rec, itemsDone, ...(autoTick ? { itemsAuto } : {}), updatedAt: now };
      if (def.autoDone === true && rec.status === 'returned') {
        // Sent back: finishing the last missing part hands it in again, so the teacher checks it.
        if (!hwItems.allDone(def, rec) && hwItems.allDone(def, next)) next = { ...next, status: 'submitted', submittedAt: now, answer: '' };
      } else if (!(def.autoDone === true && rec.status === 'submitted')) next = finishIfComplete(def, next, now);
      result = next;
      return next;
    });
    if (stale) fail(409, 'Your teacher changed this part just now. Please try again.');
    if (!tx || tx.committed === false || !result) fail(409, 'Could not save. Please try again.');
    if (autoTick) { const undone = await undoIfRevised(store, classId, sid, def, [item], before, now, mine); if (undone) result = undone; }
    return { ok: true, itemsDone: hwItems.doneMap(def, result), allDone: hwItems.allDone(def, result) };
  }
  if (body.action === 'voiceRead') {
    const rec = await store.get(path), message = (rec?.messages || []).find(item => item.id === body.messageId && item.voice);
    if (!message) fail(404, 'That voice note is no longer available.');
    const voiceDataURL = await store.get(path + '/voiceNotes/' + message.id);
    if (!voiceDataURL) fail(404, 'That voice note is no longer available.');
    return { ok: true, voiceDataURL };
  }
  const minutes = v => {
    if (v == null || v === '') return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 1440) fail(400, 'Minutes must be 0 to 1440.');
    return n;
  };
  let error = null;

  if (body.action === 'save') {
    const draft = text(body.draft, 2000), progress = minutes(body.progress);
    await store.tx(path, cur => {
      const rec = cur || newRecord(def, now);
      if (['submitted', 'approved'].includes(rec.status)) { error = true; return undefined; }
      const next = { ...rec, draft, updatedAt: now };
      if (progress !== null) next.progress = progress;
      if (rec.status === 'assigned') next.status = 'in_progress';
      return next;
    });
    if (error) fail(409, 'This work was already handed in.');
    return { ok: true };
  }
  if (body.action === 'submit') {
    const answer = text(body.answer, 2000), progress = minutes(body.progress);
    const before = await store.get(path);
    // Sent-back work: new photos or a new recording are enough, with no typed note.
    if (!answer && def.targetUnit !== 'minutes' && !def.targetMinutes && !hwItems.allDone(def, before) &&
        !(before?.status === 'returned' && sentWork(before))) fail(400, 'Write a short note about what you did.');
    await store.tx(path, cur => {
      const rec = cur || newRecord(def, now);
      if (rec.status === 'submitted' && rec.answer === answer) return rec; // repeat tap: same result
      try {
        const next = policy.transition(rec.status === 'assigned' ? { ...rec, status: 'in_progress' } : rec,
          'submit', actor, scope, ctx, now);
        return { ...next, answer, draft: '', submittedAt: now, feedback: '', stars: null,
          progress: progress === null ? rec.progress || 0 : progress };
      } catch (e) { error = e; return undefined; }
    });
    if (error) fail(409, 'This work was already handed in.');
    return { ok: true };
  }
  fail(400, 'Unknown action.');
}

async function homeworkApi(store, auth, body, now = Date.now(), newId = () => crypto.randomBytes(9).toString('base64url')) {
  if (!body || typeof body !== 'object') fail(400, 'Bad request.');
  const a = body.action;
  if (a === 'authorizedClasses') {
    if (!auth || !auth.identity) fail(401, 'Teacher sign-in required.');
    return authorizedClasses(store, auth.identity);
  }
  if (['teacherList', 'create', 'delete', 'edit', 'publish', 'unpublish', 'archive', 'deletePermanently', 'approve', 'return', 'markDone', 'markComplete', 'markExcused', 'workbookSave'].includes(a)) {
    if (!auth || !auth.identity) fail(401, 'Teacher sign-in required.');
    return teacherDo(store, auth.identity, body, now, newId);
  }
  if (DM.DM_ACTIONS.includes(a)) {
    if (auth && auth.identity) return teacherDm(store, auth.identity, body, now, newId);
    return studentDm(store, body, now, auth && auth.ip, newId);
  }
  if (['comment', 'voiceRead', 'markRead', 'instructionVoiceRead', 'fileRead'].includes(a) && auth && auth.identity)
    return teacherDo(store, auth.identity, body, now, newId);
  if (['studentList', 'syncTools', 'save', 'submit', 'itemDone', 'comment', 'voiceRead', 'markRead', 'instructionVoiceRead', 'fileAdd', 'fileRemove', 'fileRead'].includes(a))
    return studentDo(store, body, now, auth && auth.ip, newId);
  fail(400, 'Unknown action.');
}
module.exports = { homeworkApi };
