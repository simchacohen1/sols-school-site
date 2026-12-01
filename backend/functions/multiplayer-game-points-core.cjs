'use strict';
// Arcade game points: a finished game pays Game Center points (never Student Rewards), capped per boy per day.
// Pure rules only; multiplayer-games.js does the database work.

const DEFAULTS = Object.freeze({ win: 5, finish: 2, sportsmanship: 1, computerMultiplier: 0.5, dailyCap: 20 });
const MAX_POINTS = 1000;
const isCount = value => Number.isSafeInteger(value) && value >= 0 && value <= MAX_POINTS;

// What the class actually uses: any saved field that is valid replaces the default for that field.
function normalizePolicy(raw) {
  const saved = raw && typeof raw === 'object' ? raw : {};
  const pick = key => (isCount(saved[key]) ? saved[key] : DEFAULTS[key]);
  const multiplier = Number.isFinite(saved.computerMultiplier) && saved.computerMultiplier >= 0 && saved.computerMultiplier < 1
    ? saved.computerMultiplier : DEFAULTS.computerMultiplier;
  return { win: pick('win'), finish: pick('finish'), sportsmanship: pick('sportsmanship'), computerMultiplier: multiplier, dailyCap: pick('dailyCap') };
}

// What a teacher may save: every field required and valid (nothing is silently replaced).
function validatePolicy(value) {
  if (!value || typeof value !== 'object' || !['win', 'finish', 'sportsmanship', 'dailyCap'].every(key => isCount(value[key])) ||
      !Number.isFinite(value.computerMultiplier) || value.computerMultiplier < 0 || value.computerMultiplier >= 1) {
    throw new Error('Enter whole point amounts from 0 to 1000 and a computer multiplier from 0 up to (but not including) 1.');
  }
  return { win: value.win, finish: value.finish, sportsmanship: value.sportsmanship, computerMultiplier: value.computerMultiplier, dailyCap: value.dailyCap };
}

// result: { studentId, outcome: 'win'|'loss'|'draw', computerOpponent, sportsmanship }
function amountFor(result, policy) {
  if (!result || !['win', 'loss', 'draw'].includes(result.outcome)) return 0;
  const base = (result.outcome === 'win' ? policy.win : policy.finish) + (result.sportsmanship ? policy.sportsmanship : 0);
  const raw = result.computerOpponent ? base * policy.computerMultiplier : base;
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
}

// One student's day: { total, awards: { [awardId]: { amount, done } } }. A game round is reserved once, so a retry
// never pays twice, and the day's total never passes the cap.
function reserve(record, awardId, amount, cap) {
  const next = record && typeof record === 'object' ? structuredClone(record) : {};
  next.total = Number.isSafeInteger(next.total) && next.total > 0 ? next.total : 0;
  next.awards ||= {};
  const existing = next.awards[awardId];
  if (existing) return { record: next, grant: Number(existing.amount) || 0, done: existing.done === true, existing: true };
  const grant = Math.max(0, Math.min(amount, cap - next.total));
  next.total += grant;
  next.awards[awardId] = { amount: grant, done: grant === 0 };
  return { record: next, grant, done: grant === 0, existing: false };
}

function markDone(record, awardId) {
  if (!record || !record.awards?.[awardId]) return record;
  const next = structuredClone(record);
  next.awards[awardId].done = true;
  return next;
}

function nyDay(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

module.exports = { DEFAULTS, normalizePolicy, validatePolicy, amountFor, reserve, markDone, nyDay };
