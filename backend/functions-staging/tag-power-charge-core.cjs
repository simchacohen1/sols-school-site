'use strict';
// Tag power purchases that can never take points without a record, even if the server is killed.
//
// Before: the points were taken first (a balance write on its own), then the power was applied and the history
// saved. If the process died between those steps the points were gone with no record anywhere.
//
// Now taking the points and a durable marker (pendingCharges/<purchaseId>, with what the charge was for) are ONE
// atomic write on the student node, the same method Prize Store purchases and class-goal contributions use.
//   - the power or history step fails            -> refund() gives the points back at once (atomic with the marker);
//   - the process dies after the charge          -> a marker is left. repair() later looks for the history entry:
//        history saved  -> the purchase finished: marker cleared;
//        no history     -> the points are refunded and the spend reservation is released.
// A charge can only ever be returned once, because refund and marker removal are one atomic write.
// (If the server dies after the power was applied but before the history was saved, the student gets his points back
// and keeps the short power. That is the safe side: points are never lost.)
//
// store.get(path) -> value      store.tx(path, fn) -> RTDB-style transaction
const purchase = require('./rewards-purchase-core.cjs');

const SR = 'studentRewards';
const KIND = 'tag-power';
const STALE_MS = 5 * 60 * 1000;
const key = s => typeof s === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(s);
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const studentPath = id => `${SR}/students/${id}`;
const historyKey = (b3StudentId, purchaseId) => `tagpower_${b3StudentId}_${purchaseId}`.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 220); // same as safeKey() in class-gallery-powers.js

// Take `cost` off the balance and write the marker in one atomic step. `spendPath` is where this purchase reserved
// its per-game spend, so a repair can release it.
async function charge(store, rewardStudentId, purchaseId, { cost, powerId, b3StudentId, spendPath, nowMs = Date.now() }) {
  if (!key(rewardStudentId) || !key(purchaseId)) throw Object.assign(new Error('Invalid charge.'), { code: 400 });
  cost = Math.max(0, Math.floor(num(cost)));
  let insufficient = false;
  const tx = await store.tx(studentPath(rewardStudentId), cur => {
    if (cur === null) return null; // cold read: Firebase retries with the real value
    const balance = num(cur.rewardBalance);
    if (cost < 1 || balance < cost) { insufficient = true; return; }
    return {
      ...cur,
      rewardBalance: balance - cost,
      pendingCharges: {
        ...(cur.pendingCharges || {}),
        [purchaseId]: { kind: KIND, cost, powerId: String(powerId || ''), b3StudentId: String(b3StudentId || ''), spendPath: String(spendPath || ''), at: nowMs }
      }
    };
  });
  if (!tx || !tx.committed || tx.snapshot.val() === null) return { ok: false, insufficient };
  return { ok: true, balance: num(tx.snapshot.val().rewardBalance) };
}

const refund = (store, rewardStudentId, purchaseId) => purchase.refund(store, rewardStudentId, purchaseId);
const confirm = (store, rewardStudentId, purchaseId) => purchase.confirm(store, rewardStudentId, purchaseId);

// Put the per-game spend reservation back (only if this purchase is still the last one recorded there).
async function releaseSpend(store, spendPath, purchaseId, cost) {
  if (!spendPath) return;
  await store.tx(spendPath, cur => {
    cur = cur || {};
    if (String(cur.lastPurchaseId || '') !== purchaseId) return cur;
    return { ...cur, spent: Math.max(0, num(cur.spent) - cost), lastPurchaseAt: 0, lastPurchaseId: null, lastPower: null };
  });
}

// Finish or undo Tag power charges left behind by an interrupted purchase. Never touches other markers.
async function repair(store, rewardStudentId, nowMs = Date.now()) {
  if (!key(rewardStudentId)) return { cleared: 0, refunded: 0 };
  const pending = (await store.get(`${studentPath(rewardStudentId)}/pendingCharges`)) || {};
  let cleared = 0, refundedTotal = 0;
  for (const [purchaseId, m] of Object.entries(pending)) {
    if (!key(purchaseId) || !m || m.kind !== KIND || nowMs - num(m.at) < STALE_MS) continue; // may still be running
    const done = await store.get(`${SR}/pointRequests/${historyKey(m.b3StudentId, purchaseId)}`);
    if (done) { await confirm(store, rewardStudentId, purchaseId); cleared++; continue; }
    const r = await refund(store, rewardStudentId, purchaseId);
    if (r.removed) {
      refundedTotal += r.refunded; cleared++;
      await releaseSpend(store, m.spendPath, purchaseId, num(m.cost)).catch(() => {});
    }
  }
  return { cleared, refunded: refundedTotal };
}

module.exports = { charge, refund, confirm, releaseSpend, repair, historyKey, STALE_MS, KIND };
