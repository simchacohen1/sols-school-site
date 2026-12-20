'use strict';
/*
 * THE ONE LOCK, what is open right now (docs/ONE-LOCK-PLAN.md, step 6). The boys' pages, the Arcade and the teacher bar ask here,
 * so they show exactly what the server checks (one-lock-server.cjs answers both from shared/one-lock.js).
 *
 * A boy (b3StudentId in his sign-in): his own answer, from all his classes. A teacher: his class's answer (the classes he teaches,
 * checked like the save). Nothing is written here.
 *
 * -> { on: false, preview } while the switch is off (the old locks are in charge; a teacher gets preview, what it would say). With it on:
 *    { on: true, emergency, open: [item ids], closes: { id: ms when it closes, 0 = stays open past midnight }, next: ms of the next
 *      change by the clock, classIds (a boy's classes, so his page can watch their settings), now }
 * The owner also gets { owner: true } (the "Turn off the new lock" button) and { switch: { on, at, by } }.
 */
const oneLock = require('./one-lock.cjs');
const policy = require('./arcade-open-policy.cjs');
const server = require('./one-lock-server.cjs');
const { who } = require('./one-lock-save-core.cjs');

const W = 'b3-2026';
const SAFE = /^[A-Za-z0-9_-]{1,100}$/;
const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
function fail(code, message) { const e = new Error(message); e.code = code; throw e; }

// The items a page asks about beside the shared list (a Lab tool, the Arcade hub), at most 20, each a safe id.
function extraItems(body) {
  return (Array.isArray(body.items) ? body.items : []).map(String).filter(id => SAFE.test(id)).slice(0, 20);
}

function picture(o, items, now) {
  const ids = [...new Set(policy.ITEMS.map(i => i.id).concat(['multiplayer-center'], items))];
  const open = ids.filter(id => oneLock.evaluate(o, id, now).open === true);
  const closes = {};
  open.forEach(id => { closes[id] = id === 'class-pointer' ? 0 : oneLock.closesAt(o, id, now); });
  return { on: true, emergency: o.emergency === true, open, closes, next: oneLock.nextChange(o, now), now };
}

async function statusOf(store, identity, body, now = Date.now(), options = {}) {
  body = isObject(body) ? body : {};
  if (!identity || !identity.uid) fail(401, 'Please sign in again.');
  const ownerEmail = String(options.ownerEmail || '').toLowerCase();
  const isOwner = !identity.b3StudentId && !!ownerEmail && String(identity.email || '').toLowerCase() === ownerEmail && identity.email_verified === true;

  // A boy: his own classes, never another boy's.
  if (identity.b3StudentId) {
    const studentId = String(identity.b3StudentId), classId = String(identity.b3ClassId || '');
    if (!SAFE.test(studentId)) fail(401, 'Please sign in again.');
    if (!(await server.isOn(store, W, classId))) return { on: false };
    const o = await server.boyLens(store, { workspaceId: W, studentId, classId });
    return Object.assign(picture(o, extraItems(body), now), { classIds: Object.keys(o.classes || {}) });
  }

  // A teacher, an admin or the owner: one class he may change.
  const classId = String(body.classId || '');
  const sw = isOwner ? await store.get(`b3Games/workspaces/${W}/oneLockSwitch`) : null;
  const ownerPart = isOwner ? { owner: true, switch: { on: !!(isObject(sw) && sw.on === true), at: Number(isObject(sw) && sw.at) || 0, by: String(isObject(sw) && sw.by || '') } } : {};
  if (!classId && isOwner) return Object.assign({ on: ownerPart.switch.on }, ownerPart);
  await who(store, identity, classId, { ownerEmail, ownerOnly: false });
  const lens = await server.lensForClass(store, { workspaceId: W, classId });
  // Switch off: the teacher's page still shows what the new lock WOULD give his boys (preview), marked not in use.
  if (!(await server.isOn(store, W, classId))) return Object.assign({ on: false, preview: picture(lens, extraItems(body), now) }, ownerPart);
  return Object.assign(picture(lens, extraItems(body), now), ownerPart);
}

module.exports = { statusOf, W };
