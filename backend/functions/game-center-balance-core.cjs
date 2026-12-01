'use strict';
// The Game Center point balance. Game points live ONLY here, never in Student Rewards (no reward balance, no
// Student Rewards history, nothing the Prize Store can see).
//
//   b3Private/multiplayerGames/gameCenter/students/<b3StudentId> = { balance, pendingCharges?, updatedAt }
//   b3Private/multiplayerGames/gameCenter/ledger/<b3StudentId>/<entryId> = what was earned or spent, and why
//
// Earning is idempotent: the ledger entry id is fixed per student and game round, so a retry never pays twice.
// Spending (Tag powers) is one atomic write of the balance plus a durable marker (see tag-power-charge-core.cjs).
const ROOT = 'b3Private/multiplayerGames/gameCenter';
const key = s => typeof s === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(s);
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const studentPath = id => `${ROOT}/students/${id}`;
const ledgerPath = (id, entryId) => `${ROOT}/ledger/${id}/${entryId}`;

// Add game points to a boy's Game Center balance. `db` is a Firebase Realtime Database instance.
async function award(db, { studentId, entryId, amount, reason, gameKey, day, now = Date.now() }) {
  if (!key(studentId) || !key(entryId)) throw new Error('Invalid Game Center award.');
  amount = Math.max(0, Math.floor(num(amount)));
  if (!amount) return { ok: true, newlyAwarded: false };
  const ref = db.ref(ledgerPath(studentId, entryId));
  const created = await ref.transaction(current => (current ? undefined : {
    id: entryId, status: 'processing', amount, kind: 'game-win', reason: String(reason || ''), gameKey: gameKey || null, gameDay: day || null, createdAt: now }));
  if (!created.committed) return { ok: true, newlyAwarded: false };
  const node = db.ref(studentPath(studentId));
  const tx = await node.transaction(cur => {
    if (cur === null) return { balance: amount, updatedAt: now };
    return { ...cur, balance: num(cur.balance) + amount, updatedAt: now };
  });
  if (!tx.committed) { await ref.update({ status: 'error', lastError: 'Balance update did not commit' }); return { ok: false }; }
  await ref.update({ status: 'approved', balanceAfter: num(tx.snapshot.val()?.balance), reviewedAt: now });
  return { ok: true, newlyAwarded: true };
}

async function getBalance(db, studentId) {
  if (!key(studentId)) return 0;
  return Math.max(0, num((await db.ref(`${studentPath(studentId)}/balance`).get()).val()));
}

module.exports = { ROOT, key, num, studentPath, ledgerPath, award, getBalance };
