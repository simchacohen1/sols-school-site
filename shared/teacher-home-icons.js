/* Teacher Home icons: one set of simple, colourful illustrated SVG icons (same 48x48 grid, same dark outline, flat fills).
 * B3TeacherHomeIcons.svg(id) returns an <svg> element for a tool id, or null (the caller then keeps its emoji).
 * All markup below is fixed text in this file; nothing from the database or the page is ever put into it. */
(function (root, factory) { if (typeof module === 'object' && module.exports) module.exports = factory(); else root.B3TeacherHomeIcons = factory(); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var K = '#1e3a5f', W = '#ffffff', O = '#ff9f1c', Y = '#ffd23f', R = '#ef476f', P = '#9b5de5', B = '#3a86ff', T = '#14b8c4', G = '#2bb673', S = '#ffd9b3', N = '#9a6a3a', L = '#dbeafe', PK = '#ff8fab', GR = '#cbd5e1';
  function s(c) { return 'fill="' + c + '" stroke="' + K + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"'; }
  function ln(w) { return 'fill="none" stroke="' + K + '" stroke-width="' + (w || 2) + '" stroke-linecap="round" stroke-linejoin="round"'; }
  function rect(x, y, w, h, c, r) { return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + (r == null ? 3 : r) + '" ' + s(c) + '/>'; }
  function circ(x, y, r, c) { return '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" ' + s(c) + '/>'; }
  function path(d, c) { return '<path d="' + d + '" ' + s(c) + '/>'; }
  function line(d, w) { return '<path d="' + d + '" ' + ln(w) + '/>'; }
  function star(cx, cy, r, c) {
    var p = []; for (var i = 0; i < 10; i++) { var a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; p.push((cx + rr * Math.cos(a)).toFixed(1) + ' ' + (cy + rr * Math.sin(a)).toFixed(1)); }
    return path('M' + p.join('L') + 'Z', c);
  }
  var book = function (c) { return path('M24 12c-4-3-10-3-16-1v26c6-2 12-2 16 1 4-3 10-3 16-1V11c-6-2-12-2-16 1z', c) + line('M24 12v26'); };
  var person = function (cx, cy, c) { return circ(cx, cy - 4, 5, S) + path('M' + (cx - 9) + ' ' + (cy + 14) + 'c0-8 4-12 9-12s9 4 9 12z', c); };
  var ICONS = {
    /* --- teach live --- */
    'class-pointer': path('M20 9a3.2 3.2 0 0 1 6.4 0v15l3-1a3.2 3.2 0 0 1 4.2 1.6l1.6-.6a3.2 3.2 0 0 1 4.2 2.2l.6-.2a3.2 3.2 0 0 1 3.6 3.2v7c0 6-4.500 10-10.500 10h-3c-4 0-6.500-2-8.500-5L10 31.500a3.200 3.200 0 0 1 5.300-3.500l2.500 2.700z', S) + circ(11, 11, 3, R) + line('M7 4l-2-2M15 4l2-2M4 9H1'),
    'game-show': path('M14 8h20v10c0 7-4.500 11-10 11s-10-4-10-11z', Y) + path('M14 11H8c0 6 2 9 7 10M34 11h6c0 6-2 9-7 10', Y) + line('M24 29v7') + rect(15, 36, 18, 6, O, 2) + star(24, 17, 5, W),
    'name-picker': rect(6, 14, 36, 22, B, 4) + rect(11, 19, 26, 12, W, 2) + line('M15 25h14M15 29h8') + circ(37, 12, 5, Y) + line('M37 10v4M35 12h4'),
    'chavrusa': person(15, 24, B) + person(33, 24, G) + path('M18 8h12a3 3 0 0 1 3 3v3a3 3 0 0 1-3 3h-5l-4 3v-3h-3a3 3 0 0 1-3-3v-3a3 3 0 0 1 3-3z', W) + line('M20 12.500h8'),
    /* --- learning --- */
    'posuk-practice-scroll': rect(10, 8, 28, 32, '#fff3c4', 3) + path('M10 8c-4 0-4 6 0 6h2V8zM38 40c4 0 4-6 0-6h-2v6z', O) + line('M16 20h16M16 26h16M16 32h10'),
    'record-mishnayos': book(Y) + circ(36, 33, 7, R) + circ(36, 33, 2.500, W),
    'rashi-letters': rect(8, 8, 32, 32, L, 6) + '<text x="24" y="33" text-anchor="middle" font-size="26" font-weight="700" fill="' + K + '" font-family="serif">&#x5D7;</text>',
    'shorashim': path('M24 6c-7 0-11 5-11 10 0 4 2 6 4 8h14c2-2 4-4 4-8 0-5-4-10-11-10z', G) + path('M22 24h4v8h-4z', N) + line('M24 32c0 5-6 6-10 10M24 32v10M24 32c0 5 6 6 10 10'),
    'chazara': circ(24, 24, 15, T) + line('M16 24a8 8 0 0 1 14-5.500M32 24a8 8 0 0 1-14 5.500') + path('M30 14l2 5.500-5.500 1.500zM18 34l-2-5.500 5.500-1.500z', W),
    'gematria': rect(7, 7, 34, 34, W, 5) + '<text x="16" y="21" text-anchor="middle" font-size="12" font-weight="700" fill="' + B + '" font-family="Arial">1</text><text x="32" y="21" text-anchor="middle" font-size="12" font-weight="700" fill="' + R + '" font-family="Arial">2</text><text x="16" y="36" text-anchor="middle" font-size="12" font-weight="700" fill="' + G + '" font-family="Arial">3</text><text x="32" y="36" text-anchor="middle" font-size="12" font-weight="700" fill="' + O + '" font-family="Arial">4</text>',
    'halacha': rect(10, 6, 28, 36, N, 4) + rect(14, 10, 20, 28, '#fff3c4', 2) + line('M18 18h12M18 24h12M18 30h8'),
    'yiddish': rect(8, 12, 32, 24, '#fff3c4', 4) + path('M8 36l8-8h24', O) + '<text x="24" y="29" text-anchor="middle" font-size="14" font-weight="700" fill="' + K + '" font-family="serif">&#x5D0;&#x5D1;</text>',
    'sefer-hamitzvos': book(P) + star(24, 24, 6, Y),
    'chayus-meter': path('M24 5c3 6 10 10 10 19a10 10 0 0 1-20 0c0-4 2-6 4-8 0 3 2 5 4 5 0-6-2-10 2-16z', O) + path('M24 21c2 3 5 5 5 9a5 5 0 0 1-10 0c0-4 3-5 5-9z', Y),
    'davening': path('M10 40V22a14 14 0 0 1 28 0v18z', B) + circ(24, 22, 5, Y) + line('M24 27v6M20 33h8'),
    'shakla-vtarya': rect(15, 5, 18, 10, Y, 4) + rect(5, 31, 16, 10, T, 4) + rect(27, 31, 16, 10, O, 4) + line('M24 15v8M13 31v-8h22v8'),
    'chumash-quiz': book(Y) + circ(35, 33, 8, P) + '<text x="35" y="38" text-anchor="middle" font-size="12" font-weight="700" fill="' + W + '" font-family="Arial">?</text>',
    'record-mishnayos-quiz': book(Y) + circ(35, 33, 8, P) + '<text x="35" y="38" text-anchor="middle" font-size="12" font-weight="700" fill="' + W + '" font-family="Arial">?</text>',
    'mishnayos-practice': book(T) + line('M14 20h6M28 20h6M14 27h6M28 27h6'),
    'halacha-lesson': book(N) + circ(34, 12, 6, Y) + line('M34 9v3l2 1.500'),
    'davening-et': path('M10 40V22a14 14 0 0 1 28 0v18z', G) + '<text x="24" y="32" text-anchor="middle" font-size="12" font-weight="700" fill="' + W + '" font-family="Arial">ET</text>',
    'davening-wt': path('M10 40V22a14 14 0 0 1 28 0v18z', P) + '<text x="24" y="32" text-anchor="middle" font-size="12" font-weight="700" fill="' + W + '" font-family="Arial">WT</text>',
    'daily-points': circ(24, 24, 16, Y) + star(24, 24, 9, O),
    'gallery': rect(6, 10, 36, 28, L, 4) + circ(17, 20, 4, Y) + path('M8 36l10-10 8 8 6-6 10 10z', G),
    'tag': path('M8 8h16l16 16-16 16L8 24z', R) + circ(16, 16, 3, W),
    /* --- class --- */
    'daily-checklist': rect(9, 7, 30, 36, W, 4) + line('M15 17l3 3 5-6M15 29l3 3 5-6') + line('M28 18h6M28 30h6') + rect(17, 4, 14, 6, B, 2),
    'student-rewards': star(24, 22, 17, Y) + circ(24, 22, 6, O) + path('M16 37l-3 8 6-3 5 3 5-3 6 3-3-8', R),
    'my-island': path('M4 36c5-3 9-3 14 0s9 3 14 0 9-3 12 0v6H4z', T) + path('M9 34c3-7 9-10 15-10s12 3 15 10z', '#f4d58d') + path('M13 32c2-4 6-6 11-6s9 2 11 6z', G) + path('M25 30c0-7 1-13 4-18', N) + path('M29 13c-4-6-12-7-17-2 5 3 11 4 17 2zM29 13c3-6 10-7 15-3-4 4-10 5-15 3zM29 13c-6 0-11 4-12 10 6-1 10-5 12-10zM29 13c5 1 9 5 9 11-5-2-8-6-9-11z', G) + circ(10, 11, 4, Y),
    'weekly-quiz': rect(8, 6, 32, 36, W, 4) + circ(17, 16, 3, B) + circ(17, 27, 3, G) + line('M24 16h10M24 27h10M13 37h22'),
    'class-activities': path('M8 18h8a4 4 0 1 1 8 0h8v8a4 4 0 1 1 0 8v8H8z', G),
    'class-gallery': rect(6, 10, 36, 28, L, 4) + circ(17, 20, 4, Y) + path('M8 36l10-10 8 8 6-6 10 10z', P),
    'multiplayer-center': rect(5, 14, 38, 22, PK, 11) + line('M15 20v10M10 25h10') + circ(32, 21, 2.500, W) + circ(37, 26, 2.500, W) + circ(27, 26, 2.500, W) + circ(32, 31, 2.500, W),
    /* --- reports --- */
    'class-dashboard': rect(6, 8, 36, 32, W, 4) + rect(12, 26, 6, 10, B, 1) + rect(21, 18, 6, 18, G, 1) + rect(30, 12, 6, 24, O, 1),
    'class-reports': rect(8, 6, 32, 36, W, 4) + rect(12, 11, 7, 26, B, 2) + line('M23 15h12M23 23h12M23 31h8'),
    'activity-history': circ(24, 24, 17, W) + line('M24 13v11l8 5') + circ(24, 24, 1.500, K),
    /* --- section headers and the weekly-marks strip --- */
    'sec-live': circ(24, 26, 5, R) + line('M14 16a14 14 0 0 0 0 20M34 16a14 14 0 0 1 0 20M8 10a22 22 0 0 0 0 32M40 10a22 22 0 0 1 0 32'),
    'sec-learning': book(B),
    'sec-class': person(14, 26, B) + person(34, 26, O) + person(24, 30, G),
    'sec-reports': rect(6, 8, 36, 32, W, 4) + rect(12, 26, 6, 10, B, 1) + rect(21, 18, 6, 18, G, 1) + rect(30, 12, 6, 24, O, 1),
    'sec-other': rect(8, 8, 14, 14, B, 3) + rect(26, 8, 14, 14, G, 3) + rect(8, 26, 14, 14, O, 3) + rect(26, 26, 14, 14, P, 3),
    'strip-marks': path('M6 18h8l16-9v30l-16-9H6z', O) + path('M14 18v12', 'none') + line('M36 17a9 9 0 0 1 0 14M40 12a16 16 0 0 1 0 24') + rect(8, 30, 6, 10, Y, 2),
    /* --- sidebar --- */
    'manage-class': person(15, 24, B) + person(33, 24, O) + person(24, 32, G),
    'homework': rect(10, 6, 28, 36, W, 4) + line('M16 16h16M16 23h16M16 30h10') + path('M30 42l2-8 12-12 6 6-12 12z', Y) + line('M42 22l6 6'),
    'approvals': circ(24, 24, 17, G) + line('M15 24l7 7 12-14', 4),
    'class-times': circ(24, 24, 17, L) + line('M24 13v11l8 5'),
    /* a light hoop: the sidebar is dark blue in every look, and a dark one disappears on it */
    'whats-open': '<path d="M15 23v-7a9 9 0 0 1 18 0v7" fill="none" stroke="#dbe6f7" stroke-width="4.5"/>' + rect(8, 21, 32, 23, Y, 4) + circ(24, 31, 3, K) + line('M24 32v6', 3),
    'follow-teacher': rect(5, 8, 38, 26, B, 4) + rect(9, 12, 30, 18, L, 2) + line('M17 40h14M24 34v6') + circ(24, 20, 3, R),
    'act-as-student': person(24, 24, O) + path('M13 12l11-6 11 6-11 6z', K),
    'send-share': path('M5 22L43 6 31 42 22 28z', B) + line('M22 28L43 6'),
    'student-report': rect(8, 6, 32, 36, W, 4) + rect(14, 24, 5, 12, B, 1) + rect(22, 18, 5, 18, G, 1) + rect(30, 12, 5, 24, O, 1),
    'vocab-progress': rect(8, 8, 32, 32, W, 4) + line('M14 32l7-8 5 5 9-12', 3) + circ(35, 17, 2.500, R),
    'bug-reports': path('M24 12c-6 0-9 4-9 10v6c0 6 4 10 9 10s9-4 9-10v-6c0-6-3-10-9-10z', R) + circ(24, 11, 5, K) + line('M15 22H8M15 30H8M33 22h7M33 30h7M18 8l-3-4M30 8l3-4M24 20v18'),
    'nigri-sync': circ(24, 24, 16, T) + line('M14 22a10 10 0 0 1 18-4M34 26a10 10 0 0 1-18 4') + path('M32 12v7h-7zM16 36v-7h7z', W),
    'view-as': path('M4 24c6-10 12-14 20-14s14 4 20 14c-6 10-12 14-20 14S10 34 4 24z', W) + circ(24, 24, 8, B) + circ(24, 24, 3, K),
    'owner-admin': circ(24, 24, 7, GR) + path('M20 4h8l1 6 5 2 5-4 5 5-4 5 2 5 6 1v8l-6 1-2 5 4 5-5 5-5-4-5 2-1 6h-8l-1-6-5-2-5 4-5-5 4-5-2-5-6-1v-8l6-1 2-5-4-5 5-5 5 4 5-2z', O) + circ(24, 24, 7, W),
    'tool-access': rect(8, 8, 32, 32, W, 4) + rect(14, 14, 20, 6, G, 3) + circ(30, 17, 2, W) + rect(14, 26, 20, 6, GR, 3) + circ(18, 29, 2, W),
    'class-access': rect(10, 22, 28, 20, Y, 4) + path('M16 22v-6a8 8 0 0 1 16 0v6', 'none') + circ(24, 31, 3, K),
    'student-tool-access': rect(6, 10, 36, 28, W, 4) + circ(16, 20, 3, B) + line('M22 20h14') + circ(32, 30, 3, G) + line('M12 30h14'),
    'school-usage-report': rect(6, 8, 36, 32, W, 4) + path('M10 32l8-10 7 6 12-14', 'none') + line('M10 32l8-10 7 6 12-14', 3)
  };
  /* --- richer, bigger-feeling art for the tool tiles (same 48x48 grid, softer outline, highlights, rays) --- */
  var D = '#2b3a67', DK = '#7b4fd0', DP = '#5b2fb0';
  function sh(c, w) { return 'fill="' + c + '" stroke="' + D + '" stroke-width="' + (w == null ? 1.8 : w) + '" stroke-linejoin="round" stroke-linecap="round"'; }
  function P2(d, c, w) { return '<path d="' + d + '" ' + sh(c, w) + '/>'; }
  function R2(x, y, w, h, c, r, sw) { return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + (r == null ? 3 : r) + '" ' + sh(c, sw) + '/>'; }
  function C2(x, y, r, c) { return '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" ' + sh(c) + '/>'; }
  function HI(d) { return '<path d="' + d + '" fill="#fff" opacity=".55"/>'; }
  function RAY(d, c, w) { return '<path d="' + d + '" fill="none" stroke="' + (c || O) + '" stroke-width="' + (w || 2.6) + '" stroke-linecap="round"/>'; }
  function TX(x, y, size, c, t, fam) { return '<text x="' + x + '" y="' + y + '" text-anchor="middle" font-size="' + size + '" font-weight="700" fill="' + c + '" stroke="' + D + '" stroke-width=".8" font-family="' + (fam || 'serif') + '">' + t + '</text>'; }
  var RICH = {
    'class-pointer': P2('M11 7l23 17-10.5 1.8 6.5 12.2-5.2 2.8L18.3 28.5 11 36z', '#ffffff', 0) + '<path d="M11 7l23 17-10.5 1.8 6.5 12.2-5.2 2.8L18.3 28.5 11 36z" fill="#eef5ff" stroke="#2f6fd6" stroke-width="2.4" stroke-linejoin="round"/>' + RAY('M33 7l3-4M39 12l5-2M40 19h5', O),
    'game-show': R2(7, 32, 34, 10, '#3a6fd8', 3) + HI('M9 34h30v2H9z') + P2('M11 32a13 13 0 0 1 26 0z', '#e63946') + HI('M15 28a9 9 0 0 1 7-8c-4 2-6 5-7 8z') + RAY('M24 8v5M13 12l3 4M35 12l-3 4M6 21l5 1M42 21l-5 1', Y),
    'name-picker': R2(6, 13, 28, 22, '#cfe9ff', 9) + C2(15, 27, 3.6, Y) + C2(23, 29, 3.6, O) + C2(19, 21, 3.6, '#ffe066') + C2(27, 22, 3.2, Y) + HI('M10 18a6 6 0 0 1 6-3z') + P2('M34 22h6l3-4', 'none', 2.4) + C2(43, 17, 2.6, R) + R2(11, 35, 18, 6, '#9a6a3a', 2),
    'chavrusa': P2('M4 21l15-4 5 3v18l-5-3-15 4z', '#3a86ff') + P2('M44 21l-15-4-5 3v18l5-3 15 4z', '#62b0ff') + '<path d="M8 25l10-2M8 30l10-2M40 25l-10-2M40 30l-10-2" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>' + RAY('M24 4v6M15 7l3 4M33 7l-3 4', Y),
    'posuk-practice-scroll': R2(11, 9, 26, 30, '#fbe7b0', 2) + '<path d="M16 18h16M16 23h16M16 28h12" stroke="#a9742a" stroke-width="1.8" stroke-linecap="round"/>' + R2(7, 5, 34, 8, '#e0a84a', 4) + R2(7, 35, 34, 8, '#e0a84a', 4) + HI('M10 7h28v2H10z'),
    'record-mishnayos': R2(6, 31, 36, 10, DK, 2) + R2(9, 20, 33, 10, '#8f5de0', 2) + R2(6, 9, 34, 10, DP, 2) + '<path d="M10 33v6M12 33v6M13 22v6M15 22v6M10 11v6M12 11v6" stroke="#ffd23f" stroke-width="1.8" stroke-linecap="round"/>' + HI('M8 10h30v2H8z'),
    'rashi-letters': P2('M7 10l5-2 12 2 12-2 5 2v28l-5-2-12 2-12-2-5 2z', '#f7e2a8') + TX(24, 30, 15, '#7a1f1f', '&#x5E8;&#x5E9;&#x5F4;&#x5D9;'),
    'shorashim': P2('M8 41c2-7 7-9 16-9s14 2 16 9z', '#8a5a2b') + '<path d="M24 33V22" stroke="#2f8f4e" stroke-width="3" stroke-linecap="round" fill="none"/>' + P2('M24 25C24 15 17 11 8 12c0 9 6 14 16 13z', '#3fbf6a') + P2('M24 21c0-8 6-12 15-11 0 8-6 12-15 11z', '#2bb673') + HI('M12 14c4 0 7 2 9 5-4-1-7-2-9-5z'),
    'sols-shoroshim': R2(6, 9, 36, 33, '#ffffff', 4) + P2('M6 13a4 4 0 0 1 4-4h28a4 4 0 0 1 4 4v6H6z', '#1a3ed4') + '<path d="M14 5v8M34 5v8" stroke="' + D + '" stroke-width="3" stroke-linecap="round"/>' + TX(24, 37, 19, '#1a3ed4', '&#x5E9;', 'serif'),
    'chazara': '<path d="M8 24a16 16 0 0 1 28-10" fill="none" stroke="#3a6fd8" stroke-width="5" stroke-linecap="round"/><path d="M40 24a16 16 0 0 1-28 10" fill="none" stroke="#5aa9ff" stroke-width="5" stroke-linecap="round"/>' + P2('M38 5l1 13-12-3z', '#3a6fd8', 1.4) + P2('M10 43l-1-13 12 3z', '#5aa9ff', 1.4),
    'gematria': TX(24, 35, 32, '#ff9f1c', '&#x5D2;&#x5DE;', 'serif'),
    'halacha': '<path d="M24 9v29" stroke="' + D + '" stroke-width="5" stroke-linecap="round"/><path d="M24 9v29" stroke="#ffc83a" stroke-width="2.6" stroke-linecap="round"/>' + P2('M14 42h20l-3-5H17z', '#ff9f1c') + '<path d="M8 15h32" stroke="' + D + '" stroke-width="4.4" stroke-linecap="round"/><path d="M8 15h32" stroke="#ffc83a" stroke-width="2" stroke-linecap="round"/>' + C2(24, 8, 3.4, '#ffd23f') + '<path d="M8 15l-5 13M8 15l5 13M40 15l-5 13M40 15l5 13" stroke="' + D + '" stroke-width="1.2"/>' + P2('M2 28h14c0 5-3 7-7 7s-7-2-7-7z', '#ffd23f') + P2('M32 28h14c0 5-3 7-7 7s-7-2-7-7z', '#ffd23f'),
    'daily-checklist': R2(9, 7, 30, 36, '#fffaf0', 4) + R2(16, 4, 16, 8, '#9a6a3a', 3) + '<path d="M14 20l3 3 5-6M14 31l3 3 5-6" fill="none" stroke="#2bb673" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M26 21h8M26 32h8" stroke="#9aa6bd" stroke-width="2.4" stroke-linecap="round"/>',
    'student-rewards': RAY('M5 12l4 2M43 12l-4 2M3 24h5M40 24h5', O) + P2('M14 8h20v11c0 7-4 11-10 11s-10-4-10-11z', '#ffd23f') + P2('M14 11H7c0 6 2 9 8 10M34 11h7c0 6-2 9-8 10', '#ffc83a', 1.8) + '<path d="M24 30v6" stroke="' + D + '" stroke-width="2.4"/>' + R2(15, 36, 18, 7, '#ff9f1c', 2) + star(24, 18, 6, W) + HI('M17 11v8c0 3 1 5 3 7-2-3-3-8-3-15z'),
    'weekly-quiz': R2(8, 8, 28, 34, '#e3efff', 3) + R2(15, 5, 14, 7, '#3a6fd8', 2) + '<path d="M13 20h4M13 27h4M13 34h4" stroke="#3a6fd8" stroke-width="3" stroke-linecap="round"/><path d="M21 20h10M21 27h10M21 34h6" stroke="#9aa6bd" stroke-width="2.4" stroke-linecap="round"/>' + P2('M31 36l12-19 4 3-12 19-6 2z', '#ffc83a') + P2('M41 17l4 3 2-3-4-3z', '#ef476f', 1.4),
    'class-activities': R2(7, 9, 34, 24, '#2f6fd6', 3) + R2(10, 12, 28, 18, '#7cc0ff', 1.5, 0) + P2('M21 16l11 6-11 6z', '#ffffff', 1.5) + P2('M3 35h42l-4 6H7z', '#cfd8e6') + HI('M11 13h16l-6 16H11z'),
    'class-dashboard': R2(5, 7, 38, 27, '#1e5aa8', 3) + R2(8, 10, 32, 21, '#eaf4ff', 1.5, 0) + R2(12, 22, 5, 7, '#3a86ff', 1, 1.2) + R2(20, 17, 5, 12, '#2bb673', 1, 1.2) + R2(28, 13, 5, 16, '#ffc83a', 1, 1.2) + '<path d="M24 34v5M15 41h18" stroke="' + D + '" stroke-width="3" stroke-linecap="round"/>',
    'class-reports': R2(6, 5, 36, 38, '#ffffff', 4) + R2(10, 9, 9, 30, '#3a6fd8', 2) + '<path d="M24 15h13M24 24h13M24 33h8" stroke="#2a9d5b" stroke-width="3.4" stroke-linecap="round"/>',
    'activity-history': R2(5, 9, 32, 30, '#ffffff', 4) + P2('M5 13a4 4 0 0 1 4-4h24a4 4 0 0 1 4 4v6H5z', '#e63946') + '<path d="M12 6v6M30 6v6" stroke="' + D + '" stroke-width="3" stroke-linecap="round"/><path d="M11 25h4M19 25h4M27 25h4M11 32h4M19 32h4" stroke="#9aa6bd" stroke-width="3" stroke-linecap="round"/>' + C2(36, 34, 9, '#ffffff') + '<path d="M36 28v6l4 2" fill="none" stroke="' + D + '" stroke-width="2.2" stroke-linecap="round"/>'
  };
  Object.keys(RICH).forEach(function (k) { ICONS[k] = RICH[k]; });
  var ALIAS = { 'student-tools': 'student-tool-access', 'view-as-teacher': 'view-as', 'bug-reports-owner': 'bug-reports', 'tool-access-overview': 'tool-access', 'usage-report': 'school-usage-report', 'school-usage': 'school-usage-report', 'owner-teacher-view': 'view-as' };
  function markup(id) { var k = ICONS[id] ? id : ALIAS[id]; return k && ICONS[k] ? '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="100%" height="100%" focusable="false">' + ICONS[k] + '</svg>' : null; }
  function svg(id, doc) {
    var m = markup(id); if (!m) return null;
    doc = doc || (typeof document !== 'undefined' ? document : null); if (!doc || typeof DOMParser === 'undefined') return null;
    var el = new DOMParser().parseFromString(m, 'image/svg+xml').documentElement;
    return doc.importNode(el, true);
  }
  return { ids: function () { return Object.keys(ICONS); }, markup: markup, svg: svg };
});
