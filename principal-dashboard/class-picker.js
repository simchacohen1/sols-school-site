/* The principal's one class picker: a compact list, grade by grade, with a search box. The same list opens from the header of Principal Home
   and from the class button on every teacher page (teacher-global-controls.js). It only draws the classes it is given and says which one was
   picked; it reads and saves nothing. */
(function (root) {
  'use strict';
  var F = root.B3PrincipalFinder;
  /* :not(#_) makes these rules win over the toolbar's own menu styles (#fttTeacherClassMenu button). */
  var CSS = '.pcp:not(#_){width:min(620px,calc(100vw - 32px));box-sizing:border-box;padding:8px;font:15px Arial,sans-serif;color:#1e293b;text-align:left}' +
    '.pcp:not(#_) *{box-sizing:border-box}.pcp:not(#_) .pcp-find{display:block;width:100%;font:15px Arial,sans-serif;padding:9px 12px;border:1px solid #94a3b8;border-radius:9px;margin:0 0 8px;background:#fff;color:#1e293b}' +
    '.pcp:not(#_) .pcp-list{max-height:min(58vh,460px);overflow:auto}' +
    '.pcp:not(#_) .pcp-g{display:grid;grid-template-columns:84px minmax(0,1fr);gap:8px;align-items:start;padding:7px 2px;border-top:1px solid #e2e8f0}.pcp:not(#_) .pcp-g:first-child{border-top:0}' +
    '.pcp:not(#_) .pcp-g>b{font:700 13px Arial,sans-serif;color:#475569;padding-top:10px}.pcp:not(#_) .pcp-c{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px}' +
    '.pcp:not(#_) button.pcp-b{display:block;width:100%;height:auto;min-height:0;margin:0;text-align:left;border:1px solid #cbd5e1;border-radius:9px;background:#fff;color:#1e293b;padding:6px 10px;font:700 15px Arial,sans-serif;cursor:pointer;box-shadow:none}' +
    '.pcp:not(#_) button.pcp-b small{display:block;font:400 12px Arial,sans-serif;color:#475569;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.pcp:not(#_) button.pcp-b:hover{background:#f1f5f9}.pcp:not(#_) button.pcp-b[aria-checked=true]{background:#1e3a8a;border-color:#1e3a8a;color:#fff}.pcp:not(#_) button.pcp-b[aria-checked=true] small{color:#dbeafe}' +
    '.pcp:not(#_) button.pcp-all{margin:0 0 6px}.pcp:not(#_) button:focus-visible,.pcp:not(#_) input:focus-visible{outline:3px solid #60a5fa;outline-offset:1px}.pcp:not(#_) .pcp-none{padding:12px;color:#475569}';
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  function style() { if (document.getElementById('pcpStyle')) return; var s = el('style'); s.id = 'pcpStyle'; s.textContent = CSS; document.head.appendChild(s); }
  /* box: where to draw. o: {classes: [{id, name, grade, teachers}], current, all: label of the whole-school choice or '', pick(id)} */
  function fill(box, o) {
    style();
    var wrap = el('div', 'pcp'), find = el('input', 'pcp-find'), list = el('div', 'pcp-list');
    find.type = 'search'; find.placeholder = 'Type a class, grade or teacher'; find.setAttribute('aria-label', 'Find a class'); find.autocomplete = 'off';
    function button(id, name, sub, extra) {
      var b = el('button', 'pcp-b' + (extra || ''), name); b.type = 'button'; b.dataset.pickClass = id;
      b.setAttribute('role', 'menuitemradio'); b.setAttribute('aria-checked', String(id === o.current));
      if (sub) b.appendChild(el('small', '', sub));
      b.addEventListener('click', function () { o.pick(id); });
      return b;
    }
    function draw() {
      var shown = F.searchClasses(o.classes, find.value);
      list.replaceChildren();
      if (o.all && !F.norm(find.value)) list.appendChild(button('all', o.all, '', ' pcp-all'));
      F.groups(shown).forEach(function (g) {
        var row = el('div', 'pcp-g'), cells = el('div', 'pcp-c');
        row.setAttribute('role', 'group'); row.setAttribute('aria-label', g.grade);
        g.classes.forEach(function (c) { cells.appendChild(button(c.id, c.name, c.teachers.join(', '))); });
        row.append(el('b', '', g.grade), cells); list.appendChild(row);
      });
      if (!shown.length) list.appendChild(el('div', 'pcp-none', 'None of your classes matches that.'));
    }
    find.addEventListener('input', draw);
    find.addEventListener('keydown', function (e) { if (e.key !== 'Enter') return; e.preventDefault(); var only = F.searchClasses(o.classes, find.value); if (only.length === 1) o.pick(only[0].id); });
    draw(); wrap.append(find, list); box.replaceChildren(wrap);
    return find;
  }
  root.B3PrincipalClassPicker = { fill: fill };
})(window);
