'use strict';
// Tag power purchases that can never take points without a record, even if the server is killed.
// Tag powers spend GAME CENTER points only (game-center-balance-core.cjs). They never touch Student Rewards.
//
// Taking the points and a durable marker (pendingCharges/<purchaseId>, with what the charge was for) are ONE
// atomic write on the boy's Game Center node.
//   - the power or history step fails            -> refund() gives the points back at once (atomic with the marker);
//   - the process dies after the charge          -> a marker is left. repair() later looks for the ledger entry:
//        entry saved    -> the purchase finished: marker cleared;
//        no entry       -> the points are refunded and the spend reservation is released.
// A charge can only ever be returned once, because refund and marker removal are one atomic write.
//
// store.get(path) -> value      store.tx(path, fn) -> RTDB-style transaction
const gc = require('./game-center-balance-core.cjs');

const KIND = 'tag-power';
const STALE_MS = 5 * 60 * 1000;
const { key, num } = gc;
const ledgerId = purchaseId => `tagpower_${purchaseId}`.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 120);

// Take `cost` off the Game Center balance and write the marker in one atomic step. `spendPath` is where this purchase
// reserved its per-game spend, so a repair can release it.
async function charge(store, b3StudentId, purchaseId, { cost, powerId, spendPath, nowMs = Date.now() }) {
  if (!key(b3StudentId) || !key(purchaseId)) throw Object.assign(new Error('Invalid charge.'), { code: 400 });
  cost = Math.max(0, Math.floor(num(cost)));
  let insufficient = false;
  const tx = await store.tx(gc.studentPath(b3StudentId), cur => {
    const node = cur || {};
    const balance = num(node.balance);
    if (cost < 1 || balance < cost) { insufficient = true; return; }
    return {
      ...node,
      balance: balance - cost,
      updatedAt: nowMs,
      pendingCharges: { ...(node.pendingCharges || {}), [purchaseId]: { kind: KIND, cost, powerId: String(powerId || ''), spendPath: String(spendPath || ''), at: nowMs } }
    };
  });
  if (!tx || !tx.committed || tx.snapshot.val() === null) return { ok: false, insufficient };
  return { ok: true, balance: num(tx.snapshot.val().balance) };
}

// Give the charge back, once. Atomic with removing the marker.
async function refund(store, b3StudentId, purchaseId) {
  let refunded = 0, removed = false;
  const tx = await store.tx(gc.studentPath(b3StudentId), cur => {
    const m = cur && cur.pendingCharges && cur.pendingCharges[purchaseId];
    if (!m) { refunded = 0; removed = false; return; }
    removed = true;
    refunded = Math.max(0, num(m.cost));
    const left = { ...cur.pendingCharges }; delete left[purchaseId];
    const next = { ...cur, balance: num(cur.balance) + refunded };
    if (Object.keys(left).length) next.pendingCharges = left; else delete next.pendingCharges;
    return next;
  });
  const done = !!(tx && tx.committed && removed);
  return { removed: done, refunded: done ? refunded : 0, balance: tx && tx.committed && tx.snapshot.val() ? num(tx.snapshot.val().balance) : null };
}

// The ledger entry is safely saved: the charge is final.
async function confirm(store, b3StudentId, purchaseId) {
  await store.tx(gc.studentPath(b3StudentId), cur => {
    if (!cur || !cur.pendingCharges || !cur.pendingCharges[purchaseId]) return;
    const left = { ...cur.pendingCharges }; delete left[purchaseId];
    const next = { ...cur };
    if (Object.keys(left).length) next.pendingCharges = left; else delete next.pendingCharges;
    return next;
  });
}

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
async function repair(store, b3StudentId, nowMs = Date.now()) {
  if (!key(b3StudentId)) return { cleared: 0, refunded: 0 };
  const pending = (await store.get(`${gc.studentPath(b3StudentId)}/pendingCharges`)) || {};
  let cleared = 0, refundedTotal = 0;
  for (const [purchaseId, m] of Object.entries(pending)) {
    if (!key(purchaseId) || !m || m.kind !== KIND || nowMs - num(m.at) < STALE_MS) continue; // may still be running
    const done = await store.get(gc.ledgerPath(b3StudentId, ledgerId(purchaseId)));
    if (done) { await confirm(store, b3StudentId, purchaseId); cleared++; continue; }
    const r = await refund(store, b3StudentId, purchaseId);
    if (r.removed) {
      refundedTotal += r.refunded; cleared++;
      await releaseSpend(store, m.spendPath, purchaseId, num(m.cost)).catch(() => {});
    }
  }
  return { cleared, refunded: refundedTotal };
}

module.exports = { charge, refund, confirm, releaseSpend, repair, ledgerId, STALE_MS, KIND };
