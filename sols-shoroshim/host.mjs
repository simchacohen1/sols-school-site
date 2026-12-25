// Connects the SOLS page (app.mjs) to sols.tools. It replaces the preview's stand-in controls:
//   the boy, his class and grade   the normal sols.tools sign-in (his class's name gives the grade: "B5 ET" -> B5)
//   the current week               one school-wide setting (week.mjs)
//   games on or off                the lock (game-gate.js covers the whole page while this tool is closed)
//   finished games                 saved per boy, class, grade, week and game (store.mjs)

import {mountSols} from "./app.mjs";
import {gradeOfClass, listTypeFor} from "./lists.mjs";
import {weekNow} from "./week.mjs";
import {weekPath, scoresPath, addScore, SAFE, GAME_ID} from "./store.mjs";

const $ = id => document.getElementById(id);
const WS = window.B3_WORKSPACE_ID || "b3-2026";
const now = () => (window.B3SchoolClock ? window.B3SchoolClock.now() : Date.now());
const say = (text, bad = false) => { $("status").textContent = text; $("status").classList.toggle("bad", bad); };
const stop = text => { $("sols").innerHTML = ""; const p = document.createElement("p"); p.className = "sols-note"; p.textContent = text; $("sols").append(p); };

async function lists() {
  const [shoroshim, shasMilim] = await Promise.all(["./sols-shoroshim.json", "./sols-shas-milim.json"].map(async file => {
    const r = await fetch(file);
    if (!r.ok) throw new Error(`${file}: ${r.status}`);
    return r.json();
  }));
  return {shoroshim, shasMilim};
}

// The class of a teacher who shows the page to his class: the link's class, else his first one.
function demoClass(account) {
  const access = account.access || {}, owner = access.role === "admin", own = (access.classIds || []).filter(id => SAFE.test(id));
  const asked = new URLSearchParams(location.search).get("class") || "";
  if (SAFE.test(asked) && (owner || own.includes(asked))) return asked;
  return own[0] || (owner ? "et" : "");
}

async function signedInFirebase() {
  const auth = firebase.auth();
  if (auth.currentUser) return;
  await new Promise(resolve => {
    const off = auth.onAuthStateChanged(user => { if (user) { off(); resolve(); } });
    setTimeout(() => { off(); resolve(); }, 4000);
  });
}

async function className(db, id) {
  if (id === "et" || id === "wt") return "B3 " + id.toUpperCase();
  const name = await db.ref(`b3Games/workspaces/${WS}/classes/${id}/name`).once("value").then(s => s.val()).catch(() => null);
  return String(name || id.replace(/[_-]+/g, " "));
}

async function start() {
  if (!firebase.apps.length) firebase.initializeApp(window.B3_FIREBASE_CONFIG);
  const account = window.B3TeacherAccountReady ? await window.B3TeacherAccountReady : null;
  const acting = window.B3SiteSettings?.getActingStudent?.();
  const demo = !!(account && account.user && account.authorized && !acting);
  const studentId = demo ? "" : String(sessionStorage.getItem("b3Games_studentId") || "").trim();
  if (!demo && !SAFE.test(studentId)) return stop("Sign in on SOLS Tools first, then open this page.");
  await signedInFirebase();
  const db = firebase.database();
  const classId = demo ? demoClass(account) : (await window.FunTorahStudentClass.resolve(db, studentId)).classId;
  if (!classId) return stop(demo ? "Choose a class first: open this from Teacher Home." : "Ask your teacher to add you to a class.");

  const name = (await className(db, classId)).toUpperCase(), mine = gradeOfClass(name), known = !!listTypeFor(mine);
  $("who").textContent = demo ? "Teacher demo" : [sessionStorage.getItem("b3Games_studentName"), known ? name : ""].filter(Boolean).join(" · ");

  const saved = await db.ref(weekPath(WS)).once("value").then(s => s.val()).catch(() => null);
  let record = saved;
  const host = {
    lists: await lists(),
    classId: known ? name : null, // a class whose name has no grade B2 to B8: the boy chooses it in the left panel
    signedIn: true,
    currentWeek: weekNow(record, now()).week,
    gamesOpen: () => !window.B3GameGate?.isLocked?.(),
    onScore: result => { save(result); }
  };

  async function save(result) {
    if (demo) return say("Teacher demo: scores are not saved.");
    if (!GAME_ID.test(result.gameId)) return say("This score could not be saved.", true);
    say("Saving your score…");
    try {
      const done = await db.ref(`${scoresPath(WS, classId, studentId)}/${result.gameId}`)
        .transaction(before => addScore(before, result.score, firebase.database.ServerValue.TIMESTAMP), undefined, false);
      if (!done.committed) throw new Error("not saved");
      say(`Score saved. Your best: ${done.snapshot.val().best}`);
    } catch (error) {
      console.error("score", error);
      say("Your score could not be saved.", true);
    }
  }

  const sols = mountSols($("sols"), host);
  // A new game clears the last game's "Score saved" (Flashcards saves no score, so it must not show there).
  $("sols").addEventListener("click", event => { if (event.target.closest('[data-act="play"],[data-act="again"]')) say(""); });
  const refresh = () => {
    const week = weekNow(record, now()).week;
    if (week !== host.currentWeek) sols.update({currentWeek: week});
  };
  db.ref(weekPath(WS)).on("value", s => { record = s.val(); refresh(); }, () => {});
  setInterval(refresh, 60000); // the week moves up while the page is open
}

start().catch(error => { console.error(error); stop("The lists could not be loaded. Please refresh the page."); });
