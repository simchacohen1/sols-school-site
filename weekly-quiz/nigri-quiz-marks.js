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
  const nigriNameFor = (id, fallback) => (window.B3QuizNigri && window.B3QuizNigri.nigriName && window.B3QuizNigri.nigriName(id)) || fallback;
  const sectionFor = classId => classId === 'wt' ? 'B3 WT' : classId === 'et' ? 'B3 ET' : classLabel(classId);
  function topicFor(skill) {
    if (skill === 'general') return '';
    if (skill === 'shorashim') return 'Shoroshim';
    if (skill === 'translation') return 'Chumash Translation';
    if (skill === 'mixed' || skill === 'integrated') return 'Chumash';
    return 'Chumash Comprehension';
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
    const rows = rosterRowsForLaunch(), toSend = [], already = [], notDone = [], changed = [];
    rows.forEach(st => {
      const rec = sentRecord(st.id);
      if (rec) { already.push(st); const m = quizMark(st.id); if (m !== null && Number(rec.mark) !== m) changed.push({ id: st.id, name: st.name, was: Number(rec.mark), now: m }); return; }
      const m = quizMark(st.id);
      if (m === null) notDone.push(st); else { const info = quizMarkInfo(st.id); toSend.push({ id: st.id, name: st.name, nigriName: nigriNameFor(st.id, st.name), mark: m, final: info.final, pending: info.pending }); }
    });
    return { toSend, already, notDone, changed };
  }

  const btn = () => byId('nigriMarksBtn');
  function refreshButton() {
    const b = btn(); if (!b) return;
    const out = !!liveLaunch;
    const p = out ? plan() : { toSend: [], already: [], notDone: [], changed: [] };
    b.disabled = !out || sending;
    b.textContent = !out ? 'Send marks to Nigri' : (p.toSend.length ? 'Send marks to Nigri (' + p.toSend.length + ')' : 'Send marks to Nigri');
    b.title = !out ? '' : (p.toSend.length ? 'Sends the marks so far of ' + p.toSend.length + ' boy' + (p.toSend.length === 1 ? '' : 's') + ' who have not been sent yet.' : (p.already.length ? 'Every boy with a mark has already been sent.' : 'No boy has answered yet.'));
  }
  let sending = false;

  async function sendQuizMarksToNigri() {
    if (!activeLaunchId || !liveLaunch || sending) return;
    const status = byId('nigriMarksStatus'), say = (t, cls) => { if (status) { status.textContent = t; status.className = 'small nigri-status ' + (cls || ''); } };
    const p = plan();
    if (!p.toSend.length) { alert(p.already.length ? 'Every boy with a mark has already been sent to Nigri.' : 'No boy has answered yet, so there is no mark to send.'); return; }
    // A teacher uses his own Nigri login; stop (nothing sent) if he has not connected it.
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
      + (p.notDone.length ? '\nNo answers yet, not sent: ' + p.notDone.map(x => x.name).join(', ') : '') + old)) return;
    const id = activeLaunchId, ref = db.ref(QROOT + '/launches/' + id);
    sending = true; refreshButton(); say('Sending… this can take up to a minute.');
    // Another open control panel cannot send at the same moment.
    let claimed = false;
    try {
      const claim = await ref.child('nigriSending').transaction(cur => (cur && Date.now() - Number(cur) < 3 * 60 * 1000) ? undefined : Date.now());
      claimed = !!claim.committed;
      if (!claimed) { say('Marks are already being sent from another screen. Wait a minute and look again.', 'err'); return; }
      const body = {
        class_section: sectionFor(liveLaunch.classId), topic: topicFor(snap.skillType), test_name: title, type: 'quiz', date: isoToday(), description: '',
        students: p.toSend.map(x => ({ name: x.nigriName, mark: x.mark, attendance: 'present' }))
      };
      const ownerSend = () => window.NigriAuth.request('/sync-marks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.response);
      const sent = await window.NigriConnect.sendMarks(body, ownerSend);
      const res = sent && sent.response, data = res ? await res.json().catch(() => ({})) : {};
      if (res && res.ok && data.status === 'success') {
        const failed = (data.results || []).map(String).filter(r => r.includes('FAILED'));
        const ok = p.toSend.filter(x => !failed.some(f => f.includes(x.nigriName)));
        const updates = {}; if (ok.length) { if (isFollowUp) updates['nigriFollowUp'] = { testId: String(data.test_id || ''), name: title, at: TS() }; else updates['nigriMarksEntry'] = { testId: String(data.test_id || ''), name: title, at: TS() }; }
        ok.forEach(x => { updates['nigriMarks/' + x.id] = { mark: x.mark, at: TS(), testId: String(data.test_id || '') }; });
        if (Object.keys(updates).length) await ref.update(updates);
        say('Sent ' + ok.length + ' mark' + (ok.length === 1 ? '' : 's') + ' to Nigri' + (data.test_id ? ' (mark #' + data.test_id + ')' : '') + '.' + (failed.length ? ' Nigri refused: ' + failed.join('; ') + ' — press the button again to retry those.' : ''), failed.length ? 'err' : 'ok');
      } else {
        say('Nigri did not save the marks: ' + (data.detail || data.error || 'Unknown error (' + (res ? res.status : 'no answer') + ').') + ' Nothing was marked as sent.', 'err');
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
