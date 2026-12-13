// SS5 Payments Management — FR 7 (Split Bills) and FR 8 (Manage Settlements). Owner: Ammar
const express = require('express');
const db = require('../db');
const U = require('../util');
const D = require('../debts');
const r = express.Router();

// Build the list of shares from the chosen split mode (FR 7.2 equal, FR 7.3 custom amounts / percentages)
function computeShares(h, b, total) {
  const mode = ['equal', 'custom', 'percent'].includes(b.mode) ? b.mode : 'equal';
  if (mode === 'equal') {
    const ids = [...new Set((b.member_ids || []).map(Number))];
    if (ids.length < 1) throw U.bad('Select the roommates who share this bill');
    ids.forEach((i) => U.assertMember(h, i, 'A selected roommate'));
    return { mode, shares: U.splitEqual(total, ids) };
  }
  const rows = (b.splits || []).filter((s) => Number(s.value) > 0);
  if (!rows.length) throw U.bad('Enter an amount or percentage for at least one roommate');
  const seen = new Set();
  rows.forEach((s) => { U.assertMember(h, s.user_id, 'A selected roommate'); if (seen.has(+s.user_id)) throw U.bad('A roommate appears twice'); seen.add(+s.user_id); });
  let shares;
  if (mode === 'percent') {
    const sum = U.money(rows.reduce((a, s) => a + Number(s.value), 0));
    if (sum !== 100) throw U.bad(`Percentages add up to ${sum}%, they must add up to 100%`);
    shares = rows.map((s) => ({ user_id: +s.user_id, amount: U.money(total * Number(s.value) / 100) }));
    const diff = U.money(total - shares.reduce((a, s) => a + s.amount, 0)); // fix rounding on the largest share
    if (diff) shares.sort((a, c) => c.amount - a.amount)[0].amount = U.money(shares[0].amount + diff);
  } else {
    shares = rows.map((s) => ({ user_id: +s.user_id, amount: U.money(s.value) }));
    const sum = U.money(shares.reduce((a, s) => a + s.amount, 0));
    if (sum !== total) throw U.bad(`The split totals ${sum.toFixed(2)} but the bill is ${total.toFixed(2)}`);
  }
  return { mode, shares };
}

function readBill(b) {
  const shares = db.prepare('SELECT s.user_id, s.share, u.name FROM shared_bill_shares s JOIN users u ON u.id=s.user_id WHERE bill_id=?').all(b.id);
  const paid = D.hasPayments('bill', b.id);
  return { ...b, creator_name: U.userName(b.creator_id), shares, has_payments: paid };
}

// FR 7.1 create (the creator paid, the others owe them)
r.post('/shared-bills', (req, res) => {
  U.requireStudent(req);
  const h = U.hid(req), title = U.need(req.body.title, 'Title'), total = U.positive(req.body.amount, 'Total amount');
  if (!U.isDate(req.body.due_date)) throw U.bad('Due date is required');
  const { mode, shares } = computeShares(h, req.body, total);
  const id = db.transaction(() => {
    const id = db.prepare('INSERT INTO shared_bills (house_id,creator_id,title,amount,due_date,split_mode) VALUES (?,?,?,?,?,?)')
      .run(h, req.user.id, title, total, req.body.due_date, mode).lastInsertRowid;
    shares.forEach((s) => db.prepare('INSERT INTO shared_bill_shares (bill_id,user_id,share) VALUES (?,?,?)').run(id, s.user_id, s.amount));
    D.createDebts(h, 'bill', id, req.user.id, shares, `"${title}"`);
    return id;
  })();
  res.status(201).json(readBill(db.prepare('SELECT * FROM shared_bills WHERE id=?').get(id)));
});

r.get('/shared-bills', (req, res) => {
  const h = U.hid(req);
  res.json(db.prepare('SELECT * FROM shared_bills WHERE house_id=? ORDER BY id DESC').all(h).map(readBill));
});

function ownBill(req) {
  const b = db.prepare('SELECT * FROM shared_bills WHERE id=?').get(req.params.id);
  if (!b) throw U.notFound();
  if (b.creator_id !== req.user.id) throw U.forbidden('Only the creator can change this bill');
  if (D.hasPayments('bill', b.id)) throw U.conflict('This bill already has payments');   // FR 7.5
  return b;
}
r.put('/shared-bills/:id', (req, res) => {
  const b = ownBill(req), total = U.positive(req.body.amount, 'Total amount');
  const title = U.need(req.body.title, 'Title');
  if (!U.isDate(req.body.due_date)) throw U.bad('Due date is required');
  const { mode, shares } = computeShares(b.house_id, req.body, total);
  db.transaction(() => {
    db.prepare('UPDATE shared_bills SET title=?, amount=?, due_date=?, split_mode=? WHERE id=?').run(title, total, req.body.due_date, mode, b.id);
    db.prepare('DELETE FROM shared_bill_shares WHERE bill_id=?').run(b.id);
    D.deleteDebts('bill', b.id);
    shares.forEach((s) => db.prepare('INSERT INTO shared_bill_shares (bill_id,user_id,share) VALUES (?,?,?)').run(b.id, s.user_id, s.amount));
    D.createDebts(b.house_id, 'bill', b.id, req.user.id, shares, `"${title}"`);
  })();
  res.json(readBill(db.prepare('SELECT * FROM shared_bills WHERE id=?').get(b.id)));
});
r.delete('/shared-bills/:id', (req, res) => {
  const b = ownBill(req);
  D.deleteDebts('bill', b.id);
  db.prepare('UPDATE receipts SET shared_bill_id=NULL WHERE shared_bill_id=?').run(b.id);
  db.prepare('DELETE FROM shared_bills WHERE id=?').run(b.id);
  res.json({ ok: true });
});

// FR 8.4 / 5.5 balances
r.get('/balances', (req, res) => res.json(D.balances(U.hid(req), req.user.id)));

// debts that involve me
r.get('/debts', (req, res) => {
  const h = U.hid(req);
  const rows = db.prepare(`SELECT d.*, du.name debtor_name, cu.name creditor_name,
      COALESCE((SELECT title FROM shared_bills WHERE id=d.source_id AND d.source_type='bill'),
               (SELECT 'Expense: '||category FROM expenses WHERE id=d.source_id AND d.source_type='expense')) label,
      (SELECT due_date FROM shared_bills WHERE id=d.source_id AND d.source_type='bill') due_date,
      COALESCE((SELECT SUM(amount) FROM payments WHERE debt_id=d.id AND status='pending'),0) pending_amount
    FROM debts d JOIN users du ON du.id=d.debtor_id JOIN users cu ON cu.id=d.creditor_id
    WHERE d.house_id=? AND (d.debtor_id=? OR d.creditor_id=?) ORDER BY d.status, d.id DESC`).all(h, req.user.id, req.user.id);
  res.json(rows);
});

// FR 8.1 record a payment toward a debt
r.post('/payments', (req, res) => {
  U.requireStudent(req);
  const d = db.prepare('SELECT * FROM debts WHERE id=?').get(req.body.debt_id);
  if (!d || d.debtor_id !== req.user.id) throw U.forbidden('You can only pay your own debts');
  const amount = U.positive(req.body.amount, 'Payment amount');
  const date = req.body.date || U.today();
  if (!U.isDate(date)) throw U.bad('Invalid date');
  const pending = db.prepare("SELECT COALESCE(SUM(amount),0) s FROM payments WHERE debt_id=? AND status='pending'").get(d.id).s;
  if (amount > U.money(d.remaining - pending)) throw U.bad(`The payment is more than the remaining balance (${U.money(d.remaining - pending).toFixed(2)})`);
  const id = db.prepare('INSERT INTO payments (debt_id,payer_id,receiver_id,amount,date) VALUES (?,?,?,?,?)').run(d.id, d.debtor_id, d.creditor_id, amount, date).lastInsertRowid;
  U.notify(d.creditor_id, 'payment', 'Payment waiting for your confirmation', `${req.user.name} says they paid you ${amount.toFixed(2)} EGP`, '#/payments');
  res.status(201).json({ id });
});

// FR 8.2 receiver confirms / rejects; FR 8.3 reduce balance; FR 8.5 settle at zero
r.post('/payments/:id/decide', (req, res) => {
  const p = db.prepare('SELECT * FROM payments WHERE id=?').get(req.params.id);
  if (!p) throw U.notFound();
  if (p.receiver_id !== req.user.id) throw U.forbidden('Only the receiver can confirm or reject this payment');
  if (p.status !== 'pending') throw U.conflict('This payment was already decided');
  const action = req.body.action;
  if (!['confirm', 'reject'].includes(action)) throw U.bad('Action must be confirm or reject');
  db.transaction(() => {
    db.prepare('UPDATE payments SET status=?, decided_at=? WHERE id=?').run(action === 'confirm' ? 'confirmed' : 'rejected', U.nowStr(), p.id);
    if (action === 'confirm') {
      const d = db.prepare('SELECT * FROM debts WHERE id=?').get(p.debt_id);
      const left = U.money(Math.max(0, d.remaining - p.amount));
      db.prepare('UPDATE debts SET remaining=?, status=? WHERE id=?').run(left, left === 0 ? 'settled' : 'open', d.id);
    }
  })();
  U.notify(p.payer_id, 'payment', `Your payment was ${action === 'confirm' ? 'confirmed' : 'rejected'}`, `${p.amount.toFixed(2)} EGP`, '#/payments');
  res.json({ ok: true });
});

// FR 8.6 settlement history (payments I made or received)
r.get('/payments', (req, res) => {
  const h = U.hid(req);
  res.json(db.prepare(`SELECT p.*, pu.name payer_name, ru.name receiver_name FROM payments p
    JOIN debts d ON d.id=p.debt_id JOIN users pu ON pu.id=p.payer_id JOIN users ru ON ru.id=p.receiver_id
    WHERE d.house_id=? AND (p.payer_id=? OR p.receiver_id=?) ORDER BY p.id DESC`).all(h, req.user.id, req.user.id));
});

module.exports = r;
