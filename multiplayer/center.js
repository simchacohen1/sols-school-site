(function () {
  "use strict";
  // Opening, closing and timers use the school's clock (school-clock.js, the server's time), never this computer's own clock.
  function schoolNow() { return window.B3SchoolClock ? window.B3SchoolClock.now() : Date.now(); }
  var GAMES = [
    { key: "shorashim", name: "Shorashim Race", icon: "🔤", description: "Race classmates on the class shorashim.", url: "../shorashim/revamp/index.html", mode: "start" },
    { key: "yiddish", name: "Yiddish Race", icon: "🗣️", description: "Match Yiddish words with your classmates.", url: "../yiddish/index.html", mode: "start" },
    { key: "gematria", name: "Gematria Race", icon: "🔢", description: "Race friends in the existing Gematria game.", url: "../gematria/index.html", mode: "start" },
    { key: "weekly-quiz", name: "Quiz Center Race", icon: "📘", description: "Choose a quiz, then invite classmates to race.", url: "../weekly-quiz/practice.html", mode: "configure" },
    { key: "rashi-letters", name: "Rashi Letters Match", icon: "✍️", description: "Match Rashi letters in the live class game.", url: "../rashi-letters/student.html", mode: "start" },
    { key: "connect-four", name: "Connect 4", icon: "🟡", description: "Drop colored discs and connect four in a row.", url: "game.html?game=connect-four", mode: "start" },
    { key: "tic-tac-toe", name: "Tic Tac Toe", icon: "⭕", description: "Take turns and make three in a row.", url: "game.html?game=tic-tac-toe", mode: "start" },
    { key: "memory-match", name: "Memory Match", icon: "🧠", description: "Flip cards and find matching pairs with your class.", url: "game.html?game=memory-match", mode: "start" },
    { key: "checkers", name: "Checkers", icon: "♟️", description: "Jump opposing checkers and crown your kings.", url: "game.html?game=checkers", mode: "start" },
    { key: "reversi", name: "Othello", icon: "⚫", description: "Flip discs and finish with the most of your color.", url: "game.html?game=reversi", mode: "start" },
    { key: "bingo", name: "Bingo", icon: "🎱", description: "Mark called numbers and complete a line.", url: "game.html?game=bingo", mode: "start" },
    { key: "math-race", name: "Math Race", icon: "➕", description: "Solve the same friendly math problems for points.", url: "game.html?game=math-race", mode: "start" },
    { key: "set", name: "Set", icon: "🟣", description: "Spot groups of three cards with matching patterns.", url: "game.html?game=set", mode: "start" },
    { key: "ludo", name: "Ludo", icon: "🎲", description: "Roll the die and race four tokens home.", url: "game.html?game=ludo", mode: "start" },
    { key: "dominoes", name: "Dominoes", icon: "🁣", description: "Match tiles and empty your hand to win.", url: "game.html?game=dominoes", mode: "start" },
    { key: "go-fish", name: "Go Fish", icon: "🐟", description: "Ask classmates for cards and collect complete sets.", url: "game.html?game=go-fish", mode: "start" },
    { key: "uno-style", name: "Uno-style Cards", icon: "UNO", description: "Match colors and numbers with simple action cards.", url: "game.html?game=uno-style", mode: "start" },
    { key: "tag", name: "Regular Tag", icon: "🏷️", description: "Run around the playground. Tag a classmate and they are IT!", url: "playground.html?game=tag", mode: "start" },
    { key: "manhunt", name: "Manhunt", icon: "🔍", description: "Seekers hunt, hiders hide behind the slide, trees and bushes.", url: "playground.html?game=manhunt", mode: "start" },
    { key: "dreidel-ice", name: "Dreidel on Ice", icon: "❄️", description: "Hold to charge, let go to spin, tap to stay on the ice. Slide off or stop spinning and you are out. Last one spinning wins! Up to 12 players.", url: "ice.html?game=dreidel-ice", mode: "start" },
    { key: "dreidel-classic", name: "Dreidel Classic", icon: "🪙", description: "Ante up, spin well, and win the pot: נ ג ה ש. A good spin controls the letter.", url: "game.html?game=dreidel-classic", mode: "start" },
    { key: "dreidel-battle", name: "Dreidel Battle", icon: "⚔️", description: "Aim, hold and let go to send your dreidel into the arena. Last one still spinning wins.", url: "game.html?game=dreidel-battle", mode: "start" },
    { key: "dreidel-target", name: "Dreidel Target", icon: "🎯", description: "Aim and land your spinning dreidel close to the bullseye.", url: "game.html?game=dreidel-target", mode: "start" },
    { key: "dreidel-longest", name: "Longest Spin", icon: "⏱️", description: "Everyone spins at once. The last dreidel standing wins.", url: "game.html?game=dreidel-longest", mode: "start" },
    { key: "dreidel-bowling", name: "Dreidel Bowling", icon: "🎳", description: "Spin your dreidel down the lane and knock over the pins.", url: "game.html?game=dreidel-bowling", mode: "start" },
    { key: "dreidel-gelt", name: "Gelt Grab", icon: "🪙", description: "Steer your spinning dreidel across the table and grab the gelt.", url: "game.html?game=dreidel-gelt", mode: "start" },
    { key: "dreidel-letter", name: "Letter Hunt", icon: "🔤", description: "A letter is called. Time your spin to land on it.", url: "game.html?game=dreidel-letter", mode: "start" },
    { key: "dreidel-distance", name: "Dreidel Distance", icon: "📏", description: "Pick a real dreidel, aim down the runway and let go. Whose dreidel travels farthest while still spinning?", url: "game.html?game=dreidel-distance", mode: "start" },
    { key: "dreidel-championship", name: "Dreidel Championship", icon: "🏆", description: "Bring three dreidels into a tournament of different games. The last dreidel in each round is out. Last boy standing wins!", url: "game.html?game=dreidel-championship", mode: "start" }
  ];
  var sessionId = "", sessionName = "", db = null, roomsPollTimer = null, roomsCallable = null, roomsRequest = 0, scopeKey = "", classInfo = null, lockRef = null, lockListener = null;
  var statusBox = document.getElementById("accountStatus");
  var invitations = document.getElementById("invitations");
  var invitationSection = document.getElementById("invitationSection");
  var invitationSummary = document.getElementById("invitationSummary");
  // ── Game lock ──────────────────────────────────────────────────────────────
  function setupGameLock() {
    var wid = classInfo.workspaceId, cid = classInfo.classId;
    lockRef = db.ref("multiplayerCenter/workspaces/" + wid + "/classes/" + cid + "/gamesLocked");
    var isTeacher = classInfo.role === "teacher";

    if (isTeacher) {
      // EVERYTHING is CLOSED by default every day (every student tool and every game). The teacher ticks what he wants, presses
      // Open all (optionally for 10 / 20 / 30 minutes), or uses Open all / Close all. The rule lives in arcade-open-policy.js
      // (shared with the student gate and the server). Per-item "open by default for my class" is on the Defaults tab.
      var policy = window.B3ArcadeOpen;
      var classPath = "multiplayerCenter/workspaces/" + wid + "/classes/" + cid;
      var state = {}, groupMap = {};
      // Tools the owner hid from everyone (Owner Admin > Tools ON / OFF) are not in this panel at all.
      var schoolTools = {};
      var shownItems = function () { return policy.ITEMS.filter(function (item) { return !item.exempt && schoolTools[item.id] !== false; }); };
      // Tools only THIS class has (Shakla v'Tarya for B5 ET Morning): listed with the student tools, in no other class's panel.
      var classOnly = window.B3HomeToolRegistry ? window.B3HomeToolRegistry.classItems(cid) : [];
      var allIds = shownItems().concat(classOnly).map(function (item) { return item.id; });
      var ticked = {};
      var tab = "open";
      // One clear button at the top opens the lock panel "What can the boys use?" (the only open/close control). Settings has its own button.
      var topBar = document.createElement("div");
      topBar.id = "mcTopBar";
      var lockStatus = document.createElement("strong");
      lockStatus.id = "gameLockStatus";
      lockStatus.setAttribute("aria-live", "polite");
      var timerOptions = [["0", "Rest of today"], ["5", "5 min"], ["10", "10 min"], ["15", "15 min"], ["20", "20 min"], ["30", "30 min"], ["custom", "Custom…"]];
      // The teacher's choice is kept here, so it survives the panel redrawing (which happens every time something opens or closes).
      var timerChoice = { value: "0", custom: "" };
      var makeTimer = function (id) {
        var select = document.createElement("select");
        select.id = id; select.setAttribute("aria-label", "How long to open for");
        timerOptions.forEach(function (o) { var opt = document.createElement("option"); opt.value = o[0]; opt.textContent = o[1]; select.appendChild(opt); });
        select.value = timerChoice.value;
        // Custom: the teacher types any number of minutes (opening never goes past the end of today).
        var wrap = document.createElement("span"); wrap.className = "bp-custom";
        var input = document.createElement("input");
        input.id = id + "Custom"; input.type = "number"; input.min = "1"; input.max = "600"; input.step = "1"; input.inputMode = "numeric";
        input.placeholder = "e.g. 45"; input.setAttribute("aria-label", "Minutes to stay open"); input.value = timerChoice.custom;
        var unit = document.createElement("span"); unit.textContent = "min";
        wrap.append(input, unit);
        var showCustom = function () { wrap.hidden = select.value !== "custom"; };
        showCustom();
        select.addEventListener("change", function () { timerChoice.value = select.value; showCustom(); if (select.value === "custom") input.focus(); });
        input.addEventListener("input", function () { timerChoice.custom = input.value; });
        return { select: select, custom: wrap };
      };
      // Minutes to open for: 0 = rest of today; NaN = Custom picked but no whole number of minutes (1 or more) typed yet.
      var timerMinutes = function () {
        if (timerChoice.value !== "custom") return Number(timerChoice.value) || 0;
        var m = Number(String(timerChoice.custom).trim());
        return String(timerChoice.custom).trim() !== "" && Number.isFinite(m) && m >= 1 ? Math.round(m) : NaN;
      };
      // One place that writes: every button builds its writes from the shared policy, then sends one atomic update.
      var send = function (values, done) {
        var paths = {};
        Object.keys(values).forEach(function (key) { paths[classPath + "/" + key] = values[key]; });
        db.ref().update(paths).then(function () { if (done) done(); }).catch(function (err) {
          lockStatus.textContent = "Could not change what is open. " + ((err && err.code === "PERMISSION_DENIED") ? "This class is not set up for it yet." : (err && err.message || ""));
        });
      };
      var settingsUrl = "../games-tools-settings.html?class=" + encodeURIComponent(cid) + "&workspace=" + encodeURIComponent(wid);
      var boysBtn = document.createElement("button");
      boysBtn.id = "whatBoysBtn"; boysBtn.type = "button"; boysBtn.className = "btn"; boysBtn.textContent = "\uD83D\uDD12 What can the boys use?";
      boysBtn.addEventListener("click", function () { openChooser(); });
      var settingsBtn = document.createElement("button");
      settingsBtn.id = "mcSettingsBtn"; settingsBtn.type = "button"; settingsBtn.className = "btn"; settingsBtn.textContent = "\u2699 Settings";
      // While the new lock is on, the boys follow only "What's open, when" (one-lock.html): then this bar says what is open now, with one
      // link to change it, instead of the old lock button and its count, which would say something else (shared/one-lock-door.js).
      var openLine = document.createElement("p"), openText = document.createElement("span"), openChange = document.createElement("a");
      openLine.id = "mcOpenNow"; openLine.hidden = true; openText.id = "mcOpenNowText"; openText.setAttribute("role", "status");
      var openTitle = document.createElement("b"); openTitle.textContent = "Open now: ";
      openChange.id = "mcOpenNowChange"; openChange.textContent = "Change"; openChange.title = "\uD83D\uDD12 What's open, when"; openChange.href = "../one-lock.html?class=" + encodeURIComponent(cid);
      openLine.append(openTitle, openText, openChange);
      topBar.append(openLine, boysBtn, lockStatus, settingsBtn);
      var headerEl = document.querySelector("main > header");
      if (headerEl) headerEl.after(topBar); else document.querySelector("main").prepend(topBar);
      // Settings: a side panel holding Game points and Linked classes.
      var settingsDialog = document.createElement("dialog");
      settingsDialog.id = "mcSettings";
      var sHead = document.createElement("div"); sHead.className = "mc-settings-head";
      var sTitle = document.createElement("strong"); sTitle.textContent = "\u2699 Settings";
      var sClose = document.createElement("button"); sClose.type = "button"; sClose.id = "mcSettingsClose"; sClose.className = "btn"; sClose.textContent = "\u2715"; sClose.setAttribute("aria-label", "Close settings");
      sClose.addEventListener("click", function () { settingsDialog.close(); });
      sHead.append(sTitle, sClose);
      var sBody = document.createElement("div"); sBody.className = "mc-settings-body";
      ["gamePointsSettings", "linkedClassesSettings"].forEach(function (nid) { var node = document.getElementById(nid); if (node) sBody.appendChild(node); });
      settingsDialog.append(sHead, sBody);
      document.body.appendChild(settingsDialog);
      settingsBtn.addEventListener("click", function () { if (typeof settingsDialog.showModal === "function") { if (!settingsDialog.open) settingsDialog.showModal(); } else settingsDialog.setAttribute("open", ""); });
      settingsDialog.addEventListener("click", function (e) { if (e.target === settingsDialog) settingsDialog.close(); });

      // The chooser: a checklist of every student tool and every game, plus the per-item defaults.
      var dialog = document.createElement("dialog");
      dialog.id = "itemChooser";
      dialog.style.cssText = "width:min(860px,94vw);max-height:92vh;padding:0;border:1px solid #94a3b8;border-radius:16px;overflow:hidden";
      var chooserBody = document.createElement("div");
      chooserBody.style.cssText = "display:flex;flex-direction:column;max-height:92vh";
      dialog.appendChild(chooserBody);
      // ?view=panel: the same panel as a full page (sections side by side), no pop-up. Both read the same live data, so they stay in sync.
      var pageMode = new URLSearchParams(location.search).get("view") === "panel";
      var panelShown = function () { return pageMode || dialog.open; };
      if (pageMode) {
        var pageEl = document.createElement("div");
        pageEl.id = "panelPage";
        pageEl.appendChild(chooserBody);
        document.body.appendChild(pageEl);
        document.documentElement.classList.add("boys-panel-page");
      } else document.body.appendChild(dialog);
      var itemOpen = function (id) { return policy.evaluate(state, id, schoolNow()).open; };
      var ICONS = { "chazara": "🔁", "class-gallery": "🖼️", "class-pointer": "👆", "daily-checklist": "✅", "halacha": "📔", "mishnayos-practice": "📚", "posuk-practice-scroll": "📖", "sefer-hamitzvos": "⚖️", "student-rewards": "🏆", "class-activities": "🎯", "my-island": "🏝️", "game-show": "🎤", "shorashim": "🌱", "sols-shoroshim": "🗓️", "yiddish": "🔤", "gematria": "🔢", "weekly-quiz": "📝", "rashi-letters": "אב", "connect-four": "🔴", "tic-tac-toe": "❌", "memory-match": "🃏", "checkers": "♟️", "reversi": "⚫", "bingo": "🎱", "math-race": "➕", "set": "🔷", "ludo": "🎲", "dominoes": "🁣", "go-fish": "🐟", "uno-style": "🂡", "tag": "🏃", "manhunt": "🔍" };
      var IMG = ["class-pointer","game-show","posuk-practice-scroll","mishnayos-practice","rashi-letters","shorashim","chazara","gematria","halacha","yiddish","sefer-hamitzvos","daily-checklist","student-rewards","weekly-quiz","class-gallery","chayus-meter","davening","homework","chavrusa","word-bank","work-timer","class-activities","my-island"];
      var itemIcon = function (item) { return item.lab ? (item.icon || "🧪") : ICONS[item.id] || (item.id.indexOf("dreidel") === 0 ? "🪀" : "🎮"); };
      var sectionColors = { tool: "#2f80ed", learning: "#8b5cf6", recess: "#22a447", lab: "#7c3aed" };
      var styleEl = document.createElement("style");
      styleEl.textContent = ".bp-sec{border-radius:16px;margin:0 0 12px;overflow:hidden;border:1px solid #dbe4f0}"
        + ".bp-sec>h3{margin:0;padding:8px 14px;color:#fff;font-size:20px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}"
        + ".bp-sec>h3 .bp-btns{margin-left:auto;display:inline-flex;gap:8px}"
        + ".bp-sec>h3 button{background:#fff;color:#1d4ed8;border:2px solid #cbd5e1;border-radius:16px;font-weight:800;font-size:14px;padding:4px 14px;cursor:pointer}"
        + ".bp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:8px;padding:8px;background:#f1f5fb}"
        + ".bp-item{display:flex;align-items:center;gap:10px;background:#fff;border:1px solid #d4deec;border-radius:14px;padding:8px 10px;font-weight:800;font-size:16px;box-shadow:0 1px 2px #0001}"
        + ".bp-item .bp-ic{width:34px;text-align:center;font-size:26px;flex:none}.bp-item .bp-nm{flex:1;min-width:0}"
        + ".bp-item .bp-sw{min-width:72px;border:0;border-radius:16px;color:#fff;font-weight:800;font-size:14px;padding:5px 12px;cursor:pointer}"
        // While the class is locked each card has two lines: the name on its own line, then Allow now + Open/Closed (nothing overlaps).
        + ".bp-item.bp-locked{flex-wrap:wrap;row-gap:4px}.bp-item.bp-locked .bp-nm{flex:1 1 calc(100% - 60px);overflow-wrap:anywhere}.bp-item.bp-locked .bp-allow{margin-left:auto}"
        + ".bp-item .bp-allow{border:2px solid #f59e0b;background:#fff7ed;color:#9a3412;border-radius:14px;font-weight:800;font-size:13px;padding:3px 10px;cursor:pointer;white-space:nowrap}"
        + ".bp-item .bp-allow.on{background:#f59e0b;color:#fff}.bp-item.bp-allowed{border-color:#f59e0b;box-shadow:0 0 0 2px #fde68a}"
        + "#allowStrip{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:6px 16px 0;padding:6px 12px;border-radius:12px;background:#fff7ed;border:2px solid #fdba74;color:#7c2d12;font-weight:800;font-size:15px}"
        + "#allowStrip .bp-allow-text{flex:1 1 300px;min-width:0}#allowStrip button{border:0;border-radius:12px;background:#c2410c;color:#fff;font-weight:800;font-size:15px;padding:6px 14px;cursor:pointer}"
        + ".bp-foot{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:10px 16px;background:#e8f0fb;border-top:1px solid #cfdcee;font-weight:800}"
        + ".bp-foot select,.bp-foot input{font-size:16px;padding:6px 10px;border-radius:10px;border:1px solid #94a3b8;font-weight:700}"
        + ".bp-foot .bp-custom{display:inline-flex;align-items:center;gap:6px}.bp-foot .bp-custom[hidden]{display:none}.bp-foot .bp-custom input{width:5.5em}";
      document.head.appendChild(styleEl);
      var groupBlocks = function (render, groupButton) {
        var wrap = document.createElement("div");
        wrap.style.cssText = "overflow:auto;padding:12px 16px 4px;flex:1 1 auto;min-height:0";
        if (pageMode) wrap.className = "bp-cols";
        var sections = [{ sid: "tool", name: "Student tools", items: shownItems().filter(function (item) { return item.group === "tool" && !item.category; }).concat(classOnly) }];
        // Teacher Labs: this class's lab tools (each closed by default, its own switch). Loaded from the server below.
        if (labItems.length) sections.push({ sid: "lab", name: "Lab tools", items: labItems });
        policy.GROUPS.forEach(function (g) {
          sections.push({ sid: g.id, name: g.name, items: shownItems().filter(function (item) { return (item.group === "game" || item.category) && policy.groupOf(item.id, groupMap, (state.itemAccess || {}).group) === g.id; }) });
        });
        sections.forEach(function (sec) {
          var box = document.createElement("section");
          box.className = "bp-sec";
          var heading = document.createElement("h3");
          heading.setAttribute("data-section", sec.sid);
          heading.style.background = sectionColors[sec.sid] || "#475569";
          heading.appendChild(document.createTextNode(sec.name));
          var extra = groupButton ? groupButton(sec) : null;
          if (extra) heading.appendChild(extra);
          var grid = document.createElement("div");
          grid.className = "bp-grid";
          sec.items.forEach(function (item) { grid.appendChild(render(item)); });
          box.append(heading, grid);
          wrap.appendChild(box);
        });
        return wrap;
      };
      // Whole-class lock banner (state + Unlock class for N min / Lock / Follow the schedule); one element, re-attached on every redraw.
      var lockBar = window.B3ClassLockBarUI ? window.B3ClassLockBarUI.create(cid) : null;
      // The panel (and the lock status) show nothing until all three places have answered once, so it never shows everything
      // "Closed" for a moment before the real answers arrive (no-flash rule). A failed read counts as answered.
      var panelAnswered = {};
      // Teacher Labs tools given to this class (teacherLabs forClass; the server checks the teacher teaches this class).
      var labItems = [];
      (function loadLabTools() {
        try {
          var auth = window.firebase && firebase.auth && firebase.auth();
          var user = auth && auth.currentUser;
          if (!user) { if (auth) { var off = auth.onAuthStateChanged(function (u) { if (u) { off(); loadLabTools(); } }); } return; }
          user.getIdToken().then(function (token) {
            return fetch("https://us-central1-b3-games.cloudfunctions.net/teacherLabs", { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: JSON.stringify({ action: "forClass", classId: cid }) });
          }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
            if (!d || !Array.isArray(d.tools)) return;
            labItems = d.tools.filter(function (t) { return policy.isLabItem && policy.isLabItem(t.item); }).map(function (t) { return { id: t.item, name: String(t.name || "Lab tool"), icon: String(t.icon || "🧪"), group: "tool", lab: true }; });
            if (labItems.length && panelShown() && panelDataReady()) drawChooser();
          }).catch(function () { /* no lab tools for this class */ });
        } catch (e) { /* no lab tools */ }
      })();
      var panelDataReady = function () { return !!(panelAnswered.gamesLocked && panelAnswered.itemAccess && panelAnswered.school && panelAnswered.schoolTools); };
      // "Allow now" (lock-allow-core.js): while the class is LOCKED the teacher lets one tool or game (or a few) through for the
      // "Opened tools stay open" time, without changing the normal open/closed list. B3 ET / WT: the site-wide lock (same summary as
      // the lock bar above). Other classes: their own class lock (b3Games/.../classes/<c>/access, siteEnabled).
      // Open or closed, and until when: the one timetable and the one choice of the class (class-day.js).
      var allowCore = window.B3LockAllowCore, dayRules = window.B3ClassDay;
      var classLock = { known: false, locked: false, inClass: false, whole: false, was: null, site: null, row: {} };
      // Closed by itself right now because a class time is running: the games, or everything when the class closes the whole site.
      var shutInClass = function (id) { return classLock.inClass && (classLock.whole || policy.closesInClass(id)); };
      // Games left open close when the next class time starts (everything does, when the class closes the whole site).
      var closesAt = function () { return dayRules ? dayRules.nextStart(dayRules.timesOf(cid, { settings: classLock.site, schedule: classLock.row.schedule }), schoolNow()) : 0; };
      var recomputeClassLock = function () {
        var locked = false, known = false, inClass = false, whole = false, free = false, b3 = cid === "et" || cid === "wt";
        if (dayRules && (b3 ? classLock.site : classLock.row.answered >= 3)) {
          var st = dayRules.status({ classId: cid, settings: b3 ? classLock.site : null, access: classLock.row.access, siteEnabled: classLock.row.siteEnabled, schedule: classLock.row.schedule }, schoolNow());
          known = true; locked = !st.open && st.reason !== "emergency"; inClass = st.reason === "class"; whole = st.wholeSite; free = st.free;
        }
        var changed = known !== classLock.known || locked !== classLock.locked || inClass !== classLock.inClass || whole !== classLock.whole || free !== (state.free === true);
        classLock.known = known; classLock.locked = locked; classLock.inClass = inClass; classLock.whole = whole; state.free = free;
        // Unlocking the class goes back to the normal list: the allowances are removed (the boys' pages ignore them while open anyway).
        if (known && classLock.was === true && !locked && allowCore && allowCore.allowedIds(state.itemAccess, schoolNow()).length) send(allowCore.stopAllWrites(state.itemAccess));
        if (known) classLock.was = locked;
        if (changed && panelShown() && panelDataReady()) drawChooser();
      };
      (function watchClassLock() {
        if (!allowCore) return;
        if (cid === "et" || cid === "wt") {
          var tries = 0;
          var hook = function () {
            if (window.B3SiteSettings && window.B3SiteSettings.subscribe) { window.B3SiteSettings.subscribe(function (s) { classLock.site = s; recomputeClassLock(); }); return; }
            if (++tries < 60) setTimeout(hook, 500);   // the lock bar loads site-settings.js by itself
          };
          hook();
        } else {
          var rowPath = "b3Games/workspaces/" + wid + "/classes/" + cid + "/";
          classLock.row.answered = 0;
          ["access", "siteEnabled", "schedule"].forEach(function (leaf) {
            var first = true;
            var answered = function () { if (first) { first = false; classLock.row.answered++; } recomputeClassLock(); };
            db.ref(leaf === "schedule" ? "multiplayerCenter/workspaces/" + wid + "/classes/" + cid + "/schedule" : rowPath + leaf).on("value", function (snap) { classLock.row[leaf] = snap.val(); answered(); }, answered);
          });
        }
        setInterval(recomputeClassLock, 15000);   // a scheduled lock and a timed unlock end by the clock
      })();
      var allowedUntilOf = function (id) { return allowCore ? allowCore.allowedUntil(state.itemAccess, id, schoolNow()) : 0; };
      var allowLabel = function (ms) { return new Date(ms).toLocaleTimeString([], { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }); };
      var drawChooser = function () {
        if (!panelDataReady()) {
          var wait = document.createElement("div"); wait.style.cssText = "padding:40px;text-align:center"; wait.innerHTML = window.B3Loading ? B3Loading.spinnerHTML() : "";
          chooserBody.replaceChildren(wait); return;
        }
        chooserBody.replaceChildren();
        var head = document.createElement("div");
        head.style.cssText = "display:flex;align-items:center;gap:8px;padding:10px 16px 6px";
        var title = document.createElement("strong");
        title.textContent = "What can the boys use?"; title.style.cssText = "flex:1;font-size:26px;text-align:center;padding-left:40px";
        // Inside the teacher bar's pop-up the window's own title already says this: show it only once.
        var embedded = document.documentElement.classList.contains("boys-panel-embed");
        if (embedded) { title.textContent = ""; title.setAttribute("aria-hidden", "true"); title.style.padding = "0"; }
        head.appendChild(title);
        if (pageMode) {
          title.style.paddingLeft = "0"; title.style.textAlign = "left";
          var back = document.createElement("a");
          back.id = "panelBackLink"; back.href = "../teacher-home.html?class=" + encodeURIComponent(cid); back.textContent = "\u2190 Back to teacher home";
          back.style.cssText = "font-size:15px;font-weight:700;color:#1d4ed8";
          head.appendChild(back);
        }
        var closeX = document.createElement("button");
        closeX.type = "button"; closeX.textContent = "✕"; closeX.id = "chooserCloseBtn"; closeX.setAttribute("aria-label", "Close");
        closeX.className = "btn"; closeX.style.cssText = "padding:6px 12px;border-radius:50%;font-size:18px;background:#e2e8f0;color:#0f172a";
        closeX.addEventListener("click", function () { dialog.close(); });
        if (!pageMode) head.appendChild(closeX);
        var note = document.createElement("p");
        note.id = "chooserNote";
        note.style.cssText = "margin:0;padding:0 16px;font-size:13px;color:#b91c1c";
        var timer = makeTimer("itemTimerDlg");
        // Open with the chosen time; with Custom and no minutes typed, ask for them instead of opening.
        var openFor = function (ids) {
          var minutes = timerMinutes();
          if (isNaN(minutes)) { note.textContent = "Type how many minutes (Custom) first."; var box = document.getElementById("itemTimerDlgCustom"); if (box) box.focus(); return; }
          note.textContent = "";
          var writes = policy.openWrites(ids, schoolNow(), minutes, closesAt(), classLock.whole);
          // What is closed by the class time is let through as well when the teacher opens it, for the same time.
          if (classLock.inClass && allowCore) Object.assign(writes, allowCore.allowWrites(ids.filter(shutInClass), schoolNow(), minutes, closesAt()));
          send(writes);
        };
        var closeNow = function (ids) {
          var writes = policy.closeWrites(ids, schoolNow());
          if (classLock.inClass && allowCore) Object.assign(writes, allowCore.stopWrites(ids));
          send(writes);
        };
        var list = groupBlocks(function (item) {
          // A game (or tool) the class time closed is open only when the teacher opened it for class.
          var isOpen = shutInClass(item.id) && allowCore ? allowedUntilOf(item.id) > 0 : itemOpen(item.id);
          var card = document.createElement("div");
          card.className = "bp-item"; card.setAttribute("data-item", item.id);
          var ic = document.createElement("span"); ic.className = "bp-ic"; ic.setAttribute("aria-hidden", "true");
          if (IMG.indexOf(item.id) > -1) { var im = document.createElement("img"); im.src = "../assets/item-icons/" + item.id + ".webp"; im.alt = ""; im.width = 34; im.height = 34; im.loading = "lazy"; ic.appendChild(im); } else ic.textContent = itemIcon(item);
          var nm = document.createElement("span"); nm.className = "bp-nm"; nm.textContent = item.name;
          var sw = document.createElement("button");
          sw.type = "button"; sw.className = "bp-sw"; sw.setAttribute("data-switch", item.id);
          sw.setAttribute("role", "switch"); sw.setAttribute("aria-checked", isOpen ? "true" : "false"); sw.setAttribute("aria-label", item.name + (isOpen ? ": open, tap to close" : ": closed, tap to open"));
          sw.textContent = isOpen ? "Open" : "Closed";
          sw.style.background = isOpen ? "#16a34a" : "#8b95a5";
          sw.addEventListener("click", function () {
            note.textContent = "";
            if (isOpen) closeNow([item.id]);
            else openFor([item.id]);
          });
          card.append(ic, nm);
          if (classLock.locked && !classLock.inClass && allowCore) {
            card.classList.add("bp-locked");
            var allowedTill = allowedUntilOf(item.id);
            var al = document.createElement("button");
            al.type = "button"; al.className = "bp-allow" + (allowedTill ? " on" : ""); al.setAttribute("data-allow", item.id);
            al.textContent = allowedTill ? "Stop allowing" : "Allow now";
            al.setAttribute("aria-label", allowedTill ? item.name + ": allowed until " + allowLabel(allowedTill) + ", tap to stop allowing" : item.name + ": allow now during the lock");
            if (allowedTill) { card.classList.add("bp-allowed"); card.title = "Allowed during the lock until " + allowLabel(allowedTill); }
            al.addEventListener("click", function () {
              note.textContent = "";
              if (allowedTill) { send(allowCore.stopWrites([item.id])); return; }
              var minutes = timerMinutes();
              if (isNaN(minutes)) { note.textContent = "Type how many minutes (Custom) first."; var box = document.getElementById("itemTimerDlgCustom"); if (box) box.focus(); return; }
              send(allowCore.allowWrites([item.id], schoolNow(), minutes, closesAt()));
            });
            card.appendChild(al);
          }
          card.appendChild(sw);
          return card;
        }, function (sec) {
          var ids = sec.items.map(function (item) { return item.id; });
          var pair = document.createElement("span");
          pair.className = "bp-btns";
          var o = document.createElement("button");
          o.type = "button"; o.id = "chooserOpenGroup-" + sec.sid; o.textContent = "Open all"; o.setAttribute("aria-label", "Open all " + sec.name);
          o.addEventListener("click", function () { openFor(ids); });
          var c = document.createElement("button");
          c.type = "button"; c.id = "chooserCloseGroup-" + sec.sid; c.textContent = "Close all"; c.setAttribute("aria-label", "Close all " + sec.name);
          c.addEventListener("click", function () { closeNow(ids); });
          pair.append(o, c);
          return pair;
        });
        var foot = document.createElement("div");
        foot.className = "bp-foot";
        var lab = document.createElement("label");
        lab.textContent = "Opened tools stay open: "; lab.setAttribute("for", "itemTimerDlg");
        foot.append(lab, timer.select, timer.custom);
        var settingsA = document.createElement("a");
        settingsA.id = "chooserSettingsLink"; settingsA.href = settingsUrl; if (embedded) settingsA.target = "_top"; settingsA.textContent = "Games & tools settings";
        settingsA.style.cssText = "margin-left:auto;color:#1d4ed8;font-size:17px";
        foot.appendChild(settingsA);
        // In the teacher bar's pop-up the window already has the title and the one close button: no second header row.
        var top = embedded ? [] : [head];
        var strip = allowStrip();
        chooserBody.append.apply(chooserBody, top.concat(lockBar ? [lockBar] : [], strip ? [strip] : [], [note, list, foot]));
        // Full page (?view=panel): the page always fits the screen (1366x768); only the list scrolls inside its own box
        // (while the class is locked the cards are two lines high, see .bp-locked).
        if (pageMode) { fitPanelList = function () { var t = list.getBoundingClientRect().top + window.scrollY; list.style.maxHeight = Math.max(220, Math.floor(window.innerHeight - t - foot.getBoundingClientRect().height - 6)) + "px"; }; requestAnimationFrame(fitPanelList); }
      };
      // While the class is locked: which items are let through right now, until when, and "Stop allowing all".
      var allowStrip = function () {
        if (!classLock.locked || !allowCore) return null;
        var box = document.createElement("div");
        box.id = "allowStrip"; box.setAttribute("role", "status");
        var ids = allowCore.allowedIds(state.itemAccess, schoolNow());
        var text = document.createElement("span"); text.className = "bp-allow-text";
        if (!ids.length && classLock.inClass) { text.textContent = classLock.whole ? "\uD83D\uDD52 Class time: everything is closed. Tap a tool to open only that one for class." : "\uD83D\uDD52 Class time: games are closed, learning tools work as you set them. Tap a game to open only that one for class."; box.appendChild(text); return box; }
        if (!ids.length) { text.textContent = "\uD83D\uDD12 Class is locked. Press \u201cAllow now\u201d on a tool or game to let only that one through (for the time below)."; box.appendChild(text); return box; }
        var nameOf = function (id) { var hit = policy.ITEMS.concat(classOnly, labItems).filter(function (i) { return i.id === id; })[0]; return hit ? hit.name : id; };
        text.textContent = (classLock.inClass ? "\u2705 Open during class: " : "\u2705 Allowed during the lock: ") + ids.map(function (id) { return nameOf(id) + " (until " + allowLabel(allowedUntilOf(id)) + ")"; }).join(", ") + ". " + (!classLock.inClass ? "Everything else stays locked." : classLock.whole ? "Everything else stays closed." : "The other games stay closed.");
        var stopAll = document.createElement("button");
        stopAll.type = "button"; stopAll.id = "allowStopAll"; stopAll.textContent = ids.length > 1 ? "Stop allowing all" : "Stop allowing";
        stopAll.addEventListener("click", function () { send(allowCore.stopAllWrites(state.itemAccess)); });
        box.append(text, stopAll);
        return box;
      };
      var fitPanelList = function () {};
      window.addEventListener("resize", function () { fitPanelList(); });
      var openChooser = function () {
        drawChooser();
        if (pageMode) return;
        if (typeof dialog.showModal === "function") { if (!dialog.open) dialog.showModal(); } else dialog.setAttribute("open", "");
      };

      var clock = function (ms) { return new Date(ms).toLocaleTimeString([], { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }); };
      var applyTeacherLockUI = function () {
        if (!panelDataReady()) { lockStatus.textContent = ""; return; }
        if (classLock.inClass) {
          var inUse = allowCore ? allowCore.allowedIds(state.itemAccess, schoolNow()).length : 0;
          lockStatus.textContent = inUse ? "🟢 Class time: " + inUse + " open" : classLock.whole ? "🕒 Class time: everything is closed." : "🕒 Class time: games are closed.";
          lockStatus.style.color = inUse ? "#166534" : "#991b1b"; return;
        }
        var openIds = allIds.filter(itemOpen), soonest = 0;
        openIds.forEach(function (id) { var r = policy.evaluate(state, id, schoolNow()); if (r.until > 0 && (!soonest || r.until < soonest)) soonest = r.until; });
        var text = "🔴 Everything is closed. Boys see “closed right now”.";
        if (openIds.length) {
          text = "🟢 " + openIds.length + " of " + allIds.length + " open";
          if (soonest) { var left = Math.max(0, Math.round((soonest - schoolNow()) / 1000)); text += left < 3600 ? " · next closes in " + Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0") : " · until " + clock(soonest); }
        } else if (state.gamesLocked === true) text = "🔒 Games are locked. Press Open all or Choose what to open.";
        lockStatus.textContent = text;
        lockStatus.style.color = openIds.length ? "#166534" : "#991b1b";
      };
      // Which of the two shows. The old panel waits for this answer too, so it is never drawn for a moment while the new lock is on.
      var lockDoor = window.B3OneLockDoor && window.B3OneLockClient ? window.B3OneLockDoor.create({ token: function () { var u = window.firebase && firebase.auth && firebase.auth().currentUser; return u ? u.getIdToken() : ""; }, onChange: function () { paintDoor(); } }) : null;
      var doorNow = lockDoor ? "checking" : "off", heldAnswers = [], leaving = false;
      var paintDoor = function () {
        if (!lockDoor || leaving) return;
        var embedMode = new URLSearchParams(location.search).get("embed") === "boys-panel";
        doorNow = lockDoor.mode(cid);
        if (doorNow === "on" && (embedMode || pageMode)) {
          leaving = true;
          if (embedMode) try { parent.postMessage({ type: "ftt-boys-panel-ready" }, location.origin); } catch (e) {}
          location.replace("../one-lock.html?class=" + encodeURIComponent(cid) + (embedMode ? "&embed=1" : "")); return;
        }
        boysBtn.hidden = lockStatus.hidden = doorNow !== "off"; openLine.hidden = doorNow === "off";
        if (doorNow === "off") { heldAnswers.splice(0).forEach(panelAnswer); return; }
        var now = lockDoor.state();
        openText.textContent = doorNow === "checking" ? "Checking…" : now && now.ready && window.B3OpenNowLine ? window.B3OpenNowLine.words(now, policy) : "Could not check. Trying again…";
        if (doorNow === "on") { if (dialog.open) dialog.close(); if (window.B3Loading) B3Loading.release("panel"); }
      };
      var panelAnswer = function (leaf) {
        if (doorNow !== "off") { heldAnswers.push(leaf); return; }
        if (panelAnswered[leaf]) return; panelAnswered[leaf] = true;
        if (panelDataReady()) {
          applyTeacherLockUI(); if (panelShown()) drawChooser(); if (window.B3Loading) B3Loading.release("panel");
          // Tell the pop-up this panel is drawn, so it can drop its spinner (no flash of the old arcade page).
          if (document.documentElement.classList.contains("boys-panel-embed")) requestAnimationFrame(function () { try { parent.postMessage({ type: "ftt-boys-panel-ready" }, location.origin); } catch (e) {} });
        }
      };
      lockListener = ["gamesLocked", "itemAccess"].map(function (leaf) {
        var ref = db.ref(classPath + "/" + leaf);
        var cb = ref.on("value", function (snap) { state[leaf] = snap.val(); panelAnswer(leaf); applyTeacherLockUI(); if (panelShown()) drawChooser(); }, function () { panelAnswer(leaf); });
        return function () { ref.off("value", cb); };
      });
      (function () {
        var gref = db.ref("multiplayerCenter/workspaces/" + wid + "/gameGroups");
        gref.on("value", function (snap) { groupMap = snap.val() || {}; if (panelShown()) drawChooser(); }, function () {});
        db.ref("multiplayerCenter/workspaces/" + wid + "/schoolDefaults").on("value", function (snap) { state.school = snap.val() || {}; panelAnswer("school"); applyTeacherLockUI(); if (panelShown()) drawChooser(); }, function () { panelAnswer("school"); });
        db.ref("b3Games/siteSettings/games").on("value", function (snap) { schoolTools = snap.val() || {}; allIds = shownItems().concat(classOnly).map(function (item) { return item.id; }); panelAnswer("schoolTools"); applyTeacherLockUI(); if (panelShown()) drawChooser(); }, function () { panelAnswer("schoolTools"); });
      })();
      setTimeout(function () { ["gamesLocked", "itemAccess", "school", "schoolTools"].forEach(panelAnswer); }, 8000);
      setInterval(applyTeacherLockUI, 1000);
      applyTeacherLockUI();
      paintDoor();
      // Embedded in the teacher quick bar's pop-up (?embed=boys-panel): show only this panel, and tell the page when it closes.
      if (new URLSearchParams(location.search).get("embed") === "boys-panel") {
        document.documentElement.classList.add("boys-panel-embed");
        dialog.addEventListener("close", function () { try { parent.postMessage({ type: "ftt-boys-panel-closed" }, location.origin); } catch (e) {} });
        openChooser();
        // The "ready" message to the pop-up (so it drops its spinner) is sent from panelAnswer() once the real panel is drawn.
      } else if (pageMode) openChooser();
    } else {
      // Student: watch lock state and show/hide overlay
      var attachLockListener = function () {
        if (!lockRef) return;
        var ref = lockRef;
        lockListener = ref.on("value", onStudentLockValue, function () {
          // A failed read ends the listener for good; try again, so a "Games are locked" cover never outlives the lock.
          try { ref.off("value", lockListener); } catch (e) {}
          setTimeout(attachLockListener, 3000);
        });
      };
      var onStudentLockValue = function (snap) {
        var locked = !!snap.val();
        var overlay = document.getElementById("gameLockOverlay");
        var gamesSection = document.querySelector("section[aria-labelledby='gamesHeading']");
        if (locked) {
          if (!overlay && gamesSection) {
            overlay = document.createElement("div");
            overlay.id = "gameLockOverlay";
            overlay.style.cssText = "text-align:center;padding:36px 20px;background:#fef2f2;border:2px solid #fca5a5;border-radius:16px;margin:18px 0";
            overlay.innerHTML = "<div style='font-size:48px'>🔒</div><h3 style='margin:8px 0 4px;color:#991b1b'>Games are locked</h3><p style='color:#7f1d1d;margin:0'>Your teacher has locked the Multiplayer Arcade. Games will be available again when your teacher unlocks them.</p>";
            gamesSection.insertBefore(overlay, document.getElementById("gameCategories"));
          }
          if (overlay) overlay.hidden = false;
          gamesAreLocked = true; applyLockToButtons();
        } else {
          if (overlay) overlay.hidden = true;
          gamesAreLocked = false; applyLockToButtons();
        }
      };
      attachLockListener();
      // Boys see only the games that are open right now. The teacher's Open / Close reaches them live; a timer ends by the clock.
      var studentBase = "multiplayerCenter/workspaces/" + wid + "/classes/" + cid;
      // Nothing is decided until all three answers are in (a failed read counts as answered), so a half-loaded state never shows
      // "No games are on right now" or a wrong list first (no-flash rule).
      var itemAnswered = {};
      var answerItem = function (leaf) { itemAnswered[leaf] = true; if (itemAnswered.gamesLocked && itemAnswered.itemAccess && itemAnswered.school) itemStateLoaded = true; redrawForItemState(); };
      ["gamesLocked", "itemAccess"].forEach(function (leaf) {
        db.ref(studentBase + "/" + leaf).on("value", function (snap) { itemState[leaf] = snap.val(); answerItem(leaf); }, function () { answerItem(leaf); });
      });
      db.ref("multiplayerCenter/workspaces/" + wid + "/schoolDefaults").on("value", function (snap) { itemState.school = snap.val() || {}; answerItem("school"); }, function () { answerItem("school"); });
      (function watchUsage() {
        var day = window.B3ArcadeOpen.dayKey(schoolNow());
        db.ref(studentBase + "/gameTime/" + day + "/" + sessionId).on("value", function (snap) { itemUsage = snap.val() || {}; redrawForItemState(); }, function () {});
      })();
      setInterval(redrawForItemState, 5000);
    }
  }
  // ──────────────────────────────────────────────────────────────────────────

  function arcadeCall(data) {
    return firebase.app().functions("us-central1").httpsCallable("multiplayerGameAction")(Object.assign({ workspaceId: classInfo.workspaceId, classId: classInfo.classId }, data))
      .then(function (result) { return result.data || {}; });
  }

  // ── Teacher: game points (Game Center) ─────────────────────────────────
  function setupPointsEditor() {
    var section = document.getElementById("gamePointsSettings"), form = document.getElementById("gamePointsForm");
    var status = document.getElementById("gamePointsStatus"), fields = ["win", "finish", "sportsmanship", "computerMultiplier", "dailyCap"];
    section.hidden = false;
    arcadeCall({ action: "get-points-policy" })
      .then(function (data) {
        if (data.policy) fields.forEach(function (key) { form.elements.namedItem(key).value = String(data.policy[key]); });
        status.textContent = data.isDefault ? "These are the standard amounts. Change them and save to set your own." : "Current game points loaded. You can change them at any time.";
      })
      .catch(function () { status.textContent = "Could not load game point settings. Check your teacher access and try again."; });
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var policy = {};
      fields.forEach(function (key) { policy[key] = form.elements.namedItem(key).valueAsNumber; });
      var submit = form.querySelector("button[type=submit]");
      submit.disabled = true; status.textContent = "Saving game points…";
      arcadeCall({ action: "set-points-policy", policy: policy })
        .then(function () { status.textContent = "Game points saved. A daily cap of 0 means games pay nothing."; })
        .catch(function () { status.textContent = "Could not save. Use whole numbers from 0 to 1000 and a computer multiplier below 1."; })
        .finally(function () { submit.disabled = false; });
    });
  }

  var redrawSwitches = function () {};

  // ── Teacher: link classes so their boys share one game lobby ───────────────
  function setupLinkEditor() {
    var section = document.getElementById("linkedClassesSettings"), form = document.getElementById("linkedClassesForm");
    var list = document.getElementById("linkedClassesList"), status = document.getElementById("linkedClassesStatus");
    var search = document.getElementById("linkedClassSearch"), results = document.getElementById("linkedClassResults");
    if (!section || !form) return;
    section.hidden = false;
    var all = [], picked = {};
    function nameOf(id) { var row = all.filter(function (r) { return r.id === id; })[0]; return row ? row.name : id; }
    function drawChips() {
      list.replaceChildren();
      Object.keys(picked).forEach(function (id) {
        var chip = make("span", "chip"); chip.setAttribute("data-chip", id);
        chip.appendChild(document.createTextNode(nameOf(id) + (id === classInfo.classId ? " (this class)" : "")));
        if (id !== classInfo.classId) {
          var x = make("button", "chip-x", "\u2715"); x.type = "button"; x.setAttribute("aria-label", "Remove " + nameOf(id));
          x.addEventListener("click", function () { delete picked[id]; drawChips(); drawResults(); });
          chip.appendChild(x);
        }
        list.appendChild(chip);
      });
    }
    function drawResults() {
      results.replaceChildren();
      var q = (search.value || "").trim().toLowerCase();
      all.filter(function (r) { return !picked[r.id] && (!q || (r.name + " " + r.id).toLowerCase().indexOf(q) > -1); }).slice(0, 8).forEach(function (r) {
        var b = make("button", "result", "+ " + r.name); b.type = "button"; b.setAttribute("data-add-class", r.id);
        b.addEventListener("click", function () { picked[r.id] = true; search.value = ""; drawChips(); drawResults(); });
        results.appendChild(b);
      });
    }
    function draw(data) {
      all = data.classes || [];
      picked = {}; (data.linked || []).forEach(function (row) { picked[row.id] = true; }); picked[classInfo.classId] = true;
      drawChips(); drawResults();
      status.textContent = data.isLinked
        ? "These classes share one game lobby: " + (data.linked || []).map(function (r) { return r.name || r.id; }).join(", ") + "."
        : all.length > 1 ? "This class has its own lobby. Search and add another class to share one lobby." : "You have no other class to link with.";
    }
    search.addEventListener("input", drawResults);
    arcadeCall({ action: "get-lobby-link" }).then(draw)
      .catch(function () { status.textContent = "Could not load linked classes. Check your teacher access and try again."; });
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var ids = Object.keys(picked);
      var submit = form.querySelector("button[type=submit]");
      submit.disabled = true; status.textContent = "Saving linked classes…";
      arcadeCall({ action: "set-lobby-link", classIds: ids })
        .then(function () { return arcadeCall({ action: "get-lobby-link" }); })
        .then(function (data) { draw(data); status.textContent += " Saved. New games are shared right away; a game already under way stays where it started."; })
        .catch(function (error) { status.textContent = "Could not save. " + (error && error.message || ""); })
        .finally(function () { submit.disabled = false; });
    });
  }

  // ── Student: who is online, and invite a classmate to a game ──────────────
  var onlineTimer = null, fillOnlineGames = function () {};
  function setupOnline() {
    var section = document.getElementById("onlineSection"), list = document.getElementById("onlineRows");
    var status = document.getElementById("onlineStatus"), select = document.getElementById("onlineGame");
    arcadeCall({ action: "game-center-balance" }).then(function (data) {
      var box = document.getElementById("gameCenterBalance"), value = document.getElementById("gameCenterBalanceValue");
      if (box && value && data && Number.isFinite(Number(data.balance))) { value.textContent = String(Number(data.balance)); box.hidden = false; }
    }).catch(function () {});
    section.hidden = false;
    fillOnlineGames = function () {
      var keep = select.value;
      select.replaceChildren();
      GAMES.filter(function (game) { return game.url.indexOf("game.html") === 0 && gameVisible(game); }).forEach(function (game) { var option = make("option", "", game.icon + " " + game.name); option.value = game.key; select.appendChild(option); });
      if (keep) select.value = keep;
    };
    fillOnlineGames();
    function draw(online) {
      list.replaceChildren();
      status.textContent = online.length ? online.length + (online.length === 1 ? " classmate is" : " classmates are") + " online. Pick a game and invite one."
        : "No classmates are online right now. They show up here when they open the site.";
      online.forEach(function (person) {
        var row = make("li", "online-row"), button = make("button", "btn", "Invite");
        button.type = "button";
        row.append(make("span", "online-dot"), make("span", "online-name", person.name), button);
        button.addEventListener("click", function () {
          var game = gameFor(select.value);
          if (!game) return;
          button.disabled = true; status.textContent = "Inviting " + person.name + "…";
          arcadeCall({ action: "send-invite", toStudentId: person.studentId, gameKey: game.key })
            .then(function (result) { route(game, "join", result.roomCode); })
            .catch(function (error) {
              button.disabled = false;
              status.textContent = /not online/i.test(error && error.message) ? person.name + " just went offline." :
                /few seconds/i.test(error && error.message) ? "Wait a few seconds before inviting again." :
                /locked/i.test(error && error.message) ? "Games are locked right now." : "Could not send the invitation. Try again.";
            });
        });
        list.appendChild(row);
      });
    }
    function refresh() {
      if (document.visibilityState === "hidden") return;
      arcadeCall({ action: "online-list" }).then(function (data) { draw(data.online || []); })
        .catch(function () { status.textContent = "The online list is unavailable right now."; });
    }
    refresh();
    onlineTimer = setInterval(refresh, 15000);
  }

  // The Dreidel (Chanukah) category mark: a Chabad-style menorah (straight diagonal arms, eight lights in an even row,
  // the shamash set apart above the row) instead of the 🕎 emoji, whose arms curve in most fonts.
  function chabadMenorahMark() {
    var ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 32 32"); svg.setAttribute("width", "26"); svg.setAttribute("height", "26"); svg.setAttribute("aria-hidden", "true");
    var gold = "#f2b705", d = "M16 30V9M9 30h14";
    for (var i = 0; i < 4; i += 1) { var x = 2.5 + i * 3.6; d += "M16 " + (22 - (16 - x) * 0.45).toFixed(1) + "L" + x.toFixed(1) + " 22M16 " + (22 - (16 - x) * 0.45).toFixed(1) + "L" + (32 - x).toFixed(1) + " 22"; }
    var path = document.createElementNS(ns, "path"); path.setAttribute("d", d); path.setAttribute("stroke", gold); path.setAttribute("stroke-width", "1.6"); path.setAttribute("stroke-linecap", "round"); path.setAttribute("fill", "none"); svg.appendChild(path);
    for (var j = 0; j < 8; j += 1) { var cx = j < 4 ? 2.5 + j * 3.6 : 32 - (2.5 + (7 - j) * 3.6); [[cx, 22, 4]].forEach(function (c) { var w = document.createElementNS(ns, "rect"); w.setAttribute("x", (c[0] - 0.7).toFixed(1)); w.setAttribute("y", String(c[1] - c[2] - 1)); w.setAttribute("width", "1.4"); w.setAttribute("height", String(c[2])); w.setAttribute("fill", "#fff7e0"); svg.appendChild(w); var f = document.createElementNS(ns, "ellipse"); f.setAttribute("cx", c[0].toFixed(1)); f.setAttribute("cy", String(c[1] - c[2] - 2.4)); f.setAttribute("rx", "1.1"); f.setAttribute("ry", "1.8"); f.setAttribute("fill", "#ffb300"); svg.appendChild(f); }); }
    var sw = document.createElementNS(ns, "rect"); sw.setAttribute("x", "15.3"); sw.setAttribute("y", "4"); sw.setAttribute("width", "1.4"); sw.setAttribute("height", "5"); sw.setAttribute("fill", "#fff7e0"); svg.appendChild(sw);
    var sf = document.createElementNS(ns, "ellipse"); sf.setAttribute("cx", "16"); sf.setAttribute("cy", "2.6"); sf.setAttribute("rx", "1.1"); sf.setAttribute("ry", "1.8"); sf.setAttribute("fill", "#ffb300"); svg.appendChild(sf);
    return svg;
  }
  function categoryMark(category) {
    var mark = make("span", "category-mark");
    if (category.key === "dreidel") mark.appendChild(chabadMenorahMark()); else mark.textContent = category.icon;
    return mark;
  }

  function make(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function gameFor(key) { return GAMES.find(function (game) { return game.key === key; }); }
  function route(game, mode, code) {
    var url = new URL(game.url, location.href);
    url.searchParams.set("b3Multiplayer", mode);
    if (code) url.searchParams.set("b3MultiplayerRoom", code);
    if (classInfo) { url.searchParams.set("workspaceId", classInfo.workspaceId); url.searchParams.set("classId", classInfo.classId); url.searchParams.set("class", classInfo.classId); }
    location.assign(url.href);
  }
  // Presentation-only category grouping: existing multiplayer routing and permissions remain unchanged.
  var CATEGORIES = [
    { key: "all", label: "All Games", icon: "🎮" },
    { key: "torah", label: "Torah & Jewish", icon: "📖" },
    { key: "strategy", label: "Board & Strategy", icon: "♟️" },
    { key: "cards", label: "Cards & Matching", icon: "UNO" },
    { key: "challenges", label: "Quick Challenges", icon: "⚡" },
    { key: "dreidel", label: "Dreidel (Chanukah)", icon: "🪙" },
    { key: "playground", label: "Playground Games", icon: "🏃" }
  ];
  var GAME_CATEGORIES = {
    shorashim: "torah", yiddish: "torah", gematria: "torah", "weekly-quiz": "torah", "rashi-letters": "torah",
    "connect-four": "strategy", "tic-tac-toe": "strategy", checkers: "strategy", reversi: "strategy", ludo: "strategy",
    "memory-match": "cards", set: "cards", dominoes: "cards", "go-fish": "cards", "uno-style": "cards",
    bingo: "challenges", "math-race": "challenges",
    tag: "playground", manhunt: "playground",
    "dreidel-ice": "dreidel", "dreidel-classic": "dreidel", "dreidel-battle": "dreidel", "dreidel-target": "dreidel", "dreidel-longest": "dreidel",
    "dreidel-bowling": "dreidel", "dreidel-gelt": "dreidel", "dreidel-letter": "dreidel", "dreidel-distance": "dreidel", "dreidel-championship": "dreidel"
  };
  var gameIllustration = window.FTT_GAME_ART.illustration;
  // The teacher's on/off switches for this class: { gameKey: true } for each game that is off. A boy never sees a game that is off.
  var disabledGames = {}, switchesRef = null, switchesListener = null;
  var isTeacherView = function () { return !!classInfo && classInfo.role === "teacher"; };
  // Closed items are hidden from the boys (arcade-open-policy.js). Until the state has loaded nothing is shown (unreadable = closed).
  // itemUsage = the seconds this boy has played each game today; a game whose daily minutes he has used up is hidden from him too.
  var itemState = {}, itemUsage = {}, itemStateLoaded = false, lastOpenKeys = "";
  // The one lock (docs/ONE-LOCK-PLAN.md, step 6): once the owner's switch is on, the server's answer for this boy decides (the gate
  // or the page lock keeps it), and daily minutes still count. Switch off: the old rules below.
  var oneLockNow = function () {
    var g = window.B3GameGate, l = window.B3StudentLock;
    return (g && g.oneLock && g.oneLock()) || (l && l.oneLock && l.oneLock()) || null;
  };
  window.addEventListener("b3:one-lock", function () { if (!isTeacherView()) redrawForItemState(); });
  var itemIsOpen = function (key) {
    var one = oneLockNow();
    if (one && window.B3OneLockClient) {
      if (!window.B3OneLockClient.isOpen(one, key)) return false;
      var left = window.B3ArcadeOpen && itemStateLoaded ? window.B3ArcadeOpen.timeLeftSeconds(itemState, key, sessionId, itemUsage[key] || 0, schoolNow()) : null;
      return left !== 0;
    }
    // "Allow now": while the class is locked, only the games the teacher let through are shown (the gate tells us which).
    var allow = window.B3LockAllow;
    if (allow && allow.locked) return allow.ids.indexOf(key) > -1;
    return !!(window.B3ArcadeOpen && itemStateLoaded && window.B3ArcadeOpen.evaluateFor(Object.assign({}, itemState, { free: !!(allow && allow.free) }), key, sessionId, itemUsage[key] || 0, schoolNow()).open);
  };
  window.addEventListener("b3lock:allow", function () { if (!isTeacherView()) redrawForItemState(); });
  // "⏱ 12 min left today": shown on a boy's game card when the game has a daily limit (the teacher's +5 minutes counts too).
  var timeLeftLabel = function (game) {
    if (isTeacherView() || !window.B3ArcadeOpen || !itemStateLoaded) return "";
    var left = window.B3ArcadeOpen.timeLeftSeconds(itemState, game.key, sessionId, itemUsage[game.key] || 0, schoolNow());
    if (left === null || left <= 0) return "";
    return "⏱ " + Math.max(1, Math.ceil(left / 60)) + " min left today";
  };
  // The games list is not drawn until the page knows who this is and which games are open (no-flash rule): until then one small
  // spinner. markCatalogReady() draws the real list once; every error path calls it too, so the real message shows.
  var catalogReady = false;
  function markCatalogReady() { if (catalogReady) return; catalogReady = true; drawCategoryHome(); if (window.B3Loading) B3Loading.release("page"); }
  function maybeCatalogReady() { if (!catalogReady && readyToPlay && (isTeacherView() || itemStateLoaded)) markCatalogReady(); }
  var redrawForItemState = function () {
    if (!catalogReady) { maybeCatalogReady(); return; }
    var keys = GAMES.filter(function (game) { return itemIsOpen(game.key); }).map(function (game) { return game.key + "|" + timeLeftLabel(game); }).join(",");
    if (keys === lastOpenKeys && categoriesEl.childNodes.length) return;
    lastOpenKeys = keys; drawCategoryHome(); if (window.__lastRooms) renderRooms(window.__lastRooms);
  };
  var gameVisible = function (game) { return isTeacherView() || itemIsOpen(game.key); };
  // Keep every game visible at its full app-tile size from the first render.
  var readyToPlay = false, gamesAreLocked = false, panelLocked = false;
  function applyLockToButtons() {
    document.querySelectorAll(".game-launch").forEach(function (btn) { btn.disabled = !readyToPlay || gamesAreLocked || panelLocked; });
  }
  var categoriesEl = document.getElementById("gameCategories");
  var WIDE_CATEGORY_MIN = 5;   // more games than this: the category spans both columns
  var gameResultsSummary = document.getElementById("gameResultsSummary");
  function drawGameCard(game) {
    var category = GAME_CATEGORIES[game.key];
    var card = make("article", "game game-" + category + " game-" + game.key + (disabledGames[game.key] ? " game-off" : ""));
    if (disabledGames[game.key]) card.appendChild(make("span", "game-off-badge", "Off for students"));
    var button = make("button", "game-launch");
    var picture = make("span", "game-art");
    picture.setAttribute("aria-hidden", "true");
    picture.appendChild(gameIllustration(game));
    var details = make("span", "game-details");
    details.append(make("span", "game-name", game.name), make("span", "game-description", game.description));
    var timeLeft = timeLeftLabel(game);
    if (timeLeft) details.appendChild(make("span", "game-time-left", timeLeft));
    var footer = make("span", "game-launch-footer");
    footer.append(make("span", "game-type", CATEGORIES.find(function (c) { return c.key === category; }).label), make("span", "game-play-label", "Play  ›"));
    button.append(picture, details, footer);
    button.type = "button";
    button.disabled = !readyToPlay || gamesAreLocked || panelLocked;
    button.setAttribute("aria-label", "Start Game: " + game.name);
    button.addEventListener("click", function () { route(game, game.mode); });
    card.appendChild(button);
    return card;
  }
  function drawCategoryHome() {
    if (!catalogReady) {
      document.getElementById("gamesHeading").textContent = "";
      categoriesEl.replaceChildren(); categoriesEl.className = "category-shelf";
      var wait = make("div", "catalog-loading"); wait.style.cssText = "padding:40px;text-align:center"; wait.innerHTML = window.B3Loading ? B3Loading.spinnerHTML() : "";
      categoriesEl.appendChild(wait); gameResultsSummary.textContent = ""; return;
    }
    var shown = GAMES.filter(gameVisible);
    document.getElementById("gamesHeading").textContent = shown.length ? "All " + shown.length + " games, ready to play" : "No games are on right now";
    categoriesEl.replaceChildren();
    categoriesEl.className = "category-shelf";
    CATEGORIES.filter(function (category) { return category.key !== "all"; }).forEach(function (category) {
      var games = GAMES.filter(function (game) { return GAME_CATEGORIES[game.key] === category.key && gameVisible(game); });
      if (!games.length) return;
      // A big category (the 10 Dreidel games) takes the full width, more games to a row. In one column of two it grew
      // thousands of pixels tall and stretched the box beside it into a huge empty white panel: B3 ET, 18 Dec 2026,
      // "when we scroll down the games the screen turns white".
      var group = make("section", "category-group category-" + category.key + (games.length > WIDE_CATEGORY_MIN ? " category-wide" : ""));
      var heading = make("h3", "category-heading");
      var gameGrid = make("div", "category-game-grid");
      var groupId = "category-games-" + category.key;
      heading.id = "category-heading-" + category.key;
      heading.append(categoryMark(category),
        make("span", "category-title", category.label),
        make("span", "category-count", games.length + " games"));
      gameGrid.id = groupId;
      gameGrid.setAttribute("role", "group");
      gameGrid.setAttribute("aria-labelledby", heading.id);
      games.forEach(function (game) { gameGrid.appendChild(drawGameCard(game)); });
      group.append(heading, gameGrid);
      categoriesEl.appendChild(group);
    });
    gameResultsSummary.textContent = shown.length ? "All " + shown.length + " games are ready to browse. Choose a game to play with your classmates."
      : "Your teacher has turned the games off for now. They will come back when your teacher turns them on.";
    if (!shown.length) categoriesEl.appendChild(make("p", "notice", "🎛️ Your teacher has turned the games off for now. They will show up here again when your teacher turns them on."));
    applyLockToButtons();
  }
  function declinedRooms() {
    try { return new Set(JSON.parse(sessionStorage.getItem("fttMultiplayerDeclined:" + scopeKey) || "[]")); }
    catch (e) { return new Set(); }
  }
  function decline(id) {
    var ids = declinedRooms(); ids.add(id);
    try { sessionStorage.setItem("fttMultiplayerDeclined:" + scopeKey, JSON.stringify(Array.from(ids))); } catch (e) {}
  }
  function savedRejoin() {
    try {
      var saved = JSON.parse(sessionStorage.getItem("fttMultiplayerRejoin:" + sessionId) || "null");
      return saved && /^\d{6}$/.test(saved.roomCode || "") && gameFor(String(saved.gameKey || "")) && gameVisible(gameFor(String(saved.gameKey || "")))
        ? { roomCode: saved.roomCode, gameKey: saved.gameKey } : null;
    } catch (e) { return null; }
  }
  // A game that is already going can still be joined: races and the playground open to a late boy at once (he starts from zero);
  // turn-based Arcade games seat him when the round ends. Games against the computer stay private.
  function startedAndJoinable(room) { return (room.state === "playing" || room.state === "countdown") && room.computerOpponent !== true; }
  function renderRooms(all) {
    var ignored = declinedRooms(), liveRoom = function (room) {
      // The server already leaves out rooms that ended, closed or sat idle; this keeps the page right between two refreshes.
      return room && room.roomCode && gameFor(room.gameKey) && gameVisible(gameFor(room.gameKey)) &&
        (room.state === "lobby" || startedAndJoinable(room) || (room.allowSpectators && room.state === "playing")) &&
        schoolNow() - Number(room.updatedAt || room.createdAt || 0) < 10 * 60 * 1000 + 15000;
    };
    var visible = Object.entries(all || {}).filter(function (entry) {
      var id = entry[0], room = entry[1];
      return liveRoom(room) && room.host !== sessionId && !ignored.has(id) &&
        (!room.invitedStudentId || room.invitedStudentId === sessionId || room.allowSpectators || room.playerCount >= room.maxPlayers);
    });
    // The game he opened himself: he can go back to it or close it (it used to be hidden from him, so he could never close it).
    var mine = Object.entries(all || {}).filter(function (entry) { return liveRoom(entry[1]) && entry[1].host === sessionId; });
    var saved = savedRejoin();
    invitations.replaceChildren();
    invitationSection.hidden = !visible.length && !saved && !mine.length;
    invitationSummary.textContent = visible.length
      ? visible.length + (visible.length === 1 ? " class game" : " class games") + " to join, watch, or start your own match."
      : mine.length ? "You have a game open." : "Pick up where you left off.";
    mine.forEach(function (entry) {
      var room = entry[1], game = gameFor(room.gameKey), card = make("article", "invite own-game");
      card.setAttribute("data-own-room", String(room.roomCode));
      card.append(make("h3", "", "Your open game"), make("p", "", game.icon + " " + game.name),
        make("small", "", room.state === "lobby" ? "Waiting for classmates to join." : "Your game is going on."));
      var ownActions = make("div", "invite-actions");
      var back = make("button", "btn", "Go back to my game"); back.type = "button";
      back.addEventListener("click", function () { back.disabled = true; route(game, "join", String(room.roomCode)); });
      var close = make("button", "quiet", "✕ Close my game"); close.type = "button"; close.setAttribute("data-close-own-game", "1");
      close.addEventListener("click", function () {
        close.disabled = true; close.textContent = "Closing…";
        arcadeCall({ action: "leave", gameKey: room.gameKey, roomCode: String(room.roomCode) })
          .catch(function () { /* already closed: the list below refreshes anyway */ })
          .then(function () {
            if (window.__lastRooms) { Object.keys(window.__lastRooms).forEach(function (k) { if (window.__lastRooms[k] && String(window.__lastRooms[k].roomCode) === String(room.roomCode)) delete window.__lastRooms[k]; }); renderRooms(window.__lastRooms); }
            try { var key = "fttMultiplayerRejoin:" + sessionId, savedGame = JSON.parse(sessionStorage.getItem(key) || "null"); if (savedGame && savedGame.roomCode === String(room.roomCode)) sessionStorage.removeItem(key); } catch (e) {}
            loadRooms();
          });
      });
      ownActions.append(back, close); card.appendChild(ownActions); invitations.appendChild(card);
    });
    if (saved) {
      var savedGame = gameFor(saved.gameKey), resume = make("article", "invite");
      resume.append(make("h3", "", "Resume your game"),
        make("p", "", savedGame.icon + " " + savedGame.name),
        make("small", "", "You left this game. Rejoin to continue."));
      var resumeActions = make("div", "invite-actions");
      var rejoin = make("button", "btn", "Rejoin game");
      rejoin.type = "button";
      rejoin.addEventListener("click", function () { route(savedGame, "join", saved.roomCode); });
      var dismiss = make("button", "quiet", "Dismiss");
      dismiss.type = "button";
      dismiss.addEventListener("click", function () {
        try { sessionStorage.removeItem("fttMultiplayerRejoin:" + sessionId); } catch (e) {}
        renderRooms(all);
      });
      resumeActions.append(rejoin, dismiss); resume.appendChild(resumeActions); invitations.appendChild(resume);
    }
    visible.sort(function (a, b) {
      var aDirect = a[1].invitedStudentId === sessionId ? 1 : 0;
      var bDirect = b[1].invitedStudentId === sessionId ? 1 : 0;
      return bDirect - aDirect || Number(a[1].createdAt) - Number(b[1].createdAt);
    }).forEach(function (entry) {
      var id = entry[0], room = entry[1], game = gameFor(room.gameKey), card = make("article", "invite");
      var count = Math.max(1, Number(room.playerCount) || 1), max = Number(room.maxPlayers) || 0;
      var full = max > 0 && count >= max, reserved = !!room.invitedStudentId && room.invitedStudentId !== sessionId;
      var started = startedAndJoinable(room), nextRound = started && room.lateJoin === "next-round";
      var direct = room.invitedStudentId === sessionId, canJoin = (room.state === "lobby" && !full && !reserved) || (started && (!full || nextRound));
      var canWatch = max === 2 && room.allowSpectators === true;
      var label = direct ? "⭐ A personal invitation for you!" : (room.hostName || "A classmate") + (room.state === "lobby" ? " wants to play" : " is playing");
      card.append(make("h3", "", label), make("p", "", game.icon + " " + game.name));
      card.appendChild(make("small", "", started ? (nextRound ? "Game in progress · you can join the next round" : "Game in progress · you can jump in") : room.state === "playing" ? "Game in progress" : room.state === "finished" ? "Match finished" : full ? count + "/" + max + " Players — Full" : count + (max ? "/" + max : "") + " players waiting"));
      if (direct) card.appendChild(make("small", "", (room.hostName || "A classmate") + " invited you to this match."));
      else if (reserved && room.state === "lobby") card.appendChild(make("small", "", "Reserved for " + (room.invitedStudentName || "an invited classmate") + "."));
      var actions = make("div", "invite-actions");
      if (canJoin) {
        var join = make("button", "btn", started ? (nextRound ? "Join next round" : "Join now") : "Join Game"); join.type = "button";
        join.addEventListener("click", function () { join.disabled = true; route(game, "join", String(room.roomCode)); });
        actions.appendChild(join);
      }
      if (canWatch) {
        var watch = make("button", "quiet", "👀 Join as spectator"); watch.type = "button";
        watch.addEventListener("click", function () { route(game, "spectate", String(room.roomCode)); });
        actions.appendChild(watch);
      }
      if (max === 2 && !canJoin) {
        var another = make("button", "btn", "Start another " + game.name + " match"); another.type = "button";
        another.addEventListener("click", function () { route(game, "start"); });
        actions.appendChild(another);
      }
      var later = make("button", "quiet", "Not Now"); later.type = "button";
      later.addEventListener("click", function () { decline(id); renderRooms(all); });
      actions.appendChild(later); card.appendChild(actions); invitations.appendChild(card);
    });
  }
  function loadRooms() {
    if (!roomsCallable || !classInfo) return;
    var request = ++roomsRequest;
    roomsCallable({ action: "list-rooms", workspaceId: classInfo.workspaceId, classId: classInfo.classId })
      .then(function (result) {
        if (request !== roomsRequest) return;
        window.__lastRooms = result.data && result.data.rooms || {};
        renderRooms(window.__lastRooms);
      })
      .catch(function (error) {
        if (request !== roomsRequest) return;
        if (/locked/i.test(error && error.message || "")) { window.__lastRooms = {}; invitations.replaceChildren(); invitationSection.hidden = true; return; }   // a locked class sees no games
        invitationSection.hidden = false;
        invitationSummary.textContent = "Waiting games are temporarily unavailable. You can still start a new class game.";
      });
  }
  function start() {
    drawCategoryHome();
    setTimeout(markCatalogReady, 9000);   // never leave the spinner for ever if a request hangs
    try {
      sessionId = String(sessionStorage.getItem("b3Games_studentId") || sessionStorage.getItem("posukPractice_studentId") || "").trim();
      sessionName = String(sessionStorage.getItem("b3Games_studentName") || sessionStorage.getItem("posukPractice_studentName") || "Student");
    } catch (e) {}
    if (!window.firebase || !window.B3_FIREBASE_CONFIG) {
      statusBox.className = "notice error";
      statusBox.replaceChildren(document.createTextNode("Sign in on Fun Torah Tools first. "));
      var link = make("a", "", "Go to sign in");
      link.href = "../index.html";
      link.addEventListener("click", function () {
        try { sessionStorage.setItem("b3StudentReturnTo", "multiplayer/index.html"); } catch (e) {}
      });
      statusBox.appendChild(link); markCatalogReady(); return;
    }
    try {
      if (!firebase.apps.length) firebase.initializeApp(window.B3_FIREBASE_CONFIG);
      db = firebase.database();
    } catch (e) {
      statusBox.className = "notice error"; statusBox.textContent = "Could not connect to multiplayer right now. Try again in a moment."; markCatalogReady(); return;
    }
    firebase.auth().onAuthStateChanged(async function (user) {
      if (!user) {
        statusBox.className = "notice error"; statusBox.textContent = "Your saved sign-in has expired. Please sign in on Fun Torah Tools again."; markCatalogReady(); return;
      }
      try {
        var params = new URLSearchParams(location.search);
        var requestedClass = params.get("classId") || params.get("class") || "";
        classInfo = await window.B3MultiplayerIdentity.resolve(db, user, requestedClass, sessionId);
        sessionId = classInfo.participantId;
        sessionName = classInfo.participantName;
        if (classInfo.role === "teacher") {
          var backLink = document.querySelector("header a");
          if (backLink) { backLink.href = "../teacher-home.html?class=" + encodeURIComponent(classInfo.classId); backLink.textContent = "← Back to teacher home"; }
        }
        var path = "multiplayerCenter/workspaces/" + classInfo.workspaceId + "/classes/" + classInfo.classId + "/rooms";
        if (typeof firebase.functions === "function") {
          try { await firebase.app().functions("us-central1").httpsCallable("multiplayerGameAction")({ action: "cleanup", workspaceId: classInfo.workspaceId, classId: classInfo.classId }); }
          catch (cleanupError) { console.warn("Multiplayer Center: stale-room cleanup will retry later", cleanupError); }
        }
        scopeKey = path;
        if (typeof firebase.functions === "function") {
          roomsCallable = firebase.app().functions("us-central1").httpsCallable("multiplayerGameAction");
        }
        statusBox.className = "notice good";
        statusBox.textContent = (classInfo.role === "teacher" ? "Playing as teacher " : "Signed in as ") + sessionName + " · " + classInfo.className + (classInfo.lobbyId ? ". Showing games shared with your linked classes." : ". Showing games for this class.");
        readyToPlay = true;
        maybeCatalogReady();
        setupGameLock();
        // The teacher's Locks panel (Arcade switch, schedules, temporary locks) and the site lock: also grey out the games.
        if (window.B3StudentLock && classInfo.role !== "teacher") {
          var applyPanelLock = function () {
            panelLocked = window.B3StudentLock.isLocked("multiplayer-center");
            applyLockToButtons();
            var online = document.getElementById("onlineSection"); if (online && onlineTimer) online.hidden = panelLocked;
          };
          window.B3StudentLock.onChange(applyPanelLock); applyPanelLock();
        }
        if (typeof firebase.functions === "function") {
          if (classInfo.role === "teacher") { setupPointsEditor(); setupLinkEditor(); } else setupOnline();
        }
        loadRooms();
        clearInterval(roomsPollTimer);
        roomsPollTimer = setInterval(loadRooms, 5000);
      } catch (e) {
        console.warn("Multiplayer Center: class access check failed", e);
        statusBox.className = "notice error";
        statusBox.textContent = "A class sign-in is required to use the Multiplayer Center. Please sign in again or ask your teacher to check your class access.";
        markCatalogReady();
      }
    });
  }
  window.addEventListener("pagehide", function () {
    clearInterval(roomsPollTimer); roomsPollTimer = null; roomsRequest += 1; clearInterval(onlineTimer);
    if (Array.isArray(lockListener)) { lockListener.forEach(function (off) { off(); }); lockListener = null; lockRef = null; }
    else if (lockRef && lockListener) { lockRef.off("value", lockListener); lockRef = null; lockListener = null; }
    if (switchesRef && switchesListener) { switchesRef.off("value", switchesListener); switchesRef = null; switchesListener = null; }
  });
  start();
})();
