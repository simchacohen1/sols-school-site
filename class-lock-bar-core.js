/* The whole-class lock bar at the top of the 🔒 What can the boys use? panel: what is the class doing right now, in plain words.
   Pure functions (no page, no network) so tests can run them. Data: b3Games/siteSettings -> classAccess/<et|wt>
   {mode:'auto'|'open'|'locked', lockWindows:{mon:[{start,end}],..}, openUntil}, plus classLockedGameOverride(+Until) for
   single items kept open during a lock. */
(function (root) {
  'use strict';
  // Open or closed is worked out in one file for every page: class-day.js.
  var day = function () { return root.B3ClassDay || (typeof require === 'function' ? require('./class-day.js') : null); };
  function clock(ms) { return day().clock(ms); }

  // Items kept open during a lock right now: [{id, until}] (until 0 = no end time stored).
  function openItems(settings, classId, now) {
    var raw = settings && settings.classLockedGameOverride && settings.classLockedGameOverride[classId];
    var ids = String(raw || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    var untilMap = (settings && settings.classLockedGameOverrideUntil && settings.classLockedGameOverrideUntil[classId]) || {};
    return ids.map(function (id) { return { id: id, until: Number(untilMap[id]) || 0 }; })
      .filter(function (x) { return !x.until || x.until > now; });
  }

  // state: 'timed-open' | 'open' | 'locked-manual' | 'locked-schedule' | 'open-schedule' | 'site-off'
  var STATES = { emergency: 'site-off', timed: 'timed-open', open: 'open', locked: 'locked-manual', 'class': 'locked-schedule', 'break': 'open-schedule', 'no-times': 'open-schedule' };
  function summarize(settings, classId, now) {
    now = now || Date.now();
    var D = day(), access = settings && settings.classAccess && settings.classAccess[classId];
    var out = { classId: classId, state: 'unknown', open: true, headline: 'This class has no lock settings', detail: '', until: 0, mode: 'auto', openItems: openItems(settings, classId, now), hasTimedOpen: false };
    if (!access || !D) return out;
    var st = D.status({ classId: classId, settings: settings }, now), till = st.until ? D.clock(st.until, now) : '';
    out.state = STATES[st.reason]; out.open = st.open; out.until = st.until; out.mode = st.choice; out.hasTimedOpen = st.reason === 'timed';
    if (st.reason === 'emergency') { out.headline = '🔒 Locked by the school-wide emergency lock'; out.detail = 'Only the owner can lift this.'; }
    else if (st.reason === 'timed') { out.headline = '🔓 Open until ' + till; out.detail = 'Unlocked by a teacher for a while.'; }
    else if (st.reason === 'open') { out.headline = '🔓 Open (opened by a teacher)'; out.detail = till ? 'Until the next class time (' + till + '), then it keeps to the schedule.' : 'Stays open until you change it.'; }
    else if (st.reason === 'locked') { out.headline = '🔒 Locked by a teacher'; out.detail = till ? 'Until the next class time (' + till + '), then it keeps to the schedule.' : 'Stays locked until you unlock it.'; }
    else if (st.reason === 'class' && st.wholeSite) { out.headline = '🔒 Class time until ' + till; out.detail = 'They open again at ' + till + '. You can still open single tools below.'; }
    else if (st.reason === 'class') { out.headline = '🕒 Class time until ' + till + ': games are closed'; out.detail = 'Learning tools you opened stay open. You can still open single games below.'; }
    else { out.headline = '🔓 Open (the schedule has it open now)'; out.detail = till ? 'Next class time: ' + till + '. ' + (st.wholeSite ? 'Everything closes' : 'Games close') + ' again then.' : 'This class has no class times.'; }
    return out;
  }

  var api = { summarize: summarize, openItems: openItems, clock: clock };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.B3ClassLockBar = api;
})(typeof window !== 'undefined' ? window : globalThis);
