// SS2 Households Management — FR 3 (Manage House) and FR 4 (Manage Complaints). Owner: Sondos
const express = require('express');
const db = require('../db');
const U = require('../util');
const r = express.Router();

const COMPLAINT_STATUS = ['Open', 'Under Review', 'Confirmed', 'Rejected', 'Resolved'];
const openDebts = (uid) => db.prepare(
  'SELECT COUNT(*) c FROM debts WHERE remaining > 0 AND (debtor_id=? OR creditor_id=?)').get(uid, uid).c;
const houseRow = (id) => {
  const h = db.prepare('SELECT * FROM houses WHERE id=?').get(id);
  if (!h) throw U.notFound('Household not found');
  return { ...h, members: U.members(id) };
};

// FR 3.1 create (admin)
r.post('/houses', (req, res) => {
  U.requireAdmin(req);
  const name = U.need(req.body.name, 'Name'), apt = U.need(req.body.apartment_no, 'Apartment number');
  const cap = Number(req.body.capacity);
  if (!Number.isInteger(cap) || cap < 1 || cap > 20) throw U.bad('Capacity must be a whole number between 1 and 20');
  const id = db.prepare('INSERT INTO houses (name,apartment_no,capacity,created_by) VALUES (?,?,?,?)').run(name, apt, cap, req.user.id).lastInsertRowid;
  res.status(201).json(houseRow(id));
});

r.get('/houses', (req, res) => {
  U.requireAdmin(req);
  const rows = db.prepare('SELECT * FROM houses ORDER BY id').all().map((h) => ({ ...h, members: U.members(h.id) }));
  res.json(rows);
});

// FR 3.6 students see their own house; admin sees any
r.get('/my-house', (req, res) => {
  const id = U.houseOfUser(req.user.id);
  res.json(id ? houseRow(id) : null);
});
r.get('/houses/:id', (req, res) => {
  const id = Number(req.params.id);
  if (req.user.role !== 'admin' && U.houseOfUser(req.user.id) !== id) throw U.forbidden();
  res.json(houseRow(id));
});

r.get('/students', (req, res) => {
  U.requireAdmin(req);
  const rows = db.prepare(`SELECT u.id,u.name,u.university_id,u.email,u.phone,u.room_number,
      (SELECT h.name FROM memberships m JOIN houses h ON h.id=m.house_id WHERE m.user_id=u.id AND m.active=1) house_name,
      (SELECT m.house_id FROM memberships m WHERE m.user_id=u.id AND m.active=1) house_id
    FROM users u WHERE u.role='student' ORDER BY u.name`).all();
  res.json(rows);
});

function checkRoom(houseId, userId) {
  const h = db.prepare('SELECT * FROM houses WHERE id=?').get(houseId);
  if (!h) throw U.notFound('Household not found');
  if (U.memberIds(houseId).length >= h.capacity) throw U.conflict(`${h.name} reached its capacity (${h.capacity})`);
  const u = db.prepare("SELECT * FROM users WHERE id=? AND role='student'").get(userId);
  if (!u) throw U.notFound('Student not found');
  return { h, u };
}

// FR 3.2 + 3.3 assign (capacity, only one active group)
r.post('/houses/:id/assign', (req, res) => {
  U.requireAdmin(req);
  const houseId = Number(req.params.id), userId = Number(req.body.user_id);
  if (U.houseOfUser(userId)) throw U.conflict('This student already belongs to an active house group');
  const { h, u } = checkRoom(houseId, userId);
  db.transaction(() => {
    db.prepare('INSERT INTO memberships (user_id,house_id) VALUES (?,?)').run(userId, houseId);
    if (req.body.room_number) db.prepare('UPDATE users SET room_number=? WHERE id=?').run(U.clean(req.body.room_number, 20), userId);
  })();
  U.notify(userId, 'rule', 'You were assigned to a house group', `Welcome to ${h.name} (apartment ${h.apartment_no}).`, '#/house');
  res.json(houseRow(houseId));
});

// FR 3.4 move
r.post('/houses/:id/move', (req, res) => {
  U.requireAdmin(req);
  const from = Number(req.params.id), to = Number(req.body.to_house_id), userId = Number(req.body.user_id);
  if (from === to) throw U.bad('Choose a different house group');
  if (U.houseOfUser(userId) !== from) throw U.bad('The student is not in this house group');
  const { h } = checkRoom(to, userId);
  db.transaction(() => {
    db.prepare("UPDATE memberships SET active=0, left_at=datetime('now') WHERE user_id=? AND active=1").run(userId);
    db.prepare('INSERT INTO memberships (user_id,house_id) VALUES (?,?)').run(userId, to);
  })();
  U.notify(userId, 'rule', 'You were moved to another house group', `New group: ${h.name}`, '#/house');
  res.json(houseRow(to));
});

// FR 3.5 remove — only after unpaid balances are settled
r.post('/houses/:id/remove', (req, res) => {
  U.requireAdmin(req);
  const houseId = Number(req.params.id), userId = Number(req.body.user_id);
  if (U.houseOfUser(userId) !== houseId) throw U.bad('The student is not in this house group');
  const n = openDebts(userId);
  if (n > 0) throw U.conflict(`The student still has ${n} unsettled balance(s). Settle them before removing.`);
  db.prepare("UPDATE memberships SET active=0, left_at=datetime('now') WHERE user_id=? AND active=1").run(userId);
  db.prepare('UPDATE users SET room_number=NULL WHERE id=?').run(userId);
  res.json(houseRow(houseId));
});

// FR 4.1 roommates
r.get('/roommates', (req, res) => {
  const h = U.hid(req);
  res.json(U.members(h).filter((m) => m.id !== req.user.id));
});

// FR 4.2 + 4.3 submit complaint / report missing or damaged item
r.post('/complaints', (req, res) => {
  U.requireStudent(req);
  const h = U.hid(req), b = req.body;
  const description = U.need(b.description, 'Description');
  let against = null, rule = null, item = null;
  if (b.kind === 'item') {
    item = U.need(b.item_name, 'Item name');
  } else {
    against = Number(b.against_user_id);
    if (!against || against === req.user.id) throw U.bad('Choose a roommate');
    U.assertMember(h, against, 'Roommate');
    rule = Number(b.rule_id);
    if (!db.prepare('SELECT 1 FROM rules WHERE id=? AND house_id=? AND active=1').get(rule, h)) throw U.bad('Select the violated house rule from the list');
  }
  const id = db.prepare('INSERT INTO complaints (house_id,reporter_id,kind,against_user_id,rule_id,item_name,description) VALUES (?,?,?,?,?,?,?)')
    .run(h, req.user.id, b.kind === 'item' ? 'item' : 'roommate', against, rule, item, description).lastInsertRowid;
  U.notify(U.adminIds(), 'complaint', 'New complaint', `${req.user.name}: ${description.slice(0, 80)}`, '#/complaints');
  res.status(201).json({ id });
});

const complaintSql = `SELECT c.*, h.name house_name, ru.name reporter_name, au.name against_name, ru2.title rule_title,
   (SELECT COUNT(*) FROM violations v WHERE v.complaint_id=c.id) penalty_count
  FROM complaints c JOIN houses h ON h.id=c.house_id JOIN users ru ON ru.id=c.reporter_id
  LEFT JOIN users au ON au.id=c.against_user_id LEFT JOIN rules ru2 ON ru2.id=c.rule_id`;

// FR 4.4 admin lists by status / house; FR 4.7 student tracks own complaints
r.get('/complaints', (req, res) => {
  const w = [], p = [];
  if (req.user.role === 'admin') {
    if (req.query.hid) { w.push('c.house_id=?'); p.push(Number(req.query.hid)); }
    if (req.query.status) { w.push('c.status=?'); p.push(req.query.status); }
  } else { w.push('c.reporter_id=?'); p.push(req.user.id); }
  res.json(db.prepare(`${complaintSql} ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY c.id DESC`).all(...p));
});

// FR 4.5 update status + response (notifies the reporter, FR 19.6)
r.put('/complaints/:id', (req, res) => {
  U.requireAdmin(req);
  const c = db.prepare('SELECT * FROM complaints WHERE id=?').get(req.params.id);
  if (!c) throw U.notFound();
  const status = req.body.status;
  if (!COMPLAINT_STATUS.includes(status)) throw U.bad('Invalid status');
  db.prepare("UPDATE complaints SET status=?, response=?, updated_at=datetime('now') WHERE id=?").run(status, U.clean(req.body.response), c.id);
  U.notify(c.reporter_id, 'complaint', `Your complaint is now: ${status}`, U.clean(req.body.response) || 'The admin updated your complaint.', '#/complaints');
  res.json({ ok: true });
});

// FR 4.6 request a penalty for a Confirmed complaint → creates a pending violation of the rule
r.post('/complaints/:id/penalty', (req, res) => {
  U.requireAdmin(req);
  const c = db.prepare('SELECT * FROM complaints WHERE id=?').get(req.params.id);
  if (!c) throw U.notFound();
  if (c.status !== 'Confirmed') throw U.bad('A penalty can only be requested for a Confirmed complaint');
  if (c.kind !== 'roommate' || !c.rule_id) throw U.bad('Penalties apply to roommate complaints only');
  if (c.penalty_requested) throw U.conflict('A penalty was already requested for this complaint');
  db.transaction(() => {
    db.prepare("INSERT INTO violations (house_id,rule_id,user_id,recorded_by,date,note,status,complaint_id) VALUES (?,?,?,?,?,?, 'pending', ?)")
      .run(c.house_id, c.rule_id, c.against_user_id, req.user.id, U.today(), `Confirmed complaint #${c.id}`, c.id);
    db.prepare('UPDATE complaints SET penalty_requested=1 WHERE id=?').run(c.id);
  })();
  U.notify(c.against_user_id, 'rule', 'A penalty was requested for you', 'A complaint against you was confirmed by the dorm admin.', '#/rules');
  res.json({ ok: true });
});

module.exports = r;
