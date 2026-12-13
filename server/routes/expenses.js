// SS3 Expenses Management — FR 5 (Manage Expenses). Owner: Abdo
const express = require('express');
const db = require('../db');
const U = require('../util');
const D = require('../debts');
const r = express.Router();

const CATEGORIES = ['groceries', 'utilities', 'cleaning', 'internet', 'furniture', 'food', 'other'];

function readExpense(e) {
  const shares = db.prepare('SELECT s.user_id, s.share, u.name FROM expense_shares s JOIN users u ON u.id=s.user_id WHERE expense_id=?').all(e.id);
  return { ...e, payer_name: U.userName(e.payer_id), shares, editable: false };
}

function validate(req, h) {
  const b = req.body;
  const amount = U.positive(b.amount);                                   // FR 5.1 reject <= 0
  const category = U.clean(b.category).toLowerCase();
  if (!category) throw U.bad('Category is required');
  if (!U.isDate(b.date)) throw U.bad('Date is required');
  const payer = Number(b.payer_id || req.user.id);
  U.assertMember(h, payer, 'The payer');                                 // refined FR 5.1: payer belongs to the household
  const ids = [...new Set((b.member_ids || []).map(Number))];
  if (ids.length < 1) throw U.bad('Select at least one member who shares this expense'); // FR 5.2
  ids.forEach((i) => U.assertMember(h, i, 'A selected member'));
  return { amount, category, date: b.date, payer, ids, note: U.clean(b.note, 300) };
}

function save(h, v, userId, id) {
  const tx = db.transaction(() => {
    if (id) {
      db.prepare('UPDATE expenses SET payer_id=?, amount=?, category=?, date=?, note=? WHERE id=?').run(v.payer, v.amount, v.category, v.date, v.note, id);
      db.prepare('DELETE FROM expense_shares WHERE expense_id=?').run(id);
      D.deleteDebts('expense', id);
    } else {
      id = db.prepare('INSERT INTO expenses (house_id,payer_id,created_by,amount,category,date,note) VALUES (?,?,?,?,?,?,?)')
        .run(h, v.payer, userId, v.amount, v.category, v.date, v.note).lastInsertRowid;
    }
    const shares = U.splitEqual(v.amount, v.ids);                         // FR 5.3 equal split, FR 5.4 shares
    for (const s of shares) db.prepare('INSERT INTO expense_shares (expense_id,user_id,share) VALUES (?,?,?)').run(id, s.user_id, s.amount);
    D.createDebts(h, 'expense', id, v.payer, shares.map((s) => ({ user_id: s.user_id, amount: s.amount })), `expense "${v.category}"`);
  });
  tx();
  return id;
}

r.get('/expense-categories', (req, res) => res.json(CATEGORIES));

r.post('/expenses', (req, res) => {
  U.requireStudent(req);
  const h = U.hid(req), v = validate(req, h);
  res.status(201).json(readExpense(db.prepare('SELECT * FROM expenses WHERE id=?').get(save(h, v, req.user.id))));
});

// FR 5.6 history
r.get('/expenses', (req, res) => {
  const h = U.hid(req);
  const rows = db.prepare('SELECT * FROM expenses WHERE house_id=? ORDER BY date DESC, id DESC').all(h)
    .map((e) => ({ ...readExpense(e), editable: e.created_by === req.user.id }));
  res.json(rows);
});

// FR 5.7 only the creator edits / deletes (blocked once a payment exists)
function ownedExpense(req) {
  const e = db.prepare('SELECT * FROM expenses WHERE id=?').get(req.params.id);
  if (!e) throw U.notFound();
  if (e.house_id !== U.hid(req)) throw U.forbidden();
  if (e.created_by !== req.user.id) throw U.forbidden('Only the member who added this expense can change it');
  if (D.hasPayments('expense', e.id)) throw U.conflict('Payments were already recorded for this expense');
  return e;
}
r.put('/expenses/:id', (req, res) => {
  const e = ownedExpense(req), v = validate(req, e.house_id);
  save(e.house_id, v, req.user.id, e.id);
  res.json(readExpense(db.prepare('SELECT * FROM expenses WHERE id=?').get(e.id)));
});
r.delete('/expenses/:id', (req, res) => {
  const e = ownedExpense(req);
  D.deleteDebts('expense', e.id);
  db.prepare('DELETE FROM expenses WHERE id=?').run(e.id);
  res.json({ ok: true });
});

module.exports = r;
