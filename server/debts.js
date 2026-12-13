// Debt helpers shared by SS3 (expenses) and SS5 (shared bills).
const db = require('./db');
const U = require('./util');

/** Record a debt for each sharer who is not the creditor (FR 7.6). Notifies them (FR 19.1). */
function createDebts(houseId, type, sourceId, creditorId, shares, label) {
  const ins = db.prepare('INSERT INTO debts (house_id,source_type,source_id,debtor_id,creditor_id,amount,remaining) VALUES (?,?,?,?,?,?,?)');
  for (const s of shares) {
    if (s.user_id === creditorId || s.amount <= 0) continue;
    ins.run(houseId, type, sourceId, s.user_id, creditorId, s.amount, s.amount);
    U.notify(s.user_id, 'debt', 'You owe a new share', `${U.userName(creditorId)} is owed ${s.amount.toFixed(2)} EGP for ${label}.`, '#/payments');
  }
}
const hasPayments = (type, sourceId) => db.prepare(
  `SELECT COUNT(*) c FROM payments p JOIN debts d ON d.id=p.debt_id WHERE d.source_type=? AND d.source_id=?`).get(type, sourceId).c > 0;
const deleteDebts = (type, sourceId) => db.prepare('DELETE FROM debts WHERE source_type=? AND source_id=?').run(type, sourceId);

/** Pairwise balances for a user: positive net = they owe me (FR 5.5 / 8.4). */
function balances(houseId, userId) {
  const rows = db.prepare('SELECT * FROM debts WHERE house_id=? AND remaining>0 AND (debtor_id=? OR creditor_id=?)').all(houseId, userId, userId);
  const map = new Map();
  for (const d of rows) {
    const other = d.debtor_id === userId ? d.creditor_id : d.debtor_id;
    const v = (d.debtor_id === userId ? -1 : 1) * d.remaining;
    map.set(other, U.money((map.get(other) || 0) + v));
  }
  const list = [...map].map(([id, net]) => ({ user_id: id, name: U.userName(id), net }));
  return {
    youOwe: list.filter((x) => x.net < 0).map((x) => ({ user_id: x.user_id, name: x.name, amount: -x.net })),
    owedToYou: list.filter((x) => x.net > 0).map((x) => ({ user_id: x.user_id, name: x.name, amount: x.net })),
    totalOwe: U.money(-list.filter((x) => x.net < 0).reduce((a, x) => a + x.net, 0)),
    totalOwed: U.money(list.filter((x) => x.net > 0).reduce((a, x) => a + x.net, 0)),
  };
}
module.exports = { createDebts, hasPayments, deleteDebts, balances };
