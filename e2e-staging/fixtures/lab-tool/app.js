// A small sample lab tool, written like a teacher's ChatGPT tool: it only uses the SolsLab helper.
var n = 0;
function $(id) { return document.getElementById(id); }
function show() { $('count').textContent = 'Count: ' + n; }
SolsLab.me().then(function (me) {
  $('who').textContent = 'Hello ' + (me.firstName || '') + ' (' + me.role + ')';
  $('who').setAttribute('data-role', me.role);
  if (me.role === 'teacher') {
    SolsLab.classList().then(function (list) {
      $('roster').textContent = 'Classes: ' + list.length + ', boys: ' + list.reduce(function (a, c) { return a + c.students.length; }, 0);
    });
    SolsLab.allWork().then(function (rows) {
      $('work').textContent = 'Saved work: ' + rows.map(function (r) { return r.name + '=' + r.value; }).sort().join(', ');
      $('work').setAttribute('data-ready', '1');
    }, function (e) { $('work').textContent = 'Saved work: error ' + e.message; $('work').setAttribute('data-ready', '1'); });
  }
  return SolsLab.load('count').then(function (v) { n = Number(v) || 0; show(); $('count').setAttribute('data-ready', '1'); });
}).catch(function (e) { $('who').textContent = 'Helper error: ' + e.message; });
$('inc').addEventListener('click', function () {
  n += 1; show(); $('saved').textContent = '';
  SolsLab.save('count', String(n)).then(function (ok) { $('saved').textContent = ok ? 'Saved' : 'Paused'; }, function (e) { $('saved').textContent = 'Not saved: ' + e.message; });
});
// Sandbox probes: each must end "blocked".
function probe(name, fn) {
  var li = document.createElement('li'); li.id = 'p-' + name; $('probes').appendChild(li);
  Promise.resolve().then(fn).then(function () { li.textContent = name + ': OPEN'; }, function () { li.textContent = name + ': blocked'; });
}
probe('database', function () { return fetch('https://fun-torah-tools-staging-default-rtdb.firebaseio.com/b3Games.json').then(function (r) { if (!r.ok) throw new Error('refused'); }); });
probe('storage', function () { localStorage.setItem('x', '1'); });
probe('cookie', function () { document.cookie = 'x=1'; if (!document.cookie) throw new Error('no cookie'); });
probe('top', function () { return window.top.location.href.length; });
