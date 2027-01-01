/* Class Activities, site owner only: give one activity to classes of several grades (issue #1633).
 * The server sends the list only to the owner and checks every change again; a teacher never sees this. Only class names are shown.
 * Nothing is chosen by itself except what is already chosen, and the classes are named once more before anything is sent.
 * The grouping is also used by the unit tests (require). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ClassActivitiesShare = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function num(g) { return Number(String(g).replace(/\D/g, '')) || 0; }
  // One school's classes by grade: B2, B3 ... then the ones with no grade in their name.
  function byGrade(classes) {
    var map = {}, out = [];
    classes.forEach(function (c) { var g = c.grade || ''; if (!map[g]) out.push(map[g] = { grade: g, classes: [] }); map[g].classes.push(c); });
    return out.sort(function (a, b) { return (a.grade ? 0 : 1) - (b.grade ? 0 : 1) || num(a.grade) - num(b.grade); });
  }
  // His own classes' school first, then the others. Test classes are always apart, whatever school they say they are in.
  function groups(list, own) {
    var mine = {}, out = [];
    list.classes.forEach(function (c) { if (own.indexOf(c.id) >= 0 && !c.test) mine[c.schoolId] = true; });
    list.schools.concat([{ id: '', name: 'No school set' }]).forEach(function (s) {
      var rows = list.classes.filter(function (c) { return !c.test && c.schoolId === s.id; });
      if (rows.length) out.push({ id: 's:' + s.id, name: s.name, mine: mine[s.id] === true, grades: byGrade(rows) });
    });
    out.sort(function (a, b) { return (b.mine ? 1 : 0) - (a.mine ? 1 : 0); });
    var tests = list.classes.filter(function (c) { return c.test; });
    if (tests.length) out.push({ id: 'test', name: 'Test classes', mine: false, grades: [{ grade: '', classes: tests }] });
    return out;
  }
  // What a save would change. Classes that are not in the list (not in use now) are never touched.
  function changes(list, before, after) {
    var known = {}; list.classes.forEach(function (c) { known[c.id] = c; });
    return {
      add: after.filter(function (id) { return known[id] && before.indexOf(id) < 0; }), remove: before.filter(function (id) { return known[id] && after.indexOf(id) < 0; }),
      stay: before.filter(function (id) { return known[id] && after.indexOf(id) >= 0; }), unseen: before.filter(function (id) { return !known[id]; })
    };
  }

  /* open({ api, dialog, btn, close, title, own, selected, before, done(ids, list), saveText })
   * campaign: true for the one campaign activity: only its approved classes are listed.
 * before: the classes it is in now (changing an activity), or null (a new upload: the names are confirmed when he presses Upload). */
  function open(o) {
    var el = o.api.el, wrap = el('div', { 'class': 'share' }), chosen = {};
    function ids() { return Object.keys(chosen).filter(function (k) { return chosen[k]; }); }
    o.selected.forEach(function (id) { chosen[id] = true; });
    wrap.appendChild(el('p', { 'class': 'note' }, 'Loading the classes…'));
    o.dialog(o.title, wrap, [o.btn('Cancel', 'alt', o.close)]);
    o.api.call(o.campaign ? { action: 'distribution', campaign: true } : { action: 'distribution' }).then(function (list) {
      if (!wrap.isConnected) return; // he closed it meanwhile
      if (!list || !Array.isArray(list.classes)) throw new Error('The classes could not be loaded.');
      show(list);
    }).catch(function (e) {
      if (!wrap.isConnected) return;
      wrap.textContent = ''; wrap.appendChild(el('p', { 'class': 'err' }, e.message || 'The classes could not be loaded.'));
      wrap.appendChild(o.btn('Try again', 'alt', function () { open(o); }));
    });

    function show(list) {
      var all = groups(list, o.own), known = {}, at = all.length ? all[0].id : '';
      list.classes.forEach(function (c) { known[c.id] = c; });
      var body = el('div', { 'class': 'share' }), pick = el('select', { 'aria-label': 'School' }), rows = el('div', { 'class': 'sharerows' }), sum = el('p', { 'class': 'sharesum', role: 'status' });
      all.forEach(function (g) { pick.appendChild(el('option', { value: g.id }, g.name)); });
      if (all.length > 1) body.appendChild(pick);
      body.appendChild(rows); body.appendChild(sum);
      var next = o.btn(o.before ? 'Next' : 'Use these classes', '', function () { if (o.before) review(); else o.done(ids(), list); });
      function total() {
        var n = ids().length, hidden = ids().filter(function (id) { return !known[id]; }).length;
        sum.textContent = n + (n === 1 ? ' class' : ' classes') + ' chosen (up to ' + list.maxClasses + ')' + (hidden ? ', ' + hidden + ' of them not in use now' : '');
        next.disabled = !n || n > list.maxClasses;
      }
      function check(label, on, some, change) {
        var lab = el('label'), cb = el('input', { type: 'checkbox' }); cb.checked = on; cb.indeterminate = some;
        cb.addEventListener('change', function () { change(cb.checked); }); lab.appendChild(cb); lab.appendChild(document.createTextNode(label)); return lab;
      }
      function draw() {
        rows.textContent = '';
        var g = all.filter(function (x) { return x.id === at; })[0];
        if (!g) { rows.appendChild(el('p', { 'class': 'note' }, 'There are no classes to choose from.')); total(); return; }
        g.grades.forEach(function (gr) {
          var line = el('div', { 'class': 'sharerow', role: 'group', 'aria-label': gr.grade || 'Other classes' }), on = gr.classes.filter(function (c) { return chosen[c.id]; }).length, box = el('div', { 'class': 'classes' });
          // A whole grade can be ticked at once. A whole school cannot, on purpose.
          if (gr.grade) line.appendChild(check('All ' + gr.grade, on === gr.classes.length, on > 0 && on < gr.classes.length, function (yes) { gr.classes.forEach(function (c) { chosen[c.id] = yes; }); draw(); }));
          else line.appendChild(el('b', {}, g.id === 'test' ? 'For testing' : 'Other'));
          gr.classes.forEach(function (c) { var lab = check(c.name + (c.on ? '' : ' (off)'), chosen[c.id] === true, false, function (yes) { chosen[c.id] = yes; draw(); }); lab.setAttribute('data-class', c.id); box.appendChild(lab); });
          line.appendChild(box); rows.appendChild(line);
        });
        total();
      }
      pick.addEventListener('change', function () { at = pick.value; draw(); });
      function choose() { draw(); o.dialog(o.title, body, [o.btn('Cancel', 'alt', o.close), next]); }
      function review() {
        var c = changes(list, o.before, ids());
        if (!c.add.length && !c.remove.length) { o.close(); return; }
        confirmList({ api: o.api, dialog: o.dialog, btn: o.btn, title: 'Save these classes?', list: list, add: c.add, remove: c.remove, stay: c.stay.length + c.unseen.length, back: choose, go: function () { o.done(c, list); }, goText: 'Save' });
      }
      choose();
    }
  }

  // The last look before anything is sent: every class by name.
  function confirmList(o) {
    var el = o.api.el, box = el('div', { 'class': 'share' }), known = {}, off;
    o.list.classes.forEach(function (c) { known[c.id] = c; });
    function names(title, ids, note) {
      if (!ids.length) return;
      box.appendChild(el('b', {}, title + ' (' + ids.length + ')'));
      box.appendChild(el('p', { 'class': 'sharenames' }, ids.map(function (id) { return known[id] ? known[id].name : id; }).join(' · ')));
      if (note) box.appendChild(el('p', { 'class': 'note' }, note));
    }
    names('Boys in these classes will get it', o.add);
    names('It will be taken away from', o.remove, 'Boys there will not see it any more. Their saved progress is kept.');
    if (o.stay) box.appendChild(el('p', { 'class': 'note' }, o.stay + (o.stay === 1 ? ' other class stays' : ' other classes stay') + ' as before.'));
    off = o.add.filter(function (id) { return known[id] && !known[id].on; });
    if (off.length) box.appendChild(el('p', { 'class': 'warn' }, 'Class Activities is off in ' + off.map(function (id) { return known[id].name; }).join(', ') + '. Boys there cannot open it until you turn Class Activities on for the class.'));
    o.dialog(o.title, box, [o.btn('Back', 'alt', o.back), o.btn(o.goText, '', o.go)]);
  }
  return { open: open, confirmList: confirmList, groups: groups, changes: changes };
});
