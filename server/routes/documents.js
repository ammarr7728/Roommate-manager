// SS6 Documents Management — FR 9 (Manage Receipts) and FR 10 (Generate Reports). Owner: Ammar
const express = require('express');
const PDFDocument = require('pdfkit');
const db = require('../db');
const U = require('../util');
const r = express.Router();

// Serve any stored file to people who may see it (same household, owner, or admin).
r.get('/files/:id', (req, res) => {
  const f = db.prepare('SELECT * FROM files WHERE id=?').get(req.params.id);
  if (!f) throw U.notFound();
  const isSidPhoto = db.prepare('SELECT 1 FROM student_ids WHERE photo_file_id=?').get(f.id);
  const owner = f.owner_id === req.user.id;
  const sameHouse = f.house_id && f.house_id === U.houseOfUser(req.user.id);
  const isProfilePhoto = db.prepare('SELECT 1 FROM users WHERE photo_file_id=?').get(f.id);
  // NFR4.5: student ID photos are visible only to their owner and the admin
  let ok = req.user.role === 'admin' || owner;
  if (!ok && !isSidPhoto) ok = sameHouse || (isProfilePhoto && true);
  if (!ok) throw U.forbidden();
  const inline = U.SAFE_INLINE.has(f.mime);
  res.set({
    'Content-Type': inline ? f.mime : 'application/octet-stream',
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(f.name)}"`,
    'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'",
    'Cache-Control': 'private, max-age=300',
  });
  res.send(f.data);
});

// ---------------- receipts ----------------
// FR 9.1 upload (≤ 10 MB, image or PDF), FR 9.2 link to a shared bill
r.post('/receipts', (req, res) => {
  U.requireStudent(req);
  const h = U.hid(req);
  let billId = req.body.shared_bill_id ? Number(req.body.shared_bill_id) : null;
  if (billId && !db.prepare('SELECT 1 FROM shared_bills WHERE id=? AND house_id=?').get(billId, h)) throw U.bad('Shared bill not found in your household');
  const fileId = U.saveFile(req.body.file, { maxMB: 10, owner: req.user.id, house: h, kinds: 'image-pdf' });
  const id = db.prepare('INSERT INTO receipts (house_id,file_id,uploader_id,shared_bill_id,note) VALUES (?,?,?,?,?)')
    .run(h, fileId, req.user.id, billId, U.clean(req.body.note, 200)).lastInsertRowid;
  res.status(201).json({ id });
});

// FR 9.3 list
r.get('/receipts', (req, res) => {
  const h = U.hid(req);
  res.json(db.prepare(`SELECT r.*, f.name file_name, f.mime, f.size, u.name uploader_name, b.title bill_title
    FROM receipts r JOIN files f ON f.id=r.file_id JOIN users u ON u.id=r.uploader_id
    LEFT JOIN shared_bills b ON b.id=r.shared_bill_id WHERE r.house_id=? ORDER BY r.id DESC`).all(h));
});
r.put('/receipts/:id/link', (req, res) => {
  const rc = db.prepare('SELECT * FROM receipts WHERE id=?').get(req.params.id);
  if (!rc || rc.house_id !== U.hid(req)) throw U.notFound();
  const billId = req.body.shared_bill_id ? Number(req.body.shared_bill_id) : null;
  if (billId && !db.prepare('SELECT 1 FROM shared_bills WHERE id=? AND house_id=?').get(billId, rc.house_id)) throw U.bad('Shared bill not found');
  db.prepare('UPDATE receipts SET shared_bill_id=? WHERE id=?').run(billId, rc.id);
  res.json({ ok: true });
});
// FR 9.5 delete own receipt
r.delete('/receipts/:id', (req, res) => {
  const rc = db.prepare('SELECT * FROM receipts WHERE id=?').get(req.params.id);
  if (!rc) throw U.notFound();
  if (rc.uploader_id !== req.user.id) throw U.forbidden('You can delete only your own receipts');
  db.transaction(() => { db.prepare('DELETE FROM receipts WHERE id=?').run(rc.id); db.prepare('DELETE FROM files WHERE id=?').run(rc.file_id); })();
  res.json({ ok: true });
});

// ---------------- reports ----------------
function buildReport(h, q) {
  const month = /^\d{4}-\d{2}$/.test(q.month || '') ? q.month : U.today().slice(0, 7);
  let from = q.from || `${month}-01`, to = q.to;
  if (!to) { const d = U.parseLocal(`${month}-01`); d.setMonth(d.getMonth() + 1); d.setDate(0); to = U.fmtDate(d); }
  if (!U.isDate(from) || !U.isDate(to) || from > to) throw U.bad('Invalid date range');
  const only = q.user_id ? Number(q.user_id) : null;                                 // FR 10.2 filter by roommate
  const exp = db.prepare('SELECT * FROM expenses WHERE house_id=? AND date BETWEEN ? AND ?').all(h, from, to).filter((e) => !only || e.payer_id === only);
  const bills = db.prepare('SELECT * FROM shared_bills WHERE house_id=? AND due_date BETWEEN ? AND ?').all(h, from, to).filter((b) => !only || b.creator_id === only);
  const mem = U.members(h);
  const paidBy = mem.map((m) => ({
    user_id: m.id, name: m.name,
    paid: U.money(exp.filter((e) => e.payer_id === m.id).reduce((a, e) => a + e.amount, 0) +
      bills.filter((b) => b.creator_id === m.id).reduce((a, b) => a + b.amount, 0)),
  })).filter((x) => !only || x.user_id === only);
  const byCategory = {};
  exp.forEach((e) => { byCategory[e.category] = U.money((byCategory[e.category] || 0) + e.amount); });
  const t = U.today();
  const debts = db.prepare(`SELECT d.*, (SELECT due_date FROM shared_bills WHERE id=d.source_id AND d.source_type='bill') due
    FROM debts d WHERE d.house_id=?`).all(h).filter((d) => !only || d.debtor_id === only || d.creditor_id === only);
  const settled = debts.filter((d) => d.status === 'settled');
  const overdue = debts.filter((d) => d.remaining > 0 && d.due && d.due < t);
  const house = db.prepare('SELECT * FROM houses WHERE id=?').get(h);
  return {
    house: house.name, from, to,
    expenseCount: exp.length, billCount: bills.length,
    total: U.money(paidBy.reduce((a, x) => a + x.paid, 0)),                         // FR 10.3
    paidBy, byCategory,
    debts: { settledCount: settled.length, settledAmount: U.money(settled.reduce((a, d) => a + d.amount, 0)),
      overdueCount: overdue.length, overdueAmount: U.money(overdue.reduce((a, d) => a + d.remaining, 0)),
      openCount: debts.filter((d) => d.remaining > 0).length },                      // FR 10.5
    expenses: exp.sort((a, b) => a.date.localeCompare(b.date)).map((e) => ({ date: e.date, category: e.category, amount: e.amount, payer: U.userName(e.payer_id) })),
  };
}
r.get('/reports', (req, res) => res.json(buildReport(U.hid(req), req.query)));

// FR 10.4 export as PDF
r.get('/reports/pdf', (req, res) => {
  const rep = buildReport(U.hid(req), req.query);
  const doc = new PDFDocument({ margin: 50 });
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="report-${rep.from}_${rep.to}.pdf"` });
  doc.pipe(res);
  doc.fontSize(20).text('Roommate Manager - Expense Report');
  doc.fontSize(11).fillColor('#555').text(`${rep.house}   |   ${rep.from} to ${rep.to}`).moveDown();
  doc.fillColor('#000').fontSize(14).text(`Total spending: ${rep.total.toFixed(2)} EGP`).moveDown(0.5);
  doc.fontSize(12).text('Paid by each member', { underline: true });
  rep.paidBy.forEach((p) => doc.fontSize(11).text(`  ${p.name}: ${p.paid.toFixed(2)} EGP`));
  doc.moveDown(0.5).fontSize(12).text('By category', { underline: true });
  Object.entries(rep.byCategory).forEach(([k, v]) => doc.fontSize(11).text(`  ${k}: ${v.toFixed(2)} EGP`));
  doc.moveDown(0.5).fontSize(12).text('Debts summary', { underline: true });
  doc.fontSize(11).text(`  Settled: ${rep.debts.settledCount} (${rep.debts.settledAmount.toFixed(2)} EGP)`)
    .text(`  Overdue: ${rep.debts.overdueCount} (${rep.debts.overdueAmount.toFixed(2)} EGP)`)
    .text(`  Still open: ${rep.debts.openCount}`);
  doc.moveDown(0.5).fontSize(12).text('Expenses', { underline: true });
  rep.expenses.forEach((e) => doc.fontSize(10).text(`  ${e.date}  ${e.category}  ${e.amount.toFixed(2)} EGP  (paid by ${e.payer})`));
  doc.end();
});

module.exports = r;
