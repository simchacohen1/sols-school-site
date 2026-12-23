/* Teacher demo of the boys' Homework page (student.html): made-up homework kept in this page's memory only.
 * It answers the same requests the real homework service answers, but it never contacts the service, so nothing a teacher
 * does here reaches any boy, the teacher's own homework list, or a report. A refresh starts it over. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.HomeworkDemo = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  var DAY = 86400000;
  function sample(now) {
    function hw(id, extra) {
      return Object.assign({ id: id, type: 'other', title: '', details: '', subject: '', assignedAt: now - DAY, dueAt: now + DAY, targetAmount: null, targetUnit: '',
        status: 'assigned', late: false, excused: null, draft: '', progress: 0, answer: '', submittedAt: null, feedback: '', stars: null, updatedAt: null,
        teacherId: 'demo-teacher', items: [], itemsDone: {}, autoDone: false, completedAt: null, instructionVoice: false, messages: [], files: [], handIns: [] }, extra);
    }
    return [
      hw('demo-1', { type: 'workbook', title: 'Sample: Chumash workbook, page 12', subject: 'Chumash', details: 'Do questions 1 to 5. Send a photo or a recording, then press Hand In.' }),
      hw('demo-2', { title: 'Sample: Practice reading for 10 minutes', subject: 'Kriah', targetAmount: 10, targetUnit: 'minutes', dueAt: now + 3 * DAY }),
      hw('demo-3', { type: 'workbook', title: 'Sample: Mishnayos worksheet', subject: 'Mishnayos', status: 'approved', answer: 'I finished the whole page.', submittedAt: now - DAY, feedback: 'Excellent work!', stars: 5 })
    ];
  }
  function create(options) {
    var now = (options && options.now) || Date.now, list = sample(now()), chat = [], blobs = {}, seq = 0;
    var nextId = function () { return 'demo-new-' + (++seq); };
    var copy = function (value) { return JSON.parse(JSON.stringify(value)); };
    function fail(message) { throw Object.assign(new Error(message), { status: 404 }); }
    function message(body) {
      var m = { id: nextId(), role: 'student', text: String(body.text || ''), voice: !!body.voiceDataURL, durationMs: Number(body.durationMs) || 0, createdAt: now() };
      if (body.voiceDataURL) blobs[m.id] = body.voiceDataURL;
      return m;
    }
    function sound(id) { return blobs[id] ? { ok: true, voiceDataURL: blobs[id] } : fail('That recording is not part of the demo.'); }
    return async function call(body) {
      var a = list.filter(function (x) { return x.id === body.assignmentId; })[0], m;
      switch (body.action) {
        case 'studentList': return { ok: true, name: 'Teacher demo', assignments: copy(list),
          openCount: list.filter(function (x) { return x.status !== 'submitted' && x.status !== 'approved'; }).length, general: { messages: [] } };
        case 'dmUnread': return { ok: true, unread: 0 };
        case 'dmInbox': return { ok: true, unread: 0, groups: [{ id: 'demo', name: 'My teachers', contacts: [{ id: 'demo-teacher', name: 'Sample teacher', kind: 'teacher', unread: 0 }] }] };
        case 'dmThread': return { ok: true, messages: copy(chat) };
        case 'dmRead': case 'markRead': return { ok: true };
        case 'dmVoice': case 'voiceRead': return sound(body.messageId);
        case 'dmSend': m = message(body);
          if (a) { m.assignmentId = a.id; m.assignmentTitle = a.title; }
          chat.push(m); return { ok: true, message: copy(m) };
      }
      if (!a) fail('That sample homework was not found.');
      switch (body.action) {
        case 'save': a.draft = String(body.draft || ''); if (body.progress !== undefined) a.progress = body.progress; if (a.status === 'assigned') a.status = 'in_progress'; return { ok: true };
        case 'submit':
          if (!String(body.answer || '').trim() && !(body.progress > 0)) throw Object.assign(new Error('Write something, or send a photo or a recording, before you hand it in.'), { status: 400 });
          a.answer = String(body.answer || ''); if (body.progress !== undefined) a.progress = body.progress;
          a.status = 'submitted'; a.submittedAt = now(); a.draft = ''; return { ok: true };
        case 'itemDone': a.itemsDone[body.itemId] = now(); return { ok: true };
        case 'comment': m = message(body); a.messages.push(m); return { ok: true, message: copy(m) };
        case 'fileAdd':
          var type = (/^data:([^;,]+)/.exec(String(body.dataURL || '')) || [])[1] || '';
          var file = { id: nextId(), name: String(body.name || 'File'), type: type, size: Math.round(String(body.dataURL || '').length * 0.75), createdAt: now() };
          if (body.itemId) { file.itemId = body.itemId; file.pages = body.pages; }
          blobs[file.id] = body.dataURL; a.files.push(file); return { ok: true, file: copy(file) };
        case 'fileRead': return blobs[body.fileId] ? { ok: true, dataURL: blobs[body.fileId] } : fail('That file is not part of the demo.');
        case 'fileRemove': a.files = a.files.filter(function (f) { return f.id !== body.fileId; }); delete blobs[body.fileId]; return { ok: true };
      }
      fail('This part is not in the demo.');
    };
  }
  return { create: create };
});
