/* Weekly Quiz — School Library.
 * Quizzes shared by the whole school: b3Quiz/library/<id>. Every teacher can browse them,
 * give one to their class directly, copy one to their own quizzes, or add their own quiz.
 * Only the owner / an admin can edit the details of a library quiz or remove it
 * (the database rules enforce this; the buttons just follow the rules).
 * The library copy itself never changes when a teacher gives or copies it.
 *
 * Loaded by teacher.html AFTER teacher-builder.js, so it can use that script's globals
 * (db, QROOT, quizzes, h, esc, asArray, pageNote, loadQuizEditor, showSetupStep, skillLabel, …). */
(function () {
  'use strict';
  var LIB = 'b3Quiz/library';
  var items = {}, loaded = false, loading = null, filters = { grade: '', cls: '', subject: '', week: '' };

  function isAdmin() { return !!(window.wqAccess && window.wqAccess.role === 'admin'); }
  function me() { try { return firebase.auth().currentUser || {}; } catch (e) { return {}; } }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function slug(s) { return String(s || 'quiz').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'quiz'; }
  function note(text, kind) { if (typeof pageNote === 'function') pageNote(text, kind); }
  function missingCount(q) { return asArray(q && q.questions).filter(function (x) { return x && x.needsAnswer === true; }).length; }
  function totalPoints(qs) { return asArray(qs).reduce(function (n, x) { return n + (Number(x && x.points) || 1); }, 0); }
  function weekNum(it) { var n = Number(it.week); return isFinite(n) ? n : 0; }
  function sortRows(rows) {
    return rows.sort(function (a, b) {
      return String(a.q.grade || '').localeCompare(String(b.q.grade || ''), undefined, { numeric: true })
        || String(a.q.classTag || '').localeCompare(String(b.q.classTag || ''), undefined, { numeric: true })
        || String(a.q.subject || '').localeCompare(String(b.q.subject || ''))
        || weekNum(a.q) - weekNum(b.q)
        || String(a.q.title || '').localeCompare(String(b.q.title || ''));
    });
  }
  function rowsAll() { return sortRows(Object.keys(items).map(function (id) { return { id: id, q: items[id] || {} }; })); }
  function distinct(rows, key, numeric) {
    var seen = {}, out = [];
    rows.forEach(function (r) { var v = r.q[key]; if (v !== undefined && v !== null && v !== '' && !seen[v]) { seen[v] = 1; out.push(String(v)); } });
    return out.sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); });
  }

  /* ---------- loading ---------- */
  function ensure(force) {
    if (loading) return loading;
    if (loaded && !force) { refreshTabs(); return Promise.resolve(items); }
    loading = db.ref(LIB).once('value').then(function (snap) {
      items = snap.val() || {}; loaded = true;
    }).catch(function (e) {
      console.warn('School Library could not be loaded', e);
      note('Could not load the School Library. Please try again.', 'error');
    }).then(function () { loading = null; refreshTabs(); return items; });
    return loading;
  }
  function refreshTabs() { if (typeof renderQuizList === 'function') renderQuizList(); }
  function count() { return Object.keys(items).length; }

  /* ---------- the library tab ---------- */
  function filterSelect(id, label, values, current) {
    var sel = h('select', { id: id, 'aria-label': label, onchange: function (e) { filters[id.replace('libFilter', '').toLowerCase()] = e.target.value; refreshTabs(); } },
      h('option', { value: '', text: 'All ' + (label === 'Class' ? 'classes' : label.toLowerCase() + 's') }));
    values.forEach(function (v) { var o = h('option', { value: v, text: label === 'Week' ? 'Week ' + v : v }); if (v === current) o.selected = true; sel.appendChild(o); });
    return sel;
  }
  function renderFilters(rows) {
    var bar = document.getElementById('libraryFilters'); if (!bar) return;
    bar.innerHTML = ''; bar.classList.remove('hidden');
    var weeks = distinct(rows, 'week').sort(function (a, b) { return Number(a) - Number(b); });
    bar.appendChild(filterSelect('libFilterGrade', 'Grade', distinct(rows, 'grade'), filters.grade));
    bar.appendChild(filterSelect('libFilterCls', 'Class', distinct(rows, 'classTag'), filters.cls));
    bar.appendChild(filterSelect('libFilterSubject', 'Subject', distinct(rows, 'subject'), filters.subject));
    bar.appendChild(filterSelect('libFilterWeek', 'Week', weeks, filters.week));
    bar.appendChild(h('button', { type: 'button', class: 'link-btn', text: 'Clear filters', onclick: function () { filters = { grade: '', cls: '', subject: '', week: '' }; var s = document.getElementById('quizSearch'); if (s) s.value = ''; refreshTabs(); } }));
  }
  function hideFilters() { var bar = document.getElementById('libraryFilters'); if (bar) bar.classList.add('hidden'); }
  function matches(r, search) {
    var q = r.q;
    if (filters.grade && String(q.grade) !== filters.grade) return false;
    if (filters.cls && String(q.classTag) !== filters.cls) return false;
    if (filters.subject && String(q.subject) !== filters.subject) return false;
    if (filters.week && String(q.week) !== filters.week) return false;
    if (!search) return true;
    return [q.title, q.grade, q.classTag, q.subject, q.week ? 'week ' + q.week : '', q.addedByName].join(' ').toLowerCase().indexOf(search) >= 0;
  }
  function render(box, search) {
    var all = rowsAll();
    renderFilters(all);
    var s = document.getElementById('quizSearch'); if (s) s.placeholder = 'Search the School Library…';
    if (!loaded) { box.appendChild(h('div', { class: 'empty', text: 'Loading the School Library…' })); ensure(); return; }
    var rows = all.filter(function (r) { return matches(r, search); });
    box.appendChild(h('div', { class: 'small lib-count', role: 'status', text: all.length ? 'Showing ' + rows.length + ' of ' + all.length + ' school library quizzes.' : '' }));
    if (!rows.length) {
      box.appendChild(h('div', { class: 'empty', text: all.length ? 'No library quizzes match these filters.' : 'The School Library is empty. Open one of your quizzes and use “Add to school library”.' }));
      return;
    }
    rows.forEach(function (r) { box.appendChild(card(r.id, r.q)); });
  }
  function card(id, q) {
    var n = asArray(q.questions).length, miss = missingCount(q), pts = q.totalPoints || totalPoints(q.questions);
    var title = q.title || 'Untitled';
    var actions = [
      h('button', { type: 'button', class: 'primary', text: 'Give to class', 'aria-label': 'Give to class: ' + title, onclick: function () { give(id); } }),
      h('button', { type: 'button', class: 'secondary quiz-view-btn', text: 'View', 'aria-label': 'View: ' + title, title: 'Look through every question without changing anything.', onclick: function () { if (window.openQuizView) window.openQuizView(id, 'library'); } }),
      h('button', { type: 'button', class: 'secondary', text: 'Copy to my quizzes', 'aria-label': 'Copy to my quizzes: ' + title, onclick: function () { copyToMine(id); } })
    ];
    if (isAdmin()) {
      actions.push(h('button', { type: 'button', class: 'secondary', text: 'Edit details', onclick: function () { openDialog({ id: id }); } }));
      actions.push(h('button', { type: 'button', class: 'danger', text: 'Remove', onclick: function () { remove(id); } }));
    }
    return h('div', { class: 'quiz-item lib-item', 'data-library-id': id },
      h('div', { class: 'quiz-item-title', text: title }),
      h('div', { class: 'quiz-item-meta' },
        q.grade ? h('span', { class: 'chip blue', text: q.grade + (q.classTag ? ' ' + q.classTag : '') }) : null,
        q.subject ? h('span', { class: 'chip', text: q.subject }) : null,
        q.week ? h('span', { class: 'chip', text: 'Week ' + q.week }) : null,
        h('span', { class: 'chip', text: n + ' question' + (n === 1 ? '' : 's') + ' · ' + pts + ' pt' + (pts === 1 ? '' : 's') }),
        miss ? h('span', { class: 'chip lib-warn', title: 'These questions have no saved answer yet. Copy the quiz to your quizzes and add the answers before giving it.', text: '⚠ ' + miss + ' need' + (miss === 1 ? 's' : '') + ' an answer' }) : null,
        q.addedByName ? h('span', { class: 'quiz-item-types', text: 'Added by ' + q.addedByName }) : null),
      h('div', { class: 'quiz-item-actions' }, actions));
  }

  /* ---------- use a library quiz ---------- */
  function workingCopy(id, it, hidden) {
    var now = Date.now();
    return {
      title: it.title || 'Untitled', skillType: it.skillType || 'general', sourceLabel: 'School Library', questions: clone(asArray(it.questions)),
      archived: false, createdAt: now, updatedAt: now, copiedFromLibrary: id, libraryHidden: hidden ? true : null
    };
  }
  async function writeMine(qid, rec) {
    var payload = Object.assign({}, rec, { createdAt: (quizzes[qid] && quizzes[qid].createdAt) || firebase.database.ServerValue.TIMESTAMP, updatedAt: firebase.database.ServerValue.TIMESTAMP });
    Object.keys(payload).forEach(function (k) { if (payload[k] === null) delete payload[k]; });
    await db.ref(QROOT + '/quizzes/' + qid).set(payload);
    quizzes[qid] = Object.assign({}, rec);
  }
  // Give straight to a class: a hidden working copy is made in this teacher's space (the library copy is never touched),
  // then the normal "Give to students" step opens on it.
  async function give(id) {
    var it = items[id]; if (!it) return;
    if (missingCount(it)) { note('“' + (it.title || 'This quiz') + '” has ' + missingCount(it) + ' question' + (missingCount(it) === 1 ? '' : 's') + ' with no saved answer, so it cannot be given as it is. Use “Copy to my quizzes”, add the answers, then give it.', 'error'); return; }
    var qid = 'lib_' + id;
    try { await writeMine(qid, workingCopy(id, it, true)); }
    catch (e) { console.error(e); note('Could not prepare the quiz. Please try again.', 'error'); return; }
    loadQuizEditor(qid, true); showSetupStep('assign');
  }
  async function copyToMine(id) {
    var it = items[id]; if (!it) return;
    var qid = Date.now() + '_' + slug(it.title);
    try { await writeMine(qid, workingCopy(id, it, false)); }
    catch (e) { console.error(e); note('Could not copy the quiz. Please try again.', 'error'); return; }
    if (typeof setQuizTab === 'function') setQuizTab('current');
    var miss = missingCount(it);
    note('Copied to your quizzes ✓ — “' + (it.title || 'Untitled') + '”.' + (miss ? ' ' + miss + ' question' + (miss === 1 ? ' needs' : 's need') + ' an answer before it can be given.' : ''));
    loadQuizEditor(qid, false);
  }

  /* ---------- add / edit details / remove ---------- */
  function closeDialog() { var d = document.getElementById('libDialog'); if (d) d.remove(); }
  function field(label, input) { return h('label', { class: 'lib-field' }, h('span', { text: label }), input); }
  // opts.quizId = add one of my quizzes; opts.id = edit the details of a library quiz (admin).
  function openDialog(opts) {
    closeDialog();
    var editing = !!opts.id, src = editing ? items[opts.id] : quizzes[opts.quizId];
    if (!src) return;
    var all = rowsAll();
    var m = String(src.title || '').match(/^(B\d+|G\d+)\s+(\S+)\s+(.+?)\s+[-–—]?\s*(?:Week|Wk)\s+(\d+)/i);
    var def = editing ? src : { title: src.title || '', grade: m ? m[1].toUpperCase() : '', classTag: m ? m[2].toUpperCase() : '', subject: m ? m[3] : '', week: m ? m[4] : '' };
    function list(id, values) { return h('datalist', { id: id }, values.map(function (v) { return h('option', { value: v }); })); }
    var title = h('input', { type: 'text', id: 'libTitle', value: def.title || '', maxlength: 120 });
    var grade = h('input', { type: 'text', id: 'libGrade', value: def.grade || '', list: 'libGradeList', placeholder: 'e.g. B6', maxlength: 20 });
    var cls = h('input', { type: 'text', id: 'libClass', value: def.classTag || '', list: 'libClassList', placeholder: 'e.g. ET1 (optional)', maxlength: 40 });
    var subject = h('input', { type: 'text', id: 'libSubject', value: def.subject || '', list: 'libSubjectList', placeholder: 'e.g. Shorashim', maxlength: 60 });
    var week = h('input', { type: 'number', id: 'libWeek', value: def.week || '', min: 1, max: 60, placeholder: 'optional' });
    var msg = h('div', { id: 'libDialogMsg', class: 'small', role: 'status', style: 'min-height:1.2em;color:var(--bad)' });
    var save = h('button', { type: 'button', class: 'primary', id: 'libSaveBtn', text: editing ? 'Save details' : 'Add to school library', onclick: async function () {
      var rec = { title: title.value.trim(), grade: grade.value.trim().toUpperCase(), classTag: cls.value.trim().toUpperCase(), subject: subject.value.trim(), week: week.value ? Number(week.value) : null };
      if (!rec.title) { msg.textContent = 'Give the quiz a title.'; return; }
      if (!rec.grade) { msg.textContent = 'Enter the grade (for example B6).'; return; }
      if (!rec.subject) { msg.textContent = 'Enter the subject (for example Shorashim).'; return; }
      save.disabled = true; msg.textContent = '';
      try {
        if (editing) {
          await db.ref(LIB + '/' + opts.id).update(Object.assign({}, rec, { updatedAt: firebase.database.ServerValue.TIMESTAMP }));
          items[opts.id] = Object.assign({}, items[opts.id], rec);
          note('Library quiz updated ✓');
        } else {
          var qs = clone(asArray(src.questions)), user = me(), id = 'u-' + Date.now() + '-' + slug(rec.title);
          var full = Object.assign({}, rec, { skillType: src.skillType || 'general', sourceLabel: src.sourceLabel || '', questions: qs, questionCount: qs.length, totalPoints: totalPoints(qs), needsAnswerCount: 0,
            addedByUid: user.uid || '', addedByName: user.displayName || user.email || 'A teacher', createdAt: firebase.database.ServerValue.TIMESTAMP, updatedAt: firebase.database.ServerValue.TIMESTAMP });
          Object.keys(full).forEach(function (k) { if (full[k] === null) delete full[k]; });
          await db.ref(LIB + '/' + id).set(full);
          items[id] = Object.assign({}, full, { createdAt: Date.now(), updatedAt: Date.now() }); loaded = true;
          note('Added to the School Library ✓');
        }
        closeDialog(); refreshTabs();
      } catch (e) { console.error(e); save.disabled = false; msg.textContent = 'Could not save. ' + (e && e.code === 'PERMISSION_DENIED' ? 'You do not have permission to do that.' : 'Please try again.'); }
    } });
    var dlg = h('div', { id: 'libDialog', class: 'lib-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': editing ? 'Edit library quiz details' : 'Add to the School Library' },
      h('div', { class: 'lib-dialog' },
        h('h3', { text: editing ? 'Edit library quiz details' : 'Add to the School Library' }),
        h('p', { class: 'small', text: editing ? 'Changes the title and tags everyone sees. The questions stay as they are.' : 'Every teacher at the school will be able to see this quiz, give it to a class, or copy it. Only the owner or an admin can change or remove it afterwards.' }),
        field('Title', title), field('Grade', grade), field('Class', cls), field('Subject', subject), field('Week', week),
        list('libGradeList', distinct(all, 'grade')), list('libClassList', distinct(all, 'classTag')), list('libSubjectList', distinct(all, 'subject')),
        msg,
        h('div', { class: 'lib-dialog-actions' }, save, h('button', { type: 'button', class: 'secondary', text: 'Cancel', onclick: closeDialog }))));
    document.body.appendChild(dlg); title.focus();
  }
  function addMine(quizId) {
    var q = quizzes[quizId]; if (!q) return;
    var miss = missingCount(q);
    if (miss) { note('This quiz has ' + miss + ' question' + (miss === 1 ? '' : 's') + ' with no answer. Add the answers before sharing it with the school.', 'error'); return; }
    ensure().then(function () { openDialog({ quizId: quizId }); });
  }
  async function remove(id) {
    var it = items[id]; if (!it || !isAdmin()) return;
    if (!confirm('Remove “' + (it.title || 'this quiz') + '” from the School Library for every teacher? Copies teachers already made, and quizzes already given, are not affected.')) return;
    try { await db.ref(LIB + '/' + id).remove(); delete items[id]; note('Removed from the School Library.'); refreshTabs(); }
    catch (e) { console.error(e); note('Could not remove it. Please try again.', 'error'); }
  }
  // Admin: after fixing a copy (for example adding missing answers), publish its questions over the library version.
  async function updateFromMine(quizId) {
    var q = quizzes[quizId]; if (!q || !q.copiedFromLibrary || !isAdmin()) return;
    var id = q.copiedFromLibrary; await ensure(); if (!items[id]) { note('That quiz is no longer in the School Library.', 'error'); return; }
    if (missingCount(q)) { note('This copy still has questions with no answer.', 'error'); return; }
    if (!confirm('Replace the School Library version of “' + (items[id].title || 'this quiz') + '” with your edited questions? Every teacher will see the new version.')) return;
    var qs = clone(asArray(q.questions));
    var patch = { questions: qs, questionCount: qs.length, totalPoints: totalPoints(qs), needsAnswerCount: 0, skillType: q.skillType || items[id].skillType || 'general', updatedAt: firebase.database.ServerValue.TIMESTAMP };
    try { await db.ref(LIB + '/' + id).update(patch); items[id] = Object.assign({}, items[id], patch, { updatedAt: Date.now() }); note('Library version updated ✓'); refreshTabs(); }
    catch (e) { console.error(e); note('Could not update the library version.', 'error'); }
  }

  window.WQLibrary = { ensure: ensure, render: render, hideFilters: hideFilters, count: count, addMine: addMine, give: give, copyToMine: copyToMine, updateFromMine: updateFromMine, missingCount: missingCount, isAdmin: isAdmin, _items: function () { return items; } };
})();
