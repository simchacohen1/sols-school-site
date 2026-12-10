/* Teacher "Look" picker: colour look + icon set, saved in this browser (localStorage) for now.
   After the layout rules deploy the same {colors, icons} pair can be saved with the home layout (see onChange).
   Sets data-th-colors / data-th-icons on <html> as early as possible so nothing flashes. */
(function (root) {
  'use strict';
  var KEY = 'b3.teacherHome.look.v1';
  var COLORS = ['bright', 'soft', 'calm', 'dark'];
  var ICONS = ['playful', 'clean', 'bold'];
  var COLOR_LABELS = { bright: 'Bright', soft: 'Soft', calm: 'Calm', dark: 'Dark' };
  var ICON_LABELS = { playful: 'Playful', clean: 'Clean', bold: 'Bold' };
  var DEFAULT = { colors: 'bright', icons: 'playful' };
  var listeners = [];

  function clean(o) {
    o = o || {};
    return { colors: COLORS.indexOf(o.colors) >= 0 ? o.colors : DEFAULT.colors, icons: ICONS.indexOf(o.icons) >= 0 ? o.icons : DEFAULT.icons };
  }
  function read() {
    try { return clean(JSON.parse(root.localStorage.getItem(KEY) || '{}')); } catch (e) { return clean(null); }
  }
  var look = read();

  var ICON_DIRS = { playful: 'assets/teacher-icons/', clean: 'assets/teacher-icons-clean/', bold: 'assets/teacher-icons-bold/' };
  function iconSrc(id) { return ICON_DIRS[look.icons] + id + '.webp'; }
  function refreshIcons() {
    var imgs = root.document.querySelectorAll('img[data-th-icon]');
    for (var i = 0; i < imgs.length; i++) { var want = iconSrc(imgs[i].getAttribute('data-th-icon')); if (imgs[i].getAttribute('src') !== want) imgs[i].setAttribute('src', want); }
  }
  function apply() {
    var d = root.document.documentElement;
    d.setAttribute('data-th-colors', look.colors);
    d.setAttribute('data-th-icons', look.icons);
    if (root.document.body) refreshIcons();
  }
  function save() { try { root.localStorage.setItem(KEY, JSON.stringify(look)); } catch (e) { /* private mode: the look still applies this visit */ } }
  function set(part) {
    var next = clean({ colors: part && part.colors != null ? part.colors : look.colors, icons: part && part.icons != null ? part.icons : look.icons });
    if (next.colors === look.colors && next.icons === look.icons) return look;
    look = next; save(); apply(); sync();
    listeners.forEach(function (fn) { try { fn(look); } catch (e) { /* a listener must not break the picker */ } });
    return look;
  }

  /* ---- the "🎨 Look" button + small popover ---- */
  var btn = null, pop = null;
  function el(tag, attrs, kids) {
    var n = root.document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === 'text') n.textContent = attrs[k]; else n.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { n.appendChild(c); });
    return n;
  }
  function group(title, name, values, labels) {
    var row = el('div', { class: 'th-look-row', role: 'radiogroup', 'aria-label': title });
    values.forEach(function (v) {
      var attrs = { type: 'button', class: 'th-look-opt th-look-' + name + '-' + v, role: 'radio', 'aria-checked': 'false' }; attrs['data-look-' + name] = v;
      var b = el('button', attrs, [
        el('span', { class: 'th-look-sw', 'aria-hidden': 'true' }), el('span', { class: 'th-look-nm', text: labels[v] })
      ]);
      b.addEventListener('click', function () { var p = {}; p[name] = v; set(p); });
      row.appendChild(b);
    });
    return el('div', { class: 'th-look-grp' }, [el('div', { class: 'th-look-h', text: title }), row]);
  }
  function sync() {
    if (!pop) return;
    var bs = pop.querySelectorAll('[role=radio]');
    for (var i = 0; i < bs.length; i++) {
      var on = bs[i].getAttribute('data-look-colors') === look.colors || bs[i].getAttribute('data-look-icons') === look.icons;
      bs[i].setAttribute('aria-checked', on ? 'true' : 'false');
    }
  }
  function close(focus) { if (!pop || pop.hidden) return; pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); if (focus) btn.focus(); }
  function open() { pop.hidden = false; btn.setAttribute('aria-expanded', 'true'); sync(); var first = pop.querySelector('[aria-checked=true]'); if (first) first.focus(); }
  function mount(button) {
    if (!button || btn) return;
    btn = button;
    pop = el('div', { class: 'th-look-pop', id: 'thLookPop', role: 'dialog', 'aria-label': 'Choose a look' }, [
      group('Colors', 'colors', COLORS, COLOR_LABELS), group('Icons', 'icons', ICONS, ICON_LABELS)
    ]);
    pop.hidden = true;
    root.document.body.appendChild(pop);
    btn.setAttribute('aria-haspopup', 'dialog'); btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', 'thLookPop');
    btn.addEventListener('click', function () { if (pop.hidden) open(); else close(false); });
    root.document.addEventListener('click', function (e) { if (!pop.hidden && !pop.contains(e.target) && !btn.contains(e.target)) close(false); });
    root.document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !pop.hidden) { e.preventDefault(); close(true); } });
    sync();
  }

  root.addEventListener('storage', function (e) {
    if (e.key !== KEY) return;
    var next = read(); if (next.colors === look.colors && next.icons === look.icons) return;
    look = next; apply(); sync(); listeners.forEach(function (fn) { try { fn(look); } catch (x) { /* ignore */ } });
  });

  apply();
  if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', apply);

  root.B3TeacherHomeLook = {
    KEY: KEY, COLORS: COLORS, ICONS: ICONS, get: function () { return { colors: look.colors, icons: look.icons }; },
    set: set, iconSrc: iconSrc, refreshIcons: refreshIcons, mount: mount,
    onChange: function (fn) { if (typeof fn === 'function') listeners.push(fn); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
