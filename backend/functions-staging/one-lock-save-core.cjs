'use strict';
/*
 * One lock, the teacher's page saves here (docs/ONE-LOCK-PLAN.md). NOT IN USE YET: nothing on the site obeys b3Games/workspaces/<w>/oneLock.
 * The database rules let nobody write oneLock from a browser; this is the only way in. A teacher changes only his own classes
 * (his account lists the class AND the class lists him); the owner and admins any class. Everything is checked here: times, categories,
 * items, the boys of an Open now. "Who changed it last" is recorded on every choice (at, by) and on the page (changed).
 * If someone else saved the page after this teacher opened it, his save is refused, so nobody silently undoes another teacher's change.
 * OWNER ONLY FOR NOW (owner, 18 Dec 2026): until a later step makes the site obey these settings, only the owner may save, so
 * teachers never set times that do nothing. Not admins either. The wrapper passes the owner's e-mail (live or staging owner).
 * The teacher rules below stay as they are and are tested with { ownerOnly: false }, for the step that opens the page to teachers.
 * Whose hours (step 4): Open now does not reach a boy while another class of his is in class time (that class decides then). The
 * save tells the teacher which boys it misses, and refuses an Open now that would reach none of them.
 * Clash warning (step 4): after a save, the boys of this class who are also in another class are checked for the next 7 days. Where
 * the other teacher chose the opposite for the same free time, the save still goes through (in free time the newest choice wins) and
 * the teacher is told who and what. Only small fields are read: the class's members, each boy's memberships, the other classes'
 * oneLock records and names.
 * The same file is in backend/functions-staging (tests/one-lock-save.test.cjs keeps them equal).
 */
const oneLock = require('./one-lock.cjs');
const policy = require('./arcade-open-policy.cjs');
const { classTimes } = require('./one-lock-server.cjs');

const W = 'b3-2026';
// Open to every teacher for his own classes (owner, 20 Dec 2026: the new lock goes on for every class).
const OWNER_ONLY = false;
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };
const validId = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(v);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const minute = t => (t === '24:00' ? 1440 : TIME.test(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : -1);
const CATEGORY_IDS = oneLock.CATEGORIES.map(c => c.id);
const CLASS_DAYS = ['every'].concat(oneLock.DAYS);           // every = Monday to Friday; a day of its own overrides it
const FREE_DAYS = CLASS_DAYS.concat(['off']);                // off = days off
const MAX_SLOTS = 12, MAX_ITEMS = 60, MAX_BOYS = 60, MAX_NOW_ITEMS = 60, MAX_NOW = 30;
const NOW_MINUTES = [5, 10, 15, 20];   // how long an Open now may be for (the page's own list: MINUTES in one-lock-editor.js)
const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
const itemOk = id => typeof id === 'string' && policy.isKnown(id) && oneLock.categoryOf(id, null, null) !== '';
// store.change(path, mutate): a database transaction. mutate(copy of the record) may run more than once and never throws; it returns
// { record } to save it, or anything without record to save nothing. change() resolves to mutate's last result.
const pathOf = classId => `b3Games/workspaces/${W}/oneLock/${classId}`;

// Opening a group opens every game in it (owner, 21 Dec 2026). The Arcade's old per-game "Lock game for students" switch
// (multiplayerCenter/.../disabledGames) is an extra lock the new lock does not show: four classes had almost every game switched off
// there, so "Recess games" looked open but the games stayed shut. So when a teacher opens games here (Open now, or a plan that opens
// them), the per-game locks on those games in this class come off. A teacher can still switch a game off again in the Arcade later.
const switchesPath = classId => `multiplayerCenter/workspaces/${W}/classes/${classId}/disabledGames`;
const gamesIn = (category, record) => policy.ITEMS.map(i => i.id).filter(id => policy.isGame(id) && oneLock.categoryOf(id, record, null) === category);
async function unlockGames(store, classId, ids) {
  const games = [...new Set(ids)].filter(id => policy.isGame(id));
  if (!games.length) return [];
  let removed = [];
  // A database transaction often runs first on an empty copy: it must never give up then (that would skip the real data), so it
  // always returns a value; Firebase runs it again with the real one (found on staging, 21 Dec 2026).
  await store.change(switchesPath(classId), current => {
    removed = [];
    if (!isObject(current)) return { record: null };
    const next = Object.assign({}, current);
    games.forEach(g => { if (Object.prototype.hasOwnProperty.call(next, g)) { delete next[g]; removed.push(g); } });
    return { record: Object.keys(next).length ? next : null };
  });
  return removed;
}
// The games a saved day of slots opens: every game of a category it opens, and every game it opens as an exception.
function gamesOpenedBy(value, record) {
  const out = [];
  Object.values(isObject(value) ? value : {}).forEach(s => {
    if (!isObject(s)) return;
    Object.keys(isObject(s.open) ? s.open : {}).forEach(c => { if (isObject(s.open[c]) && s.open[c].on === true) out.push(...gamesIn(c, record)); });
    Object.keys(isObject(s.items) ? s.items : {}).forEach(id => { if (isObject(s.items[id]) && s.items[id].on === true) out.push(id); });
  });
  return out;
}

// Who is asking, and may he change this class? -> { name }
async function who(store, identity, classId, options) {
  if (!identity || !identity.uid) fail(401, 'Google sign-in required.');
  const ownerEmail = String(options.ownerEmail || '').toLowerCase();
  const isOwner = !!ownerEmail && String(identity.email || '').toLowerCase() === ownerEmail && identity.email_verified === true;
  if (options.ownerOnly !== false && !isOwner) fail(403, 'This page is not open to teachers yet.');
  if (!validId(classId)) fail(400, 'Choose a valid class.');
  // Small fields only, never the whole class record (it holds the boys' saved words).
  const base = `b3Games/workspaces/${W}/classes/${classId}`;
  const [admin, teacher, active, className] = await Promise.all([
    store.get(`b3Games/admins/${identity.uid}`), store.get(`b3Games/workspaces/${W}/teachers/${identity.uid}`),
    store.get(`${base}/active`), store.get(`${base}/name`),
  ]);
  const isAdmin = isOwner || Boolean(admin && admin.active !== false);
  let assigned = false;
  if (!isAdmin && teacher && teacher.active === true && teacher.classIds && teacher.classIds[classId] === true) {
    assigned = (await store.get(`${base}/teacherIds/${identity.uid}`)) === true;
  }
  if (!isAdmin && !assigned) fail(403, 'You are not a teacher of this class.');
  if (active === false || className == null) fail(404, 'This class is unavailable.');
  const name = String((teacher && (teacher.name || teacher.displayName)) || identity.name || (isAdmin ? 'Owner' : 'Teacher')).replace(/@.*/, '').trim().slice(0, 60) || 'Teacher';
  return { name };
}

// A choice from the page (true = open, false = locked) -> CHOICE; an unchanged choice keeps who chose it and when.
function choice(on, before, now, by) {
  if (isObject(before) && before.on === on) return { on, at: Number(before.at) || now, by: String(before.by || by) };
  return { on, at: now, by };
}
// The slots of one day, checked. before: the same day as saved now (to keep at/by of unchanged choices).
// Class time (linked = true, step 5): its times come from the Class times page, so a slot is only choices, named p1..p6 (the day's
// class times in order) and b1..b5 (the break after each one).
function cleanSlots(slots, before, now, by, free, linked) {
  if (!isObject(slots)) fail(400, 'The times could not be read.');
  const ids = Object.keys(slots);
  if (ids.length > MAX_SLOTS) fail(400, `Up to ${MAX_SLOTS} times a day.`);
  const out = {}, spans = [];
  for (const id of ids) {
    const s = slots[id];
    if (!(linked ? /^(p[1-6]|b[1-5])$/ : /^s[0-9a-z]{1,12}$/).test(id) || !isObject(s)) fail(400, 'The times could not be read.');
    const old = isObject(before) && isObject(before[id]) ? before[id] : {};
    let row = {};
    if (!linked) {
      const start = minute(s.start), end = minute(s.end);
      if (start < 0 || start >= 1440 || end <= start) fail(400, `A time must end after it starts (${s.start || '?'}–${s.end || '?'}).`);
      spans.push([start, end, s.start, s.end]);
      row = { start: s.start, end: s.end };
    }
    if (s.open != null) {
      if (!isObject(s.open)) fail(400, 'The times could not be read.');
      for (const c of Object.keys(s.open)) {
        if (!CATEGORY_IDS.includes(c) || typeof s.open[c] !== 'boolean') fail(400, 'Unknown category.');
        (row.open = row.open || {})[c] = choice(s.open[c], old.open && old.open[c], now, by);
      }
    }
    if (s.items != null) {
      if (!isObject(s.items) || Object.keys(s.items).length > MAX_ITEMS) fail(400, 'Too many exceptions in one time.');
      for (const item of Object.keys(s.items)) {
        if (!itemOk(item) || typeof s.items[item] !== 'boolean') fail(400, 'Unknown item.');
        (row.items = row.items || {})[item] = choice(s.items[item], old.items && old.items[item], now, by);
      }
    }
    if (s.early != null) {
      if (!free || typeof s.early !== 'boolean') fail(400, 'The times could not be read.');
      if (s.early) row.early = true;
    }
    out[id] = row;
  }
  spans.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < spans.length; i++) if (spans[i][0] < spans[i - 1][1]) fail(400, `Two times overlap (${spans[i - 1][2]}–${spans[i - 1][3]} and ${spans[i][2]}–${spans[i][3]}).`);
  return out;
}

const clock = ms => new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
const MAX_LINES = 6;

// The boys of this class (all, or the ones chosen) with their other classes in this workspace, and those classes' settings and names.
// -> [{ id, name, others: [classId] }], plus records and names of the other classes.
async function otherClasses(store, classId, boyIds) {
  const members = boyIds ? null : await store.get(`b3Games/workspaces/${W}/classes/${classId}/members`);
  const ids = (boyIds || Object.keys(isObject(members) ? members : {}).filter(id => isObject(members[id]) && members[id].active !== false)).filter(validId).slice(0, 200);
  const lists = await Promise.all(ids.map(id => store.get(`b3Games/students/${id}/memberships`)));
  const records = {}, names = {}, boys = [];
  ids.forEach((id, i) => {
    const list = isObject(lists[i]) ? lists[i] : {};
    const others = Object.values(list).filter(m => isObject(m) && m.workspaceId === W && m.active !== false && validId(m.classId) && m.classId !== classId).map(m => m.classId);
    boys.push({ id, others: [...new Set(others)] });
  });
  const wanted = [...new Set(boys.flatMap(b => b.others))];
  // Each class's class times, from the Class times page (the one place they are set).
  const settings = await store.get('b3Games/siteSettings');
  const times = {};
  await Promise.all([classId].concat(wanted).map(async c => { times[c] = classTimes(c, settings, await store.get(`multiplayerCenter/workspaces/${W}/classes/${c}/schedule`)); }));
  await Promise.all(wanted.map(async c => {
    const [record, name, active] = await Promise.all([store.get(pathOf(c)), store.get(`b3Games/workspaces/${W}/classes/${c}/name`), store.get(`b3Games/workspaces/${W}/classes/${c}/active`)]);
    if (active === false) return;
    records[c] = isObject(record) ? record : null;   // null: that teacher set nothing yet
    names[c] = String(name || c);
  }));
  const boyNames = boyIds || ids;
  const named = await Promise.all(boys.map(b => b.others.some(c => c in records) ? store.get(`b3Games/workspaces/${W}/classes/${classId}/members/${b.id}/name`) : null));
  boys.forEach((b, i) => { b.others = b.others.filter(c => c in records); b.name = String(named[i] || b.id); });
  return { boys: boys.filter(b => b.others.length), records, names, all: boyNames, times };
}
const timed = (ctx, c, record) => oneLock.withTimes(record, ctx.times[c]);
const lens = (classId, record, ctx, boy) => ({ emergency: false, studentId: boy.id, classes: Object.assign({ [classId]: timed(ctx, classId, record) }, Object.fromEntries(boy.others.map(c => [c, timed(ctx, c, ctx.records[c])]))) });
const itemName = id => (policy.ITEMS.find(i => i.id === id) || {}).name || id;
const listBoys = list => list.length <= 3 ? list.join(', ') : list.slice(0, 3).join(', ') + ` and ${list.length - 3} more`;
const lines = list => list.length > MAX_LINES ? list.slice(0, MAX_LINES - 1).concat([`…and ${list.length - MAX_LINES + 1} more.`]) : list;

// The clash warning: one line per other class and item, with the boys it is about.
function clashLines(classId, record, ctx, now) {
  const by = new Map();
  for (const boy of ctx.boys) {
    for (const c of oneLock.clashesOf(lens(classId, record, ctx, boy), classId, now, 7)) {
      const key = c.classId + ' ' + c.item + ' ' + c.on;
      if (!by.has(key)) by.set(key, Object.assign({ boys: [] }, c));
      by.get(key).boys.push(boy.name);
    }
  }
  // "Test Student A1: in B3 WT, Rabbi X has Checkers locked at that same free time. The newest choice wins."
  return lines([...by.values()].map(c => `${listBoys(c.boys)}: in ${ctx.names[c.classId]}, ${c.by ? `${c.by} has ${itemName(c.item)}` : `${itemName(c.item)} is`} ${c.on ? 'open' : 'locked'} at that same free time. The newest choice wins.`));
}

const dropEnded = (record, now) => {
  if (!isObject(record) || !isObject(record.now)) return;
  for (const id of Object.keys(record.now)) if (!isObject(record.now[id]) || !(Number(record.now[id].until) > now)) delete record.now[id];
  if (!Object.keys(record.now).length) delete record.now;
};

// Who opened or closed what, and when: the last LOG_MAX changes of this class, newest first (22 Dec 2026: a class was locked in the last
// minutes of its break and nothing said by whom). Only the teacher's name and the items: never a boy's name (boys can read this record).
const LOG_MAX = 20;
const CATEGORY_LABEL = { davening: 'Davening', tools: 'Tools', learning: 'Learning games', recess: 'Recess games' };
function logged(items) {
  const left = new Set(items), names = [];
  for (const c of CATEGORY_IDS) {
    const all = policy.ITEMS.map(i => i.id).filter(id => oneLock.categoryOf(id, null, null) === c);
    if (all.length > 1 && all.every(id => left.has(id))) { names.push(CATEGORY_LABEL[c] || c); all.forEach(id => left.delete(id)); }
  }
  const rest = [...left].map(itemName);
  return names.concat(rest.length > 3 ? rest.slice(0, 3).concat(`${rest.length - 3} more`) : rest).join(', ').slice(0, 200);
}
function addLog(record, entry) {
  const old = Array.isArray(record.log) ? record.log : isObject(record.log) ? Object.values(record.log) : [];
  record.log = [entry].concat(old.filter(isObject)).slice(0, LOG_MAX);
}

// options: { ownerEmail: the owner's e-mail (required), ownerOnly: false only in the tests of the teacher rules }
async function saveOneLock(store, identity, body, now = Date.now(), options = {}) {
  options = Object.assign({ ownerOnly: OWNER_ONLY }, options);
  body = isObject(body) ? body : {};
  const classId = String(body.classId || ''), action = body.action;
  if (!['slots', 'openNow', 'endNow', 'switch'].includes(action)) fail(400, 'Unknown action.');

  // The owner's switch for the whole site (owner, 20 Dec 2026): on = the new lock is in charge everywhere; off = one tap back to the
  // old locks. Only the owner, never an admin or a teacher. testClasses (staging tests) are kept as they are.
  if (action === 'switch') {
    const ownerEmail = String(options.ownerEmail || '').toLowerCase();
    const isOwner = !!identity && !identity.b3StudentId && !!ownerEmail && String(identity.email || '').toLowerCase() === ownerEmail && identity.email_verified === true;
    if (!isOwner) fail(403, 'Only the owner can turn the new lock on or off.');
    if (typeof body.on !== 'boolean') fail(400, 'Choose on or off.');
    const on = body.on;
    await store.change(`b3Games/workspaces/${W}/oneLockSwitch`, current => ({ record: Object.assign({}, isObject(current) ? current : {}, { on, at: now, by: 'Owner' }) }));
    return { ok: true, on };
  }

  const { name } = await who(store, identity, classId, options);

  if (action === 'slots') {
    const part = body.part, day = body.day;
    if (part !== 'class' && part !== 'free') fail(400, 'Choose class time or free time.');
    if (!(part === 'class' ? CLASS_DAYS : FREE_DAYS).includes(day)) fail(400, 'Choose a day.');
    const seen = Number(body.seen) || 0;
    if (body.slots === 'none') fail(400, 'Days without class are set on the Class times page.');
    if (body.slots !== null && body.slots !== 'none') cleanSlots(body.slots, null, now, name, part === 'free', part === 'class');   // refuse bad input before saving
    const result = await store.change(pathOf(classId), current => {
      const record = isObject(current) ? current : {};
      if (isObject(record.changed) && Number(record.changed.at) > seen) return { refuse: record.changed };
      const before = isObject(record[part]) ? record[part][day] : null;
      let value;
      if (body.slots === null) value = null;                                    // the day follows "every" again (or has nothing)
      else if (body.slots === 'none') value = 'none';
      else value = cleanSlots(body.slots, before, now, name, part === 'free', part === 'class');
      if (value && typeof value === 'object' && !Object.keys(value).length) value = null;
      if (value == null) { if (isObject(record[part])) { delete record[part][day]; if (!Object.keys(record[part]).length) delete record[part]; } }
      else record[part] = Object.assign(isObject(record[part]) ? record[part] : {}, { [day]: value });
      record.changed = { at: now, by: name };
      addLog(record, { at: now, by: name, did: 'plan' });
      dropEnded(record, now);
      return { record };
    });
    if (result.refuse) fail(409, `${result.refuse.by || 'Someone'} changed this page after you opened it. Reload the page to see the change, then make yours.`);
    const saved = isObject(result.record) && isObject(result.record[part]) ? result.record[part][day] : null;
    const unlocked = await unlockGames(store, classId, gamesOpenedBy(saved, result.record));
    const ctx = await otherClasses(store, classId, null);
    return { ok: true, record: result.record, unlocked, clashes: clashLines(classId, result.record, ctx, now) };
  }

  if (action === 'openNow') {
    const items = Array.isArray(body.items) ? body.items : [];
    if (!items.length || items.length > MAX_NOW_ITEMS || !items.every(itemOk)) fail(400, `Choose 1 to ${MAX_NOW_ITEMS} items.`);
    if (body.minutes !== undefined && body.minutes !== null && !NOW_MINUTES.includes(body.minutes)) fail(400, 'Choose 5, 10, 15 or 20 minutes, or until the time ends.');
    const minutes = body.minutes || 0;
    // on: false = close these now (one tap on an open group), until the time that is running ends. Default: open.
    if (body.on !== undefined && typeof body.on !== 'boolean') fail(400, 'Open or close?');
    const on = body.on !== false;
    let boys = null;
    if (body.who === 'boys') {
      const ids = Array.isArray(body.boys) ? body.boys : [];
      if (!ids.length || ids.length > MAX_BOYS || !ids.every(validId)) fail(400, 'Choose the boys.');
      const members = await Promise.all(ids.map(id => store.get(`b3Games/workspaces/${W}/classes/${classId}/members/${id}`)));
      if (members.some(m => !isObject(m) || m.active === false)) fail(400, 'One of these boys is not in this class.');
      boys = Object.fromEntries(ids.map(id => [id, true]));
    } else if (body.who !== 'class') fail(400, 'Choose the whole class or some boys.');
    // Whose hours: a boy whose other class is in class time now is not reached (that class decides then).
    const ctx = await otherClasses(store, classId, boys ? Object.keys(boys) : null);
    const mine = await store.get(pathOf(classId));
    const missed = ctx.boys.map(b => {
      const d = oneLock.decides(lens(classId, isObject(mine) ? mine : null, ctx, b), now);
      if (d.kind !== 'class' || d.classIds.includes(classId)) return null;
      const c = d.classIds[0], h = oneLock.hoursLeft(timed(ctx, c, ctx.records[c]), now);
      return { boy: b.name, classId: c, until: h ? h.to : 0 };
    }).filter(Boolean);
    const total = boys ? Object.keys(boys).length : ctx.all.length;
    // "has class in B3 WT until 5:00 PM" (no possessive, so any class name reads well)
    const missedText = m => `has class in ${ctx.names[m.classId]} ${m.until ? `until ${clock(m.until)}` : 'now'}`;
    if (total > 0 && missed.length >= total) {
      const where = [...new Set(missed.map(m => ctx.names[m.classId]))].join(' and ');
      fail(409, total === 1 ? `${missed[0].boy} ${missedText(missed[0])}, so Open now would not reach him. During its own class time, ${where} decides.`
        : `All of these boys have class in ${where} right now, so Open now would not reach any of them. During its own class time, that class decides.`);
    }
    const result = await store.change(pathOf(classId), current => {
      const record = isObject(current) ? current : {};
      dropEnded(record, now);
      const ends = oneLock.openNowEnds(timed(ctx, classId, record), now);
      if (!(ends > now)) return { problem: 'Open now could not find when to end.' };
      // How long (owner, 22 Dec 2026): 5, 10, 15 or 20 minutes, or (none) until the time that is running ends. Never past that end.
      const until = minutes ? Math.min(ends, now + minutes * 60000) : ends;
      record.now = isObject(record.now) ? record.now : {};
      // For the whole class the newest tap replaces older whole-class ones for the same items, so the record stays small.
      if (!boys) for (const old of Object.keys(record.now)) {
        const n = record.now[old];
        if (!isObject(n) || n.who !== 'class' || !isObject(n.items)) continue;
        // Opened for a few minutes something the teacher had closed for longer: that "closed" stays underneath, so it closes again after
        // the minutes instead of going back to a plan that has it open.
        items.forEach(i => { if (!(on && n.items[i] === false && Number(n.until) > until)) delete n.items[i]; });
        if (!Object.keys(n.items).length) delete record.now[old];
      }
      if (Object.keys(record.now).length >= MAX_NOW) return { problem: 'Too many Open now at once. End one first.' };
      const id = 'n' + now.toString(36) + Math.random().toString(36).slice(2, 6);
      record.now[id] = Object.assign({ who: boys ? 'boys' : 'class' }, boys ? { boys } : {}, { items: Object.fromEntries(items.map(i => [i, on])), at: now, until, by: name });
      addLog(record, { at: now, by: name, did: on ? 'open' : 'close', what: logged(items), until, who: boys ? 'boys' : 'class' });
      return { record, id, until };
    });
    if (result.problem) fail(400, result.problem);
    const unlocked = on ? await unlockGames(store, classId, items) : [];
    const notReached = lines(missed.map(m => `${m.boy}: not reached. He ${missedText(m)}.`));
    return { ok: true, record: result.record, id: result.id, until: result.until, unlocked, notReached, clashes: clashLines(classId, result.record, ctx, now) };
  }

  // endNow
  const id = String(body.id || '');
  if (!/^n[0-9a-z]{1,20}$/.test(id)) fail(400, 'Choose which Open now to end.');
  const result = await store.change(pathOf(classId), current => {
    const record = isObject(current) ? current : {};
    const ended = isObject(record.now) ? record.now[id] : null;
    if (isObject(ended)) { addLog(record, { at: now, by: name, did: 'end', what: logged(Object.keys(isObject(ended.items) ? ended.items : {})), who: ended.who === 'boys' ? 'boys' : 'class' }); delete record.now[id]; }
    dropEnded(record, now);
    return { record };
  });
  return { ok: true, record: result.record };
}

module.exports = { saveOneLock, cleanSlots, pathOf, who, W };
