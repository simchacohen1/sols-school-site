'use strict';
// Class-goal contributions (Gimkit modes and class prizes) that can never take points without a record.
//
// The bug this replaces (2026-11-30): the function took the points off the balance first, then updated the
// class round. When the round update threw ("maxretry"), the refund code was skipped, so the points were gone
// and nothing was recorded anywhere.
//
// Now the deduction and a durable marker (pendingCharges/<chargeId>, with what the charge was for) are ONE
// atomic write on the student node, the same way Prize Store purchases work. At every step the points are
// accounted for:
//   - the round update fails or throws        -> refund() gives them back at once (atomic with removing the marker);
//   - the process dies after the charge       -> a marker is left. repair() later looks at the class round:
//                                                it took the points -> marker cleared and the missing history entry
//                                                written; it did not -> the points are refunded;
//   - the process dies after the round update -> same as above (the round remembers the charge id in `applied`).
// A charge can only ever be returned once, because the refund and the marker removal are one atomic write.
//
// store.get(path) -> value      store.tx(path, fn) -> RTDB-style transaction      store.set(path, value)
const purchase = require('./rewards-purchase-core.cjs');

const SR = 'studentRewards';
const KIND = 'class-reward';
const STALE_MS = 5 * 60 * 1000;
const APPLIED_KEEP = 40;
const key = s => typeof s === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(s);
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const studentPath = id => `${SR}/students/${id}`;
const roundPath = (classId, rewardId) => `${SR}/classRewardRounds/${classId}/${rewardId}`;

// Take `amount` off the balance and write the marker in one atomic step.
async function charge(store, studentId, chargeId, { classId, rewardId, amount, modeIds = null, nowMs = Date.now() }) {
  if (!key(studentId) || !key(chargeId)) throw Object.assign(new Error('Invalid charge.'), { code: 400 });
  amount = Math.max(0, Math.floor(num(amount)));
  let insufficient = false;
  const tx = await store.tx(studentPath(studentId), cur => {
    // A cold transaction may start with null; returning null makes Firebase retry with the real value.
    if (cur === null) return null;
    const balance = num(cur.rewardBalance);
    if (amount < 1 || balance < amount) { insufficient = true; return; }
    return {
      ...cur,
      rewardBalance: balance - amount,
      pendingCharges: {
        ...(cur.pendingCharges || {}),
        [chargeId]: { kind: KIND, classId: String(classId || ''), rewardId: String(rewardId || ''), cost: amount,
          modeIds: Array.isArray(modeIds) ? modeIds.map(String) : null, at: nowMs }
      }
    };
  });
  if (!tx || !tx.committed || tx.snapshot.val() === null) return { ok: false, insufficient };
  return { ok: true, balance: num(tx.snapshot.val().rewardBalance) };
}

// Give the charge back, once (shared with Prize Store: same marker shape, same atomic refund).
const refund = (store, studentId, chargeId) => purchase.refund(store, studentId, chargeId);

// The history entry was saved (or is not needed): the charge is final.
const confirm = (store, studentId, chargeId) => purchase.confirm(store, studentId, chargeId);

// The class round remembers the most recent charge ids it accepted, so repair() can tell "took the points" from
// "never did". Called inside the round transaction.
function rememberApplied(live, chargeId, nowMs) {
  const applied = { ...(live && live.applied && typeof live.applied === 'object' ? live.applied : {}), [chargeId]: nowMs };
  const ids = Object.keys(applied);
  if (ids.length > APPLIED_KEEP) {
    ids.sort((a, b) => num(applied[a]) - num(applied[b]));
    for (const id of ids.slice(0, ids.length - APPLIED_KEEP)) delete applied[id];
  }
  return applied;
}

// Finish or undo class-reward charges left behind by an interrupted contribution. Never touches Prize Store markers.
async function repair(store, studentId, nowMs = Date.now()) {
  if (!key(studentId)) return { cleared: 0, refunded: 0, rebuilt: 0 };
  const pending = (await store.get(`${studentPath(studentId)}/pendingCharges`)) || {};
  let cleared = 0, refundedTotal = 0, rebuilt = 0;
  for (const [chargeId, m] of Object.entries(pending)) {
    if (!key(chargeId) || !m || m.kind !== KIND || nowMs - num(m.at) < STALE_MS) continue; // may still be running
    const histPath = `${SR}/classRewardContributionsByStudent/${studentId}/${chargeId}`;
    const hist = await store.get(histPath);
    if (hist) { await confirm(store, studentId, chargeId); cleared++; continue; }
    const round = key(m.classId) && key(m.rewardId) ? await store.get(roundPath(m.classId, m.rewardId)) : null;
    const took = !!(round && round.applied && round.applied[chargeId]);
    if (took) {
      await store.set(histPath, {
        id: chargeId, studentId, classId: m.classId, rewardId: m.rewardId, amount: num(m.cost),
        reason: 'Class contribution (record rebuilt after an interrupted save)', source: 'class-reward-contribution',
        modeIds: m.modeIds || null, rebuilt: true, createdAt: num(m.at)
      });
      await confirm(store, studentId, chargeId);
      cleared++; rebuilt++;
      continue;
    }
    const r = await refund(store, studentId, chargeId);
    if (r.removed) { refundedTotal += r.refunded; cleared++; }
  }
  return { cleared, refunded: refundedTotal, rebuilt };
}

module.exports = { charge, refund, confirm, rememberApplied, repair, STALE_MS, KIND };
