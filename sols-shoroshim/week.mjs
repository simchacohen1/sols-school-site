// The school's current week for SOLS Shoroshim & Shas Milim: ONE setting for the whole school. Pure functions, no DOM or Firebase.
//
// Saved at solsShoroshim/<workspace>/week = {week, auto, at, by}: the week it was at the moment it was set (`at`, the server's time).
// It moves up by itself every Saturday at 10:00 PM New York time (after Shabbos all year) unless auto is false. Nothing has to run at
// that moment: every page works the week out from the saved record and the clock.

export const FIRST_WEEK = 1, LAST_WEEK = 30;
const TZ = "America/New_York", DAY = 86400000;

/** Until somebody sets a week: week 13 in the week of Wednesday, December 23, 2026 (Rabbi Cohen), moving up by itself. */
export const START = Object.freeze({week: 13, auto: true, at: Date.UTC(2026, 11, 23, 17), by: ""});

const format = new Intl.DateTimeFormat("en-US", {timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23"});

/** The New York wall clock at `ms`, as if it were UTC, so that days and hours can be counted without clock changes. */
function wall(ms) {
  const p = Object.fromEntries(format.formatToParts(new Date(ms)).map(x => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
}

/** A number that goes up by one every Saturday at 10 PM New York time. */
export function schoolWeekNumber(ms) {
  const day = Math.floor((wall(ms) + 2 * 3600000) / DAY); // 10 PM counts as the next day; day 0 (Jan 1, 1970) was a Thursday
  return Math.floor((day + 4) / 7);
}

const clamp = n => Math.max(FIRST_WEEK, Math.min(LAST_WEEK, n));
const valid = r => !!r && Number.isInteger(r.week) && r.week >= FIRST_WEEK && r.week <= LAST_WEEK && Number.isFinite(r.at);

/** {week, auto, set}: the week it is at `now`. A missing or damaged record counts as START. */
export function weekNow(record, now) {
  const r = valid(record) ? record : START, auto = r.auto !== false;
  const moved = auto ? Math.max(0, schoolWeekNumber(now) - schoolWeekNumber(r.at)) : 0;
  return {week: clamp(r.week + moved), auto, set: valid(record)};
}
