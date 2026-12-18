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
 * The same file is in backend/functions-staging (tests/one-lock-save.test.cjs keeps them equal).
 */
const oneLock = require('./one-lock.cjs');
const policy = require('./arcade-open-policy.cjs');

const W = 'b3-2026';
const OWNER_ONLY = true;
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };
const validId = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(v);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const minute = t => (t === '24:00' ? 1440 : TIME.test(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : -1);
const CATEGORY_IDS = oneLock.CATEGORIES.map(c => c.id);
const CLASS_DAYS = ['every'].concat(oneLock.DAYS);           // every = Monday to Friday; a day of its own overrides it
const FREE_DAYS = CLASS_DAYS.concat(['off']);                // off = days off
const MAX_SLOTS = 12, MAX_ITEMS = 60, MAX_BOYS = 60, MAX_NOW_ITEMS = 12, MAX_NOW = 30;
const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
const itemOk = id => typeof id === 'string' && policy.isKnown(id) && oneLock.categoryOf(id, null, null) !== '';
// store.change(path, mutate): a database transaction. mutate(copy of the record) may run more than once and never throws; it returns
// { record } to save it, or anything without record to save nothing. change() resolves to mutate's last result.
const pathOf = classId => `b3Games/workspaces/${W}/oneLock/${classId}`;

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
function cleanSlots(slots, before, now, by, free) {
  if (!isObject(slots)) fail(400, 'The times could not be read.');
  const ids = Object.keys(slots);
  if (ids.length > MAX_SLOTS) fail(400, `Up to ${MAX_SLOTS} times a day.`);
  const out = {}, spans = [];
  for (const id of ids) {
    const s = slots[id];
    if (!/^s[0-9a-z]{1,12}$/.test(id) || !isObject(s)) fail(400, 'The times could not be read.');
    const start = minute(s.start), end = minute(s.end);
    if (start < 0 || start >= 1440 || end <= start) fail(400, `A time must end after it starts (${s.start || '?'}–${s.end || '?'}).`);
    spans.push([start, end, s.start, s.end]);
    const old = isObject(before) && isObject(before[id]) ? before[id] : {};
    const row = { start: s.start, end: s.end };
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

const dropEnded = (record, now) => {
  if (!isObject(record) || !isObject(record.now)) return;
  for (const id of Object.keys(record.now)) if (!isObject(record.now[id]) || !(Number(record.now[id].until) > now)) delete record.now[id];
  if (!Object.keys(record.now).length) delete record.now;
};

// options: { ownerEmail: the owner's e-mail (required), ownerOnly: false only in the tests of the teacher rules }
async function saveOneLock(store, identity, body, now = Date.now(), options = {}) {
  options = Object.assign({ ownerOnly: OWNER_ONLY }, options);
  body = isObject(body) ? body : {};
  const classId = String(body.classId || ''), action = body.action;
  if (!['slots', 'openNow', 'endNow'].includes(action)) fail(400, 'Unknown action.');
  const { name } = await who(store, identity, classId, options);

  if (action === 'slots') {
    const part = body.part, day = body.day;
    if (part !== 'class' && part !== 'free') fail(400, 'Choose class time or free time.');
    if (!(part === 'class' ? CLASS_DAYS : FREE_DAYS).includes(day)) fail(400, 'Choose a day.');
    const seen = Number(body.seen) || 0;
    if (body.slots === 'none' && (part !== 'class' || day === 'every')) fail(400, 'Only a single day can have no class.');
    if (body.slots !== null && body.slots !== 'none') cleanSlots(body.slots, null, now, name, part === 'free');   // refuse bad input before saving
    const result = await store.change(pathOf(classId), current => {
      const record = isObject(current) ? current : {};
      if (isObject(record.changed) && Number(record.changed.at) > seen) return { refuse: record.changed };
      const before = isObject(record[part]) ? record[part][day] : null;
      let value;
      if (body.slots === null) value = null;                                    // the day follows "every" again (or has nothing)
      else if (body.slots === 'none') value = 'none';
      else value = cleanSlots(body.slots, before, now, name, part === 'free');
      if (value && typeof value === 'object' && !Object.keys(value).length) value = null;
      if (value == null) { if (isObject(record[part])) { delete record[part][day]; if (!Object.keys(record[part]).length) delete record[part]; } }
      else record[part] = Object.assign(isObject(record[part]) ? record[part] : {}, { [day]: value });
      record.changed = { at: now, by: name };
      dropEnded(record, now);
      return { record };
    });
    if (result.refuse) fail(409, `${result.refuse.by || 'Someone'} changed this page after you opened it. Reload the page to see the change, then make yours.`);
    return { ok: true, record: result.record };
  }

  if (action === 'openNow') {
    const items = Array.isArray(body.items) ? body.items : [];
    if (!items.length || items.length > MAX_NOW_ITEMS || !items.every(itemOk)) fail(400, `Choose 1 to ${MAX_NOW_ITEMS} items.`);
    let boys = null;
    if (body.who === 'boys') {
      const ids = Array.isArray(body.boys) ? body.boys : [];
      if (!ids.length || ids.length > MAX_BOYS || !ids.every(validId)) fail(400, 'Choose the boys.');
      const members = await Promise.all(ids.map(id => store.get(`b3Games/workspaces/${W}/classes/${classId}/members/${id}`)));
      if (members.some(m => !isObject(m) || m.active === false)) fail(400, 'One of these boys is not in this class.');
      boys = Object.fromEntries(ids.map(id => [id, true]));
    } else if (body.who !== 'class') fail(400, 'Choose the whole class or some boys.');
    const result = await store.change(pathOf(classId), current => {
      const record = isObject(current) ? current : {};
      dropEnded(record, now);
      const until = oneLock.openNowEnds(record, now);
      if (!(until > now)) return { problem: 'Open now could not find when to end.' };
      record.now = isObject(record.now) ? record.now : {};
      if (Object.keys(record.now).length >= MAX_NOW) return { problem: 'Too many Open now at once. End one first.' };
      const id = 'n' + now.toString(36) + Math.random().toString(36).slice(2, 6);
      record.now[id] = Object.assign({ who: boys ? 'boys' : 'class' }, boys ? { boys } : {}, { items: Object.fromEntries(items.map(i => [i, true])), at: now, until, by: name });
      return { record, id, until };
    });
    if (result.problem) fail(400, result.problem);
    return { ok: true, record: result.record, id: result.id, until: result.until };
  }

  // endNow
  const id = String(body.id || '');
  if (!/^n[0-9a-z]{1,20}$/.test(id)) fail(400, 'Choose which Open now to end.');
  const result = await store.change(pathOf(classId), current => {
    const record = isObject(current) ? current : {};
    if (isObject(record.now)) delete record.now[id];
    dropEnded(record, now);
    return { record };
  });
  return { ok: true, record: result.record };
}

module.exports = { saveOneLock, cleanSlots, pathOf, W };
