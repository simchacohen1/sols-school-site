'use strict';
// Pure rules for renaming the two original classes' DISPLAY names (et -> "B3 ET", wt -> "B3 WT").
// Only the class record's `name` field is ever touched. The ids et / wt (sign-ins, saved results, URLs,
// Nigri links, Nigri student ids) are never changed.
const TARGETS = { et: 'B3 ET', wt: 'B3 WT' };
const squash = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]+/g, '');

// classes: the workspace's classes node (id -> record). Returns { updates, skipped, errors }.
function plan(classes, basePath) {
  const out = { updates: {}, skipped: [], errors: [] };
  const all = classes && typeof classes === 'object' ? classes : {};
  for (const [id, want] of Object.entries(TARGETS)) {
    const row = all[id];
    if (!row || typeof row !== 'object') { out.errors.push('class ' + id + ' does not exist here'); continue; }
    if (row.name === want) { out.skipped.push(id + ' is already "' + want + '"'); continue; }
    const clash = Object.entries(all).find(([cid, c]) => cid !== id && c && squash(c.name) === squash(want));
    if (clash) { out.errors.push('class ' + clash[0] + ' is already called "' + clash[1].name + '"; not renaming ' + id); continue; }
    out.updates[basePath + '/' + id + '/name'] = want;
  }
  return out;
}

// New York school hours: Mon-Thu 8:45-15:35, Fri 8:45-12:00.
function inSchoolHours(date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(date).map((x) => [x.type, x.value]));
  const m = Number(p.hour) * 60 + Number(p.minute);
  if (['Mon', 'Tue', 'Wed', 'Thu'].includes(p.weekday)) return m >= 8 * 60 + 45 && m < 15 * 60 + 35;
  if (p.weekday === 'Fri') return m >= 8 * 60 + 45 && m < 12 * 60;
  return false;
}
module.exports = { TARGETS, plan, inSchoolHours, squash };
