// SS12 Visitors & Safety — FR 21 (Manage Visitors) and FR 22 (Manage Safety). Owner: Aya
const express = require('express');
const db = require('../db');
const U = require('../util');
const r = express.Router();

const INCIDENT_TYPES = ['fire', 'medical', 'gas leak', 'break-in', 'other'];
const INCIDENT_STATUS = ['Open', 'Acknowledged', 'Resolved'];
const OVERSTAY_MIN = 60;

// An approved/inside visit with no check-out 1 hour after the expected departure is an overstay (FR 21.5)
const isOverstay = (v) => !v.checkout_at && ['approved', 'inside'].includes(v.status) && v.checkin_at
  && U.nowStr() > U.nowStr(new Date(U.parseLocal(`${v.date} ${v.depart_time}`).getTime() + OVERSTAY_MIN * 60000));
const vview = (v) => ({ ...v, status: v.overstay || isOverstay(v) ? 'overstay' : v.status, host_name: U.userName(v.host_id) });

r.post('/visitors', (req, res) => { // FR 21.1
  U.requireStudent(req);
  const h = U.hid(req), b = req.body, name = U.need(b.visitor_name, 'Visitor name');
  if (!U.isDate(b.date) || b.date < U.today()) throw U.bad('The visit date cannot be in the past');
  if (!U.isTime(b.arrive_time) || !U.isTime(b.depart_time)) throw U.bad('Arrival and departure times are required');
  if (b.depart_time <= b.arrive_time) throw U.bad('Departure time must be later than arrival time');
  const id = db.prepare('INSERT INTO visitors (house_id,host_id,visitor_name,date,arrive_time,depart_time) VALUES (?,?,?,?,?,?)')
    .run(h, req.user.id, name, b.date, b.arrive_time, b.depart_time).lastInsertRowid;
  U.notify(U.adminIds(), 'visitor', 'Visitor request waiting', `${req.user.name} → ${name} on ${b.date}`, '#/visitors');
  res.status(201).json({ id });
});

r.get('/visitors', (req, res) => { // FR 21.6 log filtered by date and status
  const h = U.hid(req), w = ['house_id=?'], p = [h];
  if (req.query.date) { w.push('date=?'); p.push(req.query.date); }
  let rows = db.prepare(`SELECT * FROM visitors WHERE ${w.join(' AND ')} ORDER BY date DESC, arrive_time DESC`).all(...p).map(vview);
  if (req.query.status) rows = rows.filter((v) => v.status === req.query.status);
  res.json(rows);
});
// admin overview across all houses
r.get('/admin/visitors', (req, res) => {
  U.requireAdmin(req);
  const rows = db.prepare(`SELECT v.*, h.name house_name FROM visitors v JOIN houses h ON h.id=v.house_id ORDER BY (v.status='pending') DESC, v.date DESC`).all().map(vview);
  res.json(req.query.status ? rows.filter((v) => v.status === req.query.status) : rows);
});

function visit(req) {
  const v = db.prepare('SELECT * FROM visitors WHERE id=?').get(req.params.id);
  if (!v) throw U.notFound();
  return v;
}
r.post('/visitors/:id/decide', (req, res) => { // FR 21.2
  U.requireAdmin(req);
  const v = visit(req);
  if (v.status !== 'pending') throw U.conflict('This request was already decided');
  const approve = req.body.action === 'approve';
  if (!approve && req.body.action !== 'reject') throw U.bad('Action must be approve or reject');
  db.prepare('UPDATE visitors SET status=?, reason=? WHERE id=?').run(approve ? 'approved' : 'rejected', U.clean(req.body.reason, 200), v.id);
  U.notify(v.host_id, 'visitor', `Visitor request ${approve ? 'approved' : 'rejected'}`, `${v.visitor_name}${req.body.reason ? ': ' + U.clean(req.body.reason, 100) : ''}`, '#/visitors');
  res.json({ ok: true });
});
r.post('/visitors/:id/checkin', (req, res) => { // FR 21.3
  U.requireStudent(req);
  const v = visit(req);
  if (v.host_id !== req.user.id) throw U.forbidden('Only the host can check the visitor in');
  if (v.status !== 'approved') throw U.bad('Only an approved visitor can be checked in');
  db.prepare("UPDATE visitors SET status='inside', checkin_at=? WHERE id=?").run(U.nowStr(), v.id);
  res.json({ ok: true });
});
r.post('/visitors/:id/checkout', (req, res) => { // FR 21.4
  U.requireStudent(req);
  const v = visit(req);
  if (v.host_id !== req.user.id) throw U.forbidden('Only the host can check the visitor out');
  if (!['inside'].includes(v.status) && !v.overstay) throw U.bad('This visitor is not inside');
  db.prepare("UPDATE visitors SET status='left', checkout_at=? WHERE id=?").run(U.nowStr(), v.id);
  res.json({ ok: true });
});

// ---------------- incidents ----------------
function alertEveryone(h, incident, title) {
  const ids = [...U.memberIds(h), ...U.adminIds()];
  U.notify(ids, 'safety', title, `${incident.details || incident.description || ''}`.slice(0, 200), '#/safety');
  U.emit(ids, 'alert', { title, body: incident.details || incident.description || '', at: Date.now() }); // NFR: delivered in < 10 s
}

r.post('/incidents', (req, res) => { // FR 22.1 + 22.2
  U.requireStudent(req);
  const h = U.hid(req), type = U.clean(req.body.type).toLowerCase();
  if (!INCIDENT_TYPES.includes(type)) throw U.bad(`Choose an incident type: ${INCIDENT_TYPES.join(', ')}`);
  const room = U.clean(req.body.room, 30) || req.user.room_number || '';
  const description = U.clean(req.body.description, 500);
  const id = db.prepare('INSERT INTO incidents (house_id,reporter_id,type,description,room,details) VALUES (?,?,?,?,?,?)')
    .run(h, req.user.id, type, description, room, `${type.toUpperCase()} reported by ${req.user.name}${room ? ' (room ' + room + ')' : ''}. ${description}`).lastInsertRowid;
  alertEveryone(h, { details: `${type.toUpperCase()} reported by ${req.user.name} ${room ? '- room ' + room : ''}` }, `URGENT: ${type} incident`);
  res.status(201).json({ id });
});

r.post('/sos', (req, res) => { // FR 22.3 one click, sends name + room + emergency contacts to the admin
  U.requireStudent(req);
  const h = U.hid(req);
  const contacts = db.prepare('SELECT name, phone, relationship FROM emergency_contacts WHERE user_id=?').all(req.user.id);
  const details = `SOS from ${req.user.name}, room ${req.user.room_number || 'n/a'}. Emergency contacts: ` +
    (contacts.length ? contacts.map((c) => `${c.name} (${c.relationship}) ${c.phone}`).join('; ') : 'none registered');
  const id = db.prepare("INSERT INTO incidents (house_id,reporter_id,type,description,room,sos,details) VALUES (?,?,?,?,?,1,?)")
    .run(h, req.user.id, 'other', 'SOS button pressed', req.user.room_number || '', details).lastInsertRowid;
  U.notify(U.adminIds(), 'safety', `SOS from ${req.user.name}`, details, '#/incidents');
  U.emit(U.adminIds(), 'alert', { title: `SOS from ${req.user.name}`, body: details, at: Date.now() });
  U.notify(U.memberIds(h).filter((i) => i !== req.user.id), 'safety', `SOS from ${req.user.name}`, 'A roommate pressed the SOS button.', '#/safety');
  res.status(201).json({ id, sent_to_admin: true, contacts: contacts.length });
});

r.get('/incidents', (req, res) => { // FR 22.6
  const w = [], p = [];
  if (req.user.role === 'admin') { if (req.query.hid) { w.push('i.house_id=?'); p.push(Number(req.query.hid)); } }
  else { w.push('i.house_id=?'); p.push(U.hid(req)); }
  res.json(db.prepare(`SELECT i.*, u.name reporter_name, h.name house_name FROM incidents i JOIN users u ON u.id=i.reporter_id
    JOIN houses h ON h.id=i.house_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY i.id DESC`).all(...p));
});
r.put('/incidents/:id', (req, res) => { // FR 22.5
  U.requireAdmin(req);
  const i = db.prepare('SELECT * FROM incidents WHERE id=?').get(req.params.id);
  if (!i) throw U.notFound();
  if (!INCIDENT_STATUS.includes(req.body.status)) throw U.bad('Invalid status');
  db.prepare('UPDATE incidents SET status=?, response=? WHERE id=?').run(req.body.status, U.clean(req.body.response, 300), i.id);
  U.notify(U.memberIds(i.house_id), 'safety', `Incident ${req.body.status.toLowerCase()}`, U.clean(req.body.response, 200), '#/safety');
  res.json({ ok: true });
});

// FR 22.4 emergency contacts
r.get('/emergency-contacts', (req, res) => res.json(db.prepare('SELECT * FROM emergency_contacts WHERE user_id=?').all(req.user.id)));
function contactInput(b) {
  const phone = U.clean(b.phone, 20);
  if (!/^\d{11}$/.test(phone)) throw U.bad('Phone number must be exactly 11 digits');
  return { name: U.need(b.name, 'Name'), phone, relationship: U.need(b.relationship, 'Relationship') };
}
r.post('/emergency-contacts', (req, res) => {
  U.requireStudent(req);
  const c = contactInput(req.body);
  const id = db.prepare('INSERT INTO emergency_contacts (user_id,name,phone,relationship) VALUES (?,?,?,?)').run(req.user.id, c.name, c.phone, c.relationship).lastInsertRowid;
  res.status(201).json({ id });
});
r.put('/emergency-contacts/:id', (req, res) => {
  const c = contactInput(req.body);
  if (!db.prepare('UPDATE emergency_contacts SET name=?, phone=?, relationship=? WHERE id=? AND user_id=?').run(c.name, c.phone, c.relationship, req.params.id, req.user.id).changes) throw U.notFound();
  res.json({ ok: true });
});
r.delete('/emergency-contacts/:id', (req, res) => {
  if (!db.prepare('DELETE FROM emergency_contacts WHERE id=? AND user_id=?').run(req.params.id, req.user.id).changes) throw U.notFound();
  res.json({ ok: true });
});

module.exports = r;
