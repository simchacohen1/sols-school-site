/*
 * Chanukah theme for sols.tools (Chanukah 5787 and every year after).
 *
 * ONE shared file. Pages do not edit anything: domain-redirect.js (already on almost every page) loads this file.
 *
 * What it does
 *  - A faint, static backdrop of dreidels, menorahs, doughnuts (sufganiyot), oil jugs and gelt in soft blue and gold.
 *    It is a single fixed layer BEHIND the page (body::before, z-index -1, pointer-events none) made from one tiny
 *    inline SVG tile. No images are downloaded and nothing is added to the page's own layout.
 *  - Home page only: a small menorah with the right number of candles for tonight, in normal page flow (never
 *    floating over anything), and a very slow drift of the backdrop (skipped on slow computers and for people who
 *    asked their device for less motion).
 *  - Turns on and off by the Hebrew date: 25 Kislev through the 8th day of Chanukah. The owner can force it on or off
 *    in Owner Admin (b3Games/siteSettings/chanukahTheme = "auto" | "on" | "off"; missing means auto).
 *  - Never runs in Class Pointer lessons, the whiteboard, quizzes, recording pages, embedded frames, or any page that
 *    sets <html data-no-chanukah>. Never prints.
 *
 * Testing helpers: ?chanukah=on or ?chanukah=off in the address changes only that browser tab (session).
 */
(function (root) {
  "use strict";

  var TIME_ZONE = "America/New_York";
  var SETTING_PATH = "/b3Games/siteSettings/chanukahTheme";
  var CACHE_KEY = "b3ChanukahThemeSetting";   // {v: "auto"|"on"|"off", t: ms}
  var SESSION_KEY = "b3ChanukahThemeTab";     // ?chanukah=on|off for this tab only
  var CACHE_MS = 10 * 60 * 1000;
  var DAY_MS = 86400000;

  // ---------------------------------------------------------------------------------------------------------
  // Hebrew calendar (built into the browser: Intl "hebrew" calendar). No library, no network.
  // ---------------------------------------------------------------------------------------------------------
  function hebrewParts(date) {
    var parts;
    try {
      parts = new Intl.DateTimeFormat("en-u-ca-hebrew", { timeZone: TIME_ZONE, day: "numeric", month: "long", year: "numeric" }).formatToParts(date);
    } catch (e) { return null; }
    var out = {};
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].type === "day") out.day = parseInt(parts[i].value, 10);
      else if (parts[i].type === "month") out.month = String(parts[i].value);
      else if (parts[i].type === "year") out.year = parseInt(parts[i].value, 10);
    }
    return out.day && out.month ? out : null;
  }

  function isKislev(p) { return !!p && /^kislev$/i.test(p.month); }

  // Chanukah day number for a moment: 1 = 25 Kislev ... 8 = the eighth day. 0 when it is not Chanukah.
  // Days follow the calendar date (the Hebrew date of that civil day), so day 1 is 25 Kislev itself.
  function chanukahDay(date) {
    for (var back = 0; back < 8; back++) {
      var p = hebrewParts(new Date(date.getTime() - back * DAY_MS));
      if (isKislev(p) && p.day === 25) return back + 1;
    }
    return 0;
  }

  // Candles to light TONIGHT (the night that starts the next Hebrew day). Night 1 is the evening of 24 Kislev, so on
  // Chanukah day d, tonight is night d + 1; on 24 Kislev itself tonight is night 1. After night 8 there is nothing to
  // light: on the eighth day (Zos Chanukah) the full menorah is shown with its own caption.
  function tonightsNight(date) {
    var d = chanukahDay(date);
    if (d >= 1 && d <= 7) return d + 1;
    if (d === 8) return 8;
    var tomorrow = chanukahDay(new Date(date.getTime() + DAY_MS));
    return tomorrow === 1 ? 1 : 0;
  }

  function info(date) {
    date = date || new Date();
    var d = chanukahDay(date);
    return { day: d, active: d >= 1, night: tonightsNight(date), eighth: d === 8 };
  }

  // setting: "auto" (default), "on", "off". Anything else counts as auto.
  function shouldShow(setting, date) {
    if (setting === "on") return true;
    if (setting === "off") return false;
    return chanukahDay(date || new Date()) >= 1;
  }

  // Pages where the backdrop must never appear (lessons, whiteboard, quizzes, recording pages).
  var OFF_PATHS = [
    /\/class-pointer-prototype\//i, /\/weekly-quiz\//i, /\/record_pesukim\//i, /\/record-mishnayos\//i,
    /\/kriah-assessment\//i, /\/hebrew-reading-validation\//i, /\/davening_student_app/i,
    /whiteboard/i, /quiz/i
  ];
  function pageIsExcluded(path, search) {
    var p = String(path || "");
    for (var i = 0; i < OFF_PATHS.length; i++) if (OFF_PATHS[i].test(p)) return true;
    return /[?&](?:mode|view|tool)=whiteboard\b/i.test(String(search || ""));
  }
  function isHomePath(path) { return /^\/(?:index\.html)?$/i.test(String(path || "")); }

  // ---------------------------------------------------------------------------------------------------------
  // Artwork: one small SVG tile, kept faint. Blue #7fa6e8, gold #e2b43a. Total well under 4 KB.
  // ---------------------------------------------------------------------------------------------------------
  var B = "#7fa6e8", G = "#e2b43a";
  function dreidel(x, y, r) {
    return '<g transform="translate(' + x + " " + y + ") rotate(" + r + ')" fill="' + B + '" stroke="' + G + '" stroke-width="2" stroke-linejoin="round">' +
      '<path d="M0-30V-20" fill="none" stroke-linecap="round"/><path d="M-5-30H5" fill="none" stroke-linecap="round"/>' +
      '<path d="M-16-20H16L22-2L0 28L-22-2Z"/><path d="M-22-2H22" fill="none"/></g>';
  }
  // Straight diagonal arms (no curves): four straight arms fan out to each side of a central stem, all ending level;
  // the shamash (centre candle) stands taller than the other eight.
  function menorah(x, y, r) {
    var arms = "", c = "", f = "";
    for (var k = 1; k <= 4; k++) for (var s = -1; s <= 1; s += 2) {
      var ex = s * k * 6;
      arms += "M0 16L" + ex + " 2";
      c += "M" + ex + " 2V-10";
      f += '<ellipse cx="' + ex + '" cy="-14" rx="1.9" ry="3" fill="' + G + '" stroke="none"/>';
    }
    c += "M0 16V-24";
    f += '<ellipse cx="0" cy="-28" rx="1.9" ry="3" fill="' + G + '" stroke="none"/>';
    return '<g transform="translate(' + x + " " + y + ") rotate(" + r + ')" fill="none" stroke="' + B + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="' + c + '" stroke-width="2.4"/>' + f + '<path d="' + arms + 'M0 16V26M-12 26H12" stroke="' + G + '"/></g>';
  }
  function sufganiyah(x, y, r) {
    return '<g transform="translate(' + x + " " + y + ") rotate(" + r + ')">' +
      '<ellipse rx="22" ry="15" fill="' + G + '" fill-opacity=".55" stroke="' + G + '" stroke-width="2"/>' +
      '<ellipse cy="-4" rx="14" ry="6" fill="#fff" fill-opacity=".7"/>' +
      '<circle cx="-8" cy="-5" r="1.6" fill="' + B + '"/><circle cx="2" cy="-7" r="1.6" fill="' + B + '"/><circle cx="9" cy="-3" r="1.6" fill="' + B + '"/><circle cx="-1" cy="-2" r="1.6" fill="' + B + '"/></g>';
  }
  function jug(x, y, r) {
    return '<g transform="translate(' + x + " " + y + ") rotate(" + r + ')" fill="' + G + '" fill-opacity=".45" stroke="' + G + '" stroke-width="2" stroke-linejoin="round">' +
      '<path d="M-6-26H6V-18C20-12 22 6 16 18C12 26 6 28 0 28S-12 26-16 18C-22 6-20-12-6-18Z"/>' +
      '<path d="M16-6C28-8 28 8 17 10" fill="none"/><path d="M-9-26H9" stroke="' + B + '" fill="none"/></g>';
  }
  function gelt(x, y, r) {
    return '<g transform="translate(' + x + " " + y + ") rotate(" + r + ')">' +
      '<circle r="17" fill="' + G + '" fill-opacity=".5" stroke="' + G + '" stroke-width="2"/>' +
      '<circle r="12" fill="none" stroke="' + B + '" stroke-width="1.5"/>' +
      '<path d="M0-9L8 5H-8ZM0 9L-8-5H8Z" fill="none" stroke="' + B + '" stroke-width="1.8" stroke-linejoin="round"/></g>';
  }
  function star(x, y, r) {
    return '<g transform="translate(' + x + " " + y + ") rotate(" + r + ')"><path d="M0-9L8 5H-8ZM0 9L-8-5H8Z" fill="none" stroke="' + B + '" stroke-width="2" stroke-linejoin="round"/></g>';
  }
  var TILE = 440;
  function tileSvg() {
    var art = dreidel(70, 80, -14) + menorah(250, 66, 6) + sufganiyah(372, 96, 14) + gelt(150, 220, 0) +
      jug(330, 248, -10) + dreidel(40, 330, 16) + sufganiyah(196, 350, -12) + menorah(380, 392, -8) +
      star(110, 150, 10) + star(300, 160, -8) + star(270, 300, 14) + star(410, 190, 0) + star(30, 230, 8) + star(220, 420, -6) +
      jug(95, 420, 12);
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + TILE + '" height="' + TILE + '" viewBox="0 0 ' + TILE + " " + TILE + '">' + art + "</svg>";
  }

  function menorahBannerSvg(candles) {
    // Small standalone menorah for the home page: straight diagonal arms, 8 candles level, the shamash (centre)
    // raised above them. `candles` of the 8 are lit, counted from the right (the order they are lit); shamash always.
    var out = "", arms = "", i;
    for (i = 0; i < 9; i++) {
      var x = 10 + i * 12, centre = i === 4;
      var top = centre ? 10 : 28;
      var pos = centre ? -1 : (i < 4 ? 7 - i : 8 - i);   // 0 = rightmost
      var lit = centre || (pos >= 0 && pos < candles);
      if (!centre) arms += "M58 70L" + x + " 46";
      out += '<rect x="' + (x - 1.8) + '" y="' + top + '" width="3.6" height="' + ((centre ? 70 : 46) - top) + '" rx="1.2" fill="' + (lit ? "#fff7d6" : "#cfe0fa") + '" stroke="#7fa6e8" stroke-width="1"/>';
      if (lit) out += '<ellipse class="b3ch-flame" cx="' + x + '" cy="' + (top - 5) + '" rx="3.2" ry="5" fill="#f5b82e" stroke="#e08a00" stroke-width=".8"/>';
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 116 90" width="116" height="90" role="img" focusable="false">' +
      '<path d="' + arms + '" fill="none" stroke="#c9972b" stroke-width="3" stroke-linecap="round"/>' + out +
      '<path d="M58 70V82M42 82H74" fill="none" stroke="#c9972b" stroke-width="3" stroke-linecap="round"/></svg>';
  }

  // ---------------------------------------------------------------------------------------------------------
  // Page work (browser only).
  // ---------------------------------------------------------------------------------------------------------
  var STYLE_ID = "b3-chanukah-style";
  var BANNER_ID = "b3-chanukah-menorah";
  var state = { setting: "auto", on: false };

  function slowDevice() {
    try {
      if (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2) return true;
      if (navigator.deviceMemory && navigator.deviceMemory <= 2) return true;
      if (navigator.connection && navigator.connection.saveData) return true;
    } catch (e) {}
    return false;
  }
  function reducedMotion() {
    try { return root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; }
  }

  function css(animate) {
    var uri = "data:image/svg+xml," + encodeURIComponent(tileSvg());
    return "html.b3-chanukah body{isolation:isolate}" +
      "html.b3-chanukah body::before{content:'';position:fixed;inset:0;z-index:-1;pointer-events:none;" +
        "background-image:linear-gradient(160deg,rgba(207,226,255,.45),rgba(255,248,222,.40)),url(\"" + uri + "\");" +
        "background-size:auto," + TILE + "px " + TILE + "px;opacity:.5}" +
      (animate ? "html.b3-chanukah-home body::before{inset:-" + TILE + "px;will-change:transform;animation:b3chDrift 150s linear infinite}" +
        "@keyframes b3chDrift{from{transform:translate3d(0,0,0)}to{transform:translate3d(" + TILE + "px," + TILE + "px,0)}}" +
        ".b3ch-flame{transform-box:fill-box;transform-origin:50% 100%;animation:b3chFlicker 3.2s ease-in-out infinite}" +
        ".b3ch-flame:nth-of-type(odd){animation-delay:-1.4s}" +
        "@keyframes b3chFlicker{0%,100%{transform:scaleY(1)}50%{transform:scaleY(1.12) scaleX(.94)}}" : "") +
      "#" + BANNER_ID + "{display:block;max-width:420px;margin:2px auto 14px;padding:6px 14px 8px;text-align:center;color:#33507f;border-radius:16px;background:rgba(255,255,255,.72)}" +
      "#" + BANNER_ID + " svg{display:block;margin:0 auto;width:92px;height:auto}" +
      "#" + BANNER_ID + " b{display:block;font-size:15px;line-height:1.3;color:#2a4170}" +
      "#" + BANNER_ID + " span{display:block;font-size:13px;line-height:1.3;color:#4b5f86}" +
      "@media print{html.b3-chanukah body::before,#" + BANNER_ID + "{display:none!important}}";
  }

  function readTabOverride() {
    try {
      var m = /[?&]chanukah=(on|off|auto)\b/i.exec(root.location.search || "");
      if (m) { root.sessionStorage.setItem(SESSION_KEY, m[1].toLowerCase()); }
      return root.sessionStorage.getItem(SESSION_KEY);
    } catch (e) { return null; }
  }
  function readCache() {
    try {
      var c = JSON.parse(root.localStorage.getItem(CACHE_KEY) || "null");
      if (c && /^(auto|on|off)$/.test(c.v)) return c;
    } catch (e) {}
    return null;
  }
  function writeCache(v) { try { root.localStorage.setItem(CACHE_KEY, JSON.stringify({ v: v, t: Date.now() })); } catch (e) {} }

  function databaseUrl() {
    var cfg = root.B3_FIREBASE_CONFIG;
    var u = cfg && cfg.databaseURL ? cfg.databaseURL : fetchedDbUrl;
    return u ? String(u).replace(/\/+$/, "") : "";
  }
  // The setting is world readable in the database rules (b3Games/siteSettings). Plain REST read: no Firebase SDK
  // and no sign-in are needed, so the loader stays tiny.
  // The database URL may carry a query (local emulator: http://127.0.0.1:9000?ns=demo), so build the URL, don't concatenate.
  function settingUrl(base) {
    try { var u = new URL(base); u.pathname = u.pathname.replace(/\/+$/, "") + SETTING_PATH + ".json"; return u.href; }
    catch (e) { return base + SETTING_PATH + ".json"; }
  }
  function fetchSetting(done) {
    var url = databaseUrl();
    if (!url || !root.fetch) { done(null); return; }
    var ctl = root.AbortController ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, 6000) : 0;
    root.fetch(settingUrl(url), { cache: "no-store", signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (v) { clearTimeout(timer); done(/^(auto|on|off)$/.test(v) ? v : (v === null ? "auto" : null)); })
      .catch(function () { clearTimeout(timer); done(null); });
  }

  // Never re-run firebase-config.js as a script (it would redeclare the page's own config and Firebase app).
  // If the page has not defined it yet, read the file as plain text and take only the databaseURL out of it.
  var fetchedDbUrl = "";
  function ensureConfig(next) {
    if (root.B3_FIREBASE_CONFIG || !root.document || !root.fetch) { next(); return; }
    if (root.document.readyState !== "complete") {
      // Let the page define its own config first (it may be the staging one); look again once it has loaded.
      root.addEventListener("load", function () { ensureConfig(next); }, { once: true });
      return;
    }
    root.fetch("/firebase-config.js", { cache: "force-cache" })
      .then(function (r) { return r.ok ? r.text() : ""; })
      .then(function (t) {
        var m = /databaseURL["']?\s*:\s*["'](https:\/\/[^"']+)["']/.exec(t || "");
        if (m) fetchedDbUrl = m[1];
        next();
      })
      .catch(function () { next(); });
  }

  function removeBanner() { var b = root.document.getElementById(BANNER_ID); if (b) b.remove(); }

  function addBanner(i) {
    if (root.document.getElementById(BANNER_ID) || !i.night) return;
    var h1 = root.document.querySelector("body > .subtitle") || root.document.querySelector("body > h1");
    var body = root.document.body;
    if (!body) return;
    var box = root.document.createElement("div");
    box.id = BANNER_ID;
    var label = i.eighth ? "Zos Chanukah — the eighth day" : "Tonight we light " + i.night + (i.night === 1 ? " candle" : " candles");
    var sub = i.eighth ? "All eight candles" : "plus the shamash";
    box.setAttribute("role", "img");
    box.setAttribute("aria-label", "Chanukah menorah. " + label);
    box.innerHTML = menorahBannerSvg(i.night) + "<b>Chanukah Sameach!</b><span>" + label + (i.eighth ? "" : " " + sub) + "</span>";
    if (h1 && h1.parentNode === body) h1.insertAdjacentElement("afterend", box);
    else body.insertBefore(box, body.firstChild);
  }

  function apply() {
    var doc = root.document, html = doc.documentElement;
    var path = root.location.pathname, search = root.location.search;
    var on = state.on && !pageIsExcluded(path, search) && !html.hasAttribute("data-no-chanukah");
    var home = on && isHomePath(path);
    html.classList.toggle("b3-chanukah", on);
    html.classList.toggle("b3-chanukah-home", home);
    var st = doc.getElementById(STYLE_ID);
    if (!on) { if (st) st.remove(); removeBanner(); return; }
    var animate = home && !slowDevice() && !reducedMotion();
    if (!st) { st = doc.createElement("style"); st.id = STYLE_ID; (doc.head || html).appendChild(st); }
    st.textContent = css(animate);
    if (home) {
      var run = function () { addBanner(info(new Date())); };
      if (doc.body) run(); else doc.addEventListener("DOMContentLoaded", run);
    } else removeBanner();
  }

  function decide(setting) {
    state.setting = setting;
    state.on = shouldShow(setting, new Date());
    apply();
  }

  function start() {
    var doc = root.document;
    if (!doc || root.top !== root.self) return;                        // never inside embedded frames
    if (doc.documentElement.hasAttribute("data-no-chanukah")) return;
    if (pageIsExcluded(root.location.pathname, root.location.search)) return;
    var tab = readTabOverride();
    if (tab && tab !== "auto") { decide(tab); return; }
    var cached = readCache();
    decide(cached ? cached.v : "auto");                               // instant, no flash, no waiting for the network
    if (cached && Date.now() - cached.t < CACHE_MS) return;
    ensureConfig(function () {
      fetchSetting(function (v) { if (v) { writeCache(v); if (v !== state.setting) decide(v); } });
    });
  }

  var api = { info: info, chanukahDay: chanukahDay, tonightsNight: tonightsNight, shouldShow: shouldShow,
    pageIsExcluded: pageIsExcluded, isHomePath: isHomePath, tileSvg: tileSvg, bannerSvg: menorahBannerSvg, SETTING_PATH: SETTING_PATH, CACHE_KEY: CACHE_KEY };
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root.document) {
    root.B3ChanukahTheme = api;
    start();
  }
})(typeof window !== "undefined" ? window : globalThis);
