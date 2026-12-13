// SS11 Notifications — FR 19 (Manage Notifications) and FR 20 (Manage Reminders). Owner: Shada
const express = require('express');
const db = require('../db');
const U = require('../util');
const r = express.Router();

// FR 19.3 list
r.get('/notifications', (req, res) => {
  const rows = db.prepare('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 100').all(req.user.id);
  res.json({ unread: rows.filter((n) => !n.read).length, items: rows });
});
r.post('/notifications/read-all', (req, res) => { db.prepare('UPDATE notifications SET read=1 WHERE user_id=?').run(req.user.id); res.json({ ok: true }); });
// FR 19.4 mark one as read
r.post('/notifications/:id/read', (req, res) => {
  if (!db.prepare('UPDATE notifications SET read=1 WHERE id=? AND user_id=?').run(req.params.id, req.user.id).changes) throw U.notFound();
  res.json({ ok: true });
});

// FR 19.5 choose which types to receive (safety alerts can't be turned off)
r.get('/notification-prefs', (req, res) => {
  const saved = Object.fromEntries(db.prepare('SELECT type, enabled FROM notification_prefs WHERE user_id=?').all(req.user.id).map((p) => [p.type, !!p.enabled]));
  res.json(U.NOTIFICATION_TYPES.map((t) => ({ type: t, enabled: saved[t] ?? true, locked: U.ALWAYS_ON.has(t) })));
});
r.put('/notification-prefs', (req, res) => {
  const up = db.prepare('INSERT INTO notification_prefs (user_id,type,enabled) VALUES (?,?,?) ON CONFLICT(user_id,type) DO UPDATE SET enabled=excluded.enabled');
  db.transaction(() => {
    for (const [type, enabled] of Object.entries(req.body || {})) {
      if (!U.NOTIFICATION_TYPES.includes(type) || U.ALWAYS_ON.has(type)) continue;
      up.run(req.user.id, type, enabled ? 1 : 0);
    }
  })();
  res.json({ ok: true });
});

// ---------------- reminders ----------------
const remindAt = (v) => {
  const s = String(v || '').replace('T', ' ').slice(0, 16);
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(s)) throw U.bad('Date and time are required');
  if (s <= U.nowStr()) throw U.bad('The reminder time cannot be in the past'); // FR 20.1
  return s;
};
r.get('/reminders', (req, res) => res.json(db.prepare('SELECT * FROM reminders WHERE user_id=? ORDER BY remind_at').all(req.user.id)));
r.post('/reminders', (req, res) => {
  const id = db.prepare('INSERT INTO reminders (user_id,title,remind_at) VALUES (?,?,?)').run(req.user.id, U.need(req.body.title, 'Title'), remindAt(req.body.remind_at)).lastInsertRowid;
  res.status(201).json(db.prepare('SELECT * FROM reminders WHERE id=?').get(id));
});
const mine = (req) => {
  const x = db.prepare('SELECT * FROM reminders WHERE id=? AND user_id=?').get(req.params.id, req.user.id);
  if (!x) throw U.notFound(); // FR 20.2 only your own
  return x;
};
r.put('/reminders/:id', (req, res) => {
  const x = mine(req);
  db.prepare("UPDATE reminders SET title=?, remind_at=?, status='pending' WHERE id=?").run(U.need(req.body.title ?? x.title, 'Title'), remindAt(req.body.remind_at ?? x.remind_at), x.id);
  res.json(db.prepare('SELECT * FROM reminders WHERE id=?').get(x.id));
});
r.delete('/reminders/:id', (req, res) => { db.prepare('DELETE FROM reminders WHERE id=?').run(mine(req).id); res.json({ ok: true }); });
// FR 20.5 snooze → sent again at the chosen time (default 10 minutes)
r.post('/reminders/:id/snooze', (req, res) => {
  const x = mine(req);
  const minutes = Number(req.body.minutes || 10);
  if (!isFinite(minutes) || minutes < 1 || minutes > 7 * 24 * 60) throw U.bad('Snooze must be between 1 minute and 7 days');
  const at = U.nowStr(new Date(Date.now() + minutes * 60000));
  db.prepare("UPDATE reminders SET remind_at=?, status='pending' WHERE id=?").run(at, x.id);
  res.json(db.prepare('SELECT * FROM reminders WHERE id=?').get(x.id));
});

module.exports = r;
