// SOLS Shoroshim and SOLS Shas Milim: the same rules as Rabbi Kosofsky's school-games app, for the lists in this folder.
// Pure functions, no DOM or Firebase. See docs/sols.md for how school-games showed the lists.

export const SHOROSHIM_GRADES = Object.freeze(["B2", "B3", "B4", "B5", "B6"]);
export const SHAS_MILIM_GRADES = Object.freeze(["B7", "B8"]);
// school-games showed B4 the Quizlet sets keyed B3, B5 those keyed B4 and B6 those keyed B5 (they were made for the
// grade below); B2 and B3 their own.
const QUIZLET_GRADE = Object.freeze({B4: "B3", B5: "B4", B6: "B5"});

/** "B4 ET" or "B3 ET 1" → "B4" / "B3"; null when there is no grade in it. */
export function gradeOfClass(classId) {
  const m = /B(\d)/.exec(classId || "");
  return m ? "B" + m[1] : null;
}

/** Which list a grade has as its own: "sols-shoroshim" (B2–B6), "sols-shas-milim" (B7, B8) or null. */
export function listTypeFor(grade) {
  if (SHOROSHIM_GRADES.includes(grade)) return "sols-shoroshim";
  if (SHAS_MILIM_GRADES.includes(grade)) return "sols-shas-milim";
  return null;
}

/** The other Shoroshim grades a boy can open (every B2–B6 grade but his own; B7 and B8 see all five). */
export function otherGrades(grade) {
  return SHOROSHIM_GRADES.filter(g => g !== grade);
}

/** The weeks of a grade's list: [{week, words, quizlet}]. */
export function weeksFor(list, grade) {
  if (list?.type === "sols-shoroshim") return SHOROSHIM_GRADES.includes(grade) ? list.weeks : [];
  if (list?.type === "sols-shas-milim") return list.lists?.[grade]?.weeks || [];
  return [];
}

/** How many weeks the list has (30 for Shoroshim, 25 for Shas Milim). */
export function weekCount(list, grade) {
  return weeksFor(list, grade).length;
}

/** The week to show: the one chosen, else the school's current week, kept within the list's weeks. */
export function activeWeek(list, grade, currentWeek, chosenWeek = null) {
  const max = weekCount(list, grade) || 1;
  return Math.max(1, Math.min(chosenWeek ?? currentWeek ?? 1, max));
}

/**
 * The words a grade sees: mode "week" is that week only, "cumulative" is weeks 1 to that week ("All weeks so far").
 * Shoroshim: a word belongs to every grade from the one it is first taught in (B4 sees the B2, B3 and B4 words).
 * Cumulative drops a word already shown (same Hebrew), keeping its first place.
 * Returns [{id, hebrew, english}].
 */
export function wordsFor(list, grade, week, mode = "week") {
  const level = Number(String(grade).replace("B", ""));
  const weeks = weeksFor(list, grade).filter(w => (mode === "cumulative" ? w.week <= week : w.week === week));
  const seen = new Set(), out = [];
  for (const w of weeks) for (const word of w.words) {
    if (word.grade !== undefined && word.grade > level) continue;
    if (mode === "cumulative") { if (seen.has(word.hebrew)) continue; seen.add(word.hebrew); }
    out.push({id: word.id, hebrew: word.hebrew, english: word.english});
  }
  return out;
}

/** The Quizlet links shown for a grade and week: {single, cumulative} (either may be null). */
export function quizletFor(list, grade, week) {
  const w = weeksFor(list, grade).find(x => x.week === week);
  if (!w) return {single: null, cumulative: null};
  const q = list.type === "sols-shoroshim" ? w.quizlet?.[QUIZLET_GRADE[grade] || grade] : w.quizlet;
  return {single: q?.single ?? null, cumulative: q?.cumulative ?? null};
}

/** school-games showed the games only for a list of at least 4 words. */
export const canPlay = words => words.length >= 4;
