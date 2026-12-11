/* Teacher Labs in Owner Admin: a "🧪 Builder" switch on each teacher row.
 * Making a teacher a builder gives him a lab (sols.tools/labs/<lab name>) and the upload page. Turning it off hides all his
 * tools from the boys at once (they are kept; turning him back on brings them back). Only the owner / an active admin can do
 * this: the teacherLabs server function checks it. */
(function () {
  'use strict';
  var builders = null, loading = null;
  function api() { return window.B3Labs; }
  function load(force) {
    if (builders && !force) return Promise.resolve(builders);
    if (loading && !force) return loading;
    loading = api().call({ action: 'builders' }).then(function (d) { builders = d.builders || {}; loading = null; return builders; }, function (e) { loading = null; throw e; });
    return loading;
  }
  function suggest(name) {
    var words = String(name || '').toLowerCase().replace(/^(rabbi|r\.|rav|mr\.?|mrs\.?|morah)\s+/, '').match(/[a-z0-9]+/g) || [];
    return (words[words.length - 1] || 'lab').slice(0, 24);
  }
  function button(text, title) {
    var b = document.createElement('button');
    b.type = 'button'; b.textContent = text; if (title) b.title = title;
    return b;
  }
  function draw(slot, uid, name) {
    slot.textContent = '';
    if (!uid) { var s = document.createElement('small'); s.textContent = '🧪 Builder: after he signs in'; slot.appendChild(s); return; }
    var b = builders && builders[uid];
    if (b) {
      var link = document.createElement('a');
      link.href = '/labs/?lab=' + encodeURIComponent(b.lab); link.textContent = '🧪 labs/' + b.lab; link.target = '_blank'; link.rel = 'noopener';
      link.style.marginRight = '6px';
      var off = button('Turn off builder', 'His tools stay saved, but no boy can open them until you turn him back on.');
      off.setAttribute('data-lab-off', uid);
      off.addEventListener('click', function () {
        if (!confirm('Turn off the lab for ' + (name || 'this teacher') + '? His tools stay saved, but boys cannot open them.')) return;
        off.disabled = true;
        api().call({ action: 'setBuilder', uid: uid, on: false }).then(function () { return load(true); }).then(function () { draw(slot, uid, name); }, function (e) { off.disabled = false; alert(e.message || 'Could not change it.'); });
      });
      slot.appendChild(link); slot.appendChild(off);
      return;
    }
    var on = button('🧪 Make builder', 'Let him upload his own tools for his own classes.');
    on.setAttribute('data-lab-on', uid);
    on.addEventListener('click', function () {
      var lab = prompt('Lab name for ' + (name || 'this teacher') + ' (small letters, digits or dashes). His lab will be at sols.tools/labs/<name>.', suggest(name));
      if (lab === null) return;
      on.disabled = true;
      api().call({ action: 'setBuilder', uid: uid, lab: String(lab).trim().toLowerCase(), on: true }).then(function () { return load(true); }).then(function () { draw(slot, uid, name); }, function (e) { on.disabled = false; alert(e.message || 'Could not change it.'); });
    });
    slot.appendChild(on);
  }
  // container: the teacher list; opts.uidFor(inviteId) -> Promise<uid>, opts.nameFor(inviteId) -> name
  function fill(container, opts) {
    if (!container || !api()) return;
    var slots = Array.prototype.slice.call(container.querySelectorAll('[data-lab-slot]'));
    if (!slots.length) return;
    load().then(function () {
      slots.forEach(function (slot) {
        var id = slot.getAttribute('data-lab-slot');
        Promise.resolve(opts.uidFor(id)).then(function (uid) { if (slot.isConnected) draw(slot, uid, opts.nameFor(id)); }).catch(function () {});
      });
    }).catch(function () { /* not the owner / an admin: no switch */ });
  }
  window.B3LabsAdmin = { fill: fill, suggest: suggest };
})();
