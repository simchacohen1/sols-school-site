/* The whole-class lock bar at the top of the 🔒 What can the boys use? panel: what is the class doing right now, in plain words.
   Pure functions (no page, no network) so tests can run them. Data: b3Games/siteSettings -> classAccess/<et|wt>
   {mode:'auto'|'open'|'locked', lockWindows:{mon:[{start,end}],..}, openUntil}, plus classLockedGameOverride(+Until) for
   single items kept open during a lock. */
(function (root) {
  'use strict';
  var TZ = 'America/New_York';
  var DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  function nyParts(ms) {
    var f = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    var p = {};
    f.formatToParts(new Date(ms)).forEach(function (x) { if (x.type !== 'literal') p[x.type] = x.value; });
    var map = { Sun: 'sun', Mon: 'mon', Tue: 'tue', Wed: 'wed', Thu: 'thu', Fri: 'fri', Sat: 'sat' };
    return { day: map[p.weekday] || 'sun', minutes: (Number(p.hour) || 0) * 60 + (Number(p.minute) || 0) };
  }
  function toMin(t) {
    var a = String(t || '').split(':');
    return (Math.max(0, Math.min(23, Number(a[0]) || 0))) * 60 + (Math.max(0, Math.min(59, Number(a[1]) || 0)));
  }
  function inRange(min, r) {
    var s = toMin(r.start), e = toMin(r.end);
    if (s === e) return true;
    return s < e ? (min >= s && min < e) : (min >= s || min < e);
  }
  function clock(ms) {
    return new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(new Date(ms)).toLowerCase().replace(' ', ' ');
  }
  function clockOfMinutes(m) {
    var h = Math.floor(m / 60) % 24, mm = m % 60, suffix = h >= 12 ? 'pm' : 'am', h12 = h % 12 || 12;
    return h12 + ':' + (mm < 10 ? '0' : '') + mm + ' ' + suffix;
  }
  function todayRanges(access, parts) {
    var list = access && access.lockWindows && access.lockWindows[parts.day];
    return Array.isArray(list) ? list : [];
  }
  function openUntilNow(access, now) { return access && Number(access.openUntil) > now ? Number(access.openUntil) : 0; }

  // Items kept open during a lock right now: [{id, until}] (until 0 = no end time stored).
  function openItems(settings, classId, now) {
    var raw = settings && settings.classLockedGameOverride && settings.classLockedGameOverride[classId];
    var ids = String(raw || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    var untilMap = (settings && settings.classLockedGameOverrideUntil && settings.classLockedGameOverrideUntil[classId]) || {};
    return ids.map(function (id) { return { id: id, until: Number(untilMap[id]) || 0 }; })
      .filter(function (x) { return !x.until || x.until > now; });
  }

  // state: 'timed-open' | 'open' | 'locked-manual' | 'locked-schedule' | 'open-schedule' | 'site-off'
  function summarize(settings, classId, now) {
    now = now || Date.now();
    var access = settings && settings.classAccess && settings.classAccess[classId];
    var parts = nyParts(now);
    var ranges = access ? todayRanges(access, parts) : [];
    var out = {
      classId: classId, state: 'open-schedule', open: true, headline: '', detail: '', until: 0,
      mode: access ? access.mode : 'auto', todayWindows: ranges.map(function (r) { return clockOfMinutes(toMin(r.start)) + ' – ' + clockOfMinutes(toMin(r.end)); }),
      openItems: openItems(settings, classId, now), hasTimedOpen: false
    };
    if (!access) { out.state = 'unknown'; out.headline = 'This class has no lock settings'; return out; }
    if (settings.siteEnabled === false) {
      out.state = 'site-off'; out.open = false;
      out.headline = '🔒 Locked by the school-wide emergency lock';
      out.detail = 'Only the owner can lift this.';
      return out;
    }
    var timed = openUntilNow(access, now);
    if (timed) {
      out.state = 'timed-open'; out.open = true; out.hasTimedOpen = true; out.until = timed;
      out.headline = '🔓 Open until ' + clock(timed);
      out.detail = 'Unlocked by a teacher. It goes back to ' + (access.mode === 'locked' ? 'locked' : access.mode === 'open' ? 'open' : 'the schedule') + ' by itself.';
      return out;
    }
    if (access.mode === 'open') { out.state = 'open'; out.headline = '🔓 Open (kept open by a teacher)'; out.detail = 'Stays open until you choose Lock now or Follow the schedule.'; return out; }
    if (access.mode === 'locked') { out.state = 'locked-manual'; out.open = false; out.headline = '🔒 Locked (locked by a teacher)'; out.detail = 'Stays locked until you unlock it.'; return out; }
    var hit = ranges.filter(function (r) { return inRange(parts.minutes, r); })[0];
    if (hit) {
      out.state = 'locked-schedule'; out.open = false;
      var s = toMin(hit.start), e = toMin(hit.end);
      var ahead = s === e ? 1440 - parts.minutes : ((e - parts.minutes) + 1440) % 1440;
      out.until = now - (now % 60000) + ahead * 60000;
      out.headline = '🔒 Locked by the schedule until ' + (s === e ? 'midnight' : clockOfMinutes(e));
      out.detail = 'This is the scheduled lock (' + clockOfMinutes(s) + ' – ' + (s === e ? 'all day' : clockOfMinutes(e)) + '). Unlock now to open it for a while.';
      return out;
    }
    out.state = 'open-schedule'; out.headline = '🔓 Open (the schedule has it open now)';
    var later = ranges.filter(function (r) { return toMin(r.start) > parts.minutes && toMin(r.start) !== toMin(r.end); })
      .sort(function (a, b) { return toMin(a.start) - toMin(b.start); })[0];
    out.detail = later ? 'Next scheduled lock today: ' + clockOfMinutes(toMin(later.start)) + '.' : 'No more scheduled locks today.';
    return out;
  }

  var api = { summarize: summarize, openItems: openItems, clock: clock, nyParts: nyParts };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.B3ClassLockBar = api;
})(typeof window !== 'undefined' ? window : globalThis);
