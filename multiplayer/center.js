(function () {
  "use strict";
  var GAMES = [
    { key: "shorashim", name: "Shorashim Race", icon: "🔤", description: "Race classmates on the class shorashim.", url: "../shorashim/index.html", mode: "start" },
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
      // Open selected (optionally for 10 / 20 / 30 minutes), or uses Open all / Close all. The rule lives in arcade-open-policy.js
      // (shared with the student gate and the server). Per-item "open by default for my class" is on the Defaults tab.
      var policy = window.B3ArcadeOpen;
      var classPath = "multiplayerCenter/workspaces/" + wid + "/classes/" + cid;
      var state = {}, groupMap = {};
      var allIds = policy.ITEMS.filter(function (item) { return !item.exempt; }).map(function (item) { return item.id; });
      var ticked = {};
      var tab = "open";
      var lockSection = document.createElement("div");
      lockSection.id = "gameLockSection";
      lockSection.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px 10px;margin:4px 0 10px;padding:8px 12px;border:1px solid #cbd5e1;border-radius:14px;background:#f8fafc";
      var lockStatus = document.createElement("strong");
      lockStatus.id = "gameLockStatus";
      lockStatus.setAttribute("aria-live", "polite");
      lockStatus.style.cssText = "font-size:15px;margin-right:4px";
      var buttons = document.createElement("span");
      buttons.style.cssText = "display:inline-flex;flex-wrap:wrap;gap:6px;align-items:center";
      var timerOptions = [["0", "Rest of today"], ["10", "10 min"], ["20", "20 min"], ["30", "30 min"]];
      var makeTimer = function (id) {
        var select = document.createElement("select");
        select.id = id; select.setAttribute("aria-label", "How long to open for");
        select.style.cssText = "font-size:14px;padding:6px 8px;border-radius:10px;border:1px solid #94a3b8";
        timerOptions.forEach(function (o) { var opt = document.createElement("option"); opt.value = o[0]; opt.textContent = o[1]; select.appendChild(opt); });
        return select;
      };
      // One place that writes: every button builds its writes from the shared policy, then sends one atomic update.
      var send = function (values, done) {
        var paths = {};
        Object.keys(values).forEach(function (key) { paths[classPath + "/" + key] = values[key]; });
        db.ref().update(paths).then(function () { if (done) done(); }).catch(function (err) {
          lockStatus.textContent = "Could not change what is open. " + ((err && err.code === "PERMISSION_DENIED") ? "This class is not set up for it yet." : (err && err.message || ""));
        });
      };
      var makeButton = function (id, text, bg, onClick, into) {
        var button = document.createElement("button");
        button.id = id; button.type = "button"; button.className = "btn"; button.textContent = text;
        button.style.cssText = "font-size:14px;padding:7px 14px;border-radius:18px;background:" + bg + ";color:#fff";
        button.addEventListener("click", onClick);
        (into || buttons).appendChild(button);
        return button;
      };
      var settingsUrl = "../games-tools-settings.html?class=" + encodeURIComponent(cid) + "&workspace=" + encodeURIComponent(wid);
      var topTimer = makeTimer("itemTimerTop");
      makeButton("gameOpenBtn", "▶ Open all", "#16803c", function () { send(policy.openWrites(allIds, Date.now(), Number(topTimer.value))); });
      buttons.appendChild(topTimer);
      policy.GROUPS.forEach(function (g) {
        makeButton("gameOpenGroup-" + g.id, "▶ Open all " + g.name, g.id === "learning" ? "#0f766e" : "#b45309", function () { send(policy.openWrites(policy.idsInGroup(g.id, groupMap, (state.itemAccess || {}).group), Date.now(), Number(topTimer.value))); });
      });
      makeButton("gameChooseBtn", "☑ Choose what to open…", "#1d4ed8", function () { openChooser(); });
      makeButton("gameCloseBtn", "⏹ Close all", "#dc2626", function () { send(policy.closeWrites(allIds, Date.now())); });
      var topSettings = document.createElement("a");
      topSettings.id = "gameSettingsLink"; topSettings.href = settingsUrl; topSettings.textContent = "⚙ Games & tools settings"; topSettings.className = "btn";
      topSettings.style.cssText = "font-size:14px;padding:7px 14px;border-radius:18px;background:#0f766e;color:#fff;text-decoration:none";
      buttons.appendChild(topSettings);
      lockSection.append(lockStatus, buttons);
      var gamesSection = document.querySelector("section[aria-labelledby='gamesHeading']");
      if (gamesSection) gamesSection.insertBefore(lockSection, gamesSection.firstChild);

      // The chooser: a checklist of every student tool and every game, plus the per-item defaults.
      var dialog = document.createElement("dialog");
      dialog.id = "itemChooser";
      dialog.style.cssText = "width:min(860px,94vw);max-height:92vh;padding:0;border:1px solid #94a3b8;border-radius:16px;overflow:hidden";
      var chooserBody = document.createElement("div");
      chooserBody.style.cssText = "display:flex;flex-direction:column;max-height:92vh";
      dialog.appendChild(chooserBody);
      document.body.appendChild(dialog);
      var itemOpen = function (id) { return policy.evaluate(state, id, Date.now()).open; };
      var groupBlocks = function (render, groupButton) {
        var wrap = document.createElement("div");
        wrap.style.cssText = "overflow:auto;padding:10px 16px;flex:1 1 auto;min-height:0";
        var sections = [{ sid: "tool", name: "Student tools", items: policy.ITEMS.filter(function (item) { return item.group === "tool" && !item.exempt; }) }];
        policy.GROUPS.forEach(function (g) {
          sections.push({ sid: g.id, name: g.name, items: policy.ITEMS.filter(function (item) { return item.group === "game" && policy.groupOf(item.id, groupMap, (state.itemAccess || {}).group) === g.id; }) });
        });
        sections.forEach(function (sec) {
          var heading = document.createElement("h3");
          heading.setAttribute("data-section", sec.sid);
          heading.style.cssText = "margin:8px 0 4px;font-size:15px;display:flex;align-items:center;gap:10px;flex-wrap:wrap";
          heading.appendChild(document.createTextNode(sec.name + " (" + sec.items.length + ")"));
          var extra = sec.sid !== "tool" && groupButton ? groupButton(sec) : null;
          if (extra) heading.appendChild(extra);
          var grid = document.createElement("div");
          grid.style.cssText = "display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:4px 12px";
          sec.items.forEach(function (item) { grid.appendChild(render(item)); });
          wrap.append(heading, grid);
        });
        return wrap;
      };
      // Whole-class lock (state + Unlock now / Lock now / Follow the schedule) above the items; one element, re-attached on every redraw.
      var lockBar = window.B3ClassLockBarUI ? window.B3ClassLockBarUI.create(cid) : null;
      var drawChooser = function () {
        chooserBody.replaceChildren();
        var head = document.createElement("div");
        head.style.cssText = "display:flex;align-items:center;gap:8px;padding:12px 16px;border-bottom:1px solid #e2e8f0";
        var title = document.createElement("strong");
        title.textContent = "What can the boys use?"; title.style.cssText = "flex:1;font-size:17px";
        // Inside the teacher bar's pop-up the window's own title already says this: show it only once.
        if (document.documentElement.classList.contains("boys-panel-embed")) { title.textContent = ""; title.setAttribute("aria-hidden", "true"); }
        head.appendChild(title);
        [["open", "Open now"]].forEach(function (t) {
          var b = document.createElement("button"); b.type = "button"; b.id = "chooserTab-" + t[0]; b.textContent = t[1];
          b.className = "btn"; b.style.cssText = "padding:6px 12px;border-radius:16px;font-size:14px;background:" + (tab === t[0] ? "#1d4ed8" : "#64748b") + ";color:#fff";
          b.addEventListener("click", function () { tab = t[0]; drawChooser(); });
          head.appendChild(b);
        });
        var settingsA = document.createElement("a");
        settingsA.id = "chooserSettingsLink"; settingsA.href = settingsUrl; if (document.documentElement.classList.contains("boys-panel-embed")) settingsA.target = "_top"; settingsA.textContent = "⚙ Games & tools settings"; settingsA.className = "btn";
        settingsA.style.cssText = "padding:6px 12px;border-radius:16px;font-size:14px;background:#0f766e;color:#fff;text-decoration:none";
        head.appendChild(settingsA);
        var closeX = document.createElement("button");
        closeX.type = "button"; closeX.textContent = "✕"; closeX.id = "chooserCloseBtn"; closeX.setAttribute("aria-label", "Close");
        closeX.className = "btn"; closeX.style.cssText = "padding:6px 10px;border-radius:16px;font-size:14px;background:#e2e8f0;color:#0f172a";
        closeX.addEventListener("click", function () { dialog.close(); });
        head.appendChild(closeX);
        var note = document.createElement("p");
        note.id = "chooserNote";
        note.style.cssText = "margin:0;padding:8px 16px 0;font-size:13px;color:#475569";
        var list, foot = document.createElement("div");
        foot.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 16px;border-top:1px solid #e2e8f0";
        if (tab === "open") {
          note.textContent = "Tap a switch to open or close one item right away. Or tick several, then press Open selected or Close selected. Homework and activities you assign stay reachable.";
          var timer = makeTimer("itemTimerDlg");
          list = groupBlocks(function (item) {
            var label = document.createElement("label");
            label.style.cssText = "display:flex;align-items:center;gap:6px;font-size:14px;cursor:pointer";
            var box = document.createElement("input");
            box.type = "checkbox"; box.setAttribute("data-item", item.id); box.checked = ticked[item.id] === true;
            box.addEventListener("change", function () { ticked[item.id] = box.checked; });
            var isOpen = itemOpen(item.id);
            var sw = document.createElement("button");
            sw.type = "button"; sw.className = "btn"; sw.setAttribute("data-switch", item.id);
            sw.setAttribute("role", "switch"); sw.setAttribute("aria-checked", isOpen ? "true" : "false"); sw.setAttribute("aria-label", item.name + (isOpen ? ": open, tap to close" : ": closed, tap to open"));
            sw.textContent = isOpen ? "Open" : "Closed";
            sw.style.cssText = "margin-left:auto;min-width:64px;font-size:13px;padding:3px 10px;border-radius:14px;font-weight:700;color:#fff;background:" + (isOpen ? "#16803c" : "#94a3b8");
            sw.addEventListener("click", function (e) {
              e.preventDefault(); e.stopPropagation();
              if (isOpen) send(policy.closeWrites([item.id], Date.now()));
              else send(policy.openWrites([item.id], Date.now(), Number(timer.value)));
            });
            label.style.justifyContent = "flex-start";
            label.append(box, document.createTextNode(item.name), sw);
            return label;
          }, function (sec) {
            var b = document.createElement("button");
            b.type = "button"; b.id = "chooserOpenGroup-" + sec.sid; b.className = "btn";
            b.textContent = "▶ Open all " + sec.name;
            b.style.cssText = "font-size:13px;padding:4px 12px;border-radius:14px;color:#fff;background:" + (sec.sid === "learning" ? "#0f766e" : "#b45309");
            b.addEventListener("click", function () { send(policy.openWrites(sec.items.map(function (item) { return item.id; }), Date.now(), Number(timer.value)), function () { dialog.close(); }); });
            var c = document.createElement("button");
            c.type = "button"; c.id = "chooserCloseGroup-" + sec.sid; c.className = "btn";
            c.textContent = "⏹ Close all " + sec.name;
            c.style.cssText = "font-size:13px;padding:4px 12px;border-radius:14px;color:#fff;background:#dc2626";
            c.addEventListener("click", function () { send(policy.closeWrites(sec.items.map(function (item) { return item.id; }), Date.now())); });
            var pair = document.createElement("span");
            pair.style.cssText = "display:inline-flex;gap:6px;flex-wrap:wrap";
            pair.append(b, c);
            return pair;
          });
          var setAll = function (on) { allIds.forEach(function (id) { ticked[id] = on; }); drawChooser(); };
          makeButton("itemUsePresetBtn", "Use my last selection", "#475569", function () {
            ticked = {};
            allIds.forEach(function (id) { if (state.itemAccess && state.itemAccess.preset && state.itemAccess.preset[id] === true) ticked[id] = true; });
            drawChooser();
          }, foot);
          makeButton("itemTickAllBtn", "Tick all", "#475569", function () { setAll(true); }, foot);
          makeButton("itemTickNoneBtn", "Tick none", "#475569", function () { setAll(false); }, foot);
          foot.appendChild(timer);
          makeButton("itemCloseSelectedBtn", "⏹ Close selected", "#b45309", function () {
            var ids = allIds.filter(function (id) { return ticked[id] === true; });
            if (!ids.length) { note.textContent = "Tick at least one item first."; return; }
            send(policy.closeWrites(ids, Date.now()));
          }, foot);
          makeButton("itemCloseAllDlgBtn", "⏹ Close all", "#dc2626", function () { send(policy.closeWrites(allIds, Date.now())); }, foot);
          makeButton("itemOpenSelectedBtn", "▶ Open selected", "#16803c", function () {
            var ids = allIds.filter(function (id) { return ticked[id] === true; });
            if (!ids.length) { note.textContent = "Tick at least one item first, or use Close all."; return; }
            var values = policy.openWrites(ids, Date.now(), Number(timer.value));
            var preset = policy.presetWrites(ids);
            Object.keys(preset).forEach(function (key) { values[key] = preset[key]; });
            send(values, function () { dialog.close(); });
          }, foot);
        }
        if (lockBar) chooserBody.append(head, lockBar, note, list, foot); else chooserBody.append(head, note, list, foot);
      };
      var openChooser = function () {
        ticked = {};
        allIds.forEach(function (id) { if (itemOpen(id)) ticked[id] = true; });
        tab = "open"; drawChooser();
        if (typeof dialog.showModal === "function") { if (!dialog.open) dialog.showModal(); } else dialog.setAttribute("open", "");
      };

      var clock = function (ms) { return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); };
      var applyTeacherLockUI = function () {
        var openIds = allIds.filter(itemOpen), soonest = 0;
        openIds.forEach(function (id) { var r = policy.evaluate(state, id, Date.now()); if (r.until > 0 && (!soonest || r.until < soonest)) soonest = r.until; });
        var text = "🔴 Everything is closed. Boys see “closed right now”.";
        if (openIds.length) {
          text = "🟢 " + openIds.length + " of " + allIds.length + " open";
          if (soonest) { var left = Math.max(0, Math.round((soonest - Date.now()) / 1000)); text += left < 3600 ? " · next closes in " + Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0") : " · until " + clock(soonest); }
        } else if (state.gamesLocked === true) text = "🔒 Games are locked. Press Open all or Choose what to open.";
        lockStatus.textContent = text;
        lockStatus.style.color = openIds.length ? "#166534" : "#991b1b";
      };
      lockListener = ["gamesLocked", "itemAccess"].map(function (leaf) {
        var ref = db.ref(classPath + "/" + leaf);
        var cb = ref.on("value", function (snap) { state[leaf] = snap.val(); applyTeacherLockUI(); if (dialog.open) drawChooser(); }, function () {});
        return function () { ref.off("value", cb); };
      });
      (function () {
        var gref = db.ref("multiplayerCenter/workspaces/" + wid + "/gameGroups");
        gref.on("value", function (snap) { groupMap = snap.val() || {}; if (dialog.open) drawChooser(); }, function () {});
        db.ref("multiplayerCenter/workspaces/" + wid + "/schoolDefaults").on("value", function (snap) { state.school = snap.val() || {}; applyTeacherLockUI(); if (dialog.open) drawChooser(); }, function () {});
      })();
      setInterval(applyTeacherLockUI, 1000);
      applyTeacherLockUI();
      // Embedded in the teacher quick bar's pop-up (?embed=boys-panel): show only this panel, and tell the page when it closes.
      if (new URLSearchParams(location.search).get("embed") === "boys-panel") {
        document.documentElement.classList.add("boys-panel-embed");
        dialog.addEventListener("close", function () { try { parent.postMessage({ type: "ftt-boys-panel-closed" }, location.origin); } catch (e) {} });
        openChooser();
      }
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
      ["gamesLocked", "itemAccess"].forEach(function (leaf) {
        db.ref(studentBase + "/" + leaf).on("value", function (snap) { itemState[leaf] = snap.val(); itemStateLoaded = true; redrawForItemState(); }, function () { itemStateLoaded = true; redrawForItemState(); });
      });
      db.ref("multiplayerCenter/workspaces/" + wid + "/schoolDefaults").on("value", function (snap) { itemState.school = snap.val() || {}; redrawForItemState(); }, function () {});
      (function watchUsage() {
        var day = window.B3ArcadeOpen.dayKey(Date.now());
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

  // ── Teacher: turn each game on or off for the class ─────────────────────────────────────────────────────
  function setupSwitchesEditor() {
    var section = document.getElementById("gameSwitchesSettings"), list = document.getElementById("gameSwitchesList"), status = document.getElementById("gameSwitchesStatus");
    if (!section || !list) return;
    section.hidden = false;
    function draw() {
      list.replaceChildren();
      CATEGORIES.filter(function (c) { return c.key !== "all"; }).forEach(function (category) {
        var games = GAMES.filter(function (game) { return GAME_CATEGORIES[game.key] === category.key; });
        var group = make("div", "switch-group"), grid = make("div", "switch-list");
        group.appendChild(make("h3", "", category.icon + " " + category.label));
        games.forEach(function (game) {
          var label = make("label", "switch" + (disabledGames[game.key] ? " off" : "")), box = document.createElement("input");
          box.type = "checkbox"; box.checked = !disabledGames[game.key]; box.setAttribute("data-game", game.key);
          box.setAttribute("aria-label", game.name + " is " + (box.checked ? "on" : "off"));
          box.addEventListener("change", function () { save(game.key, box.checked); });
          label.append(box, make("span", "", game.icon + " " + game.name + (box.checked ? "" : " (off)")));
          grid.appendChild(label);
        });
        group.appendChild(grid); list.appendChild(group);
      });
    }
    function save(key, on) {
      var next = Object.assign({}, disabledGames);
      if (on) delete next[key]; else next[key] = true;
      send({ disabled: next });
    }
    function send(payload) {
      status.textContent = "Saving…";
      Array.prototype.forEach.call(section.querySelectorAll("input,button"), function (n) { n.disabled = true; });
      arcadeCall(Object.assign({ action: "set-game-switches" }, payload))
        .then(function (data) { disabledGames = data.disabled || {}; status.textContent = Object.keys(disabledGames).length ? Object.keys(disabledGames).length + " game(s) are off for your boys." : "All games are on."; })
        .catch(function (error) { status.textContent = "Could not save. " + (error && error.message || "Try again."); })
        .finally(function () { Array.prototype.forEach.call(section.querySelectorAll("input,button"), function (n) { n.disabled = false; }); draw(); drawCategoryHome(); });
    }
    document.getElementById("switchAllOn").addEventListener("click", function () { send({ mode: "all-on" }); });
    document.getElementById("switchAllOff").addEventListener("click", function () { send({ mode: "all-off" }); });
    redrawSwitches = draw; draw();
  }
  var redrawSwitches = function () {};
  // Everyone reads the class's switches live, so a game a teacher turns off disappears from the boys' list at once.
  function watchSwitches() {
    var path = "multiplayerCenter/workspaces/" + classInfo.workspaceId + "/classes/" + classInfo.classId + "/disabledGames";
    switchesRef = db.ref(path);
    switchesListener = switchesRef.on("value", function (snap) {
      var raw = snap.val() || {}, next = {};
      Object.keys(raw).forEach(function (key) { if (raw[key] === true && gameFor(key)) next[key] = true; });
      var same = JSON.stringify(next) === JSON.stringify(disabledGames);
      disabledGames = next;
      if (same && categoriesEl.childNodes.length) return;
      drawCategoryHome(); redrawSwitches(); fillOnlineGames();
      if (window.__lastRooms) renderRooms(window.__lastRooms);
    }, function () {});
  }

  // ── Teacher: link classes so their boys share one game lobby ───────────────
  function setupLinkEditor() {
    var section = document.getElementById("linkedClassesSettings"), form = document.getElementById("linkedClassesForm");
    var list = document.getElementById("linkedClassesList"), status = document.getElementById("linkedClassesStatus");
    if (!section || !form) return;
    section.hidden = false;
    function draw(data) {
      Array.prototype.slice.call(list.querySelectorAll("label")).forEach(function (n) { n.remove(); });
      var linked = {}; (data.linked || []).forEach(function (row) { linked[row.id] = true; });
      (data.classes || []).forEach(function (row) {
        var label = document.createElement("label"), box = document.createElement("input");
        box.type = "checkbox"; box.value = row.id; box.checked = !!linked[row.id] || row.id === classInfo.classId;
        if (row.id === classInfo.classId) box.disabled = true;
        label.style.cssText = "display:block;margin:6px 0";
        label.append(box, document.createTextNode(" " + row.name + (row.id === classInfo.classId ? " (this class)" : "")));
        list.appendChild(label);
      });
      status.textContent = data.isLinked
        ? "These classes share one game lobby: " + (data.linked || []).map(function (r) { return r.name || r.id; }).join(", ") + "."
        : (data.classes || []).length > 1 ? "This class has its own lobby. Tick another class to share one lobby." : "You have no other class to link with.";
    }
    arcadeCall({ action: "get-lobby-link" }).then(draw)
      .catch(function () { status.textContent = "Could not load linked classes. Check your teacher access and try again."; });
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var ids = Array.prototype.slice.call(list.querySelectorAll("input:checked")).map(function (b) { return b.value; });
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
  var itemIsOpen = function (key) { return !!(window.B3ArcadeOpen && itemStateLoaded && window.B3ArcadeOpen.evaluateFor(itemState, key, sessionId, itemUsage[key] || 0, Date.now()).open); };
  var redrawForItemState = function () {
    var keys = GAMES.filter(function (game) { return itemIsOpen(game.key); }).map(function (game) { return game.key; }).join(",");
    if (keys === lastOpenKeys && categoriesEl.childNodes.length) return;
    lastOpenKeys = keys; drawCategoryHome(); if (window.__lastRooms) renderRooms(window.__lastRooms);
  };
  var gameVisible = function (game) { return isTeacherView() || (!disabledGames[game.key] && itemIsOpen(game.key)); };
  // Keep every game visible at its full app-tile size from the first render.
  var readyToPlay = false, gamesAreLocked = false, panelLocked = false;
  function applyLockToButtons() {
    document.querySelectorAll(".game-launch").forEach(function (btn) { btn.disabled = !readyToPlay || gamesAreLocked || panelLocked; });
  }
  var categoriesEl = document.getElementById("gameCategories");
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
    var shown = GAMES.filter(gameVisible);
    document.getElementById("gamesHeading").textContent = shown.length ? "All " + shown.length + " games, ready to play" : "No games are on right now";
    categoriesEl.replaceChildren();
    categoriesEl.className = "category-shelf";
    CATEGORIES.filter(function (category) { return category.key !== "all"; }).forEach(function (category) {
      var games = GAMES.filter(function (game) { return GAME_CATEGORIES[game.key] === category.key && gameVisible(game); });
      if (!games.length) return;
      var group = make("section", "category-group category-" + category.key);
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
        Date.now() - Number(room.updatedAt || room.createdAt || 0) < 10 * 60 * 1000 + 15000;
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
      statusBox.appendChild(link); return;
    }
    try {
      if (!firebase.apps.length) firebase.initializeApp(window.B3_FIREBASE_CONFIG);
      db = firebase.database();
    } catch (e) {
      statusBox.className = "notice error"; statusBox.textContent = "Could not connect to multiplayer right now. Try again in a moment."; return;
    }
    firebase.auth().onAuthStateChanged(async function (user) {
      if (!user) {
        statusBox.className = "notice error"; statusBox.textContent = "Your saved sign-in has expired. Please sign in on Fun Torah Tools again."; return;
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
        drawCategoryHome();
        setupGameLock();
        watchSwitches();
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
          if (classInfo.role === "teacher") { setupSwitchesEditor(); setupPointsEditor(); setupLinkEditor(); } else setupOnline();
        }
        loadRooms();
        clearInterval(roomsPollTimer);
        roomsPollTimer = setInterval(loadRooms, 5000);
      } catch (e) {
        console.warn("Multiplayer Center: class access check failed", e);
        statusBox.className = "notice error";
        statusBox.textContent = "A class sign-in is required to use the Multiplayer Center. Please sign in again or ask your teacher to check your class access.";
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
