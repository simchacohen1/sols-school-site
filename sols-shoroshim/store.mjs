// Where SOLS Shoroshim & Shas Milim saves (Firebase Realtime Database). Everything is under its OWN node:
//   solsShoroshim/<workspace>/week                                 the school's current week (week.mjs)
//   solsShoroshim/<workspace>/editors/<teacher uid> = true         teachers the owner lets change the week
//   solsShoroshim/<workspace>/scores/<class>/<boy>/<game id>       {best, last, plays, at}
// The game id is the one app.mjs makes: sols-shoroshim-B5-w13-matching-6 = list, grade, week ("cum13" = all weeks so far), game, size.
// Scores give no points anywhere: they come from the boy's own browser.

export const SAFE = /^[A-Za-z0-9_-]{1,100}$/;
export const GAME_ID = /^sols-(shoroshim-B[2-6]|shas-milim-B[78])-(w|cum)([1-9]|1[0-9]|2[0-9]|30)-(matching-([4-9]|1[0-2])|multiple-choice-(10|15|20))$/;
export const MAX_SCORE = 6750; // 20 questions, all right: 20 x 100 + 25 x (0 + 1 + ... + 19)

const root = ws => { if (!SAFE.test(ws)) throw new Error("bad workspace"); return `solsShoroshim/${ws}`; };
export const weekPath = ws => root(ws) + "/week";
export const editorsPath = ws => root(ws) + "/editors";
export function scoresPath(ws, classId, studentId) {
  if (!SAFE.test(classId) || (studentId !== undefined && !SAFE.test(studentId))) throw new Error("bad class or student");
  return `${root(ws)}/scores/${classId}${studentId === undefined ? "" : "/" + studentId}`;
}

/** The record after one more finished game: the best score so far, this score, and how many games. */
export function addScore(before, score, at) {
  if (!Number.isInteger(score) || score < 0 || score > MAX_SCORE) throw new Error("bad score");
  return {best: Math.max(Number(before?.best) || 0, score), last: score, plays: (Number(before?.plays) || 0) + 1, at};
}

/** {list, grade, mode, week, game, size} from a game id, or null. */
export function readGameId(id) {
  const m = GAME_ID.exec(id);
  if (!m) return null;
  const at = m[1].lastIndexOf("-"), dash = m[4].lastIndexOf("-");
  return {list: "sols-" + m[1].slice(0, at), grade: m[1].slice(at + 1), mode: m[2] === "cum" ? "cumulative" : "week", week: Number(m[3]),
    game: m[4].slice(0, dash), size: Number(m[4].slice(dash + 1))};
}
