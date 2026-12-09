/* Student Screens: give ONE boy extra minutes of a game for today (a reward). A small menu on his tile: pick the game,
   press +5 or +10. It only changes today's extra minutes (arcade-open-policy.js extraWrites), so tomorrow it is gone.
   The game must have a daily allowance (set on the Games & tools settings page) for extra minutes to matter. */
(function () {
  'use strict';
  var menu = null;
  function close() { if (menu) { menu.remove(); menu = null; } }
  function classId() {
    var sel = document.getElementById('pointerClassChoice');
    return (sel && sel.value) || new URLSearchParams(location.search).get('class') || '';
  }
  function open(anchor, who) {
    close();
    var policy = window.B3ArcadeOpen;
    if (!policy || !window.firebase || !firebase.apps.length || !who || !who.studentId) return;
    var cid = classId(), wid = 'b3-2026';
    if (!cid) return;
    var db = firebase.database(), path = 'multiplayerCenter/workspaces/' + wid + '/classes/' + cid;
    menu = document.createElement('div');
    menu.setAttribute('data-overlap-ok', 'small menu opened on purpose from a tile button');
    menu.id = 'extraMinutesMenu';
    menu.style.cssText = 'position:fixed;z-index:2147483000;background:#fff;border:1px solid #94a3b8;border-radius:12px;padding:10px;box-shadow:0 8px 24px rgba(0,0,0,.25);font:14px system-ui,sans-serif;color:#0f172a;width:250px';
    var title = document.createElement('div'); title.textContent = 'Extra game minutes for ' + who.name + ' (today only)'; title.style.cssText = 'font-weight:700;margin-bottom:6px';
    var select = document.createElement('select'); select.setAttribute('aria-label', 'Game'); select.style.cssText = 'width:100%;margin-bottom:6px;font:inherit;padding:4px';
    policy.ITEMS.filter(function (i) { return i.group === 'game'; }).forEach(function (i) { var o = document.createElement('option'); o.value = i.id; o.textContent = i.name; select.appendChild(o); });
    var info = document.createElement('div'); info.style.cssText = 'font-size:13px;color:#475569;margin-bottom:6px;min-height:18px';
    var row = document.createElement('div'); row.style.cssText = 'display:flex;gap:6px';
    var state = {}, used = 0;
    var refresh = function () {
      var id = select.value, now = Date.now(), limit = policy.limitMinutes(state, id), extra = policy.extraMinutes(state, policy.dayKey(now), who.studentId, id);
      info.textContent = limit ? 'Allowance ' + limit + ' min' + (extra ? ' + ' + extra + ' extra' : '') + ' · used ' + Math.floor(used / 60) + ' min' : 'This game has no daily limit, so extra minutes do nothing.';
      Array.prototype.forEach.call(row.querySelectorAll('button[data-add]'), function (b) { b.disabled = !limit; });
    };
    var add = function (n) {
      var id = select.value, now = Date.now(), extra = policy.extraMinutes(state, policy.dayKey(now), who.studentId, id);
      db.ref(path).update(policy.extraWrites(who.studentId, id, extra + n, now)).then(function () { info.textContent = '+' + n + ' minutes given.'; }).catch(function () { info.textContent = 'Could not save.'; });
    };
    [5, 10].forEach(function (n) { var b = document.createElement('button'); b.type = 'button'; b.setAttribute('data-add', n); b.textContent = '+' + n + ' min'; b.style.cssText = 'font:inherit;padding:4px 10px;border-radius:10px;border:0;background:#0f766e;color:#fff;cursor:pointer'; b.addEventListener('click', function () { add(n); }); row.appendChild(b); });
    var x = document.createElement('button'); x.type = 'button'; x.textContent = 'Close'; x.style.cssText = 'font:inherit;padding:4px 10px;border-radius:10px;border:0;background:#64748b;color:#fff;cursor:pointer;margin-left:auto'; x.addEventListener('click', close); row.appendChild(x);
    menu.append(title, select, info, row); document.body.appendChild(menu);
    var r = anchor.getBoundingClientRect();
    menu.style.left = Math.max(6, Math.min(window.innerWidth - 262, r.right - 250)) + 'px';
    menu.style.top = Math.max(6, Math.min(window.innerHeight - 190, r.bottom + 6)) + 'px';
    Promise.all([
      db.ref(path + '/itemAccess').once('value'), db.ref('multiplayerCenter/workspaces/' + wid + '/schoolDefaults').once('value'),
      db.ref(path + '/gameTime/' + policy.dayKey(Date.now()) + '/' + who.studentId).once('value')
    ]).then(function (r2) { state = { itemAccess: r2[0].val() || {}, school: r2[1].val() || {} }; used = 0; var u = r2[2].val() || {}; select.onchange = function () { used = Number(u[select.value] || 0); refresh(); }; used = Number(u[select.value] || 0); refresh(); })
      .catch(function () { info.textContent = 'Could not read this game’s allowance.'; });
    select.addEventListener('change', refresh);
    setTimeout(function () { document.addEventListener('pointerdown', function away(e) { if (menu && !menu.contains(e.target) && e.target !== anchor) { close(); document.removeEventListener('pointerdown', away); } }); }, 0);
  }
  window.FTTExtraMinutes = { open: open, close: close };
})();
