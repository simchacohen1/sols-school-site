/* Yiddish — "Play with Friends": a live class race using the shared B3 Race module (../b3-race.js).
 * Everyone in the race gets the same 10 Yiddish words, picked from the steps the class has open,
 * and picks the English meaning. Rooms are kept per class. */
(function () {
  "use strict";
  var race = null, db = null;
  var $ = function (id) { return document.getElementById(id); };
  var OTHER = ["practice", "blastgame", "storyquiz", "sentencegame", "soundgame"];

  function css() {
    if ($("yiFriendsCss")) return;
    var s = document.createElement("style"); s.id = "yiFriendsCss";
    s.textContent = "#friendsgame{margin:18px 0}#friendsgame .b3r-big.yi{font-size:58px;direction:rtl}" +
      "#friendsgame .b3r-choices button{font-size:20px}#friendsgame h2{margin:0 0 4px}#friendsgame .fr-sub{margin:0 0 14px;color:#536180;font-weight:700}" +
      ".activity-friends .activity-icon{background:#e9e4ff}";
    document.head.appendChild(s);
  }
  function mix(a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }

  // All words in the steps this class has open, in the story the player is on now.
  // On Story 2, Story 1 words are mixed in as review (3 of the 10 questions).
  function pool() {
    var out = [], review = [], seen = {};
    function add(list, id) {
      var w = word(id); if (!w || !w.yi || !w.en) return;
      var k = String(w.en).trim().toLowerCase(); if (seen[k]) return; seen[k] = 1;
      list.push({ yi: w.yi, en: String(w.en).trim() });
    }
    try {
      if (!config || !config.sections) return {main: out, review: review};
      config.sections.forEach(function (s, g) {
        for (var p = 0; p < partCount(g); p++) {
          if (!stepOpen(g, p)) continue;
          newWords(g, p).forEach(function (id) { add(out, id); });
        }
      });
      if (typeof story !== "undefined" && story === 2 && stories[1] && stories[1].config) {
        stories[1].config.sections.forEach(function (s, g) { if (openIn(stories[1].config, g)) s.words.forEach(function (id) { add(review, id); }); });
      }
    } catch (e) { console.warn("Yiddish race: could not read words", e); }
    return {main: out, review: review};
  }
  function makeQuestions() {
    var pools = pool(), main = mix(pools.main), rev = mix(pools.review);
    var nMain = rev.length ? 7 : 10, picked = main.slice(0, nMain);
    picked = picked.concat(rev.slice(0, 10 - picked.length));
    if (picked.length < 10) picked = picked.concat(main.slice(nMain, nMain + 10 - picked.length));
    var p = pools.main.concat(pools.review);
    if (p.length < 4) throw new Error("Your class needs at least 4 open Yiddish words before you can race.");
    return mix(picked).slice(0, 10).map(function (x) {
      var others = mix(p.filter(function (y) { return y.en !== x.en; })).slice(0, 3).map(function (y) { return y.en; });
      return { prompt: "What does this Yiddish word mean?", big: x.yi, bigClass: "yi", bigDir: "rtl",
        choices: mix([x.en].concat(others)), answer: x.en, explain: x.yi + " = " + x.en };
    });
  }
  function getDb() {
    if (db) return db;
    if (!window.firebase || !window.B3_FIREBASE_CONFIG) return null;
    if (!firebase.apps.length) firebase.initializeApp(window.B3_FIREBASE_CONFIG);
    db = firebase.database(); return db;
  }
  function close() {
    if (race) race.leave();
    window.yiddishFriendsOpen = false;
    var box = $("friendsgame"); if (box) { box.hidden = true; box.innerHTML = ""; }
  }
  function backToWords() {
    close();
    $("words").hidden = false; $("toolbar").hidden = false;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  async function open() {
    if (typeof busy !== "undefined" && busy) return;
    try { if (typeof clearAdvance === "function") clearAdvance(); round = null; blast = null; storyQuiz = null; sentenceGame = null; soundGame = null; } catch (e) {}
    OTHER.forEach(function (id) { var x = $(id); if (x) x.hidden = true; });
    window.yiddishFriendsOpen = true;
    $("words").hidden = true; $("toolbar").hidden = true;
    var sec = $("friendsgame"); sec.hidden = false;
    sec.innerHTML = '<h2>👥 Play with Friends</h2><p class="fr-sub">Race your classmates on 10 Yiddish words. Most right answers wins!</p><div id="yiFriendsBox"><p>Loading…</p></div>';
    requestAnimationFrame(function () { sec.scrollIntoView({ behavior: "smooth", block: "start" }); });
    var box = $("yiFriendsBox"), d = getDb(), id = "", name = "";
    try { id = String(sessionStorage.getItem("b3Games_studentId") || "").trim(); name = sessionStorage.getItem("b3Games_studentName") || ""; } catch (e) {}
    if (student && student.name) name = student.name;
    // Launching from the Multiplayer Center can run before the saved student sign-in has finished; wait for it.
    for (var waited = 0; waited < 15000 && !(firebase.auth && firebase.auth().currentUser); waited += 100) await new Promise(function (resolve) { setTimeout(resolve, 100); });
    var actor;
    try { actor = await window.B3MultiplayerIdentity.resolve(d, firebase.auth().currentUser, new URLSearchParams(location.search).get("class") || "", id); }
    catch (e) { box.textContent = e.message || 'Sign in with an assigned class account to play.'; return; }
    var path = await window.B3Race.classRoomsPath(d, actor.participantId, "yiddish");
    var centerPath = await window.B3Race.classCenterRoomsPath(d, actor.participantId);
    if (race) race.leave();
    race = window.B3Race.create({
      container: box, db: d, roomsPath: path, centerPath: centerPath, studentId: actor.participantId, studentName: actor.participantName || name || "Player", role: actor.role,
      gameKey: "yiddish", gameName: "Yiddish Race", gameUrl: "../yiddish/index.html", centerUrl: "../multiplayer/index.html",
      onRoomCreated: window.B3Race.saveHostRoomCode,
      makeQuestions: makeQuestions,
      onExit: backToWords
    });
    if (!window.B3Race.launchFromUrl(race)) race.start();
  }
  function install() {
    css();
    var grid = document.querySelector("#toolbar .activity-grid"), lesson = $("lesson");
    if (!grid || !lesson || $("friendsStart")) return;
    var sec = document.createElement("section"); sec.id = "friendsgame"; sec.hidden = true;
    lesson.insertBefore(sec, $("toolbar"));
    var b = document.createElement("button"); b.id = "friendsStart"; b.className = "activity-card activity-friends"; b.type = "button";
    b.innerHTML = '<span class="activity-icon">👥</span><span class="activity-text"><strong>Play with Friends</strong><small>Race your classmates live!</small></span><span class="activity-arrow">→</span>';
    b.onclick = open;
    window.yiddishFriendsClose = close;
    window.yiddishFriendsQuestions = makeQuestions;
    var all = $("all"); grid.insertBefore(b, all || null);
    // Any other activity or step button closes the race.
    ["start", "blastStart", "sentenceStart", "soundStart", "storyQuizStart", "all"].forEach(function (x) {
      var el = $(x); if (el) el.addEventListener("click", close, true);
    });
    $("segments").addEventListener("click", close, true);
    var params = new URLSearchParams(location.search);
    if (params.get("b3Multiplayer") === "start" || params.get("b3Multiplayer") === "host" || params.get("b3MultiplayerRoom")) open();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install); else install();
})();
