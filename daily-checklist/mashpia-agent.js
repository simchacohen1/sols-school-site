/* Runs ON the Mashpia tab (inlined into the "B3 Mashpia Sync" bookmark, after mashpia-core.js).
   It waits for the Daily Checklist page (the tab that opened this one) to send the day's Yes answers, then checks the
   matching boxes in Mashpia with the teacher's own Mashpia session. No password is ever seen or stored.
   Only B3 pages may talk to it. It sends a check (mark "1") for a Yes and removes a check (mark "0") only for an explicit No (X); blank never changes anything. Block comments only. */
(function () {
  'use strict';
  var ALLOWED = ['https://fun-torah-tools-staging.web.app', 'https://funtorahtools.com', 'https://www.funtorahtools.com',
    'https://funtorahtools.org', 'https://www.funtorahtools.org', 'https://sols.tools', 'https://www.sols.tools',
    'https://simchacohen1.github.io'];
  var Core = window.B3MashpiaCore;
  if (!Core || location.hostname !== 'mashpia.com') { alert('Open this on your Mashpia page, then click the bookmark.'); return; }

  function toast(text, bad) {
    var el = document.getElementById('b3-mashpia-toast');
    if (!el) {
      el = document.createElement('div'); el.id = 'b3-mashpia-toast';
      el.style.cssText = 'position:fixed;z-index:2147483647;right:16px;bottom:16px;max-width:360px;padding:12px 16px;border-radius:10px;' +
        'font:600 14px/1.4 system-ui,sans-serif;color:#fff;box-shadow:0 4px 16px rgba(0,0,0,.3)';
      document.body.appendChild(el);
    }
    el.style.background = bad ? '#b91c1c' : '#1e7a46'; el.textContent = text; el.hidden = false;
    clearTimeout(el._t); el._t = setTimeout(function () { el.hidden = true; }, 9000);
  }

  function announce() {
    try { if (window.opener) ALLOWED.forEach(function (o) { try { window.opener.postMessage({ b3: 'mashpia-ready' }, o); } catch (e) {} }); } catch (e) {}
  }
  if (window.__b3MashpiaAgent) { announce(); toast('B3 Mashpia Sync is ready. Go back to the Daily Checklist and press Sync.'); return; }
  window.__b3MashpiaAgent = true;

  /* One request to Mashpia. A dropped connection, a 429 or a 5xx (Mashpia waking up or busy) is tried again up to 3 times
     with a short pause, so the teacher does not have to press Sync again. Real answers (including "not logged in") are never retried. */
  function post(path, body, attempt) {
    attempt = attempt || 1;
    function again(why) {
      if (attempt >= 3) throw { code: 'network', message: 'Mashpia is not answering (' + why + '). Wait a minute, then press Sync again.' };
      return new Promise(function (r) { setTimeout(r, 700 * attempt); }).then(function () { return post(path, body, attempt + 1); });
    }
    return fetch(path, { method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) {
        if (r.status === 429 || r.status >= 500) return again('error ' + r.status);
        return r.json().catch(function () { return null; }).then(function (j) { return { status: r.status, body: j }; });
      }, function () { return again('no connection'); });
  }

  function run(msg) {
    var jdn = Core.julianDay(msg.date);
    if (!jdn) return Promise.reject({ code: 'bad', message: 'Invalid date.' });
    var students = Array.isArray(msg.students) ? msg.students.slice(0, 300).map(function (s) {
      return { id: String((s && s.id) || '').slice(0, 120), name: String((s && s.name) || '').slice(0, 120), mashpiaName: String((s && s.mashpiaName) || '').slice(0, 120),
        items: (Array.isArray(s && s.items) ? s.items : []).filter(function (i) { return typeof i === 'string'; }).slice(0, 60),
        no: (Array.isArray(s && s.no) ? s.no : []).filter(function (i) { return typeof i === 'string'; }).slice(0, 60) };
    }) : [];
    return post('/api/missions/grid?action=get', { type: 'daily', date: jdn }).then(function (g) {
      var data = g.body && g.body.success === true ? g.body.data : null;
      if (!data || !Array.isArray(data.missions) || !Array.isArray(data.soldiers)) {
        throw { code: 'login', message: 'Log in to Mashpia on this tab, then click the bookmark again.' };
      }
      var items = Core.itemsFromMashpia(data.missions);   /* Mashpia is the source of the checklist items */
      var p = Core.plan(data, students), failed = {}, gids = Object.keys(p.sends);
      var jobs = [];
      gids.forEach(function (gid) { jobs.push({ gid: gid, ids: p.sends[gid], mark: '1' }); });
      Object.keys(p.clears).forEach(function (gid) { jobs.push({ gid: gid, ids: p.clears[gid], mark: '0' }); });
      var cleared = 0;
      return jobs.reduce(function (chain, j) {
        return chain.then(function () {
          return post('/api/missions/mark', { user_ids: j.ids, grid_id: +j.gid, dates: [jdn], mark: j.mark }).then(function (r) {
            var ok = r.body && r.body.success === true && r.body.data && typeof r.body.data === 'object' ? r.body.data : {};
            j.ids.forEach(function (id) { if (!(String(id) in ok)) failed[id] = 1; else if (j.mark === '0') cleared++; });
          });
        });
      }, Promise.resolve()).then(function () {
        var good = [], bad = p.notFound.slice();
        p.synced.forEach(function (s) { (failed[s.userId] ? bad : good).push(s.name); });
        return { synced: good.length, notFound: bad, unmatched: p.unmatched, candidates: p.candidates, greyed: p.greyed, missingItems: p.missingItems, items: items, pulls: p.pulls, cleared: cleared };
      });
    });
  }

  window.addEventListener('message', function (ev) {
    if (ALLOWED.indexOf(ev.origin) < 0 || !ev.data || typeof ev.data !== 'object' || !ev.source) return;
    var reply = function (m) { try { ev.source.postMessage(m, ev.origin); } catch (e) {} };
    if (ev.data.b3 === 'mashpia-ping') { reply({ b3: 'mashpia-pong' }); return; }
    if (ev.data.b3 !== 'mashpia-sync') return;
    var id = ev.data.id;
    toast('Syncing the Daily Checklist to Mashpia…');
    run(ev.data).then(function (res) {
      toast(ev.data.students && ev.data.students.length ? Core.summary(res) : 'Checklist items read from Mashpia');
      reply({ b3: 'mashpia-result', id: id, ok: true, result: res });
    }, function (err) {
      var message = (err && err.message) || 'Could not reach Mashpia right now.';
      toast(message, true);
      reply({ b3: 'mashpia-result', id: id, ok: false, code: (err && err.code) || 'error', message: message });
    });
  });

  announce();
  toast('B3 Mashpia Sync is ready. Go back to the Daily Checklist and press Sync.');
})();
