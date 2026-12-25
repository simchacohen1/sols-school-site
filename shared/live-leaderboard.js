/* Live competitions: draws the leaderboard, the teacher's buttons and the boy's waiting screen (the decisions are in live-scores.js).
 * Names are always shown as text, never as HTML. */
(function () {
  'use strict';
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }

  // A leaderboard inside `box`. render(rows, myId) redraws only when something changed.
  function board(box, emptyText) {
    var list = el('ol', 'ls-list'), before = '';
    box.appendChild(list);
    return { render: function (rows, me) {
      var key = JSON.stringify([me, rows.map(function (r) { return [r.id, r.name, r.score, r.place]; })]);
      if (key === before) return;
      before = key;
      list.textContent = '';
      // A big class: two columns in a wider panel, so everyone shows at once with no scrolling.
      var many = rows.length > 10;
      list.classList.toggle('ls-many', many); box.classList.toggle('ls-wide', many);
      list.style.gridTemplateRows = many ? 'repeat(' + Math.ceil(rows.length / 2) + ',auto)' : '';
      if (!rows.length) { list.appendChild(el('li', 'ls-empty', emptyText || 'No boys yet.')); return; }
      rows.forEach(function (r) {
        var li = el('li', 'ls-row' + (r.id === me ? ' ls-me' : '') + (r.medal ? ' ls-top' : ''));
        li.appendChild(el('span', 'ls-place', r.medal || String(r.place)));
        li.appendChild(el('span', 'ls-name', r.name));
        li.appendChild(el('span', 'ls-score', String(r.score)));
        list.appendChild(li);
      });
    } };
  }

  // The teacher's panel. game = B3LiveScores.teacher(...) (set later through use()), title = the class's name.
  function teacherPanel(box, className) {
    var game = null;
    var head = el('div', 'ls-head'), names = el('div'), status = el('p', 'ls-status'), btns = el('div', 'ls-btns'), show = el('label', 'ls-show'), tick = el('input');
    names.appendChild(el('h2', '', '🏆 Competition')); names.appendChild(el('div', 'ls-class', className));
    var x = el('button', 'ls-x', '✕ End'); x.type = 'button'; x.title = 'End the competition. The boys go back to the activity.';
    head.appendChild(names); head.appendChild(x);
    function b(id, text, cls, fn) { var n = el('button', cls, text); n.type = 'button'; n.id = id; n.addEventListener('click', fn); btns.appendChild(n); return n; }
    var start = b('lsStart', '▶ Start', 'ls-go', function () { game.start(); });
    var stop = b('lsStop', '■ Stop', 'ls-stop', function () { game.stop(); });
    var reset = b('lsReset', '↺ Reset', '', function () { game.reset(); });
    x.id = 'lsEnd'; x.addEventListener('click', function () {
      if (game.view().rows.some(function (r) { return r.score > 0; }) && !window.confirm('End the competition? The scores are cleared.')) return;
      game.close();
    });
    tick.type = 'checkbox'; tick.id = 'lsShow'; tick.addEventListener('change', function () { game.show(tick.checked); });
    show.appendChild(tick); show.appendChild(document.createTextNode('Show it to the boys'));
    status.setAttribute('role', 'status');
    [head, btns, show, status].forEach(function (n) { box.appendChild(n); });
    var list = board(box, 'Boys appear here when they open this activity.');
    return {
      use: function (g) { game = g; },
      render: function (v, supported) {
        var n = v.rows.length, boys = n + (n === 1 ? ' boy' : ' boys');
        start.disabled = v.busy || v.phase === 'running' || v.phase === 'countdown';
        stop.disabled = v.busy || !(v.phase === 'running' || v.phase === 'countdown');
        reset.disabled = x.disabled = tick.disabled = v.busy;
        if (!v.busy) tick.checked = v.show;
        status.classList.toggle('ls-bad', !!v.error || supported === false);
        status.textContent = v.error || (supported === false ? 'This activity does not send scores. In Upload activity, see "How to make an activity".'
          : v.phase === 'countdown' ? 'Starting in ' + v.seconds + '…' : v.phase === 'running' ? 'Running · ' + boys : v.phase === 'ended' ? 'Stopped · ' + boys + '. Start goes on, Reset begins again.' : boys + ' ready. Press Start.');
        list.render(v.rows);
      }
    };
  }

  // The boy's side: hold = the waiting screen (the activity is hidden behind it), chip = his score, aside = the board when shown.
  function studentView(o) {
    var big = el('div', 'ls-big'), line = el('p', 'ls-line');
    o.hold.setAttribute('role', 'status'); o.hold.appendChild(big); o.hold.appendChild(line);
    o.aside.appendChild(el('h2', '', '🏆 Leaderboard'));
    var list = board(o.aside, 'No scores yet.');
    return { render: function (v) {
      var wait = v.phase === 'ready' || v.phase === 'countdown' || v.phase === 'ended';
      o.hold.hidden = !wait;
      if (o.frame) { o.frame.style.visibility = wait ? 'hidden' : ''; if (wait) o.frame.setAttribute('inert', ''); else o.frame.removeAttribute('inert'); }
      big.textContent = v.phase === 'ready' ? '🏁 Get ready!' : v.phase === 'countdown' ? String(Math.min(3, v.seconds)) : v.phase === 'ended' ? '⏱️ Stop!' : '';
      line.textContent = v.phase === 'ready' ? 'Your teacher will start the competition. Everyone begins at question 1 with 0 points.' : v.phase === 'countdown' ? 'Get ready!' : v.phase === 'ended' ? 'Your score: ' + v.score : '';
      o.chip.hidden = v.phase === 'off';
      o.chip.textContent = '⭐ ' + v.score;
      o.aside.hidden = !v.show;
      if (v.show) list.render(v.rows, v.me);
    } };
  }
  window.B3LiveLeaderboard = { board: board, teacherPanel: teacherPanel, studentView: studentView };
})();
