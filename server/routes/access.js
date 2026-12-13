// SS8 Access Management — FR 13 (Manage Student IDs) and FR 14 (Manage Entry Schedule). Owner: Jana
const express = require('express');
const db = require('../db');
const U = require('../util');
const r = express.Router();

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const dayName = (dateStr) => DAYS[(U.parseLocal(dateStr).getDay() + 6) % 7];

// ---------------- student IDs ----------------
// FR 13.1 (7 digits), 13.2 (photo ≤ 5 MB), 13.3 (unique), 13.6 (update → pending)
r.post('/student-id', (req, res) => {
  U.requireStudent(req);
  const number = U.clean(req.body.number, 20);
  if (!/^\d{7}$/.test(number)) throw U.bad('Student ID number must be exactly 7 digits');
  const taken = db.prepare('SELECT user_id FROM student_ids WHERE number=?').get(number);
  if (taken && taken.user_id !== req.user.id) throw U.conflict('This student ID number is already registered by another member');
  const old = db.prepare('SELECT * FROM student_ids WHERE user_id=?').get(req.user.id);
  let photo = old?.photo_file_id || null;
  if (req.body.photo) photo = U.saveFile(req.body.photo, { maxMB: 5, owner: req.user.id, house: null, kinds: 'image' });
  if (old) db.prepare("UPDATE student_ids SET number=?, photo_file_id=?, status='pending', reviewed_by=NULL, updated_at=datetime('now') WHERE user_id=?").run(number, photo, req.user.id);
  else db.prepare('INSERT INTO student_ids (user_id,number,photo_file_id) VALUES (?,?,?)').run(req.user.id, number, photo);
  U.notify(U.adminIds(), 'rule', 'Student ID waiting for review', `${req.user.name} submitted ID ${number}`, '#/ids');
  res.status(201).json({ ok: true });
});
r.get('/student-id', (req, res) => res.json(db.prepare('SELECT user_id,number,photo_file_id,status,updated_at FROM student_ids WHERE user_id=?').get(req.user.id) || null)); // FR 13.5

r.get('/student-ids', (req, res) => { // admin review list
  U.requireAdmin(req);
  res.json(db.prepare(`SELECT s.*, u.name, u.university_id, (SELECT h.name FROM memberships m JOIN houses h ON h.id=m.house_id WHERE m.user_id=u.id AND m.active=1) house_name
    FROM student_ids s JOIN users u ON u.id=s.user_id ORDER BY (s.status='pending') DESC, s.updated_at DESC`).all());
});
r.post('/student-ids/:userId/decide', (req, res) => { // FR 13.4
  U.requireAdmin(req);
  const s = db.prepare('SELECT * FROM student_ids WHERE user_id=?').get(req.params.userId);
  if (!s) throw U.notFound();
  const status = req.body.action === 'verify' ? 'verified' : req.body.action === 'reject' ? 'rejected' : null;
  if (!status) throw U.bad('Action must be verify or reject');
  db.prepare('UPDATE student_ids SET status=?, reviewed_by=? WHERE user_id=?').run(status, req.user.id, s.user_id);
  U.notify(s.user_id, 'rule', `Your student ID was ${status}`, '', '#/access');
  res.json({ ok: true });
});

// ---------------- entry hours ----------------
r.get('/entry-hours', (req, res) => { // FR 14.3 weekly list
  const h = U.hid(req);
  const hours = db.prepare('SELECT e.*, u.name creator_name FROM entry_hours e JOIN users u ON u.id=e.created_by WHERE house_id=?').all(h)
    .sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || a.start_time.localeCompare(b.start_time));
  const guests = db.prepare('SELECT g.*, u.name creator_name FROM guest_visits g JOIN users u ON u.id=g.created_by WHERE house_id=? ORDER BY date, time').all(h);
  res.json({ days: DAYS, hours, guests });
});
function hoursInput(b) {
  if (!DAYS.includes(b.day)) throw U.bad('Choose a day of the week');
  if (!U.isTime(b.start_time) || !U.isTime(b.end_time)) throw U.bad('Start and end time are required');
  if (b.end_time <= b.start_time) throw U.bad('End time cannot be earlier than start time'); // FR 14.1
  return { day: b.day, start: b.start_time, end: b.end_time };
}
r.post('/entry-hours', (req, res) => {
  U.requireStudent(req);
  const h = U.hid(req), v = hoursInput(req.body);
  const id = db.prepare('INSERT INTO entry_hours (house_id,day,start_time,end_time,created_by) VALUES (?,?,?,?,?)').run(h, v.day, v.start, v.end, req.user.id).lastInsertRowid;
  res.status(201).json({ id });
});
function own(table, req) { // FR 14.4 only the creator edits / cancels
  const row = db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(req.params.id);
  if (!row || row.house_id !== U.hid(req)) throw U.notFound();
  if (row.created_by !== req.user.id) throw U.forbidden('Only the creator can change this');
  return row;
}
r.put('/entry-hours/:id', (req, res) => {
  const e = own('entry_hours', req), v = hoursInput(req.body);
  db.prepare('UPDATE entry_hours SET day=?, start_time=?, end_time=? WHERE id=?').run(v.day, v.start, v.end, e.id);
  res.json({ ok: true });
});
r.delete('/entry-hours/:id', (req, res) => { db.prepare('DELETE FROM entry_hours WHERE id=?').run(own('entry_hours', req).id); res.json({ ok: true }); });

// ---------------- guest visits ----------------
function guestInput(b) {
  if (!U.isDate(b.date) || !U.isTime(b.time)) throw U.bad('Date and time are required');
  return { name: U.need(b.guest_name, 'Guest name'), date: b.date, time: b.time };
}
r.post('/guest-visits', (req, res) => { // FR 14.2
  U.requireStudent(req);
  const h = U.hid(req), v = guestInput(req.body);
  const id = db.prepare('INSERT INTO guest_visits (house_id,guest_name,date,time,created_by) VALUES (?,?,?,?,?)').run(h, v.name, v.date, v.time, req.user.id).lastInsertRowid;
  res.status(201).json({ id });
});
r.put('/guest-visits/:id', (req, res) => {
  const g = own('guest_visits', req), v = guestInput(req.body);
  db.prepare('UPDATE guest_visits SET guest_name=?, date=?, time=? WHERE id=?').run(v.name, v.date, v.time, g.id);
  res.json({ ok: true });
});
r.delete('/guest-visits/:id', (req, res) => { db.prepare('DELETE FROM guest_visits WHERE id=?').run(own('guest_visits', req).id); res.json({ ok: true }); });

// ---------------- entry log ----------------
// FR 14.5 log entry (verified ID only), FR 14.6 flag entries outside the allowed hours
r.post('/entries', (req, res) => {
  U.requireStudent(req);
  const h = U.hid(req);
  const sid = db.prepare('SELECT status FROM student_ids WHERE user_id=?').get(req.user.id);
  if (!sid || sid.status !== 'verified') throw U.forbidden('Your student ID must be verified before you can log an entry');
  const date = req.body.date || U.today(), time = req.body.time || U.fmtTime(new Date());
  if (!U.isDate(date) || !U.isTime(time)) throw U.bad('Invalid date or time');
  const windows = db.prepare('SELECT * FROM entry_hours WHERE house_id=? AND day=?').all(h, dayName(date));
  const allowed = windows.some((w) => time >= w.start_time && time <= w.end_time);
  const id = db.prepare('INSERT INTO entry_log (house_id,user_id,date,time,unscheduled) VALUES (?,?,?,?,?)').run(h, req.user.id, date, time, allowed ? 0 : 1).lastInsertRowid;
  res.status(201).json({ id, unscheduled: !allowed });
});
r.get('/entries', (req, res) => {
  const h = U.hid(req);
  res.json(db.prepare('SELECT e.*, u.name FROM entry_log e JOIN users u ON u.id=e.user_id WHERE house_id=? ORDER BY date DESC, time DESC LIMIT 200').all(h));
});

module.exports = r;
