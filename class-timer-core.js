/* Class timer: the rules of the countdown, in one place (no page, no network) so the teacher button, the boys' strip and the
   tests all agree. Data (one record per class, removed when the teacher presses Stop):
     classTimer/<workspace>/<class> = { state: 'running'|'paused', endsAt (server ms, running only),
                                        remainingMs (paused only), durationMs, label, runId, at (server ms), by (teacher uid) }
   Every time is in server time: the pages add Firebase's .info/serverTimeOffset to their own clock first. */
(function (root) {
  'use strict';
  var MINUTE = 60000;
  var PRESETS = [1, 2, 3, 5, 10];
  var MAX_CUSTOM_MIN = 90;          // Custom: 1 to 90 whole minutes
  var MAX_MS = 120 * MINUTE;        // +1 min can stretch a timer up to 2 hours, never more (the database rule says the same)
  var LABEL_MAX = 40;
  var DONE_SHOW_MS = MINUTE;        // "Time's up!" stays this long after 0, then it clears by itself (teacher's button and boys' strip)
  var FLASH_MS = 10000;             // ...and flashes for the first 10 seconds of that

  function num(v) { var n = Number(v); return Number.isFinite(n) ? n : 0; }
  function isRecord(t) { return !!t && typeof t === 'object' && (t.state === 'running' || t.state === 'paused'); }

  // A short label for the boys: one line, no extra spaces, at most 40 characters.
  function cleanLabel(text) {
    return String(text == null ? '' : text).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, LABEL_MAX).trim();
  }
  // The Custom box: {minutes} or {error} in plain words.
  function parseMinutes(text) {
    var t = String(text == null ? '' : text).trim(), m = Number(t);
    if (t === '' || !Number.isFinite(m)) return { error: 'Type how many minutes.' };
    m = Math.round(m);
    if (m < 1) return { error: 'At least 1 minute.' };
    if (m > MAX_CUSTOM_MIN) return { error: 'At most ' + MAX_CUSTOM_MIN + ' minutes.' };
    return { minutes: m };
  }
  function runId() {
    var s = '';
    for (var i = 0; i < 12; i++) s += 'abcdefghijklmnopqrstuvwxyz0123456789'.charAt(Math.floor(Math.random() * 36));
    return s;
  }

  // How much time is left, in ms (never below 0).
  function remaining(t, now) {
    if (!isRecord(t)) return 0;
    if (t.state === 'paused') return Math.max(0, Math.min(MAX_MS, num(t.remainingMs)));
    return Math.max(0, num(t.endsAt) - now);
  }
  // What to show: 'none' (no timer, or "Time's up!" has been shown long enough), 'running', 'paused', or 'done' (0, Time's up!).
  function status(t, now) {
    if (!isRecord(t)) return 'none';
    if (t.state === 'paused') return remaining(t, now) > 0 ? 'paused' : 'none';   // paused at 0 has no end time, so it could never clear: nothing to show
    var left = num(t.endsAt) - now;
    if (left > 0) return 'running';
    return -left < DONE_SHOW_MS ? 'done' : 'none';
  }
  // True during the first seconds after 0, while "Time's up!" flashes.
  function flashing(t, now) {
    return status(t, now) === 'done' && t.state === 'running' && now - num(t.endsAt) < FLASH_MS;
  }
  // 4:05, 0:09, 12:00 (seconds rounded up, so it shows 0:00 only at the end).
  function format(ms) {
    var s = Math.max(0, Math.ceil(num(ms) / 1000)), m = Math.floor(s / 60), r = s % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  }
  // "4 minutes 5 seconds left" for screen readers.
  function spoken(ms) {
    var s = Math.max(0, Math.ceil(num(ms) / 1000)), m = Math.floor(s / 60), r = s % 60, out = [];
    if (m) out.push(m + (m === 1 ? ' minute' : ' minutes'));
    if (r || !m) out.push(r + (r === 1 ? ' second' : ' seconds'));
    return out.join(' ') + ' left';
  }

  // ---- what the teacher's buttons write (now = server time; the database fills `at` itself) ----
  function start(minutes, label, now, uid, id) {
    var ms = Math.max(1, Math.min(MAX_MS / MINUTE, Math.round(num(minutes)))) * MINUTE;
    return { state: 'running', endsAt: now + ms, durationMs: ms, label: cleanLabel(label), runId: id || runId(), by: String(uid || '') };
  }
  function pause(t, now) {
    if (!isRecord(t) || t.state !== 'running') return null;
    var left = remaining(t, now);
    if (left <= 0) return null;   // already at 0: nothing to pause
    return { state: 'paused', remainingMs: Math.ceil(left / 1000) * 1000, durationMs: t.durationMs, label: cleanLabel(t.label), runId: t.runId, by: t.by };
  }
  function resume(t, now) {
    if (!isRecord(t) || t.state !== 'paused') return null;
    return { state: 'running', endsAt: now + Math.max(1000, remaining(t, now)), durationMs: t.durationMs, label: cleanLabel(t.label), runId: t.runId, by: t.by };
  }
  // +1 min: from what is left (a timer at 0 starts again with 1 minute), never past 2 hours in all.
  function addMinute(t, now) {
    if (!isRecord(t)) return null;
    var left = remaining(t, now), room = MAX_MS - left;
    if (room < 1000) return null;
    var add = Math.min(MINUTE, room), next = left + add, dur = Math.min(MAX_MS, Math.max(num(t.durationMs), next));
    if (t.state === 'paused') return { state: 'paused', remainingMs: Math.ceil(next / 1000) * 1000, durationMs: dur, label: cleanLabel(t.label), runId: t.runId, by: t.by };
    // A timer that already reached 0 gets a new run id, so the boys hear the beep again at the new end.
    return { state: 'running', endsAt: now + next, durationMs: dur, label: cleanLabel(t.label), runId: left > 0 ? t.runId : runId(), by: t.by };
  }
  function canAddMinute(t, now) { return isRecord(t) && MAX_MS - remaining(t, now) >= 1000; }

  // The boy sees the timer of the class he is in right now; with no class known, the newest timer of his classes.
  function pick(byClass, currentClass, now) {
    byClass = byClass || {};
    if (currentClass) return status(byClass[currentClass], now) !== 'none' ? { classId: currentClass, timer: byClass[currentClass] } : null;
    var best = null;
    Object.keys(byClass).forEach(function (cid) {
      var t = byClass[cid];
      if (status(t, now) === 'none') return;
      if (!best || num(t.at) > num(best.timer.at)) best = { classId: cid, timer: t };
    });
    return best;
  }

  var api = {
    PRESETS: PRESETS, MAX_CUSTOM_MIN: MAX_CUSTOM_MIN, MAX_MS: MAX_MS, LABEL_MAX: LABEL_MAX, DONE_SHOW_MS: DONE_SHOW_MS, FLASH_MS: FLASH_MS,
    cleanLabel: cleanLabel, parseMinutes: parseMinutes, newRunId: runId, isRecord: isRecord,
    remaining: remaining, status: status, flashing: flashing, format: format, spoken: spoken,
    start: start, pause: pause, resume: resume, addMinute: addMinute, canAddMinute: canAddMinute, pick: pick
  };
  root.B3ClassTimerCore = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
