/* Weekly Quiz — "Send marks to Nigri" button (next to End quiz in the control panel).
 * Sends each finished boy's mark for THIS quiz, using the teacher's own Nigri login (NigriConnect), never a shared key.
 * Every boy that was sent gets a record on the quiz (launches/<id>/nigriMarks/<studentId>) and a ✓ in the live table.
 * A boy that already has a record is never sent again, so pressing the button twice cannot double a mark.
 * Each boy's mark goes with his own PDF report (the same layout the older Results screen used), built here in the browser. */
(function () {
  'use strict';
  if (typeof db === 'undefined' || typeof liveLaunch === 'undefined') return;

  // Nigri spells names its own way. The table lives in nigri-sync.js (switched off on staging, where only fictional names exist);
  // any boy it does not list is sent under the name on his roster.
  // B5 ET Morning and B5 ET Afternoon (both are Nigri class "B5 ET") come from the weekly marks roster file, the same lists the Weekly marks
  // page uses. That file is empty on staging (real names never go there), so on staging only the fictional-class rules apply.
  const ROSTER = window.WEEKLY_NIGRI_ROSTER || null;
  // The list this class uses: its own id ("b5_et_afternoon"), or else its name written as an id ("B5 ET · Afternoon" -> b5_et_afternoon).
  function rosterKey(id) {
    if (!ROSTER || !ROSTER.rosters || id === 'et' || id === 'wt') return '';
    if (ROSTER.rosters[id]) return id;
    const k = String(classLabel(id) || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    return ROSTER.rosters[k] ? k : '';
  }
  const isRosterClass = id => !!rosterKey(id);
  // A class that mixes two Nigri classes (B4 ET 1+2 Afternoon): its key in ROSTER.splitClasses, found the same way as rosterKey.
  function splitKey(id) {
    const sc = ROSTER && ROSTER.splitClasses; if (!sc) return '';
    if (sc[id]) return id;
    const k = String(classLabel(id) || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    return sc[k] ? k : '';
  }
  const nameWords = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean).sort().join(' ');
  // The boy's Nigri name ("Last First") from that class's list: by his id, or by the same words in any order. '' = he is not on the list.
  function rosterNigriName(classId, id, name) {
    const list = ROSTER.rosters[rosterKey(classId)], names = ROSTER.names || {};
    if (list.includes(id)) return names[id] || '';
    const w = nameWords(name); if (!w) return '';
    const hit = list.filter(sid => nameWords(names[sid]) === w);
    return hit.length === 1 ? names[hit[0]] : '';
  }
  // { section, nigriName } of a boy of a split class, from the morning-class lists in `parts`. Empty section = he is on none of them,
  // or on two different ones (never guessed).
  function splitHome(classId, id, name) {
    const sc = ROSTER.splitClasses[splitKey(classId)], names = ROSTER.names || {}, w = nameWords(name), hits = [];
    sc.parts.forEach(pk => {
      const list = ROSTER.rosters[pk] || [], section = ROSTER.classSections[pk];
      if (list.includes(id)) { hits.push({ section, nigriName: names[id] || '' }); return; }
      const m = w ? list.filter(sid => nameWords(names[sid]) === w) : [];
      if (m.length === 1) hits.push({ section, nigriName: names[m[0]] || '' });
    });
    return hits.length && new Set(hits.map(h => h.section)).size === 1 && hits[0].nigriName ? hits[0] : { section: '', nigriName: '' };
  }
  // B3 ET / B3 WT: a boy who is not on that morning class's Nigri list (an afternoon-only boy who answered) is not sent: '' = unlisted.
  const offB3List = (classId, id) => (classId === 'et' || classId === 'wt') && !!(window.B3QuizNigri && typeof window.B3QuizNigri.onList === 'function') && !window.B3QuizNigri.onList(classId, id);
  const nigriNameFor = (id, fallback, classId) => splitKey(classId) ? splitHome(classId, id, fallback).nigriName : isRosterClass(classId) ? rosterNigriName(classId, id, fallback)
    : offB3List(classId, id) ? ''
    : ((window.B3QuizNigri && window.B3QuizNigri.nigriName && window.B3QuizNigri.nigriName(id)) || fallback);
  const sectionFor = classId => splitKey(classId) ? '' : classId === 'wt' ? 'B3 WT' : classId === 'et' ? 'B3 ET' : isRosterClass(classId) ? ROSTER.classSections[rosterKey(classId)] : classLabel(classId);
  function topicFor(skill) {
    if (skill === 'general') return '';
    if (skill === 'shorashim') return 'Shoroshim';
    if (skill === 'translation') return 'Chumash Translation';
    if (skill === 'mixed' || skill === 'integrated') return 'Chumash';
    return 'Chumash Comprehension';
  }
  // Plain-words reason the class cannot be filed in Nigri yet. Checked BEFORE anything is sent, so the teacher is told which
  // field is missing and how to fix it (the server only says "missing class_section, topic, test_name, or students").
  // A missing SUBJECT is not an error: the teacher picks one in a small box (chooseTopic below).
  // Only these exist as Nigri classes for marks today (B3 ET, B3 WT, and B5 ET from the roster file); staging and localhost use a
  // stand-in Nigri that takes any class.
  const NIGRI_MARK_SECTIONS = Array.from(new Set(['B3 ET', 'B3 WT'].concat(ROSTER && ROSTER.classSections ? Object.values(ROSTER.classSections) : []))).sort();
  const onTestSite = /(^|\.)fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(location.hostname) || /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  function whyNotSendable(classId) {
    const section = sectionFor(classId);
    if (splitKey(classId)) return '';   // each boy goes to his own class; the classes are set when the marks are grouped
    if (!section || (!onTestSite && !NIGRI_MARK_SECTIONS.includes(section))) {
      return 'Nothing was sent. Missing: the Nigri class (Nigri calls it "class_section"). This class (“' + (classLabel(classId) || classId) + '”) is not linked to a Nigri class yet. '
        + 'Right now only these classes can send marks to Nigri: ' + NIGRI_MARK_SECTIONS.join(', ') + '. To fix it: ask the owner to link this class to its Nigri class.';
    }
    return '';
  }
  // Nigri subjects a mark can be filed under (same list as the older Results screen).
  const NIGRI_TOPICS = ['Shoroshim', 'Chumash Comprehension', 'Chumash Translation', 'Chumash Havana', 'Chumash', 'Chumash-Rashi', 'Chumash-HW', 'Halacha-Yahadus', 'Parsha'];
  // The B3 classes use exactly these nine, so their teacher is always shown the subject before the first send and can change it.
  const hasB3Topics = section => section === 'B3 ET' || section === 'B3 WT';
  const prettyDay = iso => { const [y, m, d] = String(iso).split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }); };
  // The Nigri subject in a small box, before anything is sent: the suggested one is already chosen (`want`; '' = he must choose).
  // Resolves to the chosen subject, or '' if he cancelled.
  function chooseTopic(quizTitle, text, want) {
    return new Promise(resolve => {
      const prevFocus = document.activeElement;
      const over = document.createElement('div');
      over.setAttribute('role', 'dialog'); over.setAttribute('aria-modal', 'true'); over.setAttribute('aria-label', 'Choose the Nigri subject'); over.id = 'fttNigriTopicDialog';
      over.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px;font-family:inherit';
      const box = document.createElement('div');
      box.style.cssText = 'background:#fff;color:#18324a;border-radius:14px;padding:20px;max-width:380px;width:100%;box-shadow:0 10px 40px rgba(0,0,0,.3)';
      const h = document.createElement('h3'); h.style.cssText = 'margin:0 0 4px;font-size:19px'; h.textContent = want ? 'Nigri subject for these marks' : 'Which Nigri subject?';
      const p = document.createElement('p'); p.style.cssText = 'margin:4px 0 12px;color:#4a6274;font-size:14px;line-height:1.4';
      p.textContent = text || '“' + quizTitle + '” is set to “Any subject”, but Nigri files every mark under a subject. Choose the one to use for this mark.';
      const sel = document.createElement('select'); sel.id = 'fttNigriTopicSelect'; sel.setAttribute('aria-label', 'Nigri subject');
      sel.style.cssText = 'display:block;width:100%;box-sizing:border-box;margin:0 0 12px;padding:10px;border:1px solid #bdd5e8;border-radius:9px;font:inherit';
      const first = document.createElement('option'); first.value = ''; first.textContent = 'Choose a subject…'; sel.appendChild(first);
      NIGRI_TOPICS.forEach(t => { const o = document.createElement('option'); o.value = t; o.textContent = t; sel.appendChild(o); });
      if (want && NIGRI_TOPICS.includes(want)) sel.value = want;
      const msg = document.createElement('div'); msg.setAttribute('role', 'status'); msg.style.cssText = 'min-height:1.2em;font-size:14px;margin:0 0 8px;color:#b91c1c';
      const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:8px;justify-content:flex-end';
      const mkBtn = (text, plain, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.onclick = fn;
        b.style.cssText = 'padding:10px 16px;border-radius:9px;font:inherit;font-weight:700;cursor:pointer;' + (plain ? 'background:#fff;color:#2d6ea3;border:1px solid #bdd5e8' : 'border:0;background:#2d6ea3;color:#fff'); return b; };
      const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); done(''); } };
      const done = v => { document.removeEventListener('keydown', onKey, true); over.remove(); try { prevFocus && prevFocus.focus && prevFocus.focus(); } catch (e) {} resolve(v); };
      const ok = mkBtn('Use this subject', false, () => { if (!sel.value) { msg.textContent = 'Choose a subject first.'; return; } done(sel.value); });
      row.append(mkBtn('Cancel', true, () => done('')), ok);
      document.addEventListener('keydown', onKey, true);
      over.addEventListener('mousedown', e => { if (e.target === over) done(''); });
      box.append(h, p, sel, msg, row); over.append(box); document.body.appendChild(over);
      sel.focus();
    });
  }
  // The split screen for a class that mixes two Nigri classes: shown BEFORE anything is sent. Resolves true on "Send", false on Cancel/Escape.
  function confirmSplit(text, nClasses) {
    return new Promise(resolve => {
      const prevFocus = document.activeElement;
      const over = document.createElement('div');
      over.setAttribute('role', 'dialog'); over.setAttribute('aria-modal', 'true'); over.setAttribute('aria-label', 'Send marks to Nigri, split by class'); over.id = 'fttNigriSplitDialog';
      over.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px;font-family:inherit';
      const box = document.createElement('div');
      box.style.cssText = 'background:#fff;color:#18324a;border-radius:14px;padding:20px;max-width:560px;width:100%;max-height:90vh;display:flex;flex-direction:column;box-shadow:0 10px 40px rgba(0,0,0,.3)';
      const h = document.createElement('h3'); h.style.cssText = 'margin:0 0 8px;font-size:19px'; h.textContent = 'Send marks to Nigri: split by class';
      const body = document.createElement('div'); body.id = 'fttNigriSplitText'; body.style.cssText = 'white-space:pre-wrap;overflow:auto;font-size:14px;line-height:1.45;margin:0 0 12px';
      body.textContent = text;
      const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:8px;justify-content:flex-end';
      const mkBtn = (label, plain, fn, id) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.id = id; b.onclick = fn;
        b.style.cssText = 'padding:10px 16px;border-radius:9px;font:inherit;font-weight:700;cursor:pointer;' + (plain ? 'background:#fff;color:#2d6ea3;border:1px solid #bdd5e8' : 'border:0;background:#2d6ea3;color:#fff'); return b; };
      const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
      const done = v => { document.removeEventListener('keydown', onKey, true); over.remove(); try { prevFocus && prevFocus.focus && prevFocus.focus(); } catch (e) {} resolve(v); };
      row.append(mkBtn('Cancel', true, () => done(false), 'fttNigriSplitCancel'), mkBtn(nClasses > 1 ? 'Send to both classes' : 'Send', false, () => done(true), 'fttNigriSplitSend'));
      document.addEventListener('keydown', onKey, true);
      box.append(h, body, row); over.append(box); document.body.appendChild(over);
      row.lastChild.focus();
    });
  }
  const isoDay = t => { const d = t ? new Date(Number(t)) : new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

  /* ---- Which quiz: the one that is out, or any ended / older quiz (Results, the Home list) ----
   * A quiz and its retakes / make-ups are ONE Nigri mark: everything is recorded on the original quiz (the "root"), and each boy is
   * sent his newest finished attempt (or, if he finished none, his newest attempt with answers). A boy with no answers anywhere gets no mark. */
  const allL = () => (typeof allLaunches !== 'undefined' && allLaunches) || {};
  function launchOf(id) { if (!id) return null; if (id === activeLaunchId && liveLaunch) return liveLaunch; return allL()[id] || null; }
  function rootOf(id) { let cur = id; for (let i = 0; i < 10; i++) { const l = launchOf(cur) || {}, p = l.retakeOf || l.makeupOf; if (!p || !launchOf(p)) break; cur = p; } return cur; }
  function questionCount(id) {
    if (id === activeLaunchId) return liveQuestions().length;
    const l = launchOf(id), q = l && l.quizSnapshot && l.quizSnapshot.questions;
    return Array.isArray(q) ? q.length : (q && typeof q === 'object' ? Object.keys(q).length : 0);
  }
  function responsesOf(id) { if (id === activeLaunchId) return liveResponses || {}; return (typeof allResponses !== 'undefined' && allResponses && allResponses[id]) || {}; }
  const endedLaunch = l => !!(l && (l.endedAt || l.started === false));
  function ctxFor(launchId) {
    const id = launchId || activeLaunchId; if (!id || !launchOf(id)) return null;
    const rootId = rootOf(id);
    return { id, rootId, root: launchOf(rootId) };
  }
  // The root quiz and every retake / make-up of it that was given to this boy.
  function attemptsFor(c, sid) {
    const ids = [c.rootId];
    Object.keys(allL()).forEach(id => { if (id === c.rootId) return; const l = launchOf(id); if (l && l.targetStudents && l.targetStudents[sid] && rootOf(id) === c.rootId) ids.push(id); });
    if (c.id !== c.rootId && !ids.includes(c.id)) { const l = launchOf(c.id); if (l && l.targetStudents && l.targetStudents[sid]) ids.push(c.id); }
    return ids;
  }

  // One boy's mark, worked out as he goes (a percentage of ALL the questions). It is final once he has pressed Finish or that sitting
  // has ended; until then it is "so far". Answers waiting for the teacher count 0 until marked. No answers at all = no mark (nothing sent).
  function markInfo(c, studentId) {
    const tries = attemptsFor(c, studentId).map(id => {
      const l = launchOf(id) || {}, mk = WQMarks.markOf(questionCount(id), responsesOf(id)[studentId]);
      return { id, l, mk, done: !!(completions[id] && completions[id][studentId]), at: Number(l.createdAt) || 0 };
    }).filter(t => t.mk.answered);
    if (!tries.length) return null;
    const finished = tries.filter(t => t.done).sort((a, b) => b.at - a.at);
    const pick = finished[0] || tries.sort((a, b) => b.at - a.at)[0];
    return { mark: pick.mk.pct, pending: pick.mk.pending, final: pick.done || endedLaunch(pick.l), answered: pick.mk.answered, total: pick.mk.total, from: pick.id };
  }
  const markText = x => x.mark + '%' + (x.final ? '' : ' (so far)') + (x.pending ? ' (' + x.pending + ' pending)' : '');
  // What Nigri already has for a boy: his own record, or (for a quiz sent the older way from Results, which sent the whole class) that send.
  function sentRecord(c, id) {
    const r = c && c.root; if (!r) return null;
    if (r.nigriMarks && r.nigriMarks[id]) return r.nigriMarks[id];
    return r.nigriSync ? { mark: null, at: r.nigriSync.at, testId: String(r.nigriSync.testId || ''), oldWay: true } : null;
  }
  function changeOf(c, id) {
    const rec = sentRecord(c, id); if (!rec || rec.mark === null || rec.mark === undefined) return null;
    const i = markInfo(c, id); return i && Number(rec.mark) !== i.mark ? { was: Number(rec.mark), now: i.mark } : null;
  }
  // The live table (teacher-control.js) asks about the quiz that is out.
  window.nigriMarkSent = id => sentRecord(ctxFor(activeLaunchId), id);
  window.nigriMarkChange = id => { const c = ctxFor(activeLaunchId); return c ? changeOf(c, id) : null; };
  // The teacher says he changed those boys in Nigri by hand: remember the new marks so the warning goes away.
  async function acknowledge(launchId, ids) {
    const c = ctxFor(launchId); if (!c) return;
    const ch = ids.map(id => ({ id, c: changeOf(c, id) })).filter(x => x.c);
    if (!ch.length) return;
    const names = ch.map(x => nameFor(c, x.id) + ': Nigri has ' + x.c.was + '%, the quiz now says ' + x.c.now + '%').join('\n');
    if (!confirm(names + '\n\nNigri cannot be changed from here. Press OK once you have changed ' + (ch.length === 1 ? 'it' : 'them') + ' in Nigri yourself, to clear this warning.')) return;
    const up = {}; ch.forEach(x => { up['nigriMarks/' + x.id + '/mark'] = x.c.now; });
    await db.ref(QROOT + '/launches/' + c.rootId).update(up);
  }
  window.nigriMarkAcknowledge = id => acknowledge(activeLaunchId, [id]);
  window.nigriMarksAcknowledgeAll = launchId => { const c = ctxFor(launchId); if (c) return acknowledge(launchId, rosterRowsForLaunch(c.root).map(x => x.id)); };
  function nameFor(c, id) { const r = rosterRowsForLaunch(c.root).find(x => x.id === id); return (r && r.name) || id; }

  // Who would go now: has a mark and has not been sent yet.
  function plan(c) {
    const rows = c ? rosterRowsForLaunch(c.root) : [], toSend = [], already = [], notDone = [], changed = [], unlisted = [];
    const classId = c && c.root.classId;
    rows.forEach(st => {
      const rec = sentRecord(c, st.id);
      if (rec) { already.push(st); const ch = changeOf(c, st.id); if (ch) changed.push(Object.assign({ id: st.id, name: st.name }, ch)); return; }
      const info = markInfo(c, st.id);
      if (!info) { notDone.push(st); return; }
      const nn = nigriNameFor(st.id, st.name, classId);
      // A boy who is not on that class's Nigri list is not sent (Nigri would refuse his row): he is named to the teacher.
      if (!nn) { unlisted.push(st); return; }
      toSend.push({ id: st.id, name: st.name, nigriName: nn, section: splitKey(classId) ? splitHome(classId, st.id, st.name).section : sectionFor(classId), mark: info.mark, final: info.final, pending: info.pending, from: info.from });
    });
    return { toSend, already, notDone, changed, unlisted };
  }

  // Typed (free text) answers the teacher has not marked yet, in the attempts that count. While any are left, nothing goes to Nigri.
  function unmarkedLeft(c) {
    if (!c) return 0;
    return rosterRowsForLaunch(c.root).reduce((n, st) => { const i = markInfo(c, st.id); return n + (i ? i.pending : 0); }, 0);
  }
  const unmarkedMsg = n => 'Nothing was sent. ' + WQMarks.pendingText(n) + '. Press “' + pendingBtnText(n) + '”, mark each one, then send the marks.';
  const pendingBtnText = n => n === 1 ? 'Show the typed answer to mark' : 'Show the ' + n + ' typed answers to mark';
  // Exactly those answers, one by one: whose, in which try (they may be in a make-up or a retake, not in the quiz on the screen) and which question.
  function pendingList(c) {
    if (!c) return [];
    return rosterRowsForLaunch(c.root).flatMap(st => {
      const info = markInfo(c, st.id); if (!info || !info.pending) return [];
      const mine = responsesOf(info.from)[st.id] || {}, out = [];
      for (let i = 0; i < info.total; i++) if (WQMarks.isPending(mine[i] || mine[String(i)])) out.push({ studentId: st.id, name: st.name, launchId: info.from, i, attempt: attemptLabel(launchOf(info.from)) });
      return out;
    });
  }
  window.nigriPendingAnswers = launchId => pendingList(ctxFor(launchId));
  // The list of those answers. "Mark it" opens that answer in the usual Review answer window; the list stays under it and updates itself.
  let pendingBox = null;
  function closePending() { if (!pendingBox) return; const b = pendingBox; pendingBox = null; document.removeEventListener('keydown', b.onKey, true); b.over.remove(); try { b.back && b.back.focus && b.back.focus(); } catch (e) {} }
  function drawPending() {
    if (!pendingBox) return;
    const list = window.nigriPendingAnswers(pendingBox.launchId), key = JSON.stringify(list); if (key === pendingBox.key) return;
    pendingBox.key = key;
    pendingBox.title.textContent = list.length ? WQMarks.pendingText(list.length) : 'Every typed answer is marked';
    pendingBox.note.textContent = list.length ? 'The marks cannot go to Nigri until these are marked. For each boy, only the try that counts is listed.' : 'The marks can be sent to Nigri now.';
    pendingBox.rows.textContent = '';
    pendingBox.rows.append(...list.map(x => {
      const row = document.createElement('div'); row.className = 'pending-answer'; row.style.cssText = 'display:flex;gap:12px;align-items:center;justify-content:space-between;padding:8px 2px;border-top:1px solid #e3ebf3';
      const who = document.createElement('div'), b = document.createElement('b'), where = document.createElement('div'); b.textContent = x.name; where.className = 'small'; where.textContent = x.attempt + ' · Question ' + (x.i + 1); who.append(b, where);
      const go = document.createElement('button'); go.type = 'button'; go.className = 'primary'; go.textContent = 'Mark it'; go.setAttribute('aria-label', 'Mark ' + x.name + ', ' + x.attempt + ', question ' + (x.i + 1));
      go.onclick = () => openAnswerModal(x.studentId, x.i, 'results', x.launchId);
      row.append(who, go); return row;
    }));
  }
  window.openPendingAnswers = launchId => {
    if (!ctxFor(launchId)) return;
    closePending();
    const over = document.createElement('div'), box = document.createElement('div'), title = document.createElement('h2'), note = document.createElement('div'), rows = document.createElement('div'), close = document.createElement('button');
    over.id = 'fttPendingAnswers'; over.className = 'modal-overlay'; over.style.cssText = 'z-index:98;padding:80px 16px 16px';   // below the class bar, under the Review answer window
    [['role', 'dialog'], ['aria-modal', 'true'], ['aria-label', 'Typed answers to mark'], ['data-overlap-ok', 'a dialog opened on purpose from the typed answers button']].forEach(a => over.setAttribute(a[0], a[1]));
    box.className = 'modal-box'; box.style.cssText = 'max-width:480px;max-height:100%;display:flex;flex-direction:column;box-sizing:border-box';
    title.style.cssText = 'margin:0 0 4px'; note.className = 'small'; note.style.cssText = 'margin:0 0 10px'; rows.style.cssText = 'overflow:auto;min-height:0';
    close.type = 'button'; close.className = 'secondary'; close.textContent = 'Close'; close.style.cssText = 'margin-top:12px;align-self:flex-end'; close.onclick = closePending;
    const onKey = e => { const m = byId('answerModal'); if (e.key === 'Escape' && !(m && m.classList && !m.classList.contains('hidden'))) { e.stopPropagation(); closePending(); } };
    box.append(title, note, rows, close); over.append(box);
    pendingBox = { launchId, over, title, note, rows, key: '', onKey, back: document.activeElement };
    drawPending(); document.addEventListener('keydown', onKey, true); document.body.appendChild(over); close.focus();
  };

  // "Last sent to Nigri: Fri, Dec 18, 2:41 PM (mark #123)". '' = never sent.
  const fmtWhen = t => { const n = Number(t); return n ? new Date(n).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''; };
  function lastSent(c) {
    const r = c && c.root; if (!r) return null;
    const recs = [r.nigriMarksEntry, r.nigriFollowUp, r.nigriSync].filter(Boolean);
    Object.values(r.nigriMarks || {}).forEach(x => { if (x) recs.push(x); });
    if (!recs.length) return null;
    const last = recs.slice().sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0))[0];
    const ids = Array.from(new Set([r.nigriMarksEntry, r.nigriFollowUp, r.nigriSync].filter(Boolean).flatMap(x => x.testIds ? Object.values(x.testIds) : [x.testId]).filter(Boolean).map(String)));
    return { at: Number(last.at) || 0, testIds: ids, boys: Object.keys(r.nigriMarks || {}).length, oldWay: !!r.nigriSync && !r.nigriMarksEntry };
  }
  function lastSentText(c) {
    const s = lastSent(c); if (!s) return 'Not sent to Nigri yet.';
    return 'Last sent to Nigri: ' + (fmtWhen(s.at) || 'earlier') + (s.testIds.length ? ' (mark #' + s.testIds.join(', #') + ')' : '') + (s.boys ? ' · ' + s.boys + ' boy' + (s.boys === 1 ? '' : 's') : '') + '.';
  }
  window.nigriLastSentText = launchId => lastSentText(ctxFor(launchId));

  // The places that send: the quiz that is out (bottom bar, More menu) and the quiz open in Results (top, More menu, bottom of the page).
  const PLACES = [
    { buttons: ['nigriMarksBtn', 'nigriMarksMoreBtn'], status: 'nigriMarksStatus', info: 'nigriLastSent', pending: 'nigriPending', changes: '', launch: () => activeLaunchId },
    { buttons: ['resultsNigriBtn', 'resultsNigriMoreBtn', 'resultsNigriTopBtn'], status: 'resultsNigriStatus', info: 'resultsNigriInfo', pending: 'resultsNigriPending', changes: 'resultsNigriChanges', pdfFix: 'resultsNigriPdfFix', launch: () => (typeof resultsLaunchId !== 'undefined' ? resultsLaunchId : '') }
  ];
  let gateAllowed = false;
  function refreshButton() {
    drawPending();
    PLACES.forEach(place => {
      const c = ctxFor(place.launch()), p = c ? plan(c) : { toSend: [], already: [], notDone: [], changed: [], unlisted: [] }, left = unmarkedLeft(c);
      const title = !c ? '' : left ? WQMarks.pendingText(left) + ': mark them first.'
        : p.toSend.length ? 'Sends the marks of ' + p.toSend.length + ' boy' + (p.toSend.length === 1 ? '' : 's') + ' not sent yet. Boys already in Nigri are never sent twice.'
        : (p.already.length ? 'Every boy with a mark is already in Nigri. ' + lastSentText(c) : 'No boy has answered yet.');
      place.buttons.forEach(bid => {
        const b = byId(bid); if (!b) return;
        b.disabled = !c || sending || left > 0;
        b.textContent = p.toSend.length ? 'Send marks to Nigri (' + p.toSend.length + ')' : 'Send marks to Nigri';
        b.title = title;
        if (gateAllowed !== null) b.hidden = !gateAllowed;
      });
      const find = byId(place.pending);
      if (find) { find.hidden = !(left && gateAllowed); find.textContent = left ? pendingBtnText(left) : ''; }
      const info = place.info && byId(place.info);
      if (info) { info.textContent = c && gateAllowed ? lastSentText(c) : ''; info.hidden = !(c && gateAllowed); }
      const chBox = place.changes && byId(place.changes);
      if (chBox) {
        const show = !!(c && gateAllowed && p.changed.length);
        chBox.hidden = !show;
        const ack = byId(place.changes + 'Ack'); if (ack) ack.hidden = !show;
        chBox.textContent = show ? p.changed.length + ' mark' + (p.changed.length === 1 ? '' : 's') + ' changed since sending (fix in Nigri by hand): ' + p.changed.map(x => x.name + ' ' + x.was + '% → ' + x.now + '%').join(', ') : '';
      }
      // Marks already in Nigri whose boys got no PDF (sent before 18 Dec's fix, like mark #13717): one button per mark.
      const fix = place.pdfFix && byId(place.pdfFix);
      if (fix) {
        const miss = c && gateAllowed ? missingPdfs(c) : [];
        fix.hidden = !miss.length;
        fix.disabled = sending;
        fix.textContent = miss.length ? 'Add missing PDFs to Nigri mark #' + miss[0].testId + ' (' + miss[0].boys.length + ')' : '';
        fix.title = miss.length ? 'Adds each boy\u2019s PDF report to the mark that is already in Nigri. It never makes a second mark and never changes a mark. It checks first, then asks you.' : '';
      }
    });
  }
  let sending = false;

  // Boys already in Nigri (their own record, with a mark number) whose PDF report was not attached. Grouped per Nigri mark.
  function missingPdfs(c) {
    const r = c && c.root; if (!r || !r.nigriMarks) return [];
    const titleOf = (tid, section) => {
      for (const e of [r.nigriMarksEntry, r.nigriFollowUp]) {
        if (!e) continue;
        const ids = e.testIds ? Object.values(e.testIds).map(String) : [String(e.testId || '')];
        if (ids.includes(String(tid))) return e.name || '';
      }
      return '';
    };
    const rows = rosterRowsForLaunch(r), groups = {};
    Object.keys(r.nigriMarks).forEach(id => {
      const rec = r.nigriMarks[id];
      if (!rec || rec.pdf === true || !rec.testId || !/^\d+$/.test(String(rec.testId))) return;
      const st = rows.find(x => x.id === id) || { id, name: id };
      const nn = nigriNameFor(id, st.name, r.classId); if (!nn) return;
      const info = markInfo(c, id);
      const key = rec.testId + '|' + (rec.section || '');
      const g = groups[key] = groups[key] || { testId: String(rec.testId), section: rec.section || sectionFor(r.classId), title: titleOf(rec.testId, rec.section), boys: [] };
      g.boys.push({ id, name: st.name, nigriName: nn, mark: Number(rec.mark), from: (info && info.from) || c.rootId });
    });
    return Object.values(groups).filter(g => g.title && g.section);
  }

  // Adds the missing PDFs to the mark that is already in Nigri (/attach-reports). Never makes a mark, never changes one.
  // Step 1 is a check that changes nothing in Nigri; only if it passes is he asked, and then the PDFs are saved.
  async function addMissingPdfs(launchId, statusId) {
    const c = ctxFor(launchId || (typeof resultsLaunchId !== 'undefined' ? resultsLaunchId : '') || activeLaunchId);
    if (!c || sending) return;
    const place = PLACES.find(x => x.status === statusId) || PLACES[1];
    const status = byId(statusId || place.status), say = (t, cls) => { if (status) { status.textContent = t; status.className = 'small nigri-status ' + (cls || ''); } };
    const g = missingPdfs(c)[0]; if (!g) return;
    if (!confirm('Add the PDF report of ' + g.boys.length + ' boy' + (g.boys.length === 1 ? '' : 's') + ' to the mark already in Nigri: #' + g.testId + ' “' + g.title + '” (' + g.section + ')?\n\n'
      + g.boys.map(x => x.name).join(', ') + '\n\nNo new mark is made and no mark is changed. It checks first (changing nothing), then asks you again.')) return;
    const blocked = window.NigriConnect && window.NigriConnect.ensureConnected ? await window.NigriConnect.ensureConnected() : null;
    if (blocked) { say(blocked, 'err'); return; }
    const ref = db.ref(QROOT + '/launches/' + c.rootId);
    sending = true; refreshButton();
    let claimed = false;
    try {
      const claim = await ref.child('nigriSending').transaction(cur => (cur && Date.now() - Number(cur) < 6 * 60 * 1000) ? undefined : Date.now());
      claimed = !!claim.committed;
      if (!claimed) { say('Something is already being sent to Nigri from another screen. Wait a minute and look again.', 'err'); return; }
      say('Making each boy\u2019s PDF report…');
      const lib = await loadReportPdf();
      const made = g.boys.map(x => ({ x, rep: reportFor(lib, x, { title: g.title, section: g.section, date: isoDay(c.root.createdAt) }) }));
      const noPdf = made.filter(m => !m.rep).map(m => m.x.name), ready = made.filter(m => m.rep);
      if (!ready.length) { say('No PDF report could be made' + (noPdf.length ? ' for: ' + noPdf.join(', ') : '') + '. Nothing was sent.', 'err'); return; }
      const onWaiting = () => say('Waking up the Nigri sync service… this can take up to 2 minutes; keep this page open.');
      const post = async dry => {
        const body = { test_id: g.testId, class_section: g.section, test_name: g.title, dry_run: dry,
          students: ready.map(m => Object.assign({ name: m.x.nigriName, student_id: m.x.id }, m.rep)) };
        const ownerSend = w => window.NigriAuth.request('/attach-reports', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, undefined, w).then(r => r.response);
        const sent = await window.NigriConnect.postToService('/attach-reports', body, ownerSend, onWaiting);
        const res = sent && sent.response, data = res ? await res.json().catch(() => ({})) : {};
        return { ok: !!(res && res.ok && data.status === 'success'), data, why: data.detail || data.error || 'Unknown error (' + (res ? res.status : 'no answer') + ').' };
      };
      say('Checking mark #' + g.testId + ' in Nigri (this changes nothing)…');
      const check = await post(true);
      if (!check.ok) { say('Nothing was changed in Nigri: ' + check.why, 'err'); return; }
      const would = check.data.attached || [], skip = check.data.skipped || [];
      if (!would.length) { say('Nothing to add to mark #' + g.testId + '. ' + skip.join('; '), 'ok'); return; }
      if (!confirm('Check passed: mark #' + g.testId + ' “' + g.title + '” is the right mark.\n\nPDFs will be added for ' + would.length + ' boy' + (would.length === 1 ? '' : 's') + ': ' + would.join(', ')
        + (skip.length ? '\nLeft as they are: ' + skip.join('; ') : '') + '\n\nSave them to Nigri now?')) { say('Cancelled. Nothing was changed in Nigri.'); return; }
      say('Adding the PDFs to mark #' + g.testId + '…');
      const done = await post(false);
      if (!done.ok) { say('The PDFs were not saved: ' + done.why, 'err'); return; }
      const added = (done.data.attached || []).map(String), kept = (done.data.skipped || []).map(String).filter(t => /already has a file/.test(t));
      const updates = {};
      g.boys.forEach(x => { if (added.includes(x.nigriName) || kept.some(t => t.indexOf(x.nigriName + ':') === 0)) updates['nigriMarks/' + x.id + '/pdf'] = true; });
      if (Object.keys(updates).length) await ref.update(updates);
      const warn = (done.data.warnings || []).join(' ');
      say('Added ' + added.length + ' PDF report' + (added.length === 1 ? '' : 's') + ' to Nigri mark #' + g.testId + '.' + (noPdf.length ? ' No PDF could be made for: ' + noPdf.join(', ') + '.' : '') + (warn ? ' ' + warn : ''), warn ? 'err' : 'ok');
    } catch (e) {
      console.error(e); say('Could not add the PDFs: ' + (e && e.message ? e.message : e) + ' Look at mark #' + g.testId + ' in Nigri before trying again.', 'err');
    } finally {
      if (claimed) { try { await ref.child('nigriSending').remove(); } catch (e) { /* it expires by itself */ } }
      sending = false; refreshButton();
    }
  }
  window.addMissingNigriPdfs = addMissingPdfs;
  window.__nigriMissingPdfs = launchId => missingPdfs(ctxFor(launchId));   // for tests

  // ---------- each boy's PDF report (regression 18 Dec: PR 1455 made this button the main send, and it sent no PDFs) ----------
  // report-pdf.js (the same builder and layout as the older Results screen) is loaded only when marks are sent.
  let pdfLib = null;
  const SELF_SRC = (document.currentScript && document.currentScript.src) || '';
  function loadReportPdf() {
    if (window.B3QuizReportPDF) return Promise.resolve(window.B3QuizReportPDF);
    if (!window.jspdf) return Promise.resolve(null);   // the PDF library itself did not load: no PDFs possible
    if (pdfLib) return pdfLib;
    pdfLib = new Promise(resolve => {
      // Never stops the send: if the builder cannot load (offline, blocked) within 20 s, the marks go without PDFs and he is told.
      const give = v => { if (t) clearTimeout(t); if (!v) pdfLib = null; resolve(v || null); };
      const t = typeof setTimeout === 'function' ? setTimeout(() => give(null), 20000) : 0;
      try {
        const el = document.createElement('script');
        el.src = new URL('report-pdf.js?v=20261218-pdf', SELF_SRC || location.href).href;
        el.onload = () => give(window.B3QuizReportPDF);
        el.onerror = () => give(null);
        (document.head || document.body).appendChild(el);
      } catch (e) { give(null); }
    });
    return pdfLib;
  }
  const questionsFor = id => {
    const l = launchOf(id), q = id === activeLaunchId && typeof liveQuestions === 'function' ? liveQuestions() : (l && l.quizSnapshot && l.quizSnapshot.questions);
    return Array.isArray(q) ? q : (q && typeof q === 'object' ? Object.keys(q).sort((a, b) => Number(a) - Number(b)).map(k => q[k]) : []);
  };
  const attemptLabel = l => { const t = []; if (l && l.makeupOf) t.push('Make-Up'); if (l && l.retakeOf) t.push('Retake ' + (l.attemptNumber || 2)); return t.length ? t.join(' ') : 'Original'; };
  // { report_base64, report_filename } for one boy, or null if it could not be built (his mark still goes; the teacher is told).
  function reportFor(lib, boy, meta) {
    if (!lib || !window.jspdf || !boy.from) return null;
    try {
      const l = launchOf(boy.from) || {};
      const pdf = lib.buildStudentReportPDF({ quizTitle: meta.title, className: meta.section, dateStr: meta.date, launchId: boy.from,
        attemptTag: attemptLabel(l), studentName: boy.nigriName, scoreText: 'Score: ' + boy.mark + '%' }, questionsFor(boy.from), responsesOf(boy.from)[boy.id] || {});
      if (!pdf) return null;
      const safeName = String(boy.nigriName || 'student').replace(/[^A-Za-z0-9 _-]/g, ''), safeQuiz = String(meta.title || 'Report').replace(/[^A-Za-z0-9 _-]/g, '');
      return { report_base64: pdf, report_filename: safeName + ' - ' + safeQuiz + '.pdf' };
    } catch (e) { console.error('PDF report failed for', boy.nigriName, e); return null; }
  }
  window.__nigriQuizReportFor = reportFor;   // for tests

  // `chosen` is only passed when the B3 subject box was answered: everything is then checked again from the start, because marks may have
  // come in, or been sent from another screen, while the box was open.
  let choosing = false;
  async function sendQuizMarksToNigri(launchId, statusId, chosen) {
    const c = ctxFor(typeof launchId === 'string' && launchId ? launchId : activeLaunchId);
    if (!c || sending || choosing) return;
    const place = PLACES.find(x => x.status === statusId) || (c.id === activeLaunchId || c.rootId === rootOf(activeLaunchId || '') ? PLACES[0] : PLACES[1]);
    const status = byId(statusId || place.status), say = (t, cls) => { if (status) { status.textContent = t; status.className = 'small nigri-status ' + (cls || ''); } };
    const left = unmarkedLeft(c);
    if (left > 0) { const m = unmarkedMsg(left); say(m, 'err'); alert(m); window.openPendingAnswers(c.id); return; }
    const p = plan(c);
    const changedLine = p.changed.length ? '\n\nChanged since sending (Nigri cannot be changed from here, fix in Nigri by hand): ' + p.changed.map(x => x.name + ' ' + x.was + '% → ' + x.now + '%').join(', ') : '';
    if (!p.toSend.length && p.unlisted.length) { const m = 'Nothing was sent. Not on the Nigri list for this class: ' + p.unlisted.map(x => x.name).join(', ') + '. To fix it: ask the owner to add them to the Nigri list.'; say(m, 'err'); alert(m); return; }
    if (!p.toSend.length) {
      const m = p.already.length ? 'Every boy with a mark is already in Nigri, so nothing new was sent (no second mark). ' + lastSentText(c) + changedLine : 'No boy has answered yet, so there is no mark to send.';
      say(m.split('\n')[0], p.changed.length ? 'err' : ''); alert(m); return;
    }
    const root = c.root;
    const notSendable = whyNotSendable(root.classId);
    if (notSendable) { say(notSendable, 'err'); alert(notSendable); return; }
    // The subject: from the quiz, or one already chosen for this quiz's first mark, or ask now (Any subject).
    const snap = root.quizSnapshot || {}, baseTitle = snap.title || 'Weekly Quiz';
    const noTopic = 'No Nigri subject chosen. Nothing was sent.', b3 = !splitKey(root.classId) && hasB3Topics(sectionFor(root.classId));
    const sentBefore = !!(root.nigriMarksEntry || p.already.length);
    const kept = b3 && sentBefore ? String(root.nigriTopic || topicFor(snap.skillType)) : '';   // a follow-up mark keeps the first mark's subject
    let topic = b3 ? kept || chosen || '' : topicFor(snap.skillType) || String(root.nigriTopic || '');
    if (!topic) {
      const want = b3 ? topicFor(snap.skillType) : '';
      const text = want && 'The marks of “' + baseTitle + '” (' + sectionFor(root.classId) + ', ' + prettyDay(isoDay(root.createdAt)) + ') go under this Nigri subject. Change it if you want another one. The quiz itself does not change.';
      choosing = true;
      try { topic = await chooseTopic(baseTitle, text, want); } finally { choosing = false; }
      if (!topic) { say(noTopic, 'err'); return; }
      if (b3) return sendQuizMarksToNigri(c.id, statusId || place.status, topic);
    }
    // A teacher uses his own Nigri login; stop (nothing sent) if he has not connected it.
    const blocked = window.NigriConnect ? await (window.NigriConnect.ensureConnected || window.NigriConnect.cannotSync)() : 'The Nigri sync helper did not load. Refresh the page.';
    if (blocked) { say(blocked, 'err'); alert(blocked); return; }
    // Nigri cannot add boys to a mark that already exists. So the first send is the one mark; boys who finish later go in ONE
    // clearly named follow-up mark (only ever one), after the teacher has been told. A boy already in Nigri is never sent again.
    // A split class (B4 ET 1+2 Afternoon) sends one mark per Nigri class, each boy to his own class; "already sent" and "follow-up" are then per class.
    const split = !!splitKey(root.classId);
    const entry = root.nigriMarksEntry || (root.nigriSync ? { testId: String(root.nigriSync.testId || ''), name: root.nigriSync.name || baseTitle, at: root.nigriSync.at } : null), fu = root.nigriFollowUp;
    const entrySections = split ? ((root.nigriMarksEntry && root.nigriMarksEntry.sections) || []) : [], fuSections = split ? ((fu && fu.sections) || []) : [];
    const bySection = {}; p.toSend.forEach(x => { (bySection[x.section] = bySection[x.section] || []).push(x); });
    const groups = Object.keys(bySection).sort().map(section => {
      const followUp = split ? entrySections.includes(section) : !!(entry || p.already.length);
      return { section, boys: bySection[section], followUp, title: followUp ? baseTitle + ' (late boys)' : baseTitle, day: isoDay(followUp ? 0 : root.createdAt),
        blocked: followUp && (split ? fuSections.includes(section) : !!fu) };
    });
    const blockedGroups = groups.filter(g => g.blocked), live = groups.filter(g => !g.blocked);
    if (blockedGroups.length) {
      const m = 'The follow-up mark was already sent' + (split ? ' for ' + blockedGroups.map(g => g.section).join(' and ') : '') + '. Nigri cannot add more boys to it, so please enter ' + blockedGroups.flatMap(g => g.boys.map(x => x.name)).join(', ') + ' in Nigri by hand.';
      say(m, 'err'); if (!live.length) { alert(m); return; }
    }
    const sendBoys = live.flatMap(g => g.boys);
    // Shown at the top of the last question, before anything is sent: the subject and the date exactly as Nigri gets them.
    const filed = g => 'Nigri subject: ' + topic + (kept ? ' (the same as the first mark, so this quiz stays under one subject; a mark already in Nigri is never changed from here)' : '')
      + '\nDate in Nigri: ' + prettyDay(g.day) + (g.followUp ? ' (today; the quiz was given ' + prettyDay(isoDay(root.createdAt)) + ')' : ' (the day the quiz was given)');
    const lines = g => g.boys.map(x => x.name + ': ' + markText(x)).join('\n');
    const tail = (p.already.length ? '\n\nAlready in Nigri, not sent again: ' + p.already.map(x => x.name).join(', ') : '')
      + (sendBoys.some(x => !x.final || x.pending) ? '\n\nA mark shown as "so far" or "pending" may change. Nigri cannot be changed from here; this page warns you if a sent mark changes.' : '')
      + (p.notDone.length ? '\nDid not take the quiz, no mark: ' + p.notDone.map(x => x.name).join(', ') : '') + changedLine;
    const unlistedLine = '\nNot on the Nigri list for this class, not sent (ask the owner to add them): ' + p.unlisted.map(x => x.name).join(', ');
    if (split) {
      // The split is shown before anything is sent: each Nigri class with its boys, then the boys whose class could not be found.
      const text = 'This class mixes boys of two Nigri classes. Each boy\'s mark goes to HIS OWN Nigri class (from his morning class):\n\n'
        + live.map(g => '▶ ' + g.section + ' · “' + g.title + '” · ' + g.boys.length + ' boy' + (g.boys.length === 1 ? '' : 's') + '\n' + filed(g) + '\n' + lines(g)).join('\n\n')
        + (p.unlisted.length ? '\n\n⚠ His Nigri class could not be found, so he is NOT sent (ask the owner to add him): ' + p.unlisted.map(x => x.name).join(', ') : '')
        + tail;
      if (!(await confirmSplit(text, live.length))) return;
    } else {
      const g = live[0];
      if (g.followUp && !confirm('Nigri cannot add boys to the mark already sent for “' + baseTitle + '”' + (entry && entry.at ? ' (' + fmtWhen(entry.at) + ')' : '') + '.\n\nThese ' + g.boys.length + ' boy(s) will be sent as ONE separate follow-up mark named “' + g.title + '” (only one follow-up is ever allowed). Boys already in Nigri are not sent again. Continue?')) return;
      if (!confirm('Send ' + g.boys.length + ' mark' + (g.boys.length === 1 ? '' : 's') + ' for “' + g.title + '” to Nigri with your own Nigri login?\n\n' + filed(g) + '\n\n' + lines(g) + tail + (p.unlisted.length ? unlistedLine : ''))) return;
    }
    const ref = db.ref(QROOT + '/launches/' + c.rootId);
    sending = true; refreshButton(); say('Sending… this can take up to a minute.');
    // Another open screen cannot send the same quiz at the same moment.
    let claimed = false;
    try {
      const claim = await ref.child('nigriSending').transaction(cur => (cur && Date.now() - Number(cur) < 6 * 60 * 1000) ? undefined : Date.now());   // 6 min: waiting for a sleeping service can take 4
      claimed = !!claim.committed;
      if (!claimed) { say('Marks are already being sent from another screen. Wait a minute and look again.', 'err'); return; }
      const ownerSend = body => onWaiting => window.NigriAuth.request('/sync-marks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, undefined, onWaiting).then(r => r.response);
      const onWaiting = () => say('Waking up the Nigri sync service… it sleeps when not in use. This can take up to 2 minutes; keep this page open and the marks are sent by themselves.');
      const notes = []; let anyErr = false, entryRec = root.nigriMarksEntry, fuRec = fu;
      for (const g of live) {
        const day = g.day;
        say('Making each boy\u2019s PDF report…');
        const lib = await loadReportPdf();
        const noPdf = [], withPdf = new Set();
        const body = {
          class_section: g.section, topic: topic, test_name: g.title, type: 'quiz', date: day, description: '',
          students: g.boys.map(x => {   // student_id: the service finds a non-B3 boy's Nigri id from the owner's saved import
            const rep = reportFor(lib, x, { title: g.title, section: g.section, date: day });
            if (!rep) noPdf.push(x.name); else withPdf.add(x.id);
            return Object.assign({ name: x.nigriName, student_id: x.id, mark: x.mark, attendance: 'present' }, rep || {});
          })
        };
        say('Sending… this can take up to a minute.');
        const label = split ? g.section + ': ' : '';
        const sent = await window.NigriConnect.sendMarks(body, ownerSend(body), onWaiting);
        const res = sent && sent.response, data = res ? await res.json().catch(() => ({})) : {};
        if (res && res.ok && data.status === 'success') {
          const failed = (data.results || []).map(String).filter(r => r.includes('FAILED'));
          const ok = g.boys.filter(x => !failed.some(f => f.includes(x.nigriName)));
          const updates = {}; if (ok.length && (b3 || !topicFor(snap.skillType)) && !root.nigriTopic) updates['nigriTopic'] = topic;
          if (ok.length) {
            const rec = { testId: String(data.test_id || ''), name: g.title, at: TS() };
            if (split) {
              const prev = g.followUp ? fuRec : entryRec, tid = Object.assign({}, (prev && prev.testIds) || {}, { [g.section]: rec.testId });
              const merged = Object.assign({}, prev || {}, rec, { sections: Array.from(new Set(((prev && prev.sections) || []).concat(g.section))), testIds: tid });
              if (g.followUp) { fuRec = merged; updates['nigriFollowUp'] = merged; } else { entryRec = merged; updates['nigriMarksEntry'] = merged; }
            } else updates[g.followUp ? 'nigriFollowUp' : 'nigriMarksEntry'] = rec;
          }
          ok.forEach(x => { updates['nigriMarks/' + x.id] = { mark: x.mark, at: TS(), testId: String(data.test_id || ''), section: g.section, pdf: withPdf.has(x.id) }; });
          if (Object.keys(updates).length) await ref.update(updates);
          if (failed.length) anyErr = true;
          notes.push(label + 'Sent ' + ok.length + ' mark' + (ok.length === 1 ? '' : 's') + ' to Nigri' + (data.test_id ? ' (mark #' + data.test_id + ')' : '') + '.'
            + (noPdf.length ? ' No PDF report could be made for: ' + noPdf.join(', ') + '.' : ' Each boy\u2019s PDF report is attached.') + (failed.length ? ' Nigri refused: ' + failed.join('; ') + ' — press the button again to retry those.' : ''));
        } else {
          anyErr = true;
          const why = data.detail || data.error || 'Unknown error (' + (res ? res.status : 'no answer') + ').';
          const empty = ['class_section', 'topic', 'test_name'].filter(k => !body[k]).concat(body.students && body.students.length ? [] : ['students']);
          const named = /^missing /i.test(String(why)) && empty.length ? ' The empty field(s): ' + empty.join(', ') + '.' : '';
          notes.push(label + 'Nigri did not save the marks: ' + why + named + ' Nothing was marked as sent' + (split ? ' for ' + g.section : '') + '.');
        }
      }
      say(notes.join(' '), anyErr ? 'err' : 'ok');
    } catch (e) {
      console.error(e);
      const why = e && /^(failed to fetch|load failed|networkerror)/i.test(String(e.message || '')) ? 'The Nigri sync service could not be reached. Try again in a few minutes; if it still does not work, tell the owner.' : (e && e.message ? e.message : e);
      say('Could not send: ' + why + ' Nothing more was marked as sent here.', 'err');
    } finally {
      if (claimed) { try { await ref.child('nigriSending').remove(); } catch (e) { /* it expires by itself */ } }
      sending = false; refreshButton();
    }
  }
  window.sendQuizMarksToNigri = (launchId, statusId) => sendQuizMarksToNigri(launchId, statusId);
  window.refreshNigriMarksButton = refreshButton;
  // Used by the Home list: is this quiz (or the quiz it is a retake / make-up of) in Nigri already?
  window.nigriQuizSentInfo = launchId => lastSent(ctxFor(launchId));

  // Show the buttons only where the school gate says this teacher's school syncs to Nigri (the owner always passes).
  if (typeof renderResults === 'function') {
    const original = renderResults;
    renderResults = function () { const r = original.apply(this, arguments); try { refreshButton(); } catch (e) {} return r; };
  }
  // Every answer of the check counts, not only the first: in a new tab the first is "signed-out", until the saved sign-in is put back.
  const onGate = r => { gateAllowed = !!(r && r.allowed); refreshButton(); };
  if (window.B3NigriGate) { if (window.B3NigriGate.onChange) window.B3NigriGate.onChange(onGate); else window.B3NigriGate.ready.then(onGate); }
  setInterval(refreshButton, 3000);
  refreshButton();
})();
