#!/usr/bin/env node
'use strict';
// Prints one week of boys' ideas for the Sunday evening summary. READ ONLY: its one database command is `database:get`.
//   node scripts/student-ideas-week.cjs [--project b3-games|fun-torah-tools-staging] [--now <ISO time>]
// The week runs from Sunday 6 pm to Sunday 6 pm on this computer's clock, so a run that starts late never skips or repeats an idea.
// Names never leave this script: each boy becomes "boy 1", "boy 2" … (the same boy keeps his number within the week).
// Needs the owner's Firebase sign-in on this computer. Standalone on purpose: the scheduled task runs a copy taken from main.
const { spawnSync } = require('node:child_process');
const DAY = 86400000;
const KEY_CHARS = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';

function week(now) {
  const end = new Date(now);
  end.setHours(18, 0, 0, 0);
  end.setDate(end.getDate() - end.getDay());
  if (end > now) end.setDate(end.getDate() - 7);
  const start = new Date(end);
  start.setDate(start.getDate() - 7);
  return { start, end };
}
// The first 8 characters of a push id are its time, so only this week's ideas are downloaded.
function keyAt(ms) {
  let key = '';
  for (let i = 0; i < 8; i += 1) { key = KEY_CHARS[ms % 64] + key; ms = Math.floor(ms / 64); }
  return key;
}
function summarize(data, { start, end }) {
  const boys = new Map();
  const ideas = Object.values(data || {}).filter(i => i && i.at >= +start && i.at < +end).sort((a, b) => a.at - b.at).map(i => {
    if (!boys.has(i.studentId)) boys.set(i.studentId, 'boy ' + (boys.size + 1));
    return { boy: boys.get(i.studentId), class: i.className || i.classId, page: (i.page && (i.page.title || i.page.path)) || '', date: new Date(i.at).toDateString(), idea: i.text };
  });
  return { from: start.toString(), to: end.toString(), ideaCount: ideas.length, boyCount: boys.size, ideas };
}
module.exports = { week, keyAt, summarize };

if (require.main === module) {
  const arg = name => { const i = process.argv.indexOf(name); return i < 0 ? '' : process.argv[i + 1]; };
  const project = arg('--project') || 'b3-games';
  if (!['b3-games', 'fun-torah-tools-staging'].includes(project)) { console.error('Unknown project.'); process.exit(2); }
  const range = week(arg('--now') ? new Date(arg('--now')) : new Date());
  // Every part is fixed text or made of push-id letters, so the shell (needed for firebase.cmd on Windows) gets nothing from outside.
  const cmd = `firebase database:get /b3StudentIdeas/ideas --project ${project} --order-by-key --start-at="${keyAt(+range.start - DAY)}"`;
  const run = spawnSync(cmd, { shell: true, encoding: 'utf8', timeout: 90000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, FIREBASE_CLI_DISABLE_UPDATE_CHECK: '1' } });
  let data;
  try { if (run.status !== 0) throw new Error('failed'); data = JSON.parse(run.stdout); }
  catch (_) { console.error('NOT READ: the ideas could not be read.\n' + String(run.stderr || run.stdout || run.error || '').slice(0, 600)); process.exit(1); }
  console.log(JSON.stringify(summarize(data, range), null, 1));
}
