'use strict';
// Decides whether an Admin sidebar item opened ITS OWN page. Pure function so a regression test can prove it flags the
// live bug (Teacher Home shown inside the content area, a second sidebar) without needing a browser.
// frame = { path, text, nestedTeacherHome, frames: [frame...] } as read from the content iframe; sidebars = visible "Teacher Home and Admin" navs in the whole tree.
const EXPECT = {
  'Owner Admin': { path: '/owner-admin.html', own: /Schools|Export Everything|Chanukah theme/i },
  'Class Access': { path: '/admin.html', own: /Opens by itself on a schedule|Open \w+ now|Lock \w+ now|All school classes/i },
  'Students & passcodes': { path: '/admin.html', own: /Class management|Add Student|Passcode/i },
  'Class Activities': { path: '/class-activities/teacher.html', own: /Class Activities/i },
  'Games & tools defaults': { path: '/admin.html', own: /games & tools defaults|Starts each day/i },
  'School usage report': { path: '/school-usage-report/index.html', own: /Tools used|What was used|Boys active/i },
  'Bug reports': { path: '/bug-reports/index.html', own: /bug|report/i },
  'Student ideas': { path: '/student-ideas/index.html', own: /idea/i },
};
const flat = f => [f, ...((f && f.frames) || []).flatMap(flat)];
function judgeAdminItem(title, frames, sidebars) {
  const out = [], want = EXPECT[title];
  if (!want) return ['no expectation for ' + title];
  const top = (frames || [])[0];
  if (!top) return [`${title}: no page opened in the content area`];
  const all = flat(top);
  if (all.some(f => f.nestedTeacherHome || /\/teacher-home\.html$/.test(f.path || ''))) out.push(`${title}: Teacher Home is shown inside itself`);
  if (sidebars > 1) out.push(`${title}: ${sidebars} sidebars visible (must be 1)`);
  if (!all.some(f => f.path === want.path)) out.push(`${title}: its own page ${want.path} is not shown (got ${all.map(f => f.path).join(' > ')})`);
  else if (!all.some(f => want.own.test(f.text || ''))) out.push(`${title}: ${want.path} opened but its own content (${want.own}) is missing`);
  return out;
}
module.exports = { judgeAdminItem, EXPECT };
