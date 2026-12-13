// SS7 Household Management — FR 11 (Manage Supplies) and FR 12 (Manage Routines). Owner: Aya
const express = require('express');
const db = require('../db');
const U = require('../util');
const r = express.Router();

const FREQ = { daily: 1, weekly: 7, monthly: 30 };

// ---------------- supplies ----------------
function checkLow(s) {
  if (s.quantity < s.threshold) {
    if (!s.low_notified) {                                    // FR 11.3 one push notification to all members
      U.notify(U.memberIds(s.house_id), 'supply', `Low stock: ${s.name}`, `Only ${s.quantity} ${s.unit} left (threshold ${s.threshold}).`, '#/supplies');
      db.prepare('UPDATE supplies SET low_notified=1 WHERE id=?').run(s.id);
    }
  } else if (s.low_notified) db.prepare('UPDATE supplies SET low_notified=0 WHERE id=?').run(s.id);
}

r.get('/supplies', (req, res) => { // FR 11.4
  res.json(db.prepare('SELECT * FROM supplies WHERE house_id=? ORDER BY category, name').all(U.hid(req))
    .map((s) => ({ ...s, low: s.quantity < s.threshold })));
});

r.post('/supplies', (req, res) => {
  U.requireStudent(req);
  const h = U.hid(req), name = U.need(req.body.name, 'Name'), category = U.need(req.body.category, 'Category');
  const qty = Number(req.body.quantity), thr = req.body.threshold === undefined || req.body.threshold === '' ? 1 : Number(req.body.threshold);
  if (!isFinite(qty) || qty < 0) throw U.bad('Quantity must be zero or more');
  if (!isFinite(thr) || thr < 0) throw U.bad('Threshold must be zero or more');
  const dup = db.prepare('SELECT * FROM supplies WHERE house_id=? AND lower(name)=lower(?)').get(h, name);
  if (dup && !req.body.force) return res.status(409).json({ error: `"${dup.name}" already exists in the shared inventory (${dup.quantity} ${dup.unit}).`, duplicate: true, existing: dup }); // FR 11.6
  const id = db.prepare('INSERT INTO supplies (house_id,name,quantity,unit,category,threshold) VALUES (?,?,?,?,?,?)')
    .run(h, name, qty, U.clean(req.body.unit, 12) || 'pcs', category, thr).lastInsertRowid;
  const s = db.prepare('SELECT * FROM supplies WHERE id=?').get(id); checkLow(s);
  res.status(201).json(s);
});

function supply(req) {
  const s = db.prepare('SELECT * FROM supplies WHERE id=?').get(req.params.id);
  if (!s || s.house_id !== U.hid(req)) throw U.notFound();
  return s;
}
r.put('/supplies/:id', (req, res) => {  // FR 11.2 quantity, FR 11.5 threshold
  U.requireStudent(req);
  const s = supply(req), b = req.body;
  const qty = b.quantity === undefined ? s.quantity : Number(b.quantity);
  const thr = b.threshold === undefined ? s.threshold : Number(b.threshold);
  if (!isFinite(qty) || qty < 0) throw U.bad('Quantity must be zero or more');
  if (!isFinite(thr) || thr < 0) throw U.bad('Threshold must be zero or more');
  db.prepare("UPDATE supplies SET quantity=?, threshold=?, name=?, category=?, updated_at=datetime('now') WHERE id=?")
    .run(qty, thr, b.name ? U.clean(b.name, 80) : s.name, b.category ? U.clean(b.category, 40) : s.category, s.id);
  const n = db.prepare('SELECT * FROM supplies WHERE id=?').get(s.id); checkLow(n);
  res.json(n);
});
r.delete('/supplies/:id', (req, res) => { U.requireStudent(req); db.prepare('DELETE FROM supplies WHERE id=?').run(supply(req).id); res.json({ ok: true }); });

// ---------------- routines ----------------
const nextDue = (from, freq) => { const d = new Date(Math.max(Date.now(), U.parseLocal(from).getTime())); d.setDate(d.getDate() + FREQ[freq]); return U.nowStr(d).slice(0, 10) + ' ' + from.slice(11); };
function view(x) {
  let status = x.status;
  if (status === 'Pending' && x.due_at < U.nowStr()) status = 'Overdue';
  return { ...x, status, assigned_name: U.userName(x.assigned_id) };
}
function routineInput(req, h, partial) {
  const b = req.body, out = {};
  if (!partial || b.task !== undefined) out.task = U.need(b.task, 'Task name');
  if (!partial || b.frequency !== undefined) { if (!FREQ[b.frequency]) throw U.bad('Frequency must be daily, weekly or monthly'); out.frequency = b.frequency; }
  if (!partial || b.assigned_id !== undefined) { U.assertMember(h, b.assigned_id, 'Assigned member'); out.assigned_id = Number(b.assigned_id); }
  if (b.rotation !== undefined) out.rotation = b.rotation ? 1 : 0;
  if (b.due_at !== undefined && b.due_at !== '') {
    const v = String(b.due_at).replace('T', ' ');
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(v)) throw U.bad('Invalid due date/time'); out.due_at = v;
  }
  return out;
}

r.get('/routines', (req, res) => { // FR 12.4
  res.json(db.prepare('SELECT * FROM routines WHERE house_id=? ORDER BY due_at').all(U.hid(req)).map(view));
});
r.post('/routines', (req, res) => { // FR 12.1
  U.requireStudent(req);
  const h = U.hid(req), v = routineInput(req, h, false);
  if (!v.due_at) { const d = new Date(); d.setDate(d.getDate() + FREQ[v.frequency]); v.due_at = U.nowStr(d).slice(0, 10) + ' 20:00'; }
  const id = db.prepare('INSERT INTO routines (house_id,task,frequency,assigned_id,rotation,due_at,created_by) VALUES (?,?,?,?,?,?,?)')
    .run(h, v.task, v.frequency, v.assigned_id, v.rotation || 0, v.due_at, req.user.id).lastInsertRowid;
  if (v.assigned_id !== req.user.id) U.notify(v.assigned_id, 'chore', 'New chore assigned', `${v.task} (${v.frequency}), due ${v.due_at}`, '#/routines');
  res.status(201).json(view(db.prepare('SELECT * FROM routines WHERE id=?').get(id)));
});
function routine(req) {
  const x = db.prepare('SELECT * FROM routines WHERE id=?').get(req.params.id);
  if (!x || x.house_id !== U.hid(req)) throw U.notFound();
  return x;
}
r.put('/routines/:id', (req, res) => { // FR 12.5
  U.requireStudent(req);
  const x = routine(req), v = routineInput(req, x.house_id, true);
  const m = { ...x, ...v, overdue_sent: v.due_at || v.assigned_id ? 0 : x.overdue_sent };
  db.prepare('UPDATE routines SET task=?, frequency=?, assigned_id=?, rotation=?, due_at=?, overdue_sent=? WHERE id=?')
    .run(m.task, m.frequency, m.assigned_id, m.rotation, m.due_at, m.overdue_sent, x.id);
  res.json(view(db.prepare('SELECT * FROM routines WHERE id=?').get(x.id)));
});
r.delete('/routines/:id', (req, res) => { U.requireStudent(req); db.prepare('DELETE FROM routines WHERE id=?').run(routine(req).id); res.json({ ok: true }); });

// FR 12.2 complete (assigned member only), FR 12.6 log time, FR 12.3 rotate
r.post('/routines/:id/complete', (req, res) => {
  U.requireStudent(req);
  const x = routine(req);
  if (x.assigned_id !== req.user.id) throw U.forbidden('Only the assigned member can complete this task');
  if (x.status === 'Completed') throw U.conflict('Already completed');
  let next = x.assigned_id;
  if (x.rotation) {
    const ids = U.memberIds(x.house_id).sort((a, b) => a - b);
    next = ids[(ids.indexOf(x.assigned_id) + 1) % ids.length] || x.assigned_id;
  }
  const now = U.nowStr();
  db.transaction(() => {
    db.prepare('INSERT INTO routine_log (routine_id,user_id,completed_at) VALUES (?,?,?)').run(x.id, req.user.id, now);
    db.prepare("UPDATE routines SET status='Completed', last_completed_at=?, assigned_id=?, due_at=?, overdue_sent=0 WHERE id=?")
      .run(now, next, nextDue(x.due_at, x.frequency), x.id);
  })();
  if (next !== x.assigned_id) U.notify(next, 'chore', "It's your turn", `${x.task} was rotated to you.`, '#/routines');
  res.json(view(db.prepare('SELECT * FROM routines WHERE id=?').get(x.id)));
});
r.get('/routines/:id/log', (req, res) => {
  const x = routine(req);
  res.json(db.prepare('SELECT l.*, u.name FROM routine_log l JOIN users u ON u.id=l.user_id WHERE routine_id=? ORDER BY l.id DESC LIMIT 20').all(x.id));
});

module.exports = r;
