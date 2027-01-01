/* The mivtza for all its approved classes (class-activities/campaign-report.html): upload the approved file once, then one report that only reads.
 * The server gives this only to the account that holds the mivtza, and the report alone (viewOnly) to the one coordinator that account chose.
 * mivtza-report.html is the same report for that coordinator, with its own sign-in (data-direct). The classes and the file are fixed on the server. Text is shown as text only.
 * A class that could not be read says so. It is never shown as 0, and the file cannot be downloaded without it. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.ClassActivitiesCampaign = factory(); root.ClassActivitiesCampaign.start(); }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var STATUS = { approved: 'Approved', pending: 'Waiting', sent_back: 'Sent back' };
  function gradeOf(c) { var m = /\bB\s?(\d{1,2})(?!\d)/i.exec(c.name || ''); return m ? 'B' + Number(m[1]) : (c.id === 'et' || c.id === 'wt' ? 'B3' : ''); }
  function byGrade(classes) {
    var map = {}, out = [];
    classes.forEach(function (c) { var g = gradeOf(c); if (!map[g]) out.push(map[g] = { grade: g, classes: [] }); map[g].classes.push(c); });
    return out.sort(function (a, b) { return (a.grade ? 0 : 1) - (b.grade ? 0 : 1) || Number(a.grade.slice(1)) - Number(b.grade.slice(1)); });
  }
  // A spreadsheet runs a cell that starts like a formula, so those get an apostrophe first.
  function cell(v) { var t = String(v == null ? '' : v); if (/^\s*[=+\-@]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; }
  function csv(entries) {
    var rows = [['Class', 'Boy', 'Date', 'Kind', 'What he did', 'Status', 'Rebbi\'s note', 'Possible repeat', 'Student id', 'Act id']];
    entries.forEach(function (e) { rows.push([e.className, e.name || 'Name not found', e.date, e.category, e.text, STATUS[e.status] || e.status, e.note, e.repeat ? 'yes' : '', e.studentId, e.entryId]); });
    return '\ufeff' + rows.map(function (r) { return r.map(cell).join(','); }).join('\r\n');
  }

  function start() {
    var api = window.ClassActivitiesApi, el = api.el, $ = function (id) { return document.getElementById(id); }, PAGE = 50;
    var data = null, open = null, tab = 'approved', boy = '', limit = PAGE, asked = 0, direct = document.body.hasAttribute('data-direct');

    function button(text, fn, cls) { var b = el('button', { type: 'button', 'class': cls || 'b' }, text); b.addEventListener('click', fn); return b; }
    function day(t) { var p = String(t).split('-'); return p.length === 3 ? new Date(+p[0], p[1] - 1, +p[2]).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : ''; }
    function say(text, bad) { var s = $('status'); if (s) { s.textContent = text; s.className = bad ? 'bad' : ''; } }
    function show(text, again) { $('app').hidden = true; $('msg').hidden = false; $('msg').textContent = text; if (again) { $('msg').appendChild(el('br')); $('msg').appendChild(button('Try again', again)); } }
    function when() { say('Updated ' + new Date(data.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })); }

    function totals() {
      var t = data.totals, box = $('totals'), least = data.complete ? '' : 'at least ', missing = data.classes.filter(function (c) { return !c.counts; });
      box.textContent = '';
      function num(n, text, cls) { var d = el('div', { 'class': 'num ' + (cls || '') }); d.appendChild(el('b', {}, least + n)); d.appendChild(document.createTextNode(text)); box.appendChild(d); }
      num(t.approved, 'approved acts', 'ok'); num(t.pending, 'waiting'); num(t.sentBack, 'sent back'); num(t.boysApproved, 'boys with an approved act');
      if (t.repeats) num(t.repeats, t.repeats === 1 ? 'possible repeat to check' : 'possible repeats to check');
      $('warn').hidden = !missing.length;
      $('warn').textContent = missing.length ? 'Could not read ' + missing.map(function (c) { return c.name; }).join(', ') + '. The totals are not complete.' : '';
    }
    function tools(nodes) { var b = $('tools'); b.textContent = ''; nodes.forEach(function (n) { b.appendChild(n); }); b.appendChild(el('span', { id: 'status', role: 'status' })); }

    // Before the upload: every approved class by name, the title and the file. All the classes or none.
    function create() {
      $('name').textContent = 'Mivtza: all classes'; $('totals').textContent = ''; tools([]);
      var bad = data.refused || [], off = data.classes.filter(function (c) { return !c.on; }), box = $('box'), form = el('div', { 'class': 'make' });
      $('warn').hidden = !bad.length; $('warn').textContent = bad.length ? 'These approved classes cannot be used now: ' + bad.join(', ') + '. Nothing can be uploaded until that is fixed.' : '';
      box.textContent = '';
      var title = el('input', { type: 'text', maxlength: '60', 'aria-label': 'Title', placeholder: 'Title the boys see' }), file = el('input', { type: 'file', accept: '.html,.htm,text/html', 'aria-label': 'The approved file' });
      var go = button('Upload for all ' + data.classes.length + ' classes', function () {
        if (!title.value.trim() || !file.files[0]) { say('Give it a title and choose the approved file.', true); return; }
        go.disabled = true; say('Uploading…');
        file.files[0].text().then(function (html) { return api.call({ action: 'campaignCreate', name: title.value.trim(), html: html }); })
          .then(function () { load(); }, function (e) {
            // The answer can get lost after the upload was saved, so look before saying that it did not work.
            return ask('').catch(function () { return null; }).then(function (d) {
              if (d && d.created !== false) { data = d; overview(); return; }
              go.disabled = bad.length > 0; say(e.message || 'The upload did not work.', true);
            });
          });
      }, 'b go');
      go.disabled = bad.length > 0;
      [title, file, go].forEach(function (n) { form.appendChild(n); }); box.appendChild(form);
      box.appendChild(el('p', { 'class': 'about' }, 'It can be uploaded only once. Boys in these classes see it right away, when Class Activities is open for them.' + (off.length ? ' Class Activities is off in ' + off.length + ' of them, so boys there cannot open it.' : '')));
      byGrade(data.classes).forEach(function (g) {
        var row = el('div', { 'class': 'grade' }); row.appendChild(el('b', {}, g.grade || 'Other'));
        row.appendChild(el('span', {}, g.classes.map(function (c) { return c.name + (c.on ? '' : ' (off)'); }).join('  |  '))); box.appendChild(row);
      });
    }
    function overview() {
      if (data.created === false) { create(); return; }
      open = null; $('name').textContent = data.activity.name + ': all classes'; totals();
      tools([button('Refresh', function () { load(true); }), button('Download for a spreadsheet', download)].concat(data.viewOnly ? [] : [button('Who can see this', function () { access(); })])); when();
      var box = $('box'); box.textContent = ''; box.scrollTop = 0;
      byGrade(data.classes).forEach(function (g) {
        var row = el('div', { 'class': 'grade', role: 'group', 'aria-label': g.grade || 'Other classes' }), tiles = el('div', { 'class': 'tiles' });
        row.appendChild(el('b', {}, g.grade || 'Other')); row.appendChild(tiles);
        g.classes.forEach(function (c) {
          var t = button('', function () { openClass(c); }, 'tile' + (c.counts ? '' : ' unknown'));
          t.setAttribute('data-class', c.id);
          t.appendChild(el('strong', {}, c.name));
          if (!c.counts) { t.appendChild(el('span', { 'class': 'n' }, 'Could not be read')); t.disabled = true; }
          else {
            t.appendChild(el('span', { 'class': 'n' }, c.counts.approved + ' approved'));
            t.appendChild(el('span', {}, c.counts.pending + ' waiting · ' + c.counts.sentBack + ' sent back'));
          }
          if (!c.assigned) t.appendChild(el('span', {}, 'Record only: taken off this class'));
          else if (!c.inUse) t.appendChild(el('span', {}, 'Class not in use now'));
          else if (c.on === false) t.appendChild(el('span', { 'class': 'off' }, 'Class Activities is off'));
          tiles.appendChild(t);
        });
        box.appendChild(row);
      });
    }

    // Who else may read this report: one coordinator. Only the account that holds the mivtza gets this button, and the server checks it again.
    function access(note, bad) {
      var who = data.reader, box = $('box'), pane = el('div', { 'class': 'access' }), row = el('div', { 'class': 'row' }), link = new URL('mivtza-report.html', location.href).href;
      function save(body, done) { ++asked; say('Saving…'); api.call(Object.assign({ action: 'campaignReader' }, body)).then(function (d) { data.reader = d.reader; access(done); }, function (e) { say(e.message || 'That was not saved.', true); }); }
      $('name').textContent = data.activity.name + ': who can see this'; $('totals').textContent = ''; tools([button('← All classes', overview)]); say(note || '', bad);
      box.textContent = ''; box.scrollTop = 0;
      if (who) {
        pane.appendChild(el('p', {}, who.email + ' can see this report.')); row.appendChild(button('Remove', function () { save({ remove: true }, 'Removed. They cannot open it any more.'); }));
      } else {
        var email = el('input', { type: 'email', maxlength: '200', autocomplete: 'off', 'aria-label': 'Coordinator’s email', placeholder: 'Coordinator’s Google email' });
        pane.appendChild(el('p', {}, 'Let one coordinator see this report. First they open the link below and sign in once.'));
        row.appendChild(email); row.appendChild(button('Let them see it', function () { if (!email.value.trim()) { say('Type their email first.', true); return; } save({ email: email.value.trim() }, 'Saved. They can open the link now.'); }, 'b go'));
      }
      pane.appendChild(row); pane.appendChild(el('p', {}, 'Their link: ' + link));
      pane.appendChild(el('p', {}, 'They see every class, the boys’ names and what they did, and can download it. They cannot approve or change anything.')); box.appendChild(pane);
    }

    function ask(detail) { return api.call({ action: 'campaignReport', detail: detail }).then(function (d) { if (!d || (d.created !== false && !d.totals) || !Array.isArray(d.classes)) throw new Error('The report could not be read.'); return d; }); }
    function openClass(c) {
      var mine = ++asked; say('Loading ' + c.name + '…');
      ask(c.id).then(function (d) {
        if (mine !== asked) return;
        var now = d.classes.filter(function (x) { return x.id === c.id; })[0];
        if (!now || !now.counts) { data = d; overview(); say(c.name + ' could not be read.', true); return; }
        data = d; open = now; tab = now.counts.approved || !now.counts.pending ? 'approved' : 'pending'; boy = ''; limit = PAGE; classView();
      }).catch(function (e) { if (mine !== asked) return; if (e.status === 401 || e.status === 403 || e.status === 404) load(); else say(e.message || 'That did not load.', true); });
    }
    function classView() {
      $('name').textContent = data.activity.name + ': ' + open.name; totals(); $('totals').textContent = ''; // those are the whole school's; this class's own numbers are on the tabs
      var all = data.entries, names = {}, pick = el('select', { 'aria-label': 'Boy' }), mine = all.filter(function (e) { return !boy || e.studentId === boy; });
      all.forEach(function (e) { names[e.studentId] = e.name || 'Name not found'; });
      pick.appendChild(el('option', { value: '' }, 'All boys (' + Object.keys(names).length + ')'));
      Object.keys(names).sort(function (a, b) { return names[a].localeCompare(names[b]); }).forEach(function (k) { pick.appendChild(el('option', { value: k }, names[k])); });
      pick.value = boy; pick.addEventListener('change', function () { boy = pick.value; limit = PAGE; classView(); });
      function is(e, t) { return t === 'repeat' ? e.repeat : e.status === t; }
      tools([button('← All classes', overview), pick].concat([['approved', 'Approved'], ['pending', 'Waiting'], ['sent_back', 'Sent back'], ['repeat', 'Possible repeats']].map(function (t) {
        var b = button(t[1] + ' (' + mine.filter(function (e) { return is(e, t[0]); }).length + ')', function () { tab = t[0]; limit = PAGE; classView(); }, 'tab'); b.setAttribute('aria-pressed', String(tab === t[0])); return b;
      }))); when();
      var list = mine.filter(function (e) { return is(e, tab); }).sort(function (a, b) { return b.date.localeCompare(a.date) || (a.name || '').localeCompare(b.name || ''); }), box = $('box');
      box.textContent = '';
      if (!list.length) box.appendChild(el('p', { 'class': 'none' }, 'Nothing here.'));
      list.slice(0, limit).forEach(function (e) {
        var row = el('div', { 'class': 'item' }), who = el('div'), date = el('div'), what = el('div');
        who.appendChild(el('b', {}, e.name || 'Name not found')); if (e.inClass === false) who.appendChild(el('small', {}, 'Left the class'));
        date.appendChild(el('span', {}, day(e.date))); if (e.category) date.appendChild(el('small', {}, e.category));
        what.appendChild(el('span', { dir: 'auto' }, e.text));
        if (tab === 'repeat') what.appendChild(el('small', {}, STATUS[e.status]));
        if (e.note) what.appendChild(el('small', { dir: 'auto' }, 'Rebbi’s note: ' + e.note));
        if (e.repeat) what.appendChild(el('small', { 'class': 'rep' }, 'He also sent the same words for the same day. Both are counted.'));
        [who, date, what].forEach(function (n) { row.appendChild(n); }); box.appendChild(row);
      });
      if (list.length > limit) { var m = el('div', { 'class': 'more' }); m.appendChild(button('Show more (' + (list.length - limit) + ')', function () { limit += PAGE; classView(); })); box.appendChild(m); }
    }

    function download() {
      var mine = ++asked; say('Getting every class…');
      ask('all').then(function (d) {
        if (mine !== asked) return;
        data = d; overview();
        if (!d.complete) { say('Not downloaded: a class could not be read. Press Refresh and try again.', true); return; }
        var url = URL.createObjectURL(new Blob([csv(d.entries)], { type: 'text/csv;charset=utf-8' })), a = el('a', { href: url, download: 'all-classes-report.csv' });
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
        say('Downloaded ' + d.entries.length + (d.entries.length === 1 ? ' act. ' : ' acts. ') + 'It has boys’ names, so keep it private.');
      }).catch(function (e) { if (mine !== asked) return; if (e.status === 401 || e.status === 403 || e.status === 404) load(); else say(e.message || 'That did not load.', true); });
    }
    // The coordinator's own page: a plain Google sign-in for this tab only. What it opens is up to the server.
    function signIn(text, label) {
      show(text); $('msg').appendChild(el('br'));
      $('msg').appendChild(button(label, function () {
        var g = new firebase.auth.GoogleAuthProvider(); g.setCustomParameters({ prompt: 'select_account' });
        firebase.auth().signInWithPopup(g).then(function () { load(); }, function (e) {
          signIn(e && e.code === 'auth/popup-blocked' ? 'Allow pop-ups for this site, then try again.' : 'The sign-in did not finish. Please try again.', 'Sign in with Google');
        });
      }, 'b go'));
    }
    function begin() {
      if (!direct) { load(); return; }
      var auth = firebase.auth(), first = auth.onAuthStateChanged(function (u) {
        setTimeout(function () { first(); });
        if (u) load(); else signIn('Sign in to see the mivtza report.', 'Sign in with Google');
      });
      auth.setPersistence(firebase.auth.Auth.Persistence.SESSION).catch(function () {});
      auth.onAuthStateChanged(function (u) { $('signOut').hidden = !u; });
      $('signOut').addEventListener('click', function () { ++asked; data = null; $('app').hidden = true; $('box').textContent = ''; auth.signOut().then(function () { location.reload(); }); });
    }
    function load(quiet) {
      var mine = ++asked;
      if (quiet) say('Loading…'); else show('Loading…');
      ask('').then(function (d) { if (mine !== asked) return; data = d; $('msg').hidden = true; $('app').hidden = false; overview(); })
        .catch(function (e) {
          if (mine !== asked) return;
          // No longer allowed (or not this account): what was on the screen goes away too.
          if (e.status === 401 || e.status === 403 || e.status === 404) { quiet = false; data = null; $('box').textContent = ''; $('totals').textContent = ''; }
          if (direct && !data && e.status) { signIn(e.status === 404 || e.status === 403 ? 'This account cannot see this report. If you were just added, try again in a minute.' : e.message, e.status === 401 ? 'Sign in with Google' : 'Use another account'); $('msg').appendChild(document.createTextNode(' ')); $('msg').appendChild(button('Try again', function () { load(); })); return; }
          if (quiet) say('Could not refresh. These are the last numbers.', true); else show(e.message || 'The report could not be loaded.', function () { load(); });
          // A slow sign-in: go on by itself as soon as it is there.
          if (e.reason === 'signed_out' && window.firebase && firebase.auth) { var off = firebase.auth().onAuthStateChanged(function (u) { if (!u) return; setTimeout(function () { off(); }); if (mine === asked) load(); }); }
        });
    }
    begin();
  }
  return { start: start, csv: csv, byGrade: byGrade };
});
