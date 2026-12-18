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
      const info = quizMarkInfo(st.id); toSend.push({ id: st.id, name: st.name, nigriName: nn, section: splitKey(classId) ? splitHome(classId, st.id, st.name).section : sectionFor(classId), mark: m, final: info.final, pending: info.pending });
    });
    return { toSend, already, notDone, changed, unlisted };
  }

  // Typed (free text) answers the teacher has not marked yet, in the quiz that is out. While any are left, nothing goes to Nigri.
  const unmarkedLeft = () => (liveLaunch ? WQMarks.pendingCount(liveQuestions().length, liveResponses || {}) : 0);
  const unmarkedMsg = n => 'Nothing was sent. ' + WQMarks.pendingText(n) + '. Click a cell marked … in the grid, mark each typed answer, then send the marks.';
  const btn = () => byId('nigriMarksBtn');
  function refreshButton() {
    const b = btn(); if (!b) return;
    const out = !!liveLaunch;
    const p = out ? plan() : { toSend: [], already: [], notDone: [], changed: [], unlisted: [] };
    const left = unmarkedLeft();
    b.disabled = !out || sending || left > 0;
    b.textContent = !out ? 'Send marks to Nigri' : (p.toSend.length ? 'Send marks to Nigri (' + p.toSend.length + ')' : 'Send marks to Nigri');
    b.title = !out ? '' : left ? WQMarks.pendingText(left) + ': mark them first.' : (p.toSend.length ? 'Sends the marks so far of ' + p.toSend.length + ' boy' + (p.toSend.length === 1 ? '' : 's') + ' who have not been sent yet.' : (p.already.length ? 'Every boy with a mark has already been sent.' : 'No boy has answered yet.'));
  }
  let sending = false;

  async function sendQuizMarksToNigri() {
    if (!activeLaunchId || !liveLaunch || sending) return;
    const status = byId('nigriMarksStatus'), say = (t, cls) => { if (status) { status.textContent = t; status.className = 'small nigri-status ' + (cls || ''); } };
    const left = unmarkedLeft();
    if (left > 0) { const m = unmarkedMsg(left); say(m, 'err'); alert(m); return; }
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
    // A split class (B4 ET 1+2 Afternoon) sends one mark per Nigri class, each boy to his own class; "already sent" and "follow-up" are then per class.
    const split = !!splitKey(liveLaunch.classId);
    const entry = liveLaunch.nigriMarksEntry, fu = liveLaunch.nigriFollowUp;
    const entrySections = split ? ((entry && entry.sections) || []) : [], fuSections = split ? ((fu && fu.sections) || []) : [];
    const bySection = {}; p.toSend.forEach(x => { (bySection[x.section] = bySection[x.section] || []).push(x); });
    const groups = Object.keys(bySection).sort().map(section => {
      const followUp = split ? entrySections.includes(section) : !!(entry || p.already.length);
      return { section, boys: bySection[section], followUp, title: followUp ? baseTitle + ' (late boys)' : baseTitle,
        blocked: followUp && (split ? fuSections.includes(section) : !!fu) };
    });
    const blockedGroups = groups.filter(g => g.blocked), live = groups.filter(g => !g.blocked);
    if (blockedGroups.length) {
      const m = 'The follow-up mark was already sent' + (split ? ' for ' + blockedGroups.map(g => g.section).join(' and ') : '') + '. Nigri cannot add more boys to it, so please enter ' + blockedGroups.flatMap(g => g.boys.map(x => x.name)).join(', ') + ' in Nigri by hand.';
      say(m, 'err'); if (!live.length) { alert(m); return; }
    }
    const old = liveLaunch.nigriSync ? '\n\nNote: this quiz was already sent from Results ("Send to Nigri"). Sending here adds another mark on Nigri.' : '';
    const sendBoys = live.flatMap(g => g.boys);
    const lines = g => g.boys.map(x => x.name + ': ' + markText(x)).join('\n');
    const tail = (p.already.length ? '\n\nAlready sent, skipped: ' + p.already.map(x => x.name).join(', ') : '')
      + (sendBoys.some(x => !x.final || x.pending) ? '\n\nA mark shown as "so far" or "pending" may change. Nigri cannot be changed from here; the control panel warns you if a sent mark changes.' : '')
      + (p.notDone.length ? '\nNo answers yet, not sent: ' + p.notDone.map(x => x.name).join(', ') : '');
    const unlistedLine = '\nNot on the Nigri list for this class, not sent (ask the owner to add them): ' + p.unlisted.map(x => x.name).join(', ');
    if (split) {
      // The split is shown before anything is sent: each Nigri class with its boys, then the boys whose class could not be found.
      const text = 'This class mixes boys of two Nigri classes. Each boy\'s mark goes to HIS OWN Nigri class (from his morning class):\n\n'
        + live.map(g => '▶ ' + g.section + ' · “' + g.title + '” · ' + g.boys.length + ' boy' + (g.boys.length === 1 ? '' : 's') + '\n' + lines(g)).join('\n\n')
        + (p.unlisted.length ? '\n\n⚠ His Nigri class could not be found, so he is NOT sent (ask the owner to add him): ' + p.unlisted.map(x => x.name).join(', ') : '')
        + tail + old;
      if (!(await confirmSplit(text, live.length))) return;
    } else {
      const g = live[0];
      if (g.followUp && !confirm('Nigri cannot add boys to the mark already sent for “' + baseTitle + '”.\n\nThese ' + g.boys.length + ' boy(s) will be sent as ONE separate follow-up mark named “' + g.title + '” (only one follow-up is ever allowed). Continue?')) return;
      if (!confirm('Send ' + g.boys.length + ' mark' + (g.boys.length === 1 ? '' : 's') + ' for “' + g.title + '” to Nigri with your own Nigri login?\n\n' + lines(g) + tail + (p.unlisted.length ? unlistedLine : '') + old)) return;
    }
    const id = activeLaunchId, ref = db.ref(QROOT + '/launches/' + id);
    sending = true; refreshButton(); say('Sending… this can take up to a minute.');
    // Another open control panel cannot send at the same moment.
    let claimed = false;
    try {
      const claim = await ref.child('nigriSending').transaction(cur => (cur && Date.now() - Number(cur) < 3 * 60 * 1000) ? undefined : Date.now());
      claimed = !!claim.committed;
      if (!claimed) { say('Marks are already being sent from another screen. Wait a minute and look again.', 'err'); return; }
      const ownerSend = body => () => window.NigriAuth.request('/sync-marks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.response);
      const notes = []; let anyErr = false, entryRec = entry, fuRec = fu;
      for (const g of live) {
        const body = {
          class_section: g.section, topic: topic, test_name: g.title, type: 'quiz', date: isoToday(), description: '',
          students: g.boys.map(x => ({ name: x.nigriName, student_id: x.id, mark: x.mark, attendance: 'present' }))   // student_id: the service finds a non-B3 boy's Nigri id from the owner's saved import
        };
        const label = split ? g.section + ': ' : '';
        const sent = await window.NigriConnect.sendMarks(body, ownerSend(body));
        const res = sent && sent.response, data = res ? await res.json().catch(() => ({})) : {};
        if (res && res.ok && data.status === 'success') {
          const failed = (data.results || []).map(String).filter(r => r.includes('FAILED'));
          const ok = g.boys.filter(x => !failed.some(f => f.includes(x.nigriName)));
          const updates = {}; if (ok.length && !topicFor(snap.skillType) && !liveLaunch.nigriTopic) updates['nigriTopic'] = topic;
          if (ok.length) {
            const rec = { testId: String(data.test_id || ''), name: g.title, at: TS() };
            if (split) {
              const prev = g.followUp ? fuRec : entryRec, tid = Object.assign({}, (prev && prev.testIds) || {}, { [g.section]: rec.testId });
              const merged = Object.assign({}, prev || {}, rec, { sections: Array.from(new Set(((prev && prev.sections) || []).concat(g.section))), testIds: tid });
              if (g.followUp) { fuRec = merged; updates['nigriFollowUp'] = merged; } else { entryRec = merged; updates['nigriMarksEntry'] = merged; }
            } else updates[g.followUp ? 'nigriFollowUp' : 'nigriMarksEntry'] = rec;
          }
          ok.forEach(x => { updates['nigriMarks/' + x.id] = { mark: x.mark, at: TS(), testId: String(data.test_id || ''), section: g.section }; });
          if (Object.keys(updates).length) await ref.update(updates);
          if (failed.length) anyErr = true;
          notes.push(label + 'Sent ' + ok.length + ' mark' + (ok.length === 1 ? '' : 's') + ' to Nigri' + (data.test_id ? ' (mark #' + data.test_id + ')' : '') + '.' + (failed.length ? ' Nigri refused: ' + failed.join('; ') + ' — press the button again to retry those.' : ''));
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
      console.error(e); say('Could not send: ' + (e && e.message ? e.message : e) + ' Nothing more was marked as sent.', 'err');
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
