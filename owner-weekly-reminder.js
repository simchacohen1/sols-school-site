/* Owner Home: the same weekly-marks reminder Teacher Home shows (the owner is sent to this page, not Teacher Home).
   From Sunday (New York time) it lists B3 ET and B3 WT with how many of last week's three marks are sent, until all are sent.
   "Not now" hides it for today, "Done for this week" for that week. It only links to Sync to Nigri -> Weekly marks; nothing is sent here. */
(function () {
  'use strict';
  var OWNER = 'simcha5770@gmail.com';
  function nyDate() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()); }
  function lastWeekStart(iso) { var p = iso.split('-').map(Number), t = new Date(Date.UTC(p[0], p[1] - 1, p[2])); t.setUTCDate(t.getUTCDate() - t.getUTCDay() - 7); return t.toISOString().slice(0, 10); }
  function run(user) {
    // Never inside an Admin panel (Students & passcodes, Games & tools defaults load index.html?adminPage=1 in a frame): the reminder lives on Teacher Home / the front page only.
    if (/[?&]adminPage=1/.test(location.search) || window.self !== window.top) return;
    if (!user || user.emailVerified !== true || String(user.email || '').toLowerCase() !== OWNER || document.getElementById('ownerWeeklyNote')) return;
    var today = nyDate(), week = lastWeekStart(today), laterKey = 'b3-weekly-marks-later-' + today, doneKey = 'b3-weekly-marks-done-' + week;
    try { if (localStorage.getItem(laterKey) === '1' || localStorage.getItem(doneKey) === '1') return; } catch (e) {}
    var db = firebase.database(), classes = [['et', 'B3 ET'], ['wt', 'B3 WT']];
    Promise.all(classes.map(function (c) {
      return db.ref('b3Quiz/weeklyPracticeNigri/' + c[0] + '/' + week).once('value').then(function (s) {
        var v = s.val() || {}; return Object.keys(v).filter(function (k) { return v[k] && v[k].state === 'sent'; }).length;
      }).catch(function () { return 0; });
    })).then(function (sent) {
      var todo = classes.filter(function (c, i) { return sent[i] < 3; });
      if (!todo.length || document.getElementById('ownerWeeklyNote')) return;
      var box = document.createElement('div');
      box.id = 'ownerWeeklyNote'; box.setAttribute('role', 'status');
      box.style.cssText = 'max-width:760px;margin:0 auto 12px;padding:12px 16px;border-radius:18px;background:#fff7e0;border:2px solid #f59e0b;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:center;text-align:center;color:#78350f';
      var btn = 'border:0;border-radius:999px;padding:10px 16px;font:inherit;font-weight:800;cursor:pointer;background:#1f2937;color:#fff;text-decoration:none';
      var quiet = 'background:transparent;color:#78350f;text-decoration:underline;border:0;cursor:pointer;font:inherit;padding:10px 8px';
      box.innerHTML = '<b style="font-size:18px">📤 Weekly marks ready to send</b>' + todo.map(function (c) {
        var n = sent[classes.indexOf(c)];
        return '<a style="' + btn + '" href="sync-to-nigri/weekly-marks.html?class=' + c[0] + '&weeklyMarks=last">' + c[1] + (n ? ' (' + n + ' of 3 sent)' : '') + '</a>';
      }).join('') + '<button type="button" id="ownerWeeklyLater" style="' + quiet + '">Not now</button><button type="button" id="ownerWeeklyDone" style="' + quiet + '">Done for this week</button>';
      var sub = document.querySelector('.subtitle'); (sub && sub.parentNode ? sub.parentNode : document.body).insertBefore(box, sub ? sub.nextSibling : document.body.firstChild);
      function hide(k) { try { localStorage.setItem(k, '1'); } catch (e) {} box.remove(); }
      document.getElementById('ownerWeeklyLater').onclick = function () { hide(laterKey); };
      document.getElementById('ownerWeeklyDone').onclick = function () { hide(doneKey); };
    });
  }
  function start() { try { firebase.auth().onAuthStateChanged(run); } catch (e) {} }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(start, 500); }); else setTimeout(start, 500);
})();
