// SS4 Bills Management — FR 6 (Manage Bills). Owner: Abdo
// Bills are added and managed by the house admin; members only view them (refined FR 6.7, NFR4.1).
const express = require('express');
const db = require('../db');
const U = require('../util');
const r = express.Router();

const TYPES = ['rent', 'electricity', 'water', 'gas', 'internet'];
const withStatus = (b) => ({ ...b, display_status: b.status === 'paid' ? 'paid' : (b.due_date < U.today() ? 'overdue' : 'pending') }); // FR 6.4

function body(req) {
  const type = U.clean(req.body.type).toLowerCase();
  if (!TYPES.includes(type)) throw U.bad(`Type must be one of: ${TYPES.join(', ')}`);
  if (!U.isDate(req.body.due_date)) throw U.bad('Due date is required');
  return { type, amount: U.positive(req.body.amount), due_date: req.body.due_date, note: U.clean(req.body.note, 200) };
}

r.get('/bill-types', (req, res) => res.json(TYPES));

// FR 6.3 upcoming bills ordered by due date (admin passes ?hid=)
r.get('/bills', (req, res) => {
  const h = U.hid(req);
  res.json(db.prepare(`SELECT * FROM bills WHERE house_id=? ORDER BY (status='paid'), due_date`).all(h).map(withStatus));
});

// FR 6.1
r.post('/bills', (req, res) => {
  U.requireAdmin(req);
  const h = U.hid(req), v = body(req);
  const id = db.prepare('INSERT INTO bills (house_id,type,amount,due_date,note,created_by) VALUES (?,?,?,?,?,?)')
    .run(h, v.type, v.amount, v.due_date, v.note, req.user.id).lastInsertRowid;
  U.notify(U.memberIds(h), 'bill', `New ${v.type} bill`, `${v.amount.toFixed(2)} EGP due on ${v.due_date}`, '#/bills');
  res.status(201).json(withStatus(db.prepare('SELECT * FROM bills WHERE id=?').get(id)));
});

// FR 6.7 admin edits / deletes
r.put('/bills/:id', (req, res) => {
  U.requireAdmin(req);
  const b = db.prepare('SELECT * FROM bills WHERE id=?').get(req.params.id);
  if (!b) throw U.notFound();
  const v = body(req);
  db.prepare('UPDATE bills SET type=?, amount=?, due_date=?, note=?, reminder_sent=0, overdue_sent=0 WHERE id=?').run(v.type, v.amount, v.due_date, v.note, b.id);
  res.json(withStatus(db.prepare('SELECT * FROM bills WHERE id=?').get(b.id)));
});
r.delete('/bills/:id', (req, res) => {
  U.requireAdmin(req);
  if (!db.prepare('DELETE FROM bills WHERE id=?').run(req.params.id).changes) throw U.notFound();
  res.json({ ok: true });
});

// FR 6.2 mark paid
r.post('/bills/:id/paid', (req, res) => {
  U.requireAdmin(req);
  const b = db.prepare('SELECT * FROM bills WHERE id=?').get(req.params.id);
  if (!b) throw U.notFound();
  if (b.status === 'paid') throw U.conflict('This bill is already paid');
  db.prepare("UPDATE bills SET status='paid', paid_at=? WHERE id=?").run(U.nowStr(), b.id);
  U.notify(U.memberIds(b.house_id), 'bill', `${b.type} bill was paid`, `${b.amount.toFixed(2)} EGP`, '#/bills');
  res.json({ ok: true });
});

module.exports = r;
