// Teacher page of SOLS Shoroshim & Shas Milim: the school's current week, and the best scores of one of the teacher's own classes.
import {gradeOfClass, listTypeFor, SHOROSHIM_GRADES, SHAS_MILIM_GRADES} from "./lists.mjs";
import {FIRST_WEEK, LAST_WEEK, weekNow} from "./week.mjs";
import {SAFE, weekPath, editorsPath, scoresPath, readGameId} from "./store.mjs";

const $ = id => document.getElementById(id);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const api = window.B3SiteSettings, WS = api?.workspaceId || "b3-2026";
const say = text => { $("status").textContent = text; };
const option = (value, text, on) => `<option value="${esc(value)}"${on ? " selected" : ""}>${esc(text)}</option>`;
const weeks = Array.from({length: LAST_WEEK - FIRST_WEEK + 1}, (_, i) => i + FIRST_WEEK);
let db, user, record = null, classes = [], scores = {};

const session = () => new Promise((resolve, reject) => {
  if (typeof api?.onAuthStateChanged !== "function") return reject(new Error("Open this page from Teacher Home."));
  let done = false;
  api.onAuthStateChanged((u, authorized, access) => {
    if (done) return;
    done = true;
    if (!u || !authorized || !["teacher", "admin"].includes(access?.role)) reject(new Error("Please sign in to your teacher account first."));
    else resolve({user: u, access});
  });
});

// ── The school's week ──
function drawWeek() {
  const w = weekNow(record, Date.now());
  $("weekNow").textContent = "Week " + w.week;
  $("weekNote").textContent = !w.auto ? "Paused: it stays on this week until it is changed."
    : w.week >= LAST_WEEK ? "This is the last week." : `Moves to Week ${w.week + 1} on Saturday night at 10:00. Shas Milim has 25 weeks.`;
  $("weekSel").innerHTML = weeks.map(n => option(n, "Week " + n, n === w.week)).join("");
  $("weekAuto").checked = w.auto;
}
async function saveWeek() {
  const week = Number($("weekSel").value), auto = $("weekAuto").checked;
  $("weekSave").disabled = true;
  say("Saving…");
  try {
    await db.ref(weekPath(WS)).set({week, auto, at: firebase.database.ServerValue.TIMESTAMP, by: user.uid});
    say(`Saved: Week ${week} for the whole school`);
  } catch (error) { console.error(error); say("The week could not be saved."); drawWeek(); }
  $("weekSave").disabled = false;
}
async function drawEditors() {
  const [teachers, editors] = await Promise.all([`b3Games/workspaces/${WS}/teachers`, editorsPath(WS)].map(p => db.ref(p).once("value").then(s => s.val() || {})));
  const list = Object.entries(teachers).filter(([id, t]) => SAFE.test(id) && t && t.active === true)
    .map(([id, t]) => ({id, name: String(t.name || t.displayName || t.email || id)})).sort((a, b) => a.name.localeCompare(b.name));
  $("editors").innerHTML = list.map(t => `<label class="tick"><input type="checkbox" data-uid="${esc(t.id)}"${editors[t.id] === true ? " checked" : ""}> ${esc(t.name)}</label>`).join("") || "No teachers yet.";
  $("editors").onchange = async event => {
    const box = event.target;
    try { await db.ref(`${editorsPath(WS)}/${box.dataset.uid}`).set(box.checked ? true : null); say("Saved"); }
    catch (error) { console.error(error); box.checked = !box.checked; say("Could not save."); }
  };
  $("editorsBox").hidden = false;
}

// ── Scores ──
const current = () => classes.find(c => c.id === $("cls").value);
function drawFilters() {
  const mine = gradeOfClass(current().name.toUpperCase());
  $("grade").innerHTML = [...SHOROSHIM_GRADES, ...SHAS_MILIM_GRADES].map(g => option(g, g, g === (listTypeFor(mine) ? mine : "B2"))).join("");
}
function drawScores() {
  const grade = $("grade").value, week = Number($("wk").value), mode = $("mode").value, sizes = {matching: new Set(), "multiple-choice": new Set([10, 15, 20])};
  const boys = Object.entries(current().members).filter(([, m]) => m && m.active !== false).map(([id, m]) => ({id, name: String(m.name || id), got: {}, plays: 0, last: 0}));
  for (const boy of boys) for (const [key, s] of Object.entries(scores[boy.id] || {})) {
    const g = readGameId(key);
    if (!g || g.grade !== grade || g.week !== week || g.mode !== mode) continue;
    sizes[g.game].add(g.size); boy.got[g.game + g.size] = s;
    boy.plays += Number(s.plays) || 0; boy.last = Math.max(boy.last, Number(s.at) || 0);
  }
  if (!sizes.matching.size) [6, 9, 12].forEach(n => sizes.matching.add(n));
  const cols = Object.entries(sizes).flatMap(([game, set]) => [...set].sort((a, b) => a - b).map(n => ({key: game + n, label: game === "matching" ? `Matching ${n}` : `Multiple Choice ${n}`})));
  $("head").innerHTML = `<tr><th>Boy</th>${cols.map(c => `<th>${c.label}</th>`).join("")}<th>Games played</th><th>Last played</th></tr>`;
  boys.sort((a, b) => a.name.localeCompare(b.name));
  $("rows").innerHTML = boys.map(b => `<tr><td><b>${esc(b.name)}</b></td>${cols.map(c => (b.got[c.key] ? `<td title="Latest: ${esc(b.got[c.key].last)}">${esc(b.got[c.key].best)}</td>` : '<td class="none">–</td>')).join("")}<td>${b.plays || '<span class="none">0</span>'}</td><td>${b.last ? new Date(b.last).toLocaleDateString("en-US", {timeZone: "America/New_York", month: "short", day: "numeric"}) : "–"}</td></tr>`).join("")
    || `<tr><td colspan="${cols.length + 3}">No boys in this class yet.</td></tr>`;
  $("scoreNote").textContent = `${boys.filter(b => b.plays).length} of ${boys.length} boys played. Point to a score to see the latest one. Scores give no points.`;
}
async function loadScores() {
  say("Loading scores…");
  const id = current().id;
  try {
    const got = (await db.ref(scoresPath(WS, id)).once("value")).val() || {};
    if (current().id !== id) return;
    scores = got; say("");
  } catch (error) { console.error(error); scores = {}; say("The scores could not be loaded."); }
  drawScores();
}

async function main() {
  if (!firebase.apps.length) firebase.initializeApp(window.B3_FIREBASE_CONFIG);
  const s = await session();
  user = s.user; db = firebase.database();
  const owner = s.access.role === "admin", asked = new URLSearchParams(location.search).get("class") || "";
  const all = owner ? (await db.ref(`b3Games/workspaces/${WS}/classes`).once("value")).val() || {}
    : Object.fromEntries(await Promise.all((s.access.classIds || []).filter(id => SAFE.test(id)).map(async id => [id, await db.ref(`b3Games/workspaces/${WS}/classes/${id}`).once("value").then(x => x.val()).catch(() => null)])));
  classes = Object.entries(all).filter(([, c]) => c && c.active !== false).map(([id, c]) => ({id, name: String(c.name || (id === "et" || id === "wt" ? "B3 " + id : id)), members: c.members || {}})).sort((a, b) => a.name.localeCompare(b.name));
  if (!classes.length) throw new Error("No classes are assigned to this teacher.");

  record = await db.ref(weekPath(WS)).once("value").then(x => x.val()).catch(() => null);
  const mayEdit = owner || (await db.ref(`${editorsPath(WS)}/${user.uid}`).once("value").then(x => x.val()).catch(() => null)) === true;
  drawWeek();
  $("weekEdit").hidden = !mayEdit;
  $("weekSave").onclick = saveWeek;
  db.ref(weekPath(WS)).on("value", x => { record = x.val(); drawWeek(); }, () => {});

  $("cls").innerHTML = classes.map(c => option(c.id, c.name, c.id === asked)).join("");
  $("wk").innerHTML = weeks.map(n => option(n, "Week " + n, n === weekNow(record, Date.now()).week)).join("");
  drawFilters();
  $("cls").onchange = () => { drawFilters(); loadScores(); };
  $("grade").onchange = $("wk").onchange = $("mode").onchange = drawScores;
  $("refresh").onclick = loadScores;
  $("main").hidden = false;
  await loadScores();
  if (owner) drawEditors().catch(error => console.error(error));
}
main().catch(error => { console.error(error); say(error.message || "This page could not be loaded."); });
