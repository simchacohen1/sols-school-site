/*
 * Shared teacher-only quick controls for Fun Torah Tools.
 * Loaded by firebase-config.js on existing activity pages. UI is authorized
 * via B3SiteSettings; students and student impersonation never see the tools.
 */
(function () {
  'use strict';
  if (window.__fttGlobalTeacherControls || window.self !== window.top) return;
  if (/\/preview-pr\d+\//.test(location.pathname)) return;
  window.__fttGlobalTeacherControls = true;

  var loader = document.currentScript;
  var base = new URL('./', loader && loader.src || location.href);
  // "← Back" and "🏠 Home" (back-nav.js): the same pair on every page. It sits in this bar's strip.
  if (!window.B3BackNav && !document.querySelector('script[src*="back-nav.js"]')) {
    var navScript = document.createElement('script'); navScript.src = new URL('back-nav.js?v=20261224-pair3', base).href;
    (document.head || document.documentElement).appendChild(navScript);
  }
  function navTeacher(on) { if (window.B3BackNav) window.B3BackNav.setTeacher(on); }
  var API = null, bar = null, classBtn = null, classMenu = null, select = null, lock = null, follow = null, pointer = null;
  var homeFollow = null, homePointer = null, modal = null, modalTitle = null, modalClassSelect = null;
  var accessFrame = null, followFrame = null, boysFrame = null, activePanel = '';
  // "What can the boys use?": the status next to its button ("3 open" / "All closed"), on the quick bar and the owner's home bar.
  var boysStatus = null, homeBoys = null, homeBoysStatus = null, boysSummary = null, boysStop = null, boysWatched = '';
  var classes = [], selected = '', identity = 0, authorized = false;
  var lastFollowClass = '';
  // Owner's "View as teacher" (?previewTeacher=): the bar and the lock panel show the PREVIEWED teacher's class, read-only.
  // Never the owner's own site class, never written back to it, never an editable panel. null when not previewing.
  var preview = null, boysItems = [];
  // A principal: his class list opens grade by grade with a search box (principal-dashboard/class-picker.js), and a boy named in the link is not kept in another class.
  var principal = false;
  // The class this page was opened on, and whether a live Class Pointer lesson is holding it there
  // while the shared class moved on in another tab.
  var loadedClass = '', held = false;
  // A button pressed before any class is chosen waits here ('access', 'follow'
  // or 'pointer') while the panel asks "Which class?" (issue 769).
  var pending = '', chooser = null, popoutBtn = null;
  // The class the teacher confirmed on this page's own "confirm your class"
  // screen (class-confirm-gate.js), which does not always put it in the link.
  var gateClass = '';
  var ID = /^[A-Za-z0-9_-]{1,100}$/;
  var workspace = 'b3-2026';

  function el(tag, className, content) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
  }
  function currentClass() {
    var homeSelect = document.getElementById('homeClassSelect');
    // On the owner's home bar (marked by its 🔒 button) the home page's own class picker decides.
    if (homeBoys && homeSelect && ID.test(homeSelect.value)) return homeSelect.value;
    return selected;
  }
  var POINTER_PATH = 'class-pointer-prototype/classroom.html';
  function onPointerPage() {
    return /\/class-pointer-prototype\/classroom\.html$/.test(location.pathname);
  }
  function classIsValid(id) {
    return authorized && ID.test(id) && classes.some(function(row) { return row.id === id; });
  }
  // Some pages define their own global function named open() (the Yiddish app
  // does), which replaces window.open on that page, so window.open cannot be
  // trusted here. A link click opens the tab on every page; the same target
  // name reuses the tab on repeat presses.
  function openWindow(url, name, noOpener) {
    var link = el('a');
    link.href = url; link.target = name;
    if (noOpener) link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
  }
  // Class Pointer needs screen sharing and PeerJS, so it opens in its own named
  // tab (reused on repeat clicks), never in the panel iframe.
  function openPointer() {
    var id = currentClass();
    if (onPointerPage() || !classIsValid(id)) return;
    openWindow(classUrl(POINTER_PATH, id, {dashboard:'teacher'}), isPeeking() ? 'classPointerPeek-' + id : 'classPointer');   // a peek never takes over the Class Pointer tab already open
  }
  // The class the buttons act on. Never guessed between several classes: it is
  // the class already chosen, the class named in the link (also when the page
  // adds it after loading), the class confirmed on this page's confirm screen,
  // or the teacher's only class. Otherwise ''.
  function resolveClass() {
    var id = currentClass();
    if (classIsValid(id)) return id;
    var linked = new URLSearchParams(location.search).get('class') || '';
    if (classIsValid(linked)) id = linked;
    else if (classIsValid(gateClass)) id = gateClass;
    else if (authorized && classes.length === 1) id = classes[0].id;
    else return '';
    remember(id);
    if (select) select.value = id;
    if (modalClassSelect) modalClassSelect.value = id;
    return id;
  }
  // Every button press goes through here, so a press always does something:
  // it opens its tool, or asks which class first.
  function act(which) {
    if (!authorized || !modal) return;
    if (preview) { if (which === 'boys' && selected) openPreviewBoys(); return; }   // preview: only the read-only lock view
    if (which === 'pointer' && onPointerPage()) return;
    if (!resolveClass()) { askClass(which); return; }
    if (which === 'pointer') openPointer(); else openPanel(which);
  }
  function askClass(which) {
    if (!modal.hidden && pending === which) { closePanel(); return; }
    closePanel();
    pending = which;
    modalTitle.textContent = which === 'boys' ? '🔒 What can the boys use?' : which === 'access' ? '🔑 Class Access' : which === 'follow' ? '👣 Follow the Teacher' : '👆 Class Pointer';
    accessFrame.hidden = true; followFrame.hidden = true; boysFrame.hidden = true;
    popoutBtn.hidden = true;
    if (modalClassSelect) modalClassSelect.value = '';
    chooser.replaceChildren(el('h2', '', 'Which class?'), el('p', '', 'Choose a class to continue.'));
    var last = getPreferred(), list = el('div', 'ftt-quick-classes');
    pickableClasses().forEach(function(row) {
      var btn = el('button', '', row.name + (row.id === last ? ' (last used)' : ''));
      btn.type = 'button';
      btn.addEventListener('click', function() { updatePanelClass(row.id); });
      list.appendChild(btn);
    });
    var schoolBtn = schoolToggle(function() { var w = pending; pending = null; askClass(w); });
    if (schoolBtn) list.appendChild(schoolBtn);
    chooser.appendChild(list);
    chooser.hidden = false;
    modal.hidden = false;
    var first = list.querySelector('button');
    if (first) first.focus();
  }
  function syncPointerButtons() {
    // Always shown to a signed-in teacher: with no class yet, pressing asks.
    var ok = authorized && classes.length > 0;
    if (preview) ok = false;   // a read-only preview never opens Class Pointer
    [pointer, homePointer].forEach(function(btn) {
      if (!btn) return;
      btn.hidden = !ok;
      btn.disabled = !ok;
      if (onPointerPage()) btn.setAttribute('aria-current', 'page'); else btn.removeAttribute('aria-current');
    });
  }
  function gateApi() { return window.B3ClassGate || null; }
  // The owner's class lists show only B3 ET and B3 WT; the class already chosen always stays listed.
  // Owner view only: a list shows the classes the owner teaches, with a button that reveals every school class.
  function schoolToggle(rerender) {
    var g = gateApi();
    if (!g || !g.isOwner || !g.isOwner()) return null;
    var all = g.showAllSchool();
    if (!all && pickableClasses().length >= classes.length) return null;
    var b = el('button', '', all ? 'Only my classes' : 'All school classes');
    b.type = 'button'; b.setAttribute('data-school-classes', '1');
    b.addEventListener('click', function(e) { e.stopPropagation(); g.setShowAllSchool(!all); rerender(); });
    return b;
  }
  function pickableClasses() {
    if (preview) return classes;
    var g = gateApi(); if (!g) return classes;
    var ok = g.pickable(classes.map(function(r) { return r.id; }));
    return classes.filter(function(r) { return ok.indexOf(r.id) >= 0 || r.id === selected; });
  }
  // The teacher's site-wide class (single class only; 'all' is not a class a panel can act on).
  function siteClass() {
    var g = gateApi(); if (!g) return '';
    var id = g.getSite();
    if (id === 'all') id = g.getLast();
    return classIsValid(id) ? id : '';
  }
  function getPreferred() {
    try { return localStorage.getItem('b3ControlClass') || ''; } catch (_) { return ''; }
  }
  // A choice made inside a quick panel is for that panel only. The class button
  // (switchClass) is what changes the class for the whole site.
  function remember(id) {
    selected = id;
    if (preview) return;   // a preview never changes the owner's own shared class
    if (isPeeking()) return;   // a peek is this tab's only
    try { localStorage.setItem('b3ControlClass', id); } catch (_) {}
  }
  function className(id) {
    var row = classes.find(function(c) { return c.id === id; });
    var g = gateApi();
    return g ? g.label(id, row && row.name) : (row ? row.name : String(id).toUpperCase());
  }
  // What the class button shows: the class this page is actually on.
  function pageClass() {
    var g = gateApi();
    var linked = new URLSearchParams(location.search).get('class') || '';
    var saved = g ? g.getSite() : '';
    if (g && g.effective) {
      // This page uses the class gate: a page opened by link shows the link's class (it is not the shared class),
      // otherwise the site-wide class (or what the page fell back to).
      if (!window.__b3ClassLive && classIsValid(linked)) return linked;
      if (classIsValid(saved)) return saved;
      if (saved === 'all' && g.allowAll) return 'all';
      return g.effective;
    }
    if (classIsValid(linked)) return linked;
    if (saved === 'all' || classIsValid(saved)) return saved;
    return '';
  }
  // A live Class Pointer lesson (presenting, or students sharing) never changes class because of another tab.
  function lessonIsLive() {
    try { return onPointerPage() && typeof window.__b3LessonLive === 'function' && !!window.__b3LessonLive(); } catch (_) { return false; }
  }
  // What the class tag shows: the class this page is really on (a held live lesson keeps its own class).
  function shownClass() { if (preview) return selected; return held && loadedClass ? loadedClass : pageClass(); }
  function goToClass(id) {
    var url = new URL(location.href);
    if (id === 'all') url.searchParams.delete('class'); else url.searchParams.set('class', id);
    if (url.href !== location.href) location.assign(url.href);
  }
  // The shared class changed (here or in another tab).
  function onClassChanged(e) {
    if (preview) return;   // the owner's own shared class does not move a teacher preview
    var id = e && e.detail && e.detail.id;
    // The buttons (Class Pointer, Class Access, Follow) act on the shared class: whenever it changes, here or in another tab,
    // they move to it, so Class Pointer never reopens on a class the teacher used earlier.
    var wasSelected = selected;   // what this page was on BEFORE the change: only that decides whether the page must move
    if (id && id !== 'all' && ID.test(id)) selected = id;
    if (!authorized || !id || !e.detail.remote) { syncClassButton(); return; }
    if (window.__b3ClassLive) { syncClassButton(); return; }            // Teacher Home follows live
    var same = id === loadedClass || id === wasSelected || (id === 'all' && !loadedClass);
    if (same) { held = false; syncClassButton(); return; }
    if (lessonIsLive()) { held = true; syncClassButton(); return; }       // stays on its class until the lesson ends
    if (id !== 'all' && !classIsValid(id)) return;
    goToClass(id);
  }
  // Once a held lesson has ended, follow the shared class again.
  function followAfterLesson() {
    if (!held || lessonIsLive() || !authorized) return;
    held = false;
    var now = siteClass();
    if (now && now !== loadedClass) goToClass(now); else syncClassButton();
  }
  // A class named in the page link (?class=) is this page's class only. Loading a page never
  // changes the shared class: only switchClass() (the class button) or a picker the teacher uses does.
  function adoptLinkClass() { /* intentionally does not write the shared class */ }
  // Each class has its own colour so the teacher always sees at a glance which class every page is on.
  var TONES = {et: '#1d4ed8', wt: '#15803d', all: '#334155'};
  var OTHER_TONES = ['#7e22ce', '#c2410c', '#0f766e', '#be185d', '#a16207'];
  function toneOf(id) {
    if (!id) return '#475569';
    if (TONES[id]) return TONES[id];
    var n = 0; for (var i = 0; i < id.length; i++) n += id.charCodeAt(i);
    return OTHER_TONES[n % OTHER_TONES.length];
  }
  function syncClassButton() {
    syncPeekTag(); syncPeekOptions();
    if (!classBtn) return;
    var id = shownClass(), name = id ? className(id) : 'Choose class';
    classBtn.replaceChildren(el('span', 'ftt-class-label', held ? 'LIVE LESSON' : preview ? 'PREVIEW' : 'CLASS'), el('span', 'ftt-class-name', name), el('span', 'ftt-class-caret', '▾'));
    [classBtn, bar, strip].forEach(function(n) { if (n) n.style.setProperty('--ftt-class-colour', toneOf(id)); });
    document.documentElement.setAttribute('data-b3-class', id || '');
    document.documentElement.setAttribute('data-b3-held', held ? '1' : '');
    document.documentElement.style.setProperty('--ftt-class-colour', toneOf(id));
    classBtn.title = preview ? 'Read-only preview of ' + preview.name + ': this is their class. Click to see another of their classes.' : held ? 'A live lesson is on ' + name + '. It follows the shared class when the lesson ends. Click to switch this lesson.'
      : 'Class for every teacher page. Click to switch.';
    classBtn.setAttribute('aria-label', 'Class: ' + (id ? name : 'none chosen') + '. Switch class for all teacher pages.');
  }
  // ---- Peek: this tab only looks at another class (class-confirm-gate.js keeps it per tab) ----
  var peekTag = null, peekName = null, menuOpener = null;
  function isPeeking() { var g = gateApi(); return !preview && !!(g && g.peeking && g.peeking()); }
  function canPeek() { var g = gateApi(); return authorized && !preview && !!(g && g.startPeek); }
  function classHref(id) {
    var url = new URL(location.href);
    if (!id || id === 'all') url.searchParams.delete('class'); else url.searchParams.set('class', id);
    if (principal && id !== shownClass()) ['student', 'boy', 'posuk'].forEach(function(k) { url.searchParams.delete(k); });
    return url.href;
  }
  // Moves this page to a class. A live lesson on this tab is ended properly first (never waits more than 4 seconds for it).
  function leaveTo(href) {
    var gone = false;
    function go() { if (gone) return; gone = true; if (href === location.href) location.reload(); else location.assign(href); }
    var lesson = lessonIsLive() && window.ClassPointerDashboard;
    if (!lesson || typeof lesson.end !== 'function') { go(); return; }
    setTimeout(go, 4000);
    try { Promise.resolve(lesson.end()).then(go, go); } catch (_) { go(); }
  }
  function peekAt(id) {
    closeClassMenu();
    if (!canPeek() || !classIsValid(id) || id === shownClass()) return;
    if (lessonIsLive() && !window.confirm('This ends the live lesson in this tab. Peek at ' + className(id) + '?')) return;
    if (!gateApi().startPeek(id)) return;
    held = false; selected = id;
    if (window.__b3ClassLive) { loadedClass = id; syncClassButton(); return; }
    leaveTo(classHref(id));
  }
  function backFromPeek() {
    var g = gateApi(), was = shownClass();
    closeClassMenu();
    if (!isPeeking()) { syncClassButton(); return; }
    var shared = g.getShared();
    if (shared !== was && lessonIsLive() && !window.confirm('This ends the live lesson in this tab. Go back?')) return;
    g.endPeek();
    held = false; selected = siteClass() || selected;
    if (shared && (window.__b3ClassLive || shared === was)) { loadedClass = siteClass(); syncClassButton(); return; }
    leaveTo(classHref(shared));
  }
  // "Peeking: B3 WT  [Back]" takes the place of the class picker in the page's top bar, so it needs no room of its own.
  function syncPeekTag() {
    var on = authorized && isPeeking() && !!classBtn;
    if (!on) {
      if (peekTag) peekTag.remove();
      document.documentElement.removeAttribute('data-b3-peek');
      return;
    }
    if (!peekTag) {
      peekTag = el('span'); peekTag.id = 'fttPeekTag'; peekTag.setAttribute('role', 'group'); peekTag.setAttribute('aria-label', 'Peeking at another class, in this tab only');
      peekName = el('button'); peekName.id = 'fttPeekName'; peekName.type = 'button'; peekName.setAttribute('aria-haspopup', 'menu'); peekName.setAttribute('aria-expanded', 'false');
      peekName.title = 'Only this tab is on this class. Your other tabs stay where they are. Click for another class.';
      peekName.addEventListener('click', openClassMenu);
      var back = el('button', '', '← Back'); back.id = 'fttPeekBack'; back.type = 'button'; back.title = 'Stop peeking and go back to the class your other tabs are on';
      back.addEventListener('click', backFromPeek);
      peekTag.append(el('span', 'ftt-peek-word', 'Peeking:'), peekName, back);
    }
    var name = className(shownClass() || gateApi().getSite());
    if (peekName.textContent !== name) { peekName.textContent = name; peekName.setAttribute('aria-label', 'Peeking at ' + name + '. Choose another class.'); }
    var place = (onPointerPage() && document.querySelector('.cp-topbar .pointer-class-picker')) || document.querySelector('.th-mid>.th-classpick') || classBtn;
    if (place.parentNode && peekTag.nextSibling !== place) {
      place.parentNode.insertBefore(peekTag, place);
      setTimeout(function() { window.dispatchEvent(new Event('resize')); }, 0);   // Class Pointer fits its top bar again around the tag
    }
    document.documentElement.setAttribute('data-b3-peek', '1');
  }
  // Teacher Home and Class Pointer have their own dropdown as the class picker: it gets a "Peek" group under the classes.
  var PEEK_SELECTS = ['homeClassPick', 'pointerClassChoice'], PEEK_VALUE = /^peek:/;
  function syncPeekOptions() {
    PEEK_SELECTS.forEach(function(id) {
      var sel = document.getElementById(id);
      if (!sel || sel.tagName !== 'SELECT') return;
      var old = sel.querySelector('optgroup[data-ftt-peek]'), rows = [];
      if (canPeek() && !isPeeking() && !sel.disabled) rows = Array.prototype.filter.call(sel.options, function(o) {
        return !PEEK_VALUE.test(o.value) && o.value !== sel.value && classIsValid(o.value);
      });
      var want = rows.map(function(o) { return o.value + '=' + o.textContent; }).join('|');
      if ((old ? old.getAttribute('data-ftt-peek') : '') === want) return;   // unchanged: never touch a list that may be open
      if (old) old.remove();
      if (!want) return;
      var group = el('optgroup'); group.label = '👁 Peek (this tab only)'; group.setAttribute('data-ftt-peek', want);
      rows.forEach(function(o) { var p = el('option', '', '👁 ' + o.textContent); p.value = 'peek:' + o.value; group.appendChild(p); });
      sel.appendChild(group);
    });
  }
  // Runs before the page's own "change" handlers, which must never see a Peek choice as a class.
  function onPeekPicked(e) {
    var t = e.target;
    if (!t || t.tagName !== 'SELECT' || !PEEK_VALUE.test(t.value)) return;
    e.stopImmediatePropagation(); e.preventDefault();
    var id = t.value.slice(5);
    t.value = shownClass();
    peekAt(id);
  }
  function closeClassMenu() {
    if (classMenu) classMenu.hidden = true;
    [classBtn, peekName].forEach(function(b) { if (b) b.setAttribute('aria-expanded', 'false'); });
  }
  function switchClass(id) {
    var g = gateApi();
    closeClassMenu();
    if (preview) { if (classIsValid(id)) { selected = id; loadedClass = id; syncClassButton(); syncBoysWatch(); } return; }   // preview: just look at another class of that teacher
    if (!g || (id !== 'all' && !classIsValid(id))) return;
    // Peeking: a normal pick ends the peek and is the class for every tab, also when it is the class being peeked at.
    var peeked = isPeeking(), already = id === shownClass();
    if (already && !peeked) { if (held) { held = false; syncClassButton(); } return; }
    // Switching on the live lesson's own tab is the one way to move it, and it ends that lesson.
    if (!already && lessonIsLive() && !window.confirm('This ends the live lesson. Switch to ' + className(id) + '?')) return;
    held = false;
    var href = classHref(id);   // before the shared class changes: it lets go of a boy only when the class is another one
    if (peeked) g.endPeek(true);
    g.setSite(id);
    // A page that follows the choice live (Teacher Home) does not need a reload.
    if (window.__b3ClassLive || already) { loadedClass = siteClass(); syncClassButton(); return; }
    // Class Reports changes the class where it stands, so the tool and the filters stay (class-reports/index.html).
    if (principal && id !== 'all' && typeof window.B3SwitchClassHere === 'function' && window.B3SwitchClassHere(id) === true) { loadedClass = id; syncClassButton(); return; }
    leaveTo(href);
  }
  function openClassMenu(e) {
    if (!classMenu) return;
    if (!classMenu.hidden) { closeClassMenu(); return; }
    menuOpener = isPeeking() && peekName ? peekName : classBtn;
    var g = gateApi(), current = shownClass();
    classMenu.replaceChildren();
    var shown = classes.map(function(row) { return row.id; });
    if (g && !preview) shown = g.pickable(shown);
    var list = shown.map(function(id) { return {id: id, text: className(id)}; });
    if (g && !preview && (g.allowAll || window.__b3ClassLive)) list.push({id: 'all', text: 'All classes'});
    if (principal && !preview && window.B3PrincipalClassPicker) {
      openPrincipalMenu(current, list.some(function(i) { return i.id === 'all'; }));
      return;
    }
    list.forEach(function(item) {
      var b = el('button', '', item.text + (item.id === current ? ' ✓' : ''));
      b.type = 'button'; b.setAttribute('role', 'menuitemradio'); b.setAttribute('aria-checked', String(item.id === current));
      b.addEventListener('click', function() { switchClass(item.id); });
      if (!canPeek() || item.id === 'all' || item.id === current || list.length < 2) { classMenu.appendChild(b); return; }
      var row = el('div', 'ftt-class-row'), p = el('button', 'ftt-class-peek', '👁 Peek');
      row.setAttribute('role', 'none');
      p.type = 'button'; p.setAttribute('role', 'menuitem'); p.title = 'Look at ' + item.text + ' in this tab only. Your other tabs stay where they are.';
      p.setAttribute('aria-label', 'Peek at ' + item.text + ' in this tab only'); p.setAttribute('data-peek-class', item.id);
      p.addEventListener('click', function() { peekAt(item.id); });
      row.append(b, p); classMenu.appendChild(row);
    });
    if (classMenu.querySelector('.ftt-class-peek')) classMenu.appendChild(el('div', 'ftt-class-note', 'Pick a class: all your tabs switch. Peek: only this tab.'));
    var school = schoolToggle(function() { closeClassMenu(); openClassMenu(); });
    if (school) classMenu.appendChild(school);
    showClassMenu();
    var first = classMenu.querySelector('button'); if (first) first.focus();
  }
  function openPrincipalMenu(current, all) {
    var find = window.B3PrincipalClassPicker.fill(classMenu, {classes: classes.map(function(row) { return {id: row.id, name: className(row.id), grade: row.grade, teachers: row.teachers || []}; }), current: current, all: all ? 'All classes' : '', pick: switchClass});
    showClassMenu(); find.focus();
  }
  function showClassMenu() {
    var r = menuOpener.getBoundingClientRect();
    classMenu.hidden = false;
    classMenu.style.top = Math.round(r.bottom + 6) + 'px';
    classMenu.style.left = Math.round(Math.max(8, Math.min(r.left, window.innerWidth - classMenu.offsetWidth - 8))) + 'px';
    menuOpener.setAttribute('aria-expanded', 'true');
  }
  function chosenLabel() {
    return className(currentClass());
  }
  function classUrl(path, classId, options) {
    var url = new URL(path, base);
    url.searchParams.set('class', classId);
    Object.keys(options || {}).forEach(function(key) { url.searchParams.set(key, options[key]); });
    return url.href;
  }
  var boysSpin = null, boysSpinTimer = 0;
  function setBoysLoading(on) {
    clearTimeout(boysSpinTimer);
    if (boysSpin) boysSpin.hidden = !on;
    if (boysFrame) boysFrame.style.opacity = on ? '0' : '';
    if (on) boysSpinTimer = setTimeout(function() { setBoysLoading(false); }, 12000);   // never stuck on the spinner
  }
  function applySource(frame, src) {
    if (frame.getAttribute('src') !== src) frame.setAttribute('src', src);
  }
  function closePanel() {
    if (!modal) return;
    modal.hidden = true;
    if (activePanel === 'boys' && boysFrame) { boysFrame.removeAttribute('src'); setBoysLoading(false); }   // reopening shows a fresh panel
    if (activePanel === 'boys' && oneLockOn() && oneLock.watch) oneLock.watch.refresh();   // he may have just opened or closed something
    activePanel = '';
    pending = '';
    if (chooser) chooser.hidden = true;
    if (follow) follow.setAttribute('aria-expanded', 'false');
    if (homeFollow) homeFollow.setAttribute('aria-expanded', 'false');
    if (lock) lock.setAttribute('aria-expanded', 'false');
    if (homeBoys) homeBoys.setAttribute('aria-expanded', 'false');
  }
  function updatePanelClass(id) {
    if (!classes.some(function(row) { return row.id === id; })) return;
    remember(id);
    if (select) select.value = id;
    syncPointerButtons();
    if (modalClassSelect) modalClassSelect.value = id;
    if (pending) {
      // The class was just chosen for a waiting button press: carry it out.
      var waiting = pending;
      closePanel();
      if (waiting === 'pointer') openPointer(); else openPanel(waiting);
      return;
    }
    if (!modal || modal.hidden || !activePanel) return;
    var which = activePanel;
    activePanel = '';
    openPanel(which);
  }
  function openPanel(which) {
    var id = currentClass();
    if (!authorized || !ID.test(id) || !classes.some(function(row) { return row.id === id; })) return;
    if (!modal) return;
    if (!modal.hidden && activePanel === which) { closePanel(); return; }
    activePanel = which;
    pending = '';
    if (chooser) chooser.hidden = true;
    if (popoutBtn) popoutBtn.hidden = false;
    modal.hidden = false;
    modalTitle.textContent = which === 'boys' ? (oneLockOn() ? "🔒 What's open, when" : '🔒 What can the boys use?') : which === 'access' ? '🔑 Class Access' : '👣 Follow the Teacher';
    if (modalClassSelect) modalClassSelect.value = id;
    accessFrame.hidden = which !== 'access';
    followFrame.hidden = which !== 'follow';
    boysFrame.hidden = which !== 'boys';
    if (which !== 'boys') setBoysLoading(false);
    if (which === 'boys' && oneLockOn()) {
      setBoysLoading(false);
      applySource(boysFrame, classUrl('one-lock.html', id, {embed:'1', tab:'now'}));   // the one lock: the class's page, on ⚡ Open now
    } else if (which === 'boys') {
      var boysSrc = classUrl('multiplayer/index.html', id, {embed:'boys-panel'});
      if (boysFrame.getAttribute('src') !== boysSrc) setBoysLoading(true);   // hidden behind a spinner until the panel says it is drawn
      applySource(boysFrame, boysSrc);   // the one open/close panel, same as Multiplayer Center
    } else if (which === 'access') {
      applySource(accessFrame, classUrl('admin.html', id, {tab:'access',embed:'1'}));   // the one Class Access panel
    } else {
      // Keep an already-running Follow session alive while its panel is closed.
      // Changing class is intentional: its original controller stops on unload.
      if (lastFollowClass !== id) {
        applySource(followFrame, classUrl('follow-teacher/teacher.html', id, {embed:'1'}));
        lastFollowClass = id;
      }
    }
    if (follow) follow.setAttribute('aria-expanded', String(which === 'follow'));
    if (homeFollow) homeFollow.setAttribute('aria-expanded', String(which === 'follow'));
    if (lock) lock.setAttribute('aria-expanded', String(which === 'boys'));
    if (homeBoys) homeBoys.setAttribute('aria-expanded', String(which === 'boys'));
  }
  // ---- The status next to the button ----
  // THE ONE LOCK (docs/ONE-LOCK-PLAN.md, step 6): once the owner's switch is on, the button opens "What's open, when" for the class
  // (with ⚡ Open now) and the line next to it says what is open right now and until when: the server's answer for the class.
  var oneLock = { id: '', watch: null, state: null };
  function oneLockOn() { return !!(oneLock.state && oneLock.state.ready && oneLock.state.on === true && oneLock.id === boysWatched); }
  // Teacher Home's "What's open now" line uses this same answer (shared/open-now-line.js), so it needs no calls of its own.
  window.B3TeacherOneLock = { stateFor: function (id) { return id && oneLock.id === id ? oneLock.state : null; } };
  function oneLockText() {
    var st = oneLock.state, c = window.B3OneLockClient, p = window.B3ArcadeOpen;
    if (st.emergency) return 'Everything closed (emergency)';
    var openIds = (st.open || []).filter(function (i) { return i !== 'class-pointer' && i !== 'multiplayer-center'; });
    if (!openIds.length) return 'Nothing open now';
    var nameOf = function (i) { var it = p && p.ITEMS.filter(function (x) { return x.id === i; })[0]; return it ? it.name : i; };
    var ends = openIds.map(function (i) { return Number(st.closes && st.closes[i]) || 0; }).filter(Boolean).sort(function (a, b) { return a - b; })[0];
    var names = openIds.length > 2 ? openIds.slice(0, 2).map(nameOf).join(', ') + ' +' + (openIds.length - 2) : openIds.map(nameOf).join(', ');
    return 'Open: ' + names + (ends && c ? ' ' + c.untilText(ends) : '');
  }
  function syncOneLockWatch(id) {
    if (oneLock.id === id) return;
    if (oneLock.watch && oneLock.watch.stop) oneLock.watch.stop();
    oneLock = { id: id, watch: null, state: null };
    var auth = window.firebase && window.firebase.auth && window.firebase.auth();
    if (!id || !window.B3OneLockClient || !auth || !auth.currentUser) { oneLock.id = ''; return; }
    oneLock.watch = window.B3OneLockClient.watch({ classId: id,
      token: function () { var u = auth.currentUser; return u ? u.getIdToken() : Promise.resolve(''); },
      onChange: function (st) { if (oneLock.id !== id) return; oneLock.state = st; paintBoysStatus(); window.dispatchEvent(new Event('b3-teacher-one-lock')); } });
  }
  function paintBoysStatus() {
    var one = oneLockOn();
    var text = one ? oneLockText() : boysSummary ? boysSummary.text : '';
    [boysStatus, homeBoysStatus].forEach(function(node) {
      if (!node) return;
      // In the strip its place is kept (empty) while the count of a chosen class is on its way.
      var waiting = !text && node === boysStatus && authorized && classIsValid(currentClass()) && node.parentNode && node.parentNode.parentNode === strip;
      node.setAttribute('data-waiting', waiting ? '1' : '');
      node.textContent = text; node.hidden = !text && !waiting;
      node.setAttribute('data-open', one ? String(text.indexOf('Open:') === 0) : boysSummary ? String(boysSummary.open) : '');
    });
    var title = (one ? "What's open, when, and ⚡ Open now" : 'What can the boys use? Open or close tools and games') + (text ? ' (' + text + ')' : '');
    [lock, homeBoys].forEach(function(node) { if (node) { node.title = title; node.setAttribute('aria-label', title); node.textContent = '🔒'; } });
  }
  // Follows the selected class: one listener, restarted when the class changes.
  function syncBoysWatch() {
    var id = authorized ? currentClass() : '';
    if (!classIsValid(id)) id = '';
    if (id === boysWatched) { if (id && oneLock.id !== id) syncOneLockWatch(id); return; }
    if (boysStop) { boysStop(); boysStop = null; }
    boysWatched = id; boysSummary = null; paintBoysStatus();
    syncOneLockWatch(id);
    if (!id) return;
    if (!window.B3BoysPanelStatus || !window.B3ArcadeOpen || !window.B3ClassDay || !window.B3LockAllowCore || !window.firebase) { boysWatched = ''; return; }   // scripts still loading: try again
    try {
      boysStop = window.B3BoysPanelStatus.watch(firebase.database(), window.B3ArcadeOpen, workspace, id, function(summary, items) {
        if (id !== boysWatched) return;
        boysSummary = summary; boysItems = items || []; paintBoysStatus();
        if (preview && modal && !modal.hidden && activePanel === 'boys-readonly') renderPreviewBoys();
      });
    } catch (e) { boysWatched = ''; }
  }
  // ---- Where the quick buttons sit ----
  // They never float over a page. On the Class Pointer page they live inside its dark top bar. Everywhere else they sit in
  // their own reserved strip at the very top of the page (in the page flow, so the page's content starts below it and
  // nothing can end up underneath them).
  var strip = null, timerSlot = null;
  function placeInStrip() {
    if (!bar || bar.classList.contains('docked')) return;
    // A page can reserve its own spot for the buttons (Teacher Home puts them in its top bar): no strip then.
    var host = document.getElementById('fttQuickHost');
    if (host) {
      bar.classList.add('inhost');
      if (bar.parentNode !== host) host.appendChild(bar);
      if (strip && strip.parentNode) strip.parentNode.removeChild(strip);
      return;
    }
    if (!strip) { strip = el('div'); strip.id = 'fttTeacherQuickStrip'; }
    if (bar.parentNode !== strip) strip.appendChild(bar);
    if (strip.parentNode !== document.body || document.body.firstChild !== strip) document.body.insertBefore(strip, document.body.firstChild);
    // ← Back and 🏠 Home share this one row (back-nav.js puts them at its left).
    if (window.B3BackNav) window.B3BackNav.place();
  }
  function dock() {
    if (!bar || location.pathname.slice(-38)!=='class-pointer-prototype/classroom.html') return;
    var top = document.querySelector('.cp-topbar');
    if (!top) return;
    if (bar.parentNode !== top) {
      var spacer = top.querySelector('.cp-topbar-spacer');
      top.insertBefore(bar, spacer || top.children[1] || null);
      bar.classList.add('docked'); document.body.classList.add('ftt-quick-docked');
      if (strip && strip.parentNode) strip.parentNode.removeChild(strip);
    }
  }
  // The ⏱ class timer button (class-timer-teacher.js), just before 👆 in the bar. Hidden while previewing another teacher.
  function attachClassTimer() {
    var go = function () {
      if (!window.FTTClassTimerTeacher || !bar) return;
      window.FTTClassTimerTeacher.attach(bar, pointer, {
        base: base,
        currentClass: function () { var id = currentClass(); return !preview && classIsValid(id) ? id : ''; },
        className: className,
        workspace: function () { return workspace; },
        isPreview: function () { return !!preview; },
        // No class chosen yet: open the class menu (after this click has finished, so it does not close it again).
        askClass: function () { setTimeout(function () { if (classBtn && classMenu && classMenu.hidden) classBtn.click(); }, 0); }
      });
    };
    if (window.FTTClassTimerTeacher) { go(); return; }
    var s = el('script'); s.src = new URL('class-timer-teacher.js?v=20261215-timer2', base).href;
    s.onload = go; s.onerror = function () { if (timerSlot) timerSlot.remove(); };
    document.head.appendChild(s);
  }
  // On a tool's teacher page: "▶ Play" opens the boys' page of that tool for this class, as a teacher demo (nothing counts).
  var playDemo = null;
  function attachPlayDemo() {
    if (!/\/teacher\.html$/.test(location.pathname)) return;
    var go = function () {
      var R = window.B3HomeToolRegistry, path = location.pathname, page = '';
      if (/\/assignment-center\/teacher\.html$/.test(path)) page = 'assignment-center/student.html';
      else if (R) R.groups.forEach(function (g) { g.tiles.forEach(function (t) {
        var own = String(t.teacherHref || '').split('?')[0];
        if (!page && own && own !== t.href.split('?')[0] && path.slice(-own.length - 1) === '/' + own) page = t.href;
      }); });
      if (!page || playDemo) return;
      playDemo = el('a', '', '▶ Play'); playDemo.id = 'fttPlayDemo'; playDemo.target = '_blank'; playDemo.rel = 'noopener';
      playDemo.title = 'Play this yourself to show the class. Nothing counts for any boy.';
      playDemo.href = classUrl(page, currentClass());
      playDemo.style.cssText = 'flex:none;padding:7px 12px;border-radius:999px;background:#fef3c7;color:#92400e;border:1px solid #fcd34d;font:800 13px Arial,sans-serif;text-decoration:none;white-space:nowrap';
      playDemo.addEventListener('click', function () { playDemo.href = classUrl(page, currentClass()); });
      bar.appendChild(playDemo);
    };
    if (window.B3HomeToolRegistry) { go(); return; }
    var s = el('script'); s.src = new URL('shared/home-tool-registry.js?v=20261221-chazara1', base).href; s.onload = go; document.head.appendChild(s);
  }
  function setupUi() {
    if (bar) return;
    var style = el('style');
    style.textContent = [
      '#fttTeacherQuickStrip{display:flex;justify-content:center;align-items:center;box-sizing:border-box;width:100%;min-height:52px;padding:6px 200px;position:relative;z-index:99980;pointer-events:none}',
      '#fttTeacherQuickStrip>*{pointer-events:auto}',
      '#fttTeacherQuickStrip:has(#fttTeacherQuickBar[hidden]){display:none}',
      '#fttTeacherQuickStrip #b3BackNav{position:absolute;left:10px;top:50%;transform:translateY(-50%)}',
      '@media print{#fttTeacherQuickStrip{display:none!important}}',
      '#fttTeacherQuickBar{position:static;display:flex;align-items:center;gap:6px;background:#fff;border:1px solid #dbe3ef;padding:5px 8px 5px 10px;border-radius:999px;box-shadow:0 2px 8px #0f172a1f;font:700 14px Arial,sans-serif;color:#1e293b;max-width:100%}',
      '#fttTeacherQuickBar[hidden],#fttTeacherQuickModal[hidden]{display:none!important}',
      '#fttTeacherQuickBar.inhost{position:static;background:transparent;border:0;box-shadow:none;padding:0;gap:6px;max-width:none;flex:none}',
      '#fttQuickHost #fttTeacherClassBtn{display:none}',
      '#fttTeacherQuickBar.docked{position:static;background:transparent;border:0;box-shadow:none;padding:0;gap:6px;max-width:none;flex:none}',
      '#fttTeacherQuickBar.docked{gap:4px}#fttTeacherQuickBar.docked button{width:30px;height:30px;font-size:16px}',
      'body.teacher-view.ftt-quick-docked .cp-topbar.cp-topbar{gap:4px}body.ftt-quick-docked .cp-topbar .cp-topbar-btn,body.ftt-quick-docked .cp-topbar .cp-share-state{padding-left:10px;padding-right:10px}',
      // The picker's word "Class" is spelled out by its aria-label; hiding it gives the three buttons their room in the bar.
      'body.ftt-quick-docked .cp-topbar .pointer-class-picker{font-size:0;gap:0}body.ftt-quick-docked .cp-topbar .pointer-class-picker select{font-size:14px}',
      '#fttTeacherQuickBar.docked button{background:#ffffff26;color:#fff}',
      '#fttTeacherQuickBar.docked #fttTeacherQuickLock{background:#1f2937;box-shadow:0 0 0 1px #ffffff66}',
      '#fttTeacherQuickBar.docked button[aria-expanded=true],#fttTeacherQuickBar.docked button[aria-current=page]{background:#dbeafe;color:#1e3a8a}',
      '#fttTeacherQuickBar label{font-size:13px;font-weight:800}',
      '.ftt-boys-status{font:800 12px Arial,sans-serif;white-space:nowrap;padding:3px 8px;border-radius:999px;background:#e2e8f0;color:#334155}.ftt-boys-status[data-open]:not([data-open="0"]):not([data-open=""]){background:#dcfce7;color:#166534}.ftt-boys-status[hidden]{display:none}',
      '#fttTeacherQuickBar.docked .ftt-boys-status{background:#ffffff26;color:#fff}',
      // The bar is centered: what joins it late (the ⏱ button, the open count) has its place from the start, so 🔒 never slides away under a click.
      '.ftt-timer-slot{display:none}',
      '#fttTeacherQuickStrip .ftt-timer-slot{display:block;flex:none;width:34px;height:34px}',
      '#fttTeacherQuickStrip #fttTeacherQuickBar:has(#fttTeacherQuickTimer) .ftt-timer-slot{display:none}',
      '#fttTeacherQuickStrip .ftt-boys-status{box-sizing:border-box;min-width:84px;text-align:center}',
      '#fttTeacherQuickStrip .ftt-boys-status[data-waiting="1"]{visibility:hidden}',
      '@media(max-width:620px){.ftt-boys-status{display:none}}',
      // The big class tag: its own colour per class (ET blue, WT green, others their own), one tap to switch.
      'body button#fttTeacherClassBtn{width:auto;height:42px;padding:0 16px;display:inline-flex;align-items:center;gap:9px;background:var(--ftt-class-colour,#475569);color:#fff;font:800 22px Arial,sans-serif;white-space:nowrap;border-radius:999px;box-shadow:0 2px 6px #0f172a40}',
      'body #fttTeacherQuickBar button#fttTeacherClassBtn[aria-expanded=true]{background:var(--ftt-class-colour,#475569)}',   // readable while its menu is open
      'body button#fttTeacherClassBtn .ftt-class-label{font:800 11px Arial,sans-serif;letter-spacing:.08em;opacity:.9}',
      'body button#fttTeacherClassBtn .ftt-class-caret{font-size:15px;opacity:.9}',
      'body #fttTeacherQuickBar.docked #fttTeacherClassBtn{background:var(--ftt-class-colour,#475569);height:34px;font-size:17px;padding:0 12px;box-shadow:0 0 0 2px #ffffffaa}',
      'body #fttTeacherQuickBar.docked #fttTeacherClassBtn .ftt-class-label{display:none}',
      '#homeClassBar:has(#fttHomeBoysBtn) #homeClassLock{display:none}',
      '#homeClassBar:has(#fttTeacherClassBtn) label[for=homeClassSelect],#homeClassBar:has(#fttTeacherClassBtn) #homeClassSelect{display:none}',
      '#fttTeacherQuickStrip{border-bottom:4px solid var(--ftt-class-colour,transparent)}',
      '@media(max-width:620px){body button#fttTeacherClassBtn{font-size:18px;padding:0 12px}body button#fttTeacherClassBtn .ftt-class-label{display:none}}',
      '#fttTeacherClassMenu{position:fixed;z-index:100400;min-width:170px;max-height:70vh;overflow:auto;background:#fff;border-radius:14px;box-shadow:0 12px 36px #0f172a40;padding:6px;display:flex;flex-direction:column;gap:2px;font-family:Arial,sans-serif}',
      '#fttTeacherClassMenu[hidden]{display:none!important}',
      '#fttTeacherClassMenu button{width:auto;height:auto;border:0;background:#fff;color:#1e293b;text-align:left;padding:10px 12px;border-radius:9px;font:700 15px Arial;cursor:pointer;display:block}',
      '#fttTeacherClassMenu button:hover,#fttTeacherClassMenu button:focus-visible,#fttTeacherClassMenu button[aria-checked=true]{background:#e0f2fe;outline:none}',
      '#fttTeacherClassMenu .ftt-class-row{display:flex;align-items:stretch;gap:6px}#fttTeacherClassMenu .ftt-class-row>button:first-child{flex:1 1 auto}',
      '#fttTeacherClassMenu .ftt-class-row>.ftt-class-peek{flex:none;border:1px solid #d97706;background:#fffbeb;color:#78350f;font-size:13px;padding:8px 10px}#fttTeacherClassMenu .ftt-class-row>.ftt-class-peek:hover,#fttTeacherClassMenu .ftt-class-row>.ftt-class-peek:focus-visible{background:#fde68a}',
      '#fttTeacherClassMenu .ftt-class-note{max-width:250px;padding:6px 12px 4px;border-top:1px solid #e2e8f0;color:#475569;font:400 12px Arial,sans-serif}',
      // "Peeking: B3 WT [Back]": amber and dashed, in the place of the class picker while this tab peeks.
      'html[data-b3-peek="1"] #fttTeacherClassBtn,html[data-b3-peek="1"] .th-mid>.th-classpick,html[data-b3-peek="1"] body .cp-topbar .pointer-class-picker{display:none!important}',
      '#fttPeekTag{display:inline-flex;align-items:center;gap:7px;box-sizing:border-box;min-width:0;max-width:100%;padding:3px 4px 3px 12px;border:2px dashed #d97706;border-radius:999px;background:#fffbeb;color:#78350f;font:800 16px Arial,sans-serif;white-space:nowrap}',
      '#fttPeekTag #fttPeekName,#fttPeekTag #fttPeekBack{display:block;width:auto;height:32px;min-height:0;margin:0;padding:0 12px;border:0;border-radius:999px;font:800 16px Arial,sans-serif;white-space:nowrap;cursor:pointer;color:#fff}',
      '#fttPeekTag #fttPeekName{flex:0 1 auto;min-width:56px;max-width:260px;overflow:hidden;text-overflow:ellipsis;background:var(--ftt-class-colour,#475569)}#fttPeekTag #fttPeekBack{flex:none;background:#78350f}',
      '#fttPeekTag button:focus-visible{outline:3px solid #2563eb;outline-offset:2px}',
      '.cp-topbar #fttPeekTag{gap:4px;padding:2px 3px 2px 7px;font-size:12px}.cp-topbar #fttPeekTag #fttPeekName,.cp-topbar #fttPeekTag #fttPeekBack{height:28px;padding:0 8px;font-size:12px}.cp-topbar #fttPeekTag #fttPeekName{max-width:110px}',
      '@media(max-width:1600px){html[data-b3-peek="1"] .csw-long,html[data-b3-peek="1"] .csw-sub{display:none}.th-mid #fttPeekTag{font-size:14px;padding-left:9px;gap:5px}.th-mid #fttPeekTag button{font-size:14px!important;padding:0 10px!important}.th-mid #fttPeekTag #fttPeekName{max-width:140px}html[data-b3-peek="1"] .th-mid .ftt-boys-status{display:none}}',
      // The tag is wider than the class box it replaces: on smaller screens the bar gives up words, never a button.
      '@media(max-width:1600px) and (min-width:761px){html[data-b3-peek="1"] .th-actions .th-btn{font-size:0;gap:0;padding:7px 9px}html[data-b3-peek="1"] .th-actions .th-btn>span[aria-hidden]{font-size:18px}}',
      '@media(max-width:1600px){html[data-b3-peek="1"] .cp-topbar .cp-topbar-title h1{display:none}}@media(max-width:1100px){.cp-topbar #fttPeekTag #fttPeekName{max-width:72px}}',
      '#fttTeacherQuickBar select{max-width:170px;min-width:130px;border:1px solid #cbd5e1;border-radius:999px;padding:6px 10px;color:#1e293b;background:#fff;font:700 14px Arial}',
      '#fttTeacherQuickBar button,.ftt-home-follow{border:0;border-radius:999px;width:34px;height:34px;padding:0;background:#f0ebff;color:#5c4592;font:800 18px Arial;cursor:pointer;white-space:nowrap;display:inline-grid;place-items:center}',
      '#fttTeacherQuickBar #fttTeacherQuickLock{background:#1f2937;color:white}',
      '#fttTeacherQuickBar button:focus-visible,.ftt-home-follow:focus-visible{outline:3px solid #2563eb;outline-offset:2px}',
      '#fttTeacherQuickBar button[aria-expanded=true],.ftt-home-follow[aria-expanded=true],#fttTeacherQuickBar button[aria-current=page],.ftt-home-follow[aria-current=page]{background:#dbeafe}',
      '#fttTeacherQuickBar button[hidden],.ftt-home-follow[hidden]{display:none!important}',
      '#fttTeacherQuickBar button[aria-current=page],.ftt-home-follow[aria-current=page]{cursor:default}',
      '.ftt-home-follow{font-size:18px!important;padding:5px 9px!important;border-radius:999px!important}',
      '#fttTeacherQuickModal{position:fixed;inset:0;z-index:2147483647;background:#0f172a80;display:flex;align-items:center;justify-content:center;padding:12px;font-family:Arial,sans-serif}',
      '#fttTeacherQuickModal .ftt-quick-card{background:#fff;color:#1e293b;border-radius:18px;width:min(980px,100%);height:min(88vh,840px);display:flex;flex-direction:column;overflow:hidden;box-shadow:0 18px 65px #0005}',
      '#fttTeacherQuickModal .ftt-quick-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 16px;background:#f8fafc;border-bottom:1px solid #cbd5e1;font-weight:900}',
      '#fttTeacherQuickModal .ftt-quick-actions{display:flex;gap:7px;align-items:center;flex-wrap:wrap}',
      '#fttTeacherQuickModal .ftt-quick-close,#fttTeacherQuickModal .ftt-quick-popout{padding:8px 12px;border:1px solid #cbd5e1;background:#fff;border-radius:9px;font:700 13px Arial;color:#1e293b;cursor:pointer}',
      '#fttTeacherQuickModal iframe{width:100%;flex:1;min-height:0;border:0;background:#fff}',
      '#fttTeacherQuickModal iframe[hidden]{display:none!important}',
      '#fttTeacherQuickModal .ftt-quick-choose{flex:1;overflow:auto;padding:28px 18px;text-align:center}',
      '#fttTeacherQuickModal .ftt-quick-choose[hidden],#fttTeacherQuickModal .ftt-quick-popout[hidden]{display:none!important}',
      '#fttTeacherQuickModal .ftt-quick-choose h2{margin:0 0 6px;font:900 24px Arial,sans-serif}',
      '#fttTeacherQuickModal .ftt-quick-choose p{margin:0 0 18px;color:#475569;font:400 16px Arial,sans-serif}',
      '#fttTeacherQuickModal .ftt-quick-classes{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;max-width:640px;margin:0 auto}',
      '#fttTeacherQuickModal .ftt-quick-classes button{min-width:150px;padding:14px 18px;border:2px solid #1d4ed8;border-radius:12px;background:#fff;color:#1d4ed8;font:700 17px Arial,sans-serif;cursor:pointer}',
      '#fttTeacherQuickModal .ftt-quick-classes button:hover,#fttTeacherQuickModal .ftt-quick-classes button:focus-visible{background:#1d4ed8;color:#fff}',
      '@media(max-width:900px){#fttTeacherQuickStrip{padding-left:12px;padding-right:12px;justify-content:flex-end;flex-wrap:wrap;gap:6px}#fttTeacherQuickStrip #b3BackNav{position:static;transform:none;margin-right:auto}}@media(max-width:620px){#fttTeacherQuickBar label{display:block}#fttTeacherQuickBar select{min-width:100px}#fttTeacherQuickBar button{padding:0;font-size:18px}#fttTeacherQuickModal{padding:0}#fttTeacherQuickModal .ftt-quick-card{width:100%;height:100%;border-radius:0}}'
    ].join('\n');
    document.head.appendChild(style);

    bar = el('nav'); bar.id = 'fttTeacherQuickBar'; bar.hidden = true;
    bar.setAttribute('aria-label', 'Teacher class, lock and Class Pointer controls');
    var label = el('label', '', 'Class'); label.htmlFor = 'fttTeacherQuickClass';
    select = el('select'); select.id = 'fttTeacherQuickClass'; select.setAttribute('aria-label','Teaching class');
    lock = el('button', '', '🔒'); lock.id='fttTeacherQuickLock'; lock.setAttribute('aria-label','What can the boys use? Open or close tools and games'); lock.type = 'button'; lock.title = 'What can the boys use? Open or close tools and games'; lock.setAttribute('aria-expanded','false');
    boysStatus = el('span','ftt-boys-status'); boysStatus.id = 'fttBoysStatus'; boysStatus.hidden = true; boysStatus.setAttribute('role','status'); boysStatus.setAttribute('aria-live','polite');
    // The old 👣 Follow the Teacher button is no longer in the bar (2026-12-12; Teacher Labs has the new "Follow me").
    // Its panel code below stays for now; the button is built but never added to the page, so nothing shows it.
    follow = el('button', '', '👣'); follow.setAttribute('aria-label','Open or close Follow the Teacher'); follow.type = 'button'; follow.title = 'Open or close Follow the Teacher'; follow.setAttribute('aria-expanded','false');
    pointer = el('button', '', '👆'); pointer.id = 'fttTeacherQuickPointer'; pointer.type = 'button';
    pointer.setAttribute('aria-label','Open Class Pointer for the selected class'); pointer.title = 'Open Class Pointer for the selected class';
    classBtn = el('button', '', '🏫 Choose class ▾'); classBtn.id = 'fttTeacherClassBtn'; classBtn.type = 'button';
    classBtn.setAttribute('aria-haspopup', 'menu'); classBtn.setAttribute('aria-expanded', 'false');
    classMenu = el('div'); classMenu.id = 'fttTeacherClassMenu'; classMenu.hidden = true; classMenu.setAttribute('role', 'menu');
    classMenu.setAttribute('aria-label', 'Switch class for every teacher page');
    classBtn.addEventListener('click', openClassMenu);
    document.addEventListener('click', function(e) { if (classMenu && !classMenu.hidden && !classBtn.contains(e.target) && !(peekName && peekName.contains(e.target)) && !classMenu.contains(e.target)) closeClassMenu(); });
    document.addEventListener('keydown', function(e) { if (e.key === 'Escape' && classMenu && !classMenu.hidden) { closeClassMenu(); (menuOpener || classBtn).focus(); } });
    window.addEventListener('change', onPeekPicked, true);
    window.addEventListener('b3-class-changed', onClassChanged);
    window.addEventListener('b3-class-names', function(){ syncClassButton(); });
    timerSlot = el('span','ftt-timer-slot'); timerSlot.setAttribute('aria-hidden','true');
    bar.append(classBtn, lock, boysStatus, timerSlot, pointer);
    attachPlayDemo();
    document.body.appendChild(classMenu);
    placeInStrip();
    setInterval(function () { dock(); placeInStrip(); navTeacher(authorized); syncPeekTag(); syncPeekOptions(); followAfterLesson(); }, 500); dock(); setInterval(syncBoysWatch, 500);
    select.addEventListener('change', function () { updatePanelClass(select.value); });
    lock.addEventListener('click', function(){ act('boys'); });
    follow.addEventListener('click', function(){ act('follow'); });
    pointer.addEventListener('click', function(){ act('pointer'); });
    attachClassTimer();

    modal = el('div'); modal.id = 'fttTeacherQuickModal'; modal.hidden = true; modal.setAttribute('data-overlap-ok','dialog: takes over the page on purpose, above every page bar (Class Pointer bars included)');
    modal.setAttribute('role','dialog'); modal.setAttribute('aria-modal','true'); modal.setAttribute('aria-label','Teacher quick controls');
    var card = el('div','ftt-quick-card'), head = el('div','ftt-quick-head');
    modalTitle = el('span', '', 'Teacher controls');
    var actions = el('div','ftt-quick-actions');
    var classLabel = el('label', '', 'Class'); classLabel.htmlFor = 'fttTeacherModalClass';
    modalClassSelect = el('select'); modalClassSelect.id = 'fttTeacherModalClass';
    modalClassSelect.setAttribute('aria-label','Choose class for teacher controls');
    modalClassSelect.style.cssText = 'max-width:180px;padding:8px;border:1px solid #cbd5e1;border-radius:9px;background:white;color:#1e293b;font:700 14px Arial';
    modalClassSelect.addEventListener('change', function(){ updatePanelClass(modalClassSelect.value); });
    actions.append(classLabel, modalClassSelect);
    var popout = popoutBtn = el('button','ftt-quick-popout','↗ Separate window'); popout.type = 'button';
    popout.title = 'Keep Follow running in its own window while you visit other teacher pages';
    var dismiss = el('button','ftt-quick-close','✕ Close'); dismiss.type = 'button';
    actions.append(popout,dismiss);head.append(modalTitle,actions);
    window.addEventListener('message',function(e){ if (e.origin===location.origin && e.data && e.data.type==='ftt-boys-panel-closed' && boysFrame && e.source===boysFrame.contentWindow && activePanel==='boys') closePanel(); });
    boysSpin = el('div','ftt-quick-spin','Loading…'); boysSpin.hidden = true; boysSpin.setAttribute('role','status');
    boysSpin.style.cssText = 'padding:40px 16px;text-align:center;font-weight:800;font-size:18px;color:#475569';
    window.addEventListener('message',function(e){ if (e.origin===location.origin && e.data && e.data.type==='ftt-boys-panel-ready' && boysFrame && e.source===boysFrame.contentWindow) setBoysLoading(false); });
    accessFrame = el('iframe');accessFrame.title = 'Class Access';accessFrame.hidden = true;
    followFrame = el('iframe');followFrame.title = 'Follow the Teacher controls';followFrame.hidden = true;
    boysFrame = el('iframe');boysFrame.title = 'What can the boys use?';boysFrame.hidden = true;
    chooser = el('div','ftt-quick-choose'); chooser.hidden = true;
    card.append(head,chooser,boysSpin,boysFrame,accessFrame,followFrame);modal.appendChild(card);document.body.appendChild(modal);
    dismiss.addEventListener('click',closePanel);
    modal.addEventListener('click',function(e){if(e.target===modal)closePanel();});
    document.addEventListener('keydown',function(e){if(e.key==='Escape'&&!modal.hidden)closePanel();});
    popout.addEventListener('click',function(){
      var url=activePanel==='follow'?classUrl('follow-teacher/teacher.html',currentClass()):activePanel==='boys'?classUrl('multiplayer/index.html',currentClass(),{view:'panel'}):classUrl('admin.html',currentClass(),{tab:'access'});
      openWindow(url,'_blank',true);
    });
  }
  function syncClassPicker() {
    if (!select) return;
    select.replaceChildren();
    var blank = el('option','','Choose a class\u2026'); blank.value=''; select.appendChild(blank);
    pickableClasses().forEach(function(row){
      var opt = el('option','',row.name); opt.value=row.id;select.appendChild(opt);
    });
    select.value = selected;
    if (modalClassSelect) {
      modalClassSelect.replaceChildren();
      var blank2 = el('option','','Choose a class\u2026'); blank2.value=''; modalClassSelect.appendChild(blank2);
      pickableClasses().forEach(function(row) { var opt = el('option','',row.name);opt.value=row.id;modalClassSelect.appendChild(opt); });
      modalClassSelect.value = selected;
    }
  }
  function syncHomeButton(access) {
    var homeBar = document.getElementById('homeClassBar');
    // Use the existing owner home bar, not a second duplicate toolbar.
    var useHome = Boolean(homeBar && access.role === 'admin' &&
      new URLSearchParams(location.search).get('adminPage') !== '1' &&
      new URLSearchParams(location.search).get('preview') !== '1');
    if (!useHome) {
      if (homeFollow) homeFollow.remove();
      homeFollow = null;
      if (homePointer) homePointer.remove();
      homePointer = null;
      if (homeBoys) homeBoys.remove();
      if (homeBoysStatus) homeBoysStatus.remove();
      homeBoys = null; homeBoysStatus = null;
      bar.hidden = false;
      if (classBtn && classBtn.parentNode !== bar) bar.insertBefore(classBtn, bar.firstChild);
      paintBoysStatus();
      syncPointerButtons();
      return;
    }
    bar.hidden = true;
    // The owner's home bar already has the lock; the class tag moves in there as its first item (its old Class picker is hidden).
    if (classBtn && classBtn.parentNode !== homeBar) homeBar.insertBefore(classBtn, homeBar.firstChild);
    if (!homeBoys || !homeBar.contains(homeBoys)) {
      homeBoys = el('button','ftt-home-follow','🔒');
      homeBoys.type = 'button'; homeBoys.id = 'fttHomeBoysBtn';
      homeBoys.setAttribute('aria-label','What can the boys use? Open or close tools and games'); homeBoys.setAttribute('aria-expanded','false');
      homeBoys.addEventListener('click',function(){act('boys');});
      homeBoysStatus = el('span','ftt-boys-status'); homeBoysStatus.id = 'fttHomeBoysStatus'; homeBoysStatus.hidden = true; homeBoysStatus.setAttribute('role','status'); homeBoysStatus.setAttribute('aria-live','polite');
      homeBar.append(homeBoys, homeBoysStatus);
      paintBoysStatus();
    }
    // No 👣 Follow the Teacher button on the owner's home bar either (homeFollow stays null).
    if (!homePointer || !homeBar.contains(homePointer)) {
      homePointer = el('button','ftt-home-follow','👆');
      homePointer.type = 'button';homePointer.title = 'Open Class Pointer for the selected class';
      homePointer.setAttribute('aria-label','Open Class Pointer for the selected class');
      homePointer.addEventListener('click',function(){act('pointer');});
      homeBar.appendChild(homePointer);
    }
    if (homeBar && !homeBar.__fttPointerWatch) {
      homeBar.__fttPointerWatch = true;
      homeBar.addEventListener('change', function(){ syncPointerButtons(); });
    }
    syncPointerButtons();
  }
  // No floating drawing (pencil) button on ordinary pages. Drawing lives inside Class Pointer and the whiteboard,
  // which load their own drawing toolbar.
  function reset() {
    navTeacher(false);
    authorized = false; principal = false; identity++; classes = []; selected = ''; preview = null; boysItems = [];
    if (bar) bar.hidden = true;
    closeClassMenu(); syncPeekTag(); syncPeekOptions();
    if (homeFollow) {homeFollow.remove();homeFollow=null;}
    if (homePointer) {homePointer.remove();homePointer=null;}
    if (homeBoys) {homeBoys.remove();homeBoys=null;}
    if (homeBoysStatus) {homeBoysStatus.remove();homeBoysStatus=null;}
    if (boysStop) {boysStop();boysStop=null;} boysWatched = ''; boysSummary = null;
    if (boysFrame) boysFrame.removeAttribute('src');
    if (accessFrame) accessFrame.removeAttribute('src');
    if (followFrame) followFrame.removeAttribute('src');
    lastFollowClass = '';
    closePanel();
  }
  // ---- Owner's "View as teacher": read-only look at the previewed teacher's class ----
  var previewRetry = 0;
  function renderPreviewBoys() {
    var name = className(selected);
    modalTitle.textContent = '🔒 What can the boys use? (read-only)';
    var view = el('div');
    if (window.B3BoysPanelView && boysItems.length) window.B3BoysPanelView.render(view, boysItems, { classId: selected, base: base, rerender: function() { if (preview && modal && !modal.hidden && activePanel === 'boys-readonly') renderPreviewBoys(); } });
    chooser.replaceChildren(
      el('p', '', 'Read-only preview of ' + preview.name + ' — ' + name + (boysSummary ? ': ' + boysSummary.text : '') + '.'),
      boysItems.length && window.B3BoysPanelView ? view : el('p', '', 'Loading…'));
    chooser.style.textAlign = 'left';
    if (!window.B3BoysPanelView || !window.B3ClassLockBar) { clearTimeout(previewRetry); previewRetry = setTimeout(function() { if (preview && modal && !modal.hidden && activePanel === 'boys-readonly') renderPreviewBoys(); }, 400); }
    chooser.setAttribute('data-preview-class', selected);
    chooser.hidden = false;
  }
  function openPreviewBoys() {
    if (!modal.hidden && activePanel === 'boys-readonly') { closePanel(); return; }
    closePanel();
    activePanel = 'boys-readonly';
    accessFrame.hidden = true; followFrame.hidden = true; boysFrame.hidden = true;
    if (popoutBtn) popoutBtn.hidden = true;
    modal.hidden = false; modal.setAttribute('data-readonly', '1');
    renderPreviewBoys();
    if (lock) lock.setAttribute('aria-expanded', 'true');
    if (homeBoys) homeBoys.setAttribute('aria-expanded', 'true');
  }
  async function enterPreview(db, access, user, teacherId, type) {
    var serial = identity;
    if (!window.B3TeacherPreview || typeof window.B3TeacherPreview.list !== 'function') { reset(); return; }
    var choices = await window.B3TeacherPreview.list(db, workspace, access, user && user.uid);
    if (serial !== identity) return;
    var teacher = choices.find(function(t) { return t.id === teacherId && t.type === (type || 'teacher'); });
    var ids = teacher ? teacher.classIds.filter(function(id) { return ID.test(id); }) : [];
    if (!ids.length) { reset(); return; }
    var names = await Promise.all(ids.map(function(id) {
      return db.ref('b3Games/workspaces/' + workspace + '/classes/' + id + '/name').once('value').then(function(s) { return s.val(); }).catch(function() { return null; });
    }));
    if (serial !== identity) return;
    classes = ids.map(function(id, i) { return {id: id, name: (id === 'et' || id === 'wt') ? 'B3 ' + id.toUpperCase() : String(names[i] || id)}; });
    var requested = new URLSearchParams(location.search).get('class');
    preview = {id: teacherId, name: teacher.name};
    authorized = true;
    selected = ids.includes(requested) ? requested : classes[0].id;
    loadedClass = selected;
    setupUi(); syncClassPicker(); syncHomeButton(access); syncClassButton();
    [follow, pointer, homeFollow, homePointer].forEach(function(b) { if (b) b.hidden = true; });
  }
  // Grade and teacher for the principal's class list: only for the classes he supervises. Without them the plain list is shown.
  function loadOnce(name, src) {
    return window[name] ? Promise.resolve() : new Promise(function(done) { var s = el('script'); s.src = new URL(src + '?v=20261229-finder1', base).href; s.onload = s.onerror = done; document.head.appendChild(s); });
  }
  async function principalRows(db, rows, access) {
    await loadOnce('B3PrincipalFinder', 'principal-dashboard/finder-core.js');
    await loadOnce('B3PrincipalClassPicker', 'principal-dashboard/class-picker.js');
    var F = window.B3PrincipalFinder; if (!F) return;
    var grades = await Promise.all(rows.map(function(row) { return db.ref('b3Games/workspaces/'+workspace+'/classes/'+row.id+'/grade').once('value').then(function(s) { return s.val(); }).catch(function() { return null; }); }));
    var S = window.B3SchoolScope, nameOf = S && S.teacherDisplayName ? S.teacherDisplayName : null;
    rows.forEach(function(row, i) { row.grade = F.gradeOf({name: row.name, grade: grades[i]}); row.teachers = F.teachersOf(row.id, access.supervisedTeachers, nameOf); });
  }
  async function onAuth(user, ok, access) {
    var serial = ++identity;
    if (!user || !ok || !access || !access.authorized ||
      (access.role !== 'admin' && access.role !== 'teacher') ||
      (API.getActingStudent && API.getActingStudent())) {reset();return;}
    try {
      workspace = API.workspaceId || 'b3-2026';
      var db = firebase.database();
      var rows = [];
      var pvParams = new URLSearchParams(location.search), pvId = pvParams.get('previewTeacher');
      if (pvId && access.role === 'admin') { await enterPreview(db, access, user, pvId, pvParams.get('previewType')); return; }
      preview = null;
      if (access.role === 'admin') {
        var all = (await db.ref('b3Games/workspaces/'+workspace+'/classes').once('value')).val() || {};
        rows = Object.keys(all).filter(function(id){return ID.test(id) && all[id] && all[id].active !== false;}).map(function(id){
          return {id:id,name:(id==='et'||id==='wt')?'B3 '+id.toUpperCase():String(all[id].name||id)};
        });
      } else {
        var own = (access.classIds||[]).filter(function(id){return ID.test(id) && id !== '*';});
        var names = await Promise.all(own.map(function(id){
          return db.ref('b3Games/workspaces/'+workspace+'/classes/'+id+'/name').once('value').then(function(s){return s.val();}).catch(function(){return null;});
        }));
        rows = own.map(function(id,i){
          return {id:id,name:(id==='et'||id==='wt')?'B3 '+id.toUpperCase():String(names[i]||id)};
        });
        if (access.accountType === 'principal') await principalRows(db, rows, access);
        if (serial !== identity) return;
        principal = access.accountType === 'principal';
      }
      if (serial !== identity) return;
      rows.sort(function(a,b) {
        var rank=function(id){return id==='et'?0:id==='wt'?1:2;};
        return rank(a.id)-rank(b.id)||a.name.localeCompare(b.name);
      });
      if (!rows.length) {reset();return;}
      classes=rows;
      var requested = new URLSearchParams(location.search).get('class');
      var preferred = getPreferred();
      var ids=rows.map(function(row){return row.id;});
      // The panels act on the class in the link, else the teacher's site-wide class.
      authorized=true;
      selected = ids.includes(requested) ? requested : siteClass();
      adoptLinkClass();
      // The class this page opened on (the link's class, else the shared one): other tabs' changes are compared with it.
      loadedClass = ids.includes(requested) ? requested : (gateApi() && gateApi().getSite() === 'all' && !siteClass() ? '' : siteClass());
      setupUi();
      syncClassPicker();
      syncHomeButton(access);
      syncClassButton();
    } catch(e) {
      if (serial===identity) reset();
      console.warn('Teacher quick controls unavailable:',e);
    }
  }
  function watchClassGate() {
    if (!window.MutationObserver) return;
    new MutationObserver(function(changes) {
      changes.forEach(function(change) {
        Array.prototype.forEach.call(change.removedNodes, function(node) {
          if (node.id !== 'b3ClassGate') return;
          var g = gateApi();
          gateClass = g && g.effective && g.effective !== 'all' ? g.effective : '';
          syncClassButton();
        });
      });
    }).observe(document.body, {childList:true});
  }
  function connect() {
    if (document.readyState === 'loading' || !document.body) {document.addEventListener('DOMContentLoaded',connect,{once:true});return;}
    watchClassGate();
    var tries = 0;
    function ready() {
      API = window.B3SiteSettings;
      if (API && typeof API.onAuthStateChanged === 'function' && window.firebase) {
        clearInterval(ticker);
        API.onAuthStateChanged(onAuth);
      } else if (++tries >= 150) clearInterval(ticker);
    }
    // Most tools already import site-settings.js. Load it only where missing.
    if (!window.B3SiteSettings && !Array.from(document.scripts).some(function(s){return /(?:^|\/)site-settings\.js(?:\?|$)/.test(s.src||'');})) {
      var script=el('script');script.src=new URL('site-settings.js?v=20261215-day1',base).href;
      document.head.appendChild(script);
    }
    // The open/closed rule and the status counter for the "What can the boys use?" button.
    [['B3OneLockClient','shared/one-lock-client.js'],['B3ArcadeOpen','arcade-open-policy.js'],['B3BoysPanelStatus','boys-panel-status.js'],['B3ClassDay','class-day.js'],['B3LockAllowCore','lock-allow-core.js'],['B3ClassLockBar','class-lock-bar-core.js'],['B3BoysPanelView','boys-panel-view.js']].forEach(function(pair){
      if (window[pair[0]] || Array.from(document.scripts).some(function(s){return (s.src||'').indexOf(pair[1])!==-1;})) return;
      var ls=el('script');ls.src=new URL(pair[1]+'?v=20261215-day1',base).href;document.head.appendChild(ls);
    });
    // The shared class gate holds the site-wide class; load it where the page has not.
    if (!window.B3ClassGate && !Array.from(document.scripts).some(function(s){return /(?:^|\/)class-confirm-gate\.js(?:\?|$)/.test(s.src||'');})) {
      var gs=el('script');gs.src=new URL('class-confirm-gate.js?v=20261203-siteclass',base).href;
      gs.onload=function(){if(authorized){adoptLinkClass();if(!selected)selected=siteClass();syncClassButton();}};document.head.appendChild(gs);
    }
    var ticker=setInterval(ready,100);
    ready();
  }
  connect();
})();