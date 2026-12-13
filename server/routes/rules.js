// SS9 Rules Management — FR 15 (Manage House Rules) and FR 16 (Manage Penalties). Owner: Jana
const express = require('express');
const db = require('../db');
const U = require('../util');
const r = express.Router();

const CATEGORIES = ['noise', 'cleaning', 'guests', 'kitchen', 'safety', 'other'];
const catOf = (c) => { const v = U.clean(c || 'other', 30).toLowerCase(); return CATEGORIES.includes(v) ? v : 'other'; };

r.get('/rule-categories', (req, res) => res.json(CATEGORIES));

// FR 15.2 + 15.5 list active rules, filter by category
r.get('/rules', (req, res) => {
  const h = U.hid(req), w = ['r.house_id=?', 'r.active=1'], p = [h];
  if (req.query.category) { w.push('r.category=?'); p.push(req.query.category); }
  res.json(db.prepare(`SELECT r.*, u.name creator_name FROM rules r JOIN users u ON u.id=r.created_by WHERE ${w.join(' AND ')} ORDER BY r.category, r.title`).all(...p));
});

function input(b) {
  return { title: U.need(b.title, 'Rule title'), description: U.clean(b.description, 500), category: catOf(b.category),
    penalty_desc: U.clean(b.penalty_desc, 200), penalty_points: Math.max(0, parseInt(b.penalty_points || 0, 10) || 0) };
}
r.post('/rules', (req, res) => { // FR 15.1 (+15.4 category, 16.1 penalty)
  const h = U.hid(req), v = input(req.body);
  const id = db.prepare('INSERT INTO rules (house_id,title,description,category,penalty_desc,penalty_points,created_by) VALUES (?,?,?,?,?,?,?)')
    .run(h, v.title, v.description, v.category, v.penalty_desc, v.penalty_points, req.user.id).lastInsertRowid;
  U.notify(U.memberIds(h).filter((i) => i !== req.user.id), 'rule', `New house rule: ${v.title}`, v.description.slice(0, 100), '#/rules'); // FR 15.6
  res.status(201).json({ id });
});
function ownRule(req) {
  const x = db.prepare('SELECT * FROM rules WHERE id=? AND active=1').get(req.params.id);
  if (!x || x.house_id !== U.hid(req)) throw U.notFound();
  if (x.created_by !== req.user.id && req.user.role !== 'admin') throw U.forbidden('Only the creator of a rule can change it'); // FR 15.3
  return x;
}
r.put('/rules/:id', (req, res) => {
  const x = ownRule(req), v = input({ ...x, ...req.body });
  db.prepare('UPDATE rules SET title=?, description=?, category=?, penalty_desc=?, penalty_points=? WHERE id=?')
    .run(v.title, v.description, v.category, v.penalty_desc, v.penalty_points, x.id);
  U.notify(U.memberIds(x.house_id).filter((i) => i !== req.user.id), 'rule', `House rule updated: ${v.title}`, '', '#/rules');
  res.json({ ok: true });
});
r.delete('/rules/:id', (req, res) => { // soft delete keeps penalty history intact
  const x = ownRule(req);
  db.prepare('UPDATE rules SET active=0 WHERE id=?').run(x.id);
  U.notify(U.memberIds(x.house_id).filter((i) => i !== req.user.id), 'rule', `House rule removed: ${x.title}`, '', '#/rules');
  res.json({ ok: true });
});

// FR 16.2 + 16.3 record a violation → penalty of the rule is applied as "pending"
r.post('/violations', (req, res) => {
  U.requireStudent(req);
  const h = U.hid(req);
  const rule = db.prepare('SELECT * FROM rules WHERE id=? AND house_id=? AND active=1').get(req.body.rule_id, h);
  if (!rule) throw U.bad('Choose a rule from the list');
  const uid = Number(req.body.user_id);
  U.assertMember(h, uid, 'The roommate');
  const date = req.body.date || U.today();
  if (!U.isDate(date)) throw U.bad('Invalid date');
  const id = db.prepare("INSERT INTO violations (house_id,rule_id,user_id,recorded_by,date,note,status) VALUES (?,?,?,?,?,?, 'pending')")
    .run(h, rule.id, uid, req.user.id, date, U.clean(req.body.note, 300)).lastInsertRowid;
  U.notify(uid, 'rule', `Violation recorded: ${rule.title}`, rule.penalty_desc ? `Penalty: ${rule.penalty_desc} (${rule.penalty_points} pts)` : 'See house rules', '#/rules');
  res.status(201).json({ id });
});
r.post('/violations/:id/complete', (req, res) => { // FR 16.4 recorder marks completed
  const v = db.prepare('SELECT * FROM violations WHERE id=?').get(req.params.id);
  if (!v || v.house_id !== U.hid(req)) throw U.notFound();
  if (v.recorded_by !== req.user.id) throw U.forbidden('Only the member who recorded the violation can mark its penalty as completed');
  db.prepare("UPDATE violations SET status='completed' WHERE id=?").run(v.id);
  res.json({ ok: true });
});
r.post('/rewards', (req, res) => { // FR 16.5
  U.requireStudent(req);
  const h = U.hid(req), uid = Number(req.body.user_id);
  U.assertMember(h, uid, 'The roommate');
  const date = req.body.date || U.today();
  if (!U.isDate(date)) throw U.bad('Invalid date');
  const id = db.prepare('INSERT INTO rewards (house_id,user_id,given_by,description,date) VALUES (?,?,?,?,?)').run(h, uid, req.user.id, U.need(req.body.description, 'Description'), date).lastInsertRowid;
  U.notify(uid, 'rule', 'You received a reward!', U.clean(req.body.description, 100), '#/rules');
  res.status(201).json({ id });
});
// FR 16.6 history (mine by default; ?all=1 for the whole household)
r.get('/penalty-history', (req, res) => {
  const h = U.hid(req), all = req.query.all === '1';
  const v = db.prepare(`SELECT v.*, r.title rule_title, r.penalty_desc, r.penalty_points, u.name user_name, rb.name recorded_by_name
    FROM violations v JOIN rules r ON r.id=v.rule_id JOIN users u ON u.id=v.user_id JOIN users rb ON rb.id=v.recorded_by
    WHERE v.house_id=? ${all ? '' : 'AND v.user_id=?'} ORDER BY v.id DESC`).all(...(all ? [h] : [h, req.user.id]));
  const w = db.prepare(`SELECT w.*, u.name user_name, g.name given_by_name FROM rewards w JOIN users u ON u.id=w.user_id JOIN users g ON g.id=w.given_by
    WHERE w.house_id=? ${all ? '' : 'AND w.user_id=?'} ORDER BY w.id DESC`).all(...(all ? [h] : [h, req.user.id]));
  res.json({ penalties: v, rewards: w });
});

module.exports = r;
