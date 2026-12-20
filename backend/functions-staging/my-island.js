/**
 * My Island (HTTP function myIslandAction). Boys spend their Student Rewards points on their own island; the owner
 * keeps the shop catalog. All the point and island logic is in my-island-core.cjs (tested in tests/my-island-core.test.cjs).
 *
 * Boys:  Bearer = the Student Rewards sign-in token (studentRewardsLogin). Actions: load, coin-info, exchange (points ->
 *        island coins, one way), buy, upgrade, land, avatar-buy (paid in coins), collect (the coins a building earned), place, avatar (change the look),
 *        classmates, visit (read a classmate's island, same class only; nothing can be changed there), trade (buy a
 *        classmate's natural resources with island coins; the coins go to him), market-buy (any resource from his own Market). Everything except load and coin-info also
 *        needs My Island to be OPEN for the boy's class (closed by default, arcade-open-policy).
 * Owner: Bearer = the owner's Google sign-in (verified owner email, or an active b3Games/admins record).
 *        Actions: owner-catalog, owner-save, owner-picture, owner-settings (coins for 1 point).
 * STAGING COPY of backend/functions/my-island.js (staging owner email, staging-only CORS, refuses live targets).
 */
const { onRequest } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');
const crypto = require('crypto');
if (!admin.apps.length) admin.initializeApp();
const { assertNoProductionFirebaseTarget } = require('./firebase-resource-targets.cjs');
assertNoProductionFirebaseTarget(admin.apps[0]);
const stagingCors = require('./staging-cors.cjs');
const rtdb = admin.database();
const core = require('./my-island-core.cjs');
const arcadeOpen = require('./arcade-open-policy.cjs');
const { dayStatus } = require('./multiplayer-lock-policy.cjs');
const lockAllow = require('./lock-allow-server.cjs');
const oneLockServer = require('./one-lock-server.cjs');

const OWNER_EMAIL = 'owner@funtorahtools-staging.test';
const WORKSPACE = 'b3-2026';
const MAX_PICTURE_BYTES = 1500 * 1024;

const store = {
  get: async path => (await rtdb.ref(path).get()).val(),
  tx: core.safeTx((path, fn) => rtdb.ref(path).transaction(fn, undefined, false)), // never a bare transaction: see safeTx
  set: (path, value) => rtdb.ref(path).set(value),
  update: (path, value) => rtdb.ref(path).update(value)
};

function cors(req, res) {
  const origin = String(req.headers.origin || '');
  // Staging: only the staging address or a staging preview channel.
  if (!stagingCors.isStagingDeployment()) res.set('Access-Control-Allow-Origin', '*');
  else if (stagingCors.isStagingOrigin(origin)) { res.set('Access-Control-Allow-Origin', origin); res.set('Vary', 'Origin'); }
  res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') { res.status(204).send(''); return true; }
  return false;
}
const fail = (code, message) => Object.assign(new Error(message), { code });

async function verify(req) {
  const header = String(req.headers.authorization || '');
  if (!header.startsWith('Bearer ')) throw fail(401, 'Please sign in again.');
  try { return await admin.auth().verifyIdToken(header.slice(7)); }
  catch (_) { throw fail(401, 'Your sign-in expired. Open My Island again.'); }
}
async function isOwner(decoded) {
  if (decoded.b3StudentId || decoded.studentRewardsStudentId) return false;
  if (decoded.email_verified === true && String(decoded.email || '').toLowerCase() === OWNER_EMAIL) return true;
  const row = await store.get(`b3Games/admins/${decoded.uid}`);
  return !!(row && row.active !== false);
}
// My Island is closed by default: it must be open for the boy's class right now.
async function isOpen(classId, studentId) {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(String(classId || ''))) return false;
  // The one lock (step 5), once switched on: My Island must be open for this boy (all his classes asked). Off: as before.
  if (await oneLockServer.isOn(store, WORKSPACE, classId)) {
    return (await oneLockServer.forBoy(store, { workspaceId: WORKSPACE, studentId, classId, item: 'my-island' })).open === true;
  }
  const base = `multiplayerCenter/workspaces/${WORKSPACE}/classes/${classId}`;
  const [flag, itemAccess, defaults, groups] = await Promise.all([store.get(`${base}/gamesLocked`), store.get(`${base}/itemAccess`),
    store.get(`multiplayerCenter/workspaces/${WORKSPACE}/schoolDefaults`).catch(() => null), store.get(`multiplayerCenter/workspaces/${WORKSPACE}/gameGroups`).catch(() => null)]);
  const [settings, access, siteEnabled, schedule] = await Promise.all([store.get('b3Games/siteSettings'), store.get(`b3Games/workspaces/${WORKSPACE}/classes/${classId}/access`),
    store.get(`b3Games/workspaces/${WORKSPACE}/classes/${classId}/siteEnabled`), store.get(`${base}/schedule`)]);
  if ((settings || {}).siteEnabled === false) return false;
  const classRow = { access: access || {}, siteEnabled, schedule }, day = dayStatus({ classId, settings: settings || {}, classRow, game: true });
  const through = () => lockAllow.allowedThroughLock({ item: 'my-island', classId, settings: settings || {}, classRow, itemAccess });
  // My Island closes in class like a game. Then, or while such a class is locked, only "Allow now" opens it.
  // A class that keeps to no times (day.times) works as it always did: its list opens it, or "Allow now" (owner, 16 Dec 2026).
  if (!day.open && day.times) return through();
  const state = { gamesLocked: flag, itemAccess, free: day.free, school: { defaultOn: defaults?.defaultOn || {}, dailyMinutes: defaults?.dailyMinutes || {}, groups: groups || {} } };
  return arcadeOpen.evaluate(state, 'my-island', Date.now()).open === true || through();
}
async function assertOpen(classId, studentId) {
  if (!await isOpen(classId, studentId)) throw fail(403, 'Your teacher has not opened My Island yet.');
}
async function savePicture(dataUrl) {
  const m = /^data:image\/(png|webp|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw fail(400, 'Choose a PNG, JPG or WebP picture.');
  const bytes = Buffer.from(m[2], 'base64');
  if (!bytes.length || bytes.length > MAX_PICTURE_BYTES) throw fail(400, 'The picture is too big. Use one under 1.5 MB.');
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  const token = crypto.randomUUID();
  const path = `myIsland/items/${crypto.randomUUID()}.${ext}`;
  const bucket = admin.storage().bucket();
  await bucket.file(path).save(bytes, { resumable: false, contentType: `image/${m[1]}`,
    metadata: { metadata: { firebaseStorageDownloadTokens: token }, cacheControl: 'public, max-age=31536000' } });
  return `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket.name)}/o/${encodeURIComponent(path)}?alt=media&token=${encodeURIComponent(token)}`;
}

exports.myIslandAction = onRequest({ region: 'us-central1', maxInstances: 10, memory: '256MiB', timeoutSeconds: 60 }, async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const action = String(body.action || '');
    const decoded = await verify(req);
    if (action.startsWith('owner-')) {
      if (!await isOwner(decoded)) throw fail(403, 'Only the owner can change the My Island shop.');
      if (action === 'owner-catalog') return res.json(await core.ownerCatalog(store));
      if (action === 'owner-save') return res.json(await core.saveItem(store, { uid: decoded.uid, email: decoded.email }, body.item));
      if (action === 'owner-picture') return res.json({ ok: true, url: await savePicture(body.dataUrl) });
      if (action === 'owner-settings') return res.json(await core.saveSettings(store, { uid: decoded.uid, email: decoded.email }, body.settings));
      throw fail(400, 'Unknown action.');
    }
    const studentId = String(decoded.studentRewardsStudentId || '');
    if (!studentId || decoded.studentRewardsRole !== 'student') throw fail(401, 'Please sign in again.');
    const ctx = { studentId, b3StudentId: String(decoded.b3StudentId || ''), nowMs: Date.now() };
    // Give back the points of any My Island purchase an earlier crash left half-done.
    await core.repair(store, studentId).catch(e => console.warn('my-island repair', e));
    if (action === 'load') return res.json(await core.load(store, ctx));
    if (action === 'coin-info') {
      // The welcome coins are given here too (once), but only where My Island is open, so the Prize Store card shows them.
      const open = await isOpen(decoded.b3ClassId, decoded.b3StudentId);
      return res.json({ ...(await core.coinInfo(store, { ...ctx, giveWelcome: open })), open });
    }
    await assertOpen(decoded.b3ClassId, decoded.b3StudentId);
    if (action === 'exchange') {
      const result = await core.exchange(store, { ...ctx, purchaseId: String(body.purchaseId || '') }, { points: body.points });
      if (result.ok && !result.repeated) console.log('MY_ISLAND_COINS', JSON.stringify({ studentId, points: result.points, coins: result.coins, balance: result.balance }));
      return res.json(result);
    }
    if (action === 'return-coins') {
      // Coins he bought and did not use go back into points, at the rate he bought them at. Free coins never do.
      const result = await core.returnCoins(store, { ...ctx, purchaseId: String(body.purchaseId || '') }, { points: body.points });
      if (result.ok && !result.repeated) console.log('MY_ISLAND_RETURN', JSON.stringify({ studentId, points: result.points, coins: result.coins, balance: result.balance }));
      return res.json(result);
    }
    if (action === 'collect') {
      const result = await core.collect(store, ctx, body);
      if (result.collected) console.log('MY_ISLAND_COLLECT', JSON.stringify({ studentId, coins: result.collected, coinsLeft: result.island.coins }));
      return res.json(result);
    }
    if (action === 'place') return res.json(await core.place(store, ctx, body));
    if (action === 'avatar') return res.json(await core.saveAvatar(store, ctx, body));
    if (action === 'classmates') return res.json(await core.classmates(store, ctx));
    if (action === 'visit') return res.json(await core.visit(store, ctx, body));
    if (action === 'trade') {
      // Buy a classmate's resources with island coins; the coins go to him. Same class only, his island stays his.
      const result = await core.trade(store, { ...ctx, purchaseId: String(body.purchaseId || '') }, { studentId: body.studentId, resource: body.resource, qty: body.qty });
      if (result.ok && !result.repeated) console.log('MY_ISLAND_TRADE', JSON.stringify({ studentId, seller: String(body.studentId || ''), resource: result.resource, qty: result.qty, coins: result.cost }));
      return res.json(result);
    }
    if (action === 'market-buy') {
      // His own island's Market: any resource, always, at double the classmate price. The coins go to nobody.
      const result = await core.spend(store, { ...ctx, purchaseId: String(body.purchaseId || '') }, { kind: 'market', resource: body.resource, qty: body.qty });
      if (result.ok && !result.repeated) console.log('MY_ISLAND_MARKET', JSON.stringify({ studentId, resource: result.itemId, qty: body.qty, coins: result.cost }));
      return res.json(result);
    }
    if (action === 'avatar-buy') {
      const result = await core.spend(store, { ...ctx, purchaseId: String(body.purchaseId || '') }, { kind: 'avatar', part: body.part, optionId: body.optionId });
      if (result.ok) console.log('MY_ISLAND_SPEND', JSON.stringify({ studentId, action, item: `${body.part}:${body.optionId}`, coins: result.cost, coinsLeft: result.coins }));
      return res.json(result);
    }
    if (action === 'buy' || action === 'upgrade' || action === 'land') {
      const result = await core.spend(store, { ...ctx, purchaseId: String(body.purchaseId || '') },
        { kind: action, itemId: body.itemId, instanceId: body.instanceId });
      if (result.ok) console.log('MY_ISLAND_SPEND', JSON.stringify({ studentId, action, itemId: result.itemId, coins: result.cost, coinsLeft: result.coins }));
      return res.json(result);
    }
    throw fail(400, 'Unknown action.');
  } catch (error) {
    const code = Number.isInteger(error.code) && error.code >= 400 && error.code < 600 ? error.code : 500;
    if (code === 500) console.error('myIslandAction', error);
    res.status(code).json({ error: code === 500 ? 'Something went wrong. Try again.' : error.message, need: error.need });
  }
});
