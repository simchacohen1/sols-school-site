/*
 * Teacher Home, while the new lock is on: one line instead of the old lock bar (owner, 22 Dec 2026).
 *     What's open now: Learning, Recess games until 10:42 AM · Change
 * The old bar (class-choice.js: Keep to schedule / Locked / Open, Close until recess, close the whole site) does nothing for the boys
 * once the new lock is on, so it is hidden then. The words are the ones of the "What's open, when" page (one-lock-editor.js).
 * The answer is the one the teacher bar already has (teacher-global-controls.js, B3TeacherOneLock): no extra calls to the server.
 */
(function (root) {
  'use strict';
  // The four groups of the lock page. This page may not load the lock's rules themselves (only the server answers), so the sorting
  // is repeated here; tests/open-now-line.test.cjs checks that it puts every item where the lock does.
  var GROUPS = [{ id: 'davening', name: 'Davening' }, { id: 'tools', name: 'Learning' }, { id: 'learning', name: 'Learning games' }, { id: 'recess', name: 'Recess games' }];
  var PLACE = { davening: 'davening', 'chayus-meter': 'davening', 'my-island': 'recess' };
  function groupOf(id, policy) {
    if (id === 'class-pointer' || policy.isTeacherOnly(id)) return '';
    return PLACE[id] || (policy.isGame(id) ? policy.groupOf(id, null, null) : 'tools');
  }
  var SHOW = 4, WAIT_MS = 10000, KEY = 'b3NewLockOn';

  function clock(ms) { return new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }); }

  // What is open, by group: [{ name, until }]. A whole group by its name, one or two items by theirs, more as "Recess games (5 of 12)".
  // until = when the first of it closes (ms), 0 = not today.
  function parts(state, policy) {
    var isOpen = function (id) { return (state.open || []).indexOf(id) !== -1; }, out = [];
    var end = function (ids) { var t = ids.map(function (id) { return Number((state.closes || {})[id]) || 0; }).filter(Boolean); return t.length ? Math.min.apply(null, t) : 0; };
    GROUPS.forEach(function (c) {
      var items = policy.ITEMS.filter(function (i) { return groupOf(i.id, policy) === c.id; }), open = items.filter(function (i) { return isOpen(i.id); });
      var name = c.name, ids = open.map(function (i) { return i.id; });
      if (!open.length) return;
      if (open.length === items.length) out.push({ name: name, until: end(ids) });
      else if (open.length > 2) out.push({ name: name + ' (' + open.length + ' of ' + items.length + ')', until: end(ids) });
      else open.forEach(function (i) { out.push({ name: i.name, until: end([i.id]) }); });
    });
    return out;
  }
  function words(state, policy) {
    if (state.emergency) return 'Nothing. The emergency lock is on.';
    var all = parts(state, policy);
    if (!all.length) return 'Nothing (only Class Pointer)';
    var list = all.slice(0, SHOW), more = all.length > SHOW ? ' +' + (all.length - SHOW) + ' more' : '';
    var till = function (ms) { return ms ? ' until ' + clock(ms) : ''; };
    if (all.every(function (p) { return p.until === all[0].until; })) return list.map(function (p) { return p.name; }).join(', ') + more + till(all[0].until);
    return list.map(function (p) { return p.name + till(p.until); }).join(', ') + more;
  }

  // Which one shows: 'on' (the line), 'off' (the old bar) or 'checking' (the line, no answer yet). No answer at all: whatever was
  // true the last time on this computer, so a slow connection never brings the old bar back while the new lock is on.
  function modeOf(state, waitedMs, lastOn) {
    if (state && state.ready) return state.on === true ? 'on' : 'off';
    if ((state && state.failed) || waitedMs > WAIT_MS) return lastOn ? 'checking' : 'off';
    return 'checking';
  }

  // Builds the line inside `host`. hrefFor(classId) = the "What's open, when" page of that class.
  function mount(host, hrefFor) {
    var doc = root.document, line = doc.createElement('p'), title = doc.createElement('b'), text = doc.createElement('span'), change = doc.createElement('a');
    line.id = 'thOpenNow'; line.className = 'th-opennow'; line.hidden = true;
    title.textContent = "What's open now:"; text.id = 'thOpenNowText'; text.setAttribute('role', 'status');
    change.id = 'thOpenNowChange'; change.textContent = 'Change'; change.title = "🔒 What's open, when";
    line.append(title, text, change); host.append(line);
    var shownFor = '', since = 0;
    function lastOn() { try { return root.localStorage.getItem(KEY) === '1'; } catch (e) { return false; } }
    // -> true while the old bar must stay hidden.
    function paint(classId) {
      if (classId !== shownFor) { shownFor = classId; since = Date.now(); }
      if (!classId) { line.hidden = true; return false; }
      var bar = root.B3TeacherOneLock, state = bar ? bar.stateFor(classId) : null, waited = Date.now() - since, mode = modeOf(state, waited, lastOn());
      if (state && state.ready) try { root.localStorage.setItem(KEY, mode === 'on' ? '1' : '0'); } catch (e) { /* private mode */ }
      line.hidden = mode === 'off';
      if (mode === 'off') return false;
      var ready = mode === 'on' && root.B3ArcadeOpen;
      var say = ready ? words(state, root.B3ArcadeOpen) : (state && state.failed) || waited > WAIT_MS ? 'Could not check. Trying again…' : 'Checking…';
      if (text.textContent !== say) text.textContent = say;
      line.setAttribute('data-state', !ready ? 'checking' : say.indexOf('Nothing') === 0 ? 'closed' : 'open');
      change.href = hrefFor(classId);
      return true;
    }
    return { paint: paint };
  }

  var api = { mount: mount, words: words, groupOf: groupOf, modeOf: modeOf };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.B3OpenNowLine = api;
})(typeof window !== 'undefined' ? window : globalThis);
