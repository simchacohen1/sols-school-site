'use strict';
// The staging check of the mivtza (issue #1683, docs/class-activities-campaign.md). STAGING ONLY, made-up classes, fictional accounts.
//   seed      23 made-up B2-B6 sections of their own school, and the grant, in ONE all-or-nothing write
//   before / upload / after   the checks, over the real functions (or, in tests/staging-mivtza-check.test.cjs, over the real code on a pretend school)
//   clean     removes exactly what the run made and compares the shared records with how they were before
// Used by scripts/staging-mivtza-check.cjs (this computer, also with the private file) and e2e-staging/class-activities-campaign.spec.ts (GitHub).
const assert = require('node:assert/strict'), crypto = require('node:crypto');
const PROJECT = 'fun-torah-tools-staging', DB = `https://${PROJECT}-default-rtdb.firebaseio.com`, FN = `https://us-central1-${PROJECT}.cloudfunctions.net/`;
const WS = 'b3Games/workspaces/b3-2026/', T = 'teacherAddons/', W = 'b3-2026';
const NAMES = ['B2 ET · Afternoon', 'B2 ET · Morning', 'B2 WT · Afternoon', 'B2 WT · Morning', 'B3 ET', 'B3 ET · Afternoon', 'B3 WT', 'B3 WT · Afternoon', 'B4 ET 1 · Morning', 'B4 ET 1+2 · Afternoon', 'B4 ET 2 · Morning', 'B4 WT · Afternoon', 'B4 WT · Morning',
  'B5 ET · Afternoon', 'B5 ET · Morning', 'B5 WT · Afternoon', 'B5 WT · Morning', 'B6 ET 1 · Afternoon', 'B6 ET 1 · Morning', 'B6 ET 2 · Afternoon', 'B6 ET 2 · Morning', 'B6 WT · Afternoon', 'B6 WT · Morning'];
const RUN = /^[a-z0-9]{4,20}$/, OLD_MS = 90 * 60000;
const idsOf = run => { if (!RUN.test(run)) throw new Error('bad run name'); return NAMES.map((_, i) => `mvz-${run}-${String(i + 1).padStart(2, '0')}`); };
const sha = html => crypto.createHash('sha256').update(html, 'utf8').digest('hex');
const day = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
const same = (a, b, what) => assert.deepEqual(a, b, what);
// Which section is which in the checks. The rebbi has 01 to 22, never 23. Class Activities is off in 20.
const FIRST = 0, SECOND = 1, OFF = 19, FAR = 22;

/** Class Activities open or closed for one class. The one lock (live since 20 Dec 2026) and the older locks (staging) keep it in different places. */
const openWrites = (id, open, at, oneLock) => oneLock
  ? { [`${WS}oneLock/${id}`]: { now: { n1: { who: 'class', items: { 'class-activities': open }, at, until: at + 6 * 3600000, by: 'check' } } } }
  : { [`${WS}classes/${id}/access`]: { mode: open ? 'open' : 'locked' }, [`multiplayerCenter/workspaces/${W}/classes/${id}/itemAccess/defaultOn/class-activities`]: true };

/** Shared records the run adds to and must leave as they were. */
const sharedPaths = who => [...new Set([who.a1, who.a2, who.b1])].flatMap(b => [`b3Games/students/${b}/memberships`, `${WS}students/${b}/classIds`]).concat([who.rebbi, who.camp].map(t => `${WS}teachers/${t}/classIds`), `${T}byOwner/${who.camp}`);
const shared = async (db, who, run) => {
  const mine = new RegExp(`mvz-${run}-`), out = {};
  for (const p of sharedPaths(who)) out[p] = Object.fromEntries(Object.entries(await db.get(p) || {}).filter(([k]) => !mine.test(k)).sort());
  return out;
};

/** who: { camp, rebbi, a1, a2, b1 } = the uids of the two fictional teachers and the ids of three fictional boys. */
async function seed({ db, who, run, html, now = Date.now, oneLock = false }) {
  const ids = idsOf(run), school = `mvz-${run}-school`;
  const old = await db.get(T + 'campaign');
  if (old && RUN.test(old.testRun || '') && now() - Number(old.testAt) > OLD_MS) throw new Error(`An old run was left on staging (${old.testRun}). Run: node scripts/staging-mivtza-check.cjs clean ${old.testRun}`);
  for (const p of ['campaign', 'campaignActivity', 'campaignHistory', 'campaignReader']) if (await db.get(T + p)) throw new Error(`Staging already has teacherAddons/${p}. It is not touched.`);
  if (!oneLock && await db.get(WS + 'oneLockSwitch/on') === true) throw new Error('NOT VERIFIED: the one lock is switched on for all of staging, so these classes would start closed.');
  const before = await shared(db, who, run), up = { [`${WS}schools/${school}`]: { name: 'Made-up school', mivtzaRun: run } };
  ids.forEach((id, i) => {
    const boys = { [who.a1]: 'Test Student A1', [who.a2]: 'Test Student A2', [who.b1]: 'Test Student B1' }, here = i === FIRST ? [who.a1] : i === SECOND ? [who.a1, who.a2] : i === OFF ? [who.a2] : i === FAR ? [who.b1] : [];
    up[`${WS}classes/${id}`] = { id, name: NAMES[i], active: true, siteEnabled: true, schoolId: school, mivtzaRun: run, createdAt: now(),
      ...(i === OFF ? {} : { toolGrants: { 'class-activities': true } }), ...(i === FAR ? {} : { teacherIds: { [who.rebbi]: true } }),
      ...(here.length ? { members: Object.fromEntries(here.map(b => [b, { active: true, name: boys[b], studentId: b }])) } : {}) };
    // Every tool starts closed for a class: opened here for all but one, the way a teacher does it (the boy's page asks this too).
    if (i !== OFF) for (const [p, v] of Object.entries(openWrites(id, true, now(), oneLock))) { if (p === `${WS}classes/${id}/access`) up[`${WS}classes/${id}`].access = v; else up[p] = v; }
    if (i !== FAR) up[`${WS}teachers/${who.rebbi}/classIds/${id}`] = true;
    for (const b of here) { up[`b3Games/students/${b}/memberships/${W}_${id}`] = { active: true, classId: id, workspaceId: W }; up[`${WS}students/${b}/classIds/${id}`] = true; }
  });
  up[T + 'campaign'] = { uid: who.camp, schoolId: school, classes: Object.fromEntries(ids.map(c => [c, true])), sha256: sha(html), testRun: run, testAt: now() };
  await db.patch(up);
  return { ids, school, before, run };
}

/** Removes only what carries this run's mark. Safe to run again. Throws, and leaves the grant's mark for the next try, when something is still there. */
async function clean({ db, who, run, call, before, fileGone, waitMs = 130000 }) {
  const ids = idsOf(run), school = `mvz-${run}-school`, grant = await db.get(T + 'campaign'), ours = !!grant && grant.testRun === run;
  let made = ours ? await db.get(T + 'campaignActivity') : null;
  // An upload that was cut off may still be running on the server (2 minutes at most). Cleaning under it would leave its records behind.
  while (made && made.done !== true && Date.now() - Number(made.at) < waitMs) { await new Promise(r => setTimeout(r, 5000)); made = await db.get(T + 'campaignActivity'); }
  const aid = made && /^ad_[a-z0-9]{8,40}$/.test(made.id || '') ? made.id : '';
  if (aid) {
    // The mivtza cannot be deleted by anyone, so its mark is taken off first. Then the ordinary Delete removes the records and the stored file,
    // also when an upload stopped half way and only the file was saved.
    const owner = await db.get(`${T}owners/${aid}`); if (owner && owner !== who.camp) throw new Error('The activity belongs to somebody else. Not touched.');
    await db.patch({ [`${T}owners/${aid}`]: who.camp, [`${T}byOwner/${who.camp}/${aid}`]: true, [`${T}profile/${aid}`]: { name: 'cleanup', classIds: Object.fromEntries(ids.map(c => [c, true])) }, [`${T}state/${aid}`]: { hidden: true, size: 0 } });
    const r = await call('camp', { action: 'delete', id: aid }); if (r.status !== 200) throw new Error('The activity was not deleted: ' + r.status + '. Run clean again.');
  }
  const up = {};
  for (const id of ids) {
    const cls = await db.get(`${WS}classes/${id}`); if (cls && cls.mivtzaRun !== run) throw new Error(id + ' is not from this run. Not touched.');
    for (const p of [`${WS}classes/${id}`, `${WS}oneLock/${id}`, `multiplayerCenter/workspaces/${W}/classes/${id}`, `${T}byClass/${id}`, ...['Use', 'Approvals', 'Progress'].map(k => `classActivity${k}/${W}/${id}`), `liveScores/${W}/${id}`, `${WS}teachers/${who.rebbi}/classIds/${id}`,
      ...[who.a1, who.a2, who.b1].flatMap(b => [`b3Games/students/${b}/memberships/${W}_${id}`, `${WS}students/${b}/classIds/${id}`])]) up[p] = null;
  }
  for (const [k, v] of Object.entries(await db.get(T + 'tokens') || {})) if (v && ids.includes(v.classId)) up[`${T}tokens/${k}`] = null;
  up[`${WS}schools/${school}`] = null;
  await db.patch(up);
  // Last of all, so a clean that stopped can always be run again.
  if (ours) await db.patch({ [T + 'campaignReader']: null, [T + 'campaign']: null, [T + 'campaignActivity']: null, ...(aid ? { [`${T}campaignHistory/${aid}`]: null } : {}) });
  const left = []; // look again: nothing of this run may be left
  for (const p of Object.keys(up)) if (await db.get(p) !== null) left.push(p);
  if (ours) for (const p of ['campaign', 'campaignActivity', 'campaignReader', ...(aid ? ['campaignHistory', 'owners', 'profile', 'state', 'previews'].map(k => `${k}/${aid}`) : [])]) if (await db.get(T + p) !== null) left.push(T + p);
  if (before) { const after = await shared(db, who, run); for (const p of Object.keys(before)) if (JSON.stringify(before[p]) !== JSON.stringify(after[p])) left.push(p + ' (differs from before)'); }
  const file = aid && fileGone ? await fileGone(`classActivities/${aid}.html`) : aid ? 'not checked' : 'none made';
  if (file === false) left.push('the stored file');
  if (left.length) throw new Error('NOT CLEAN on staging: ' + left.join(', '));
  return { removed: Object.keys(up).length, activity: aid, file: file === true ? 'gone' : file };
}

const refused = async (call, who, body, codes, what) => { const r = await call(who, body); assert.ok(codes.includes(r.status), `${what || body.action} by ${who}: expected ${codes}, got ${r.status}`); return r; };
const okay = async (call, who, body) => { const r = await call(who, body); assert.equal(r.status, 200, `${body.action} by ${who}: ${r.status} ${JSON.stringify(r.data).slice(0, 160)}`); return r.data; };

/** Before the upload: what the account sees, and everything that must be refused without leaving anything behind. */
async function before({ db, call, html, ids, school }) {
  const r = await okay(call, 'camp', { action: 'campaignReport' });
  same([r.created, r.classes.length, r.refused, r.classes.filter(c => !c.on).map(c => c.id)], [false, 23, [], [ids[OFF]]], 'the 23 sections, one with Class Activities off');
  const make = { action: 'campaignCreate', name: 'Kind acts', html };
  for (const who of ['rebbi', 'principal', 'owner', 'a1']) { await refused(call, who, make, [403, 404]); await refused(call, who, { action: 'campaignReport' }, [403, 404]); await refused(call, who, { action: 'distribution', campaign: true }, [403, 404]); }
  await refused(call, 'camp', { ...make, html: html + ' ' }, [400], 'another file'); await refused(call, 'camp', { action: 'distribution' }, [403], 'the list of all classes');
  for (const [what, path, bad, good] of [['a test class', `${T}campaign/classes/TEST-ALEF`, true, null], ['another school', `${T}campaign/schoolId`, school + '-x', school], ['another grade', `${WS}classes/${ids[5]}/name`, 'B7 ET', NAMES[5]], ['a closed class', `${WS}classes/${ids[5]}/active`, false, true]]) {
    await db.patch({ [path]: bad }); try { await refused(call, 'camp', make, [409], what); } finally { await db.patch({ [path]: good }); }
  }
  same([await db.get(T + 'campaignActivity'), await db.get(T + 'campaignHistory')], [null, null], 'nothing was left by the refused tries');
}

/** The upload, pressed twice at the same moment, then again. Exactly one activity. */
async function upload({ call, html }) {
  const make = { action: 'campaignCreate', name: 'Kind acts', html }, both = await Promise.allSettled([0, 1].map(async () => call('camp', make))), bad = both.find(r => r.status === 'rejected');
  if (bad) throw bad.reason; // only after both have ended, so nothing is still running when the cleanup starts
  const two = both.map(r => r.value);
  same(two.map(r => r.status).sort(), [200, 409], 'two presses at once make one activity');
  return two.find(r => r.status === 200).data.id;
}

/** After the upload: records, opening, locks, approval, privacy, history and the numbers. Ends with 3 approved, 0 waiting, 1 sent back. */
async function after({ db, call, serve, html, ids, who, id, oneLock = false }) {
  const [one, two, off, far] = [FIRST, SECOND, OFF, FAR].map(i => ids[i]);
  await refused(call, 'camp', { action: 'campaignCreate', name: 'Again', html }, [409]);
  const [made, profile, state, history] = await Promise.all(['campaignActivity', `profile/${id}`, `state/${id}`, `campaignHistory/${id}`].map(p => db.get(T + p)));
  same([made.id, made.done, Object.keys(profile.classIds).sort(), Object.keys(history).sort(), state.hash, state.approval], [id, true, ids, ids, sha(html), true], 'one whole activity in all 23');
  same((await okay(call, 'camp', { action: 'mine' })).activities.filter(a => a.campaign).map(a => a.id), [id]);

  // The exact file reaches the boy. The site only puts its own scripts right after the opening tag.
  const served = await serve((await okay(call, 'a1', { action: 'open', id })).url), tag = /<head(\s[^>]*)?>/i.exec(html) || /<html(\s[^>]*)?>/i.exec(html) || /^\s*<!doctype[^>]*>/i.exec(html), cut = tag ? tag.index + tag[0].length : 0;
  assert.ok(served.startsWith(html.slice(0, cut)) && served.endsWith(html.slice(cut)), 'the served file is not the uploaded one');
  // With the one lock, outside class time a boy in two classes is let in when either class opened it, so this one is asked only without it.
  if (!oneLock) await refused(call, 'a2off', { action: 'open', id }, [403], 'Class Activities is off in this class');
  await db.patch(openWrites(one, false, Date.now(), oneLock));
  try {
    await refused(call, 'a1', { action: 'open', id }, [403], 'the class is locked'); same((await okay(call, 'a1', { action: 'check', id })).open, false, 'the open copy closes');
    await refused(call, 'a1', { action: 'approvalSubmit', id, entry: { id: 'locked1', date: day(), category: '', text: 'x' } }, [403], 'sending while locked'); same((await okay(call, 'a2', { action: 'check', id })).open, true, 'another class stays open');
  } finally { await db.patch(openWrites(one, true, Date.now() + 1, oneLock)); }
  same((await okay(call, 'a1', { action: 'check', id })).open, true);

  // A file with its own list of acts (the 770 Acts) takes only those, each once a day under a fixed id. The sample file takes any words.
  const list = /id="mivtza-acts">([\s\S]*?)<\/script>/.exec(html), acts = list && JSON.parse(list[1]), today = day(), num = e => Number(e.slice(3)), key = e => acts ? `${today.replace(/-/g, '')}-${String(num(e)).padStart(2, '0')}` : e;
  const entry = (e, text) => ({ id: key(e), date: today, category: 'Helping', text: acts ? acts[num(e) - 1] + (/ with Ben$/.test(text) ? ': with Ben' : '') : text });
  const send = (boy, e, text) => okay(call, boy, { action: 'approvalSubmit', id, entry: entry(e, text) });
  const decide = (classId, studentId, e, decision, rev = 1, note) => ({ action: 'approvalDecide', classId, id, studentId, entryId: key(e), rev, decision, ...(note ? { note } : {}) });
  await send('a1', 'act1', 'I helped my brother'); await send('a1', 'act2', 'I shared my snack'); if (acts) await refused(call, 'a1two', { action: 'approvalSubmit', id, entry: entry('act1') }, [409], 'the same act in his other class'); else await send('a1two', 'act1', 'I helped my brother');
  await send('a2', 'act3', 'I visited a friend'); await send('b1', 'act4', 'I called my Zaidy');
  same((await okay(call, 'a2', { action: 'approvalState', id })).entries.map(e => e.id), [key('act3')], 'a boy sees only his own acts');
  const numbers = async boy => { const m = (await okay(call, boy, { action: 'approvalState', id })).mivtza; return m && [m.mine, m.classTotal]; };
  if (acts) {
    same(await numbers('a1'), [0, 0], 'his totals, before a rebbi approves'); await send('a1', 'act1', ''); same((await okay(call, 'a1', { action: 'approvalState', id })).entries.length, 2, 'the same act twice on one day');
    await send('a1', 'act5', ''); await okay(call, 'a1', { action: 'approvalUndo', id, entryId: key('act5') });
    for (const bad of [{ id: 'free' }, { text: 'Not on the list' }, { id: key('act6').replace(/^\d{8}/, '20260101'), date: '2026-01-01', text: acts[5] }]) await refused(call, 'a1', { action: 'approvalSubmit', id, entry: { ...entry('act6'), ...bad } }, [400], 'an act that is not allowed');
  }
  let r = await okay(call, 'camp', { action: 'campaignReport' }); same([r.totals.approved, r.totals.pending], [0, 4], 'nothing counts before a rebbi approves');
  for (const w of ['camp', 'a1', 'a2', 'principal']) await refused(call, w, decide(one, who.a1, 'act1', 'approve'), [403]);
  await refused(call, 'rebbi', decide(far, who.b1, 'act4', 'approve'), [403], 'another class'); await refused(call, 'rebbi', { action: 'approvals', classId: far }, [403], 'another class');
  for (const [c, b, e] of [[one, who.a1, 'act1'], [two, who.a2, 'act3']]) await okay(call, 'rebbi', decide(c, b, e, 'approve'));
  await okay(call, 'rebbi', decide(one, who.a1, 'act2', 'sendBack', 1, 'With whom?'));
  const back = (await okay(call, 'a1', { action: 'approvalState', id })).entries.find(e => e.id === key('act2')); same([back.status, back.note], ['sent_back', 'With whom?']);
  await send('a1', 'act2', 'I shared my snack with Ben'); await refused(call, 'rebbi', decide(one, who.a1, 'act2', 'approve', 1), [409], 'an answer to the old words');
  await okay(call, 'rebbi', decide(one, who.a1, 'act2', 'approve', 2)); await okay(call, 'rebbi', decide(two, who.a2, 'act3', 'undo'));
  r = await okay(call, 'camp', { action: 'campaignReport' }); same([r.totals.approved, r.totals.pending, r.totals.sentBack, r.totals.inTwoClasses], [2, 2, 0, acts ? 0 : 1], 'an approval taken back does not count; one act in two classes is one');
  await okay(call, 'rebbi', decide(two, who.a2, 'act3', 'approve'));
  // Class 23 belongs to no rebbi here: the school's records are set for a moment so that its act can be approved the ordinary way.
  await db.patch({ [`${WS}teachers/${who.rebbi}/classIds/${far}`]: true, [`${WS}classes/${far}/teacherIds/${who.rebbi}`]: true });
  try { await okay(call, 'rebbi', decide(far, who.b1, 'act4', 'sendBack', 1, 'When?')); } finally { await db.patch({ [`${WS}teachers/${who.rebbi}/classIds/${far}`]: null, [`${WS}classes/${far}/teacherIds/${who.rebbi}`]: null }); }

  // Taken off a class and put back: its acts stay, and only approved classes can be added.
  await okay(call, 'camp', { action: 'assign', id, remove: [far] }); await refused(call, 'b1', { action: 'open', id }, [404], 'taken off his class');
  r = await okay(call, 'camp', { action: 'campaignReport', detail: 'all' }); const gone = r.classes.find(c => c.id === far); same([gone.assigned, gone.counts, r.classes.length, r.complete], [false, { approved: 0, pending: 0, sentBack: 1 }, 23, true], 'the history stays');
  await refused(call, 'camp', { action: 'assign', id, add: ['TEST-ALEF'] }, [403, 404]); for (const w of ['rebbi', 'principal', 'owner']) await refused(call, w, { action: 'assign', id, add: [far] }, [403, 404]);
  await okay(call, 'camp', { action: 'assign', id, add: [far] }); await okay(call, 'b1', { action: 'open', id });
  for (const w of ['camp', 'owner']) for (const b of [{ action: 'delete' }, { action: 'resetProgress', classId: one }, { action: 'update', classIds: [one] }]) await refused(call, w, { ...b, id }, [409], b.action + ' of the mivtza');

  r = await okay(call, 'camp', { action: 'campaignReport', detail: 'all' }); same([r.totals.approved, r.totals.pending, r.totals.sentBack, r.entries.length], [3, 0, 1, acts ? 4 : 5], 'the final numbers');
  // Another copy of the function may keep the class's number for a minute, so only the boy's own total and the least his class can have are checked.
  if (acts) { const [mine, all] = await numbers('a1'); assert.ok(mine === 2 && all >= 2, 'his approved totals: ' + [mine, all]); await refused(call, 'a1', { action: 'approvalUndo', id, entryId: key('act1') }, [409], 'taking back an approved act'); } else same(await numbers('a1'), undefined, 'no totals for a file without a list');
  same(r.classes.filter(c => c.counts.approved).map(c => [c.id, c.counts.approved]).sort(), [[one, 2], [two, 1]]); same((await okay(call, 'camp', { action: 'campaignReport', detail: one })).entries.every(e => e.classId === one), true);
  for (const w of ['rebbi', 'principal', 'owner', 'a1']) await refused(call, w, { action: 'campaignReport', detail: 'all' }, [403, 404]);
  return { approved: 3, pending: 0, sentBack: 1 };
}

/** One coordinator (issue #1705; here the fictional principal, who gets no report otherwise): reads everything in the report, changes nothing, and is out at once when removed. Leaves nobody in. */
async function coordinator({ db, call, html, ids, who, id, mails }) {
  const one = ids[FIRST], add = { action: 'campaignReader', email: mails.principal }, remove = { action: 'campaignReader', remove: true }, ask = (as, detail) => okay(call, as, { action: 'campaignReport', ...(detail ? { detail } : {}) });
  const records = async () => JSON.stringify(await Promise.all([`profile/${id}`, `state/${id}`, `campaignHistory/${id}`, 'campaign', 'campaignActivity'].map(p => db.get(T + p)).concat(ids.flatMap(c => [db.get(`classActivityApprovals/${W}/${c}`), db.get(`${WS}classes/${c}`)]))));
  const before = await records();
  for (const as of ['principal', 'rebbi', 'owner', 'a1']) { await refused(call, as, add, [403, 404]); await refused(call, as, remove, [403, 404]); }
  await refused(call, 'camp', { ...add, email: 'nobody-' + Date.now() + '@example.test' }, [404], 'an address that never signed in'); await refused(call, 'principal', { action: 'campaignReport' }, [403, 404], 'before being added');
  same((await okay(call, 'camp', add)).reader.email, mails.principal);
  try {
    for (const detail of ['', one, 'all']) { const { at, reader, ...his } = await ask('camp', detail), { at: _, viewOnly, ...theirs } = await ask('principal', detail); same(theirs, his, 'the same report for the coordinator'); same(viewOnly, true); }
    const all = await ask('principal', 'all'); assert.ok(all.entries.length && all.entries.every(e => e.name), 'with the boys\' names');
    for (const as of ['rebbi', 'owner', 'a1']) await refused(call, as, { action: 'campaignReport', detail: 'all' }, [403, 404]);
    const act = { classId: one, id, studentId: who.a1, entryId: all.entries.find(e => e.classId === one).entryId, rev: 1 };
    for (const b of [add, remove, { action: 'campaignCreate', name: 'x', html }, { action: 'distribution', campaign: true }, { action: 'assign', id, remove: [one] }, { action: 'update', id, name: 'x' }, { action: 'update', id, hidden: true }, { action: 'delete', id }, { action: 'resetProgress', id, classId: one }, { action: 'report', classId: one }, { action: 'answers', id, classId: one, studentId: who.a1 },
      { action: 'list', classId: one }, { action: 'open', id, classId: one }, { action: 'approvals', classId: one }, ...['approve', 'sendBack', 'undo'].map(decision => ({ action: 'approvalDecide', ...act, decision, note: 'x' }))]) await refused(call, 'principal', b, [400, 403, 404, 409], b.action + ' by the coordinator');
  } finally { await okay(call, 'camp', remove); }
  for (const detail of ['', one, 'all']) await refused(call, 'principal', { action: 'campaignReport', detail }, [403, 404], 'after being removed');
  same([await db.get(T + 'campaignReader'), await records() === before], [null, true], 'nobody is left in, and nothing else changed'); await ask('camp', 'all');
}

// ---- The real staging. Nothing here can point at the live project. ----
async function connect({ credentials, token }) {
  const j = async (url, body, headers = {}) => { const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }); return { status: r.status, data: await r.json().catch(() => ({})) }; };
  const text = await (await fetch(`https://${PROJECT}.web.app/staging/firebase-config.generated.js`)).text(), m = /Object\.freeze\((\{.*?\})\)/.exec(text), cfg = m && JSON.parse(m[1]);
  if (!cfg || cfg.projectId !== PROJECT) throw new Error('The staging settings could not be read.');
  const at = p => `${DB}/${p.split('/').map(encodeURIComponent).join('/')}.json`, admin = { headers: { authorization: 'Bearer ' + token } };
  const db = {
    get: async p => { const r = await fetch(at(p), admin); if (!r.ok) throw new Error(`Staging read ${p}: ${r.status}`); return r.json(); },
    patch: async up => { const r = await fetch(DB + '/.json', { method: 'PATCH', ...admin, body: JSON.stringify(up) }); if (!r.ok) throw new Error('Staging write: ' + r.status); }
  };
  const id = 'https://identitytoolkit.googleapis.com/v1/accounts:', key = '?key=' + encodeURIComponent(cfg.apiKey), tokens = {}, who = {}, mails = {};
  const adult = async (as, prefix) => { const a = credentials.adultAccounts.find(x => x.email.startsWith(prefix + '@')), r = await j(id + 'signInWithPassword' + key, { email: a.email, password: a.password, returnSecureToken: true }); if (r.status !== 200) throw new Error(`Sign-in of ${prefix}: ${r.status}`); tokens[as] = r.data.idToken; who[as] = r.data.localId; mails[as] = a.email.toLowerCase(); };
  for (const [as, p] of [['camp', 'teacher.beis'], ['rebbi', 'teacher.alef'], ['principal', 'principal'], ['owner', 'owner']]) await adult(as, p);
  const account = n => credentials.studentAccounts.find(s => s.name === 'Test Student ' + n);
  const login = async (n, classId) => { const a = account(n), r = await j(FN + 'funTorahStudentAuth', { action: 'login', name: a.name, pin: a.passcode, ...(classId ? { classId } : {}) }); if (r.status !== 200 || !r.data.customToken) throw new Error(`Sign-in of ${a.name}: ${r.status}`); return r.data; };
  for (const [as, n] of [['a1', 'A1'], ['a2', 'A2'], ['b1', 'B1']]) who[as] = (await login(n, account(n).classId)).id;
  const boy = async (as, n, classId) => { const r = await j(id + 'signInWithCustomToken' + key, { token: (await login(n, classId)).customToken, returnSecureToken: true }); if (r.status !== 200) throw new Error('Student sign-in: ' + r.status); tokens[as] = r.data.idToken; };
  const call = (as, body) => j(FN + 'classActivities', body, { authorization: 'Bearer ' + tokens[as] });
  // The new code answers 404 to an account without a grant; older code does not know the question (400).
  const ready = async () => { const r = await call('camp', { action: 'campaignReader' }); if (r.status !== 404) throw new Error(`NOT VERIFIED: the staging functions are not this branch's (${r.status}). Nothing was made.`); };
  return {
    db, who, mails, call, ready,
    boys: async ids => { await boy('a1', 'A1', ids[FIRST]); await boy('a1two', 'A1', ids[SECOND]); await boy('a2', 'A2', ids[SECOND]); await boy('a2off', 'A2', ids[OFF]); await boy('b1', 'B1', ids[FAR]); },
    serve: async url => { if (!url.startsWith(`https://${PROJECT}-apps.web.app/a/ad_`)) throw new Error('Not a staging address.'); const r = await fetch(url, { headers: { 'sec-fetch-dest': 'iframe' } }); assert.equal(r.status, 200, 'the page itself'); return r.text(); },
    // A signed-in browser asks the database directly: always refused.
    direct: async (as, p) => (await fetch(at(p) + '?auth=' + encodeURIComponent(tokens[as]))).status,
    // true = gone, false = still there, text = this token may not look in the file store
    fileGone: async name => { const r = await fetch(`https://storage.googleapis.com/storage/v1/b/${PROJECT}.firebasestorage.app/o/${encodeURIComponent(name)}`, admin); return r.status === 404 ? true : r.ok ? false : 'deleted by the function; not looked up again (' + r.status + ')'; }
  };
}
module.exports = { openWrites, NAMES, FIRST, SECOND, OFF, FAR, idsOf, seed, clean, before, upload, after, coordinator, connect };
