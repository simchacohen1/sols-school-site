/* Weekly Quiz — "Send marks to Nigri" button (next to End quiz in the control panel).
 * Sends each finished boy's mark for THIS quiz, using the teacher's own Nigri login (NigriConnect), never a shared key.
 * Every boy that was sent gets a record on the quiz (launches/<id>/nigriMarks/<studentId>) and a ✓ in the live table.
 * A boy that already has a record is never sent again, so pressing the button twice cannot double a mark.
 * (The older "Send to Nigri" in Results, which also adds PDF reports, is separate and untouched.) */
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
  const nameWords = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean).sort().join(' ');
  // The boy's Nigri name ("Last First") from that class's list: by his id, or by the same words in any order. '' = he is not on the list.
  function rosterNigriName(classId, id, name) {
    const list = ROSTER.rosters[rosterKey(classId)], names = ROSTER.names || {};
    if (list.includes(id)) return names[id] || '';
    const w = nameWords(name); if (!w) return '';
    const hit = list.filter(sid => nameWords(names[sid]) === w);
    return hit.length === 1 ? names[hit[0]] : '';
  }
  const nigriNameFor = (id, fallback, classId) => isRosterClass(classId) ? rosterNigriName(classId, id, fallback)
    : ((window.B3QuizNigri && window.B3QuizNigri.nigriName && window.B3QuizNigri.nigriName(id)) || fallback);
  const sectionFor = classId => classId === 'wt' ? 'B3 WT' : classId === 'et' ? 'B3 ET' : isRosterClass(classId) ? ROSTER.classSections[rosterKey(classId)] : classLabel(classId);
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
    if (!section || (!onTestSite && !NIGRI_MARK_SECTIONS.includes(section))) {
      return 'Nothing was sent. Missing: the Nigri class (Nigri calls it "class_section"). This class (“' + (classLabel(classId) || classId) + '”) is not linked to a Nigri class yet. '
        + 'Right now only these classes can send marks to Nigri: ' + NIGRI_MARK_SECTIONS.join(', ') + '. To fix it: ask the owner to link this class to its Nigri class.';
    }
    return '';
  }
  // Nigri subjects a mark can be filed under (same list as the older Results screen).
  const NIGRI_TOPICS = ['Shoroshim', 'Chumash Comprehension', 'Chumash Translation', 'Chumash Havana', 'Chumash', 'Chumash-Rashi', 'Chumash-HW', 'Halacha-Yahadus', 'Parsha'];
  // A quiz set to "Any subject" has no Nigri subject, so ask for one in a small box. Resolves to the chosen subject, or '' if cancelled.
  function chooseTopic(quizTitle) {
    return new Promise(resolve => {
      const prevFocus = document.activeElement;
      const over = document.createElement('div');
      over.setAttribute('role', 'dialog'); over.setAttribute('aria-modal', 'true'); over.setAttribute('aria-label', 'Choose the Nigri subject'); over.id = 'fttNigriTopicDialog';
      over.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px;font-family:inherit';
      const box = document.createElement('div');
      box.style.cssText = 'background:#fff;color:#18324a;border-radius:14px;padding:20px;max-width:380px;width:100%;box-shadow:0 10px 40px rgba(0,0,0,.3)';
      const h = document.createElement('h3'); h.style.cssText = 'margin:0 0 4px;font-size:19px'; h.textContent = 'Which Nigri subject?';
      const p = document.createElement('p'); p.style.cssText = 'margin:4px 0 12px;color:#4a6274;font-size:14px;line-height:1.4';
      p.textContent = '“' + quizTitle + '” is set to “Any subject”, but Nigri files every mark under a subject. Choose the one to use for this mark.';
      const sel = document.createElement('select'); sel.id = 'fttNigriTopicSelect';
      sel.style.cssText = 'display:block;width:100%;box-sizing:border-box;margin:0 0 12px;padding:10px;border:1px solid #bdd5e8;border-radius:9px;font:inherit';
      const first = document.createElement('option'); first.value = ''; first.textContent = 'Choose a subject…'; sel.appendChild(first);
      NIGRI_TOPICS.forEach(t => { const o = document.createElement('option'); o.value = t; o.textContent = t; sel.appendChild(o); });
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
  const isoToday = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

  // One boy's mark for the quiz that is out, worked out as he goes (a percentage of ALL the questions).
  // It is final once he has pressed Finish or the quiz has ended; until then it is "so far". Answers waiting for the teacher count 0 until marked.
  // A boy with no answers at all has no mark yet (nothing is sent for him).
  function quizMarkInfo(studentId) {
    const qs = liveQuestions(); if (!qs.length) return null;
    const mk = WQMarks.markOf(qs.length, (liveResponses || {})[studentId]);
    if (!mk.answered) return null;
    const final = !!(completions[activeLaunchId] && completions[activeLaunchId][studentId]) || !!(liveLaunch && liveLaunch.endedAt);
    return { mark: mk.pct, pending: mk.pending, final, answered: mk.answered, total: mk.total };
  }
  function quizMark(studentId) { const i = quizMarkInfo(studentId); return i ? i.mark : null; }
  const markText = x => x.mark + '%' + (x.final ? '' : ' (so far)') + (x.pending ? ' (' + x.pending + ' pending)' : '');
  const sentRecord = id => (liveLaunch && liveLaunch.nigriMarks && liveLaunch.nigriMarks[id]) || null;
  window.nigriMarkSent = sentRecord;
  // A boy whose mark is different now from what was sent (e.g. the teacher adjusted an answer).
  window.nigriMarkChange = id => { const rec = sentRecord(id); if (!rec || !liveLaunch) return null; const m = quizMark(id); return m !== null && Number(rec.mark) !== m ? { was: Number(rec.mark), now: m } : null; };
  // The teacher says he updated that boy in Nigri by hand: remember the new mark so the warning goes away.
  window.nigriMarkAcknowledge = async id => {
    const c = window.nigriMarkChange(id); if (!c) return;
    if (!confirm('Nigri has ' + c.was + '%, the quiz now says ' + c.now + '%. Nigri cannot be changed from here. Press OK once you have changed it in Nigri yourself, to clear this warning.')) return;
    await db.ref(QROOT + '/launches/' + activeLaunchId + '/nigriMarks/' + id + '/mark').set(c.now);
  };

  // Who would go now: finished and not yet sent.
  function plan() {
    const rows = rosterRowsForLaunch(), toSend = [], already = [], notDone = [], changed = [], unlisted = [];
    const classId = liveLaunch && liveLaunch.classId;
    rows.forEach(st => {
      const rec = sentRecord(st.id);
      if (rec) { already.push(st); const m = quizMark(st.id); if (m !== null && Number(rec.mark) !== m) changed.push({ id: st.id, name: st.name, was: Number(rec.mark), now: m }); return; }
      const m = quizMark(st.id);
      if (m === null) { notDone.push(st); return; }
      const nn = nigriNameFor(st.id, st.name, classId);
      // A boy of a B5 class who is not on that class's Nigri list is not sent (Nigri would refuse his row): he is named to the teacher.
      if (!nn) { unlisted.push(st); return; }
      const info = quizMarkInfo(st.id); toSend.push({ id: st.id, name: st.name, nigriName: nn, mark: m, final: info.final, pending: info.pending });
    });
    return { toSend, already, notDone, changed, unlisted };
  }

  const btn = () => byId('nigriMarksBtn');
  function refreshButton() {
    const b = btn(); if (!b) return;
    const out = !!liveLaunch;
    const p = out ? plan() : { toSend: [], already: [], notDone: [], changed: [], unlisted: [] };
    b.disabled = !out || sending;
    b.textContent = !out ? 'Send marks to Nigri' : (p.toSend.length ? 'Send marks to Nigri (' + p.toSend.length + ')' : 'Send marks to Nigri');
    b.title = !out ? '' : (p.toSend.length ? 'Sends the marks so far of ' + p.toSend.length + ' boy' + (p.toSend.length === 1 ? '' : 's') + ' who have not been sent yet.' : (p.already.length ? 'Every boy with a mark has already been sent.' : 'No boy has answered yet.'));
  }
  let sending = false;

  async function sendQuizMarksToNigri() {
    if (!activeLaunchId || !liveLaunch || sending) return;
    const status = byId('nigriMarksStatus'), say = (t, cls) => { if (status) { status.textContent = t; status.className = 'small nigri-status ' + (cls || ''); } };
    const p = plan();
    if (!p.toSend.length && p.unlisted.length) { const m = 'Nothing was sent. Not on the Nigri list for this class: ' + p.unlisted.map(x => x.name).join(', ') + '. To fix it: ask the owner to add them to the Nigri list.'; say(m, 'err'); alert(m); return; }
    if (!p.toSend.length) { alert(p.already.length ? 'Every boy with a mark has already been sent to Nigri.' : 'No boy has answered yet, so there is no mark to send.'); return; }
    // A teacher uses his own Nigri login; stop (nothing sent) if he has not connected it.
    const notSendable = whyNotSendable(liveLaunch.classId);
    if (notSendable) { say(notSendable, 'err'); alert(notSendable); return; }
    // The subject: from the quiz, or one already chosen for this quiz's first mark, or ask now (Any subject).
    let topic = topicFor((liveLaunch.quizSnapshot || {}).skillType) || String(liveLaunch.nigriTopic || '');
    if (!topic) {
      topic = await chooseTopic((liveLaunch.quizSnapshot || {}).title || 'This quiz');
      if (!topic) { const m = 'No Nigri subject chosen. Nothing was sent.'; say(m, 'err'); return; }
    }
    const blocked = window.NigriConnect ? await (window.NigriConnect.ensureConnected || window.NigriConnect.cannotSync)() : 'The Nigri sync helper did not load. Refresh the page.';
    if (blocked) { say(blocked, 'err'); alert(blocked); return; }
    const snap = liveLaunch.quizSnapshot || {}, baseTitle = snap.title || 'Weekly Quiz';
    // Nigri cannot add boys to a mark that already exists. So the first send is the one mark; boys who finish later go in ONE
    // clearly named follow-up mark (only ever one), after the teacher has been told.
    const isFollowUp = !!(liveLaunch.nigriMarksEntry || p.already.length);
    if (isFollowUp && liveLaunch.nigriFollowUp) { const m = 'The follow-up mark was already sent. Nigri cannot add more boys to it, so please enter ' + p.toSend.map(x => x.name).join(', ') + ' in Nigri by hand.'; say(m, 'err'); alert(m); return; }
    const title = isFollowUp ? baseTitle + ' (late boys)' : baseTitle;
    const old = liveLaunch.nigriSync ? '\n\nNote: this quiz was already sent from Results ("Send to Nigri"). Sending here adds another mark on Nigri.' : '';
    if (isFollowUp && !confirm('Nigri cannot add boys to the mark already sent for “' + baseTitle + '”.\n\nThese ' + p.toSend.length + ' boy(s) will be sent as ONE separate follow-up mark named “' + title + '” (only one follow-up is ever allowed). Continue?')) return;
    if (!confirm('Send ' + p.toSend.length + ' mark' + (p.toSend.length === 1 ? '' : 's') + ' for “' + title + '” to Nigri with your own Nigri login?\n\n'
      + p.toSend.map(x => x.name + ': ' + markText(x)).join('\n')
      + (p.already.length ? '\n\nAlready sent, skipped: ' + p.already.map(x => x.name).join(', ') : '')
      + (p.toSend.some(x => !x.final || x.pending) ? '\n\nA mark shown as \"so far\" or \"pending\" may change. Nigri cannot be changed from here; the control panel warns you if a sent mark changes.' : '')
      + (p.notDone.length ? '\nNo answers yet, not sent: ' + p.notDone.map(x => x.name).join(', ') : '')
      + (p.unlisted.length ? '\nNot on the Nigri list for this class, not sent (ask the owner to add them): ' + p.unlisted.map(x => x.name).join(', ') : '') + old)) return;
    const id = activeLaunchId, ref = db.ref(QROOT + '/launches/' + id);
    sending = true; refreshButton(); say('Sending… this can take up to a minute.');
    // Another open control panel cannot send at the same moment.
    let claimed = false;
    try {
      const claim = await ref.child('nigriSending').transaction(cur => (cur && Date.now() - Number(cur) < 3 * 60 * 1000) ? undefined : Date.now());
      claimed = !!claim.committed;
      if (!claimed) { say('Marks are already being sent from another screen. Wait a minute and look again.', 'err'); return; }
      const body = {
        class_section: sectionFor(liveLaunch.classId), topic: topic, test_name: title, type: 'quiz', date: isoToday(), description: '',
        students: p.toSend.map(x => ({ name: x.nigriName, student_id: x.id, mark: x.mark, attendance: 'present' }))   // student_id: the service finds a non-B3 boy's Nigri id from the owner's saved import
      };
      const ownerSend = () => window.NigriAuth.request('/sync-marks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.response);
      const sent = await window.NigriConnect.sendMarks(body, ownerSend);
      const res = sent && sent.response, data = res ? await res.json().catch(() => ({})) : {};
      if (res && res.ok && data.status === 'success') {
        const failed = (data.results || []).map(String).filter(r => r.includes('FAILED'));
        const ok = p.toSend.filter(x => !failed.some(f => f.includes(x.nigriName)));
        const updates = {}; if (ok.length && !topicFor(snap.skillType) && !liveLaunch.nigriTopic) updates['nigriTopic'] = topic;
        if (ok.length) { if (isFollowUp) updates['nigriFollowUp'] = { testId: String(data.test_id || ''), name: title, at: TS() }; else updates['nigriMarksEntry'] = { testId: String(data.test_id || ''), name: title, at: TS() }; }
        ok.forEach(x => { updates['nigriMarks/' + x.id] = { mark: x.mark, at: TS(), testId: String(data.test_id || '') }; });
        if (Object.keys(updates).length) await ref.update(updates);
        say('Sent ' + ok.length + ' mark' + (ok.length === 1 ? '' : 's') + ' to Nigri' + (data.test_id ? ' (mark #' + data.test_id + ')' : '') + '.' + (failed.length ? ' Nigri refused: ' + failed.join('; ') + ' — press the button again to retry those.' : ''), failed.length ? 'err' : 'ok');
      } else {
        const why = data.detail || data.error || 'Unknown error (' + (res ? res.status : 'no answer') + ').';
        const empty = ['class_section', 'topic', 'test_name'].filter(k => !body[k]).concat(body.students && body.students.length ? [] : ['students']);
        const named = /^missing /i.test(String(why)) && empty.length ? ' The empty field(s): ' + empty.join(', ') + '.' : '';
        say('Nigri did not save the marks: ' + why + named + ' Nothing was marked as sent.', 'err');
      }
    } catch (e) {
      console.error(e); say('Could not send: ' + (e && e.message ? e.message : e) + ' Nothing was marked as sent.', 'err');
    } finally {
      if (claimed) { try { await ref.child('nigriSending').remove(); } catch (e) { /* it expires by itself */ } }
      sending = false; refreshButton();
    }
  }
  window.sendQuizMarksToNigri = sendQuizMarksToNigri;
  window.refreshNigriMarksButton = refreshButton;

  // Show the button only where the school gate says this teacher's school syncs to Nigri (the owner always passes).
  const b0 = btn(); if (b0) { b0.hidden = true; if (window.B3NigriGate) window.B3NigriGate.ready.then(r => { b0.hidden = !(r && r.allowed); refreshButton(); }); }
  setInterval(refreshButton, 3000);
  refreshButton();
})();
