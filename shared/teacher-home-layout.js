(function (root) {
  'use strict';
  /* Teacher Home layout: the pure logic behind the customizable home screen (no page, no database).
   *
   * One saved layout per teacher:
   *   { v:1, sections:[{id,title,tools:[toolId,...]}], hidden:[toolId,...], pinned:[sidebarItemId,...] }
   * - Every tool is placed ONCE (one section, or hidden). Hiding only tidies the screen; the tool stays on the class.
   * - A tool the layout has never seen (a class gets a new tool) lands in its default section by itself.
   * - Tools the class does not have are never shown, but keep their place in the layout for the next class.
   */
  var VERSION = 1, MAX_SECTIONS = 30, MAX_TOOLS = 200, MAX_TITLE = 40, MAX_ID = 60;

  // Tiles. section = default section; hidden = off the home screen until the teacher adds it from "All tools".
  var TILES = [
    { id: 'class-pointer', section: 'live' },
    { id: 'game-show', section: 'live' },
    { id: 'name-picker', section: 'live' },
    { id: 'chavrusa', section: 'live' },
    { id: 'posuk-practice-scroll', section: 'learning' },
    { id: 'record-mishnayos', section: 'learning' },
    { id: 'rashi-letters', section: 'learning' },
    { id: 'shorashim', section: 'learning' },
    { id: 'sols-shoroshim', section: 'learning' },
    { id: 'chazara', section: 'learning' },
    { id: 'gematria', section: 'learning' },
    { id: 'halacha', section: 'learning' },
    { id: 'yiddish', section: 'learning' },
    { id: 'sefer-hamitzvos', section: 'learning' },
    { id: 'chayus-meter', section: 'learning' },
    { id: 'davening', section: 'learning' },
    { id: 'shakla-vtarya', section: 'learning' },
    { id: 'chumash-quiz', section: 'learning', hidden: true },
    { id: 'record-mishnayos-quiz', section: 'learning', hidden: true },
    { id: 'mishnayos-practice', section: 'learning', hidden: true },
    { id: 'halacha-lesson', section: 'learning', hidden: true },
    { id: 'davening-et', section: 'learning', hidden: true },
    { id: 'davening-wt', section: 'learning', hidden: true },
    { id: 'daily-checklist', section: 'class' },
    { id: 'student-rewards', section: 'class' },
    { id: 'weekly-quiz', section: 'class' },
    { id: 'class-activities', section: 'class' },
    { id: 'my-island', section: 'class' },
    { id: 'class-gallery', section: 'class' },
    { id: 'multiplayer-center', section: 'class' },
    { id: 'daily-points', section: 'class', hidden: true },
    { id: 'gallery', section: 'class', hidden: true },
    { id: 'tag', section: 'class', hidden: true },
    { id: 'class-reports', section: 'reports' },
    { id: 'class-dashboard', section: 'reports' },
    { id: 'activity-history', section: 'reports' }
  ];
  var DEFAULT_SECTIONS = [
    { id: 'live', title: 'Teach Live' },
    { id: 'learning', title: 'Learning' },
    { id: 'class', title: 'Class' },
    { id: 'reports', title: 'Reports' }
  ];
  // Sidebar items (not tiles). The first five are pinned on top by default; the rest fold under "More".
  var SIDE = ['manage-class', 'homework', 'approvals', 'follow-teacher', 'class-times', 'act-as-student', 'student-report', 'bug-reports', 'nigri-sync'];
  var DEFAULT_PINNED = ['manage-class', 'homework', 'approvals', 'follow-teacher', 'class-times'];
  var COLORS = ['blue', 'green', 'rose', 'amber', 'violet', 'teal', 'orange', 'slate'];
  var DEFAULT_COLOR = { live: 'blue', learning: 'green', 'class': 'rose', reports: 'amber' };

  function str(v, max) { return typeof v === 'string' ? v.trim().slice(0, max) : ''; }
  function list(v) { // Firebase turns arrays into objects with numeric keys, and drops empty ones
    if (Array.isArray(v)) return v.filter(function (x) { return x != null; });
    if (v && typeof v === 'object') return Object.keys(v).sort(function (a, b) { return Number(a) - Number(b); }).map(function (k) { return v[k]; });
    return [];
  }
  function uniq(a) { var seen = {}; return a.filter(function (x) { if (seen[x]) return false; seen[x] = 1; return true; }); }
  function clone(l) { return JSON.parse(JSON.stringify(l)); }
  function tileMeta(id) { for (var i = 0; i < TILES.length; i++) if (TILES[i].id === id) return TILES[i]; return null; }

  function defaultLayout() {
    return {
      v: VERSION,
      sections: DEFAULT_SECTIONS.map(function (s) {
        return { id: s.id, title: s.title, tools: TILES.filter(function (t) { return t.section === s.id && !t.hidden; }).map(function (t) { return t.id; }) };
      }),
      hidden: TILES.filter(function (t) { return t.hidden; }).map(function (t) { return t.id; }),
      pinned: DEFAULT_PINNED.slice()
    };
  }

  // Clean anything read from the database or this device. Returns null when there is nothing usable (use the defaults).
  function normalize(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var seenTool = {}, seenSection = {};
    var sections = list(raw.sections).map(function (s) {
      if (!s || typeof s !== 'object') return null;
      var id = str(s.id, MAX_ID);
      if (!id || seenSection[id]) return null;
      seenSection[id] = 1;
      var tools = uniq(list(s.tools).map(function (t) { return str(t, MAX_ID); }).filter(Boolean)).filter(function (t) {
        if (seenTool[t]) return false;
        seenTool[t] = 1; return true;
      });
      return { id: id, title: str(s.title, MAX_TITLE) || 'Section', tools: tools.slice(0, MAX_TOOLS) };
    }).filter(Boolean).slice(0, MAX_SECTIONS);
    var hidden = uniq(list(raw.hidden).map(function (t) { return str(t, MAX_ID); }).filter(Boolean)).filter(function (t) { return !seenTool[t]; }).slice(0, MAX_TOOLS);
    var pinned = uniq(list(raw.pinned).map(function (t) { return str(t, MAX_ID); }).filter(Boolean)).slice(0, MAX_TOOLS);
    if (raw.v == null && !list(raw.sections).length && !hidden.length && raw.pinned == null) return null; // v marks a saved layout, even a fully emptied one (the database drops empty lists)
    return { v: VERSION, sections: sections, hidden: hidden, pinned: raw.pinned == null ? DEFAULT_PINNED.slice() : pinned };
  }

  function placed(layout) {
    var p = {};
    layout.sections.forEach(function (s) { s.tools.forEach(function (t) { p[t] = 1; }); });
    layout.hidden.forEach(function (t) { p[t] = 1; });
    return p;
  }

  // layout (or null) + the tile ids this class has -> what to draw.
  //   sections: [{id,title,color,tools:[visible ids]}]  drawer: [ids the class has but are hidden / have no section]
  //   layout: the full layout with new tools placed (edit this one, then save it)
  function resolve(layoutIn, available) {
    var layout = normalize(layoutIn) || defaultLayout();
    layout = clone(layout);
    var have = {};
    (available || []).forEach(function (id) { have[id] = 1; });
    var p = placed(layout);
    var drawer = [];
    TILES.concat((available || []).filter(function (id) { return !tileMeta(id); }).map(function (id) { return { id: id, section: '' }; })).forEach(function (t) {
      if (!have[t.id] || p[t.id]) return;
      var sec = null;
      for (var i = 0; i < layout.sections.length; i++) if (layout.sections[i].id === t.section) sec = layout.sections[i];
      if (t.hidden) layout.hidden.push(t.id);
      else if (sec) sec.tools.push(t.id);
      else drawer.push(t.id);
      p[t.id] = 1;
    });
    var sections = layout.sections.map(function (s, i) {
      return { id: s.id, title: s.title, color: colorFor(s.id, i), tools: s.tools.filter(function (t) { return have[t]; }) };
    });
    var hid = layout.hidden.filter(function (t) { return have[t]; });
    return { layout: layout, sections: sections, drawer: uniq(hid.concat(drawer)) };
  }

  function colorFor(id, index) {
    if (DEFAULT_COLOR[id]) return DEFAULT_COLOR[id];
    return COLORS[(4 + index) % COLORS.length];
  }

  function addSection(layoutIn, title) {
    var l = clone(layoutIn), taken = {};
    l.sections.forEach(function (s) { taken[s.id] = 1; });
    var n = 1, id;
    do { id = 'sec' + Date.now().toString(36) + n; n++; } while (taken[id]);
    if (l.sections.length >= MAX_SECTIONS) return l;
    l.sections.push({ id: id, title: str(title, MAX_TITLE) || 'New section', tools: [] });
    return l;
  }
  function renameSection(layoutIn, id, title) {
    var l = clone(layoutIn), t = str(title, MAX_TITLE);
    l.sections.forEach(function (s) { if (s.id === id && t) s.title = t; });
    return l;
  }
  // Deleting a section never removes a tool from the class: its tiles go to the "All tools" drawer.
  function deleteSection(layoutIn, id) {
    var l = clone(layoutIn);
    l.sections = l.sections.filter(function (s) {
      if (s.id !== id) return true;
      l.hidden = uniq(l.hidden.concat(s.tools));
      return false;
    });
    return l;
  }
  function moveSection(layoutIn, id, delta) {
    var l = clone(layoutIn), i = -1;
    l.sections.forEach(function (s, k) { if (s.id === id) i = k; });
    var j = i + delta;
    if (i < 0 || j < 0 || j >= l.sections.length) return l;
    var s = l.sections.splice(i, 1)[0];
    l.sections.splice(j, 0, s);
    return l;
  }
  function removeTool(l, id) {
    l.sections.forEach(function (s) { s.tools = s.tools.filter(function (t) { return t !== id; }); });
    l.hidden = l.hidden.filter(function (t) { return t !== id; });
  }
  // Put a tile in a section (before another tile, or at the end). Works for moving within / between sections and for adding back.
  function placeTool(layoutIn, id, sectionId, beforeId) {
    var l = clone(layoutIn), target = null;
    l.sections.forEach(function (s) { if (s.id === sectionId) target = s; });
    if (!target || !id) return l;
    removeTool(l, id);
    var at = beforeId ? target.tools.indexOf(beforeId) : -1;
    if (at < 0) target.tools.push(id); else target.tools.splice(at, 0, id);
    return l;
  }
  function nudgeTool(layoutIn, id, delta, visibleIds) {
    var l = clone(layoutIn), vis = visibleIds || null;
    l.sections.forEach(function (s) {
      var i = s.tools.indexOf(id);
      if (i < 0) return;
      var j = i + delta;
      // skip tools this class does not have, so one press always moves past a visible tile
      while (vis && j >= 0 && j < s.tools.length && vis.indexOf(s.tools[j]) < 0) j += delta;
      if (j < 0 || j >= s.tools.length) return;
      var t = s.tools.splice(i, 1)[0];
      s.tools.splice(j, 0, t);
    });
    return l;
  }
  function hideTool(layoutIn, id) {
    var l = clone(layoutIn);
    removeTool(l, id);
    l.hidden.push(id);
    return l;
  }
  // Add a hidden / unused tile back: into the section it belongs to by default, else the first section.
  function showTool(layoutIn, id, sectionId) {
    var l = clone(layoutIn), meta = tileMeta(id), sid = sectionId || (meta && meta.section);
    if (!l.sections.some(function (s) { return s.id === sid; })) sid = l.sections.length ? l.sections[0].id : null;
    if (!sid) { l.sections.push({ id: 'tools', title: 'Tools', tools: [] }); sid = 'tools'; }
    return placeTool(l, id, sid, null);
  }
  function setPinned(layoutIn, id, on) {
    var l = clone(layoutIn);
    l.pinned = l.pinned.filter(function (p) { return p !== id; });
    if (on) l.pinned.push(id);
    return l;
  }

  // Sidebar: pinned items on top (in the teacher's pinned order), everything else under "More" (in the standard order).
  function sidebarSplit(layoutIn, availableSide) {
    var l = normalize(layoutIn) || defaultLayout(), have = {};
    (availableSide || []).forEach(function (id) { have[id] = 1; });
    var top = l.pinned.filter(function (id) { return have[id]; });
    // "What's open, when" (the new lock, 20 Dec 2026) always sits first on top, also in a layout saved before it existed.
    if (have['whats-open']) { top = top.filter(function (id) { return id !== 'whats-open'; }); top.unshift('whats-open'); }
    var more = SIDE.filter(function (id) { return have[id] && top.indexOf(id) < 0; });
    (availableSide || []).forEach(function (id) { if (top.indexOf(id) < 0 && more.indexOf(id) < 0) more.push(id); });
    return { top: top, more: more };
  }

  // Rows of sections that fill the 12-column width: a section wants 1.5 columns per tile (3 to 12);
  // sections are packed in order, then each row is stretched to exactly 12. Returns [[{id,span,tiles}],...].
  function packRows(sections) {
    var rows = [], row = [], used = 0;
    sections.forEach(function (s) {
      var want = Math.max(3, Math.min(12, Math.ceil(s.count * 1.5)));
      if (used + want > 12 && row.length) { rows.push(row); row = []; used = 0; }
      row.push({ id: s.id, want: want, count: s.count }); used += want;
    });
    if (row.length) rows.push(row);
    return rows.map(function (r) {
      var sum = r.reduce(function (a, c) { return a + c.want; }, 0), left = 12, out = [];
      r.forEach(function (c, i) {
        var span = i === r.length - 1 ? left : Math.max(3, Math.round(c.want * 12 / sum));
        span = Math.min(span, left - 3 * (r.length - 1 - i));
        left -= span;
        out.push({ id: c.id, span: span, perRow: Math.max(2, Math.floor(span * 8 / 12 + 0.0001)) });
      });
      return out;
    });
  }

  var api = {
    VERSION: VERSION, TILES: TILES, SIDE: SIDE, DEFAULT_PINNED: DEFAULT_PINNED, DEFAULT_SECTIONS: DEFAULT_SECTIONS,
    defaultLayout: defaultLayout, normalize: normalize, resolve: resolve, colorFor: colorFor, tileMeta: tileMeta,
    addSection: addSection, renameSection: renameSection, deleteSection: deleteSection, moveSection: moveSection,
    placeTool: placeTool, nudgeTool: nudgeTool, hideTool: hideTool, showTool: showTool, setPinned: setPinned,
    sidebarSplit: sidebarSplit, packRows: packRows
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.B3TeacherHomeLayout = api;
})(typeof window !== 'undefined' ? window : globalThis);
