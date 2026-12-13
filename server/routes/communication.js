// SS10 Communication Management — FR 17 (Manage Group) chat and FR 18 (Manage Voting) polls. Owner: Shada
const express = require('express');
const db = require('../db');
const U = require('../util');
const r = express.Router();

const chatHouse = (req) => { if (req.user.role === 'admin') throw U.forbidden('The group chat is for household members'); return U.hid(req); };

function msgView(m) {
  const f = m.file_id && db.prepare('SELECT id,name,mime,size FROM files WHERE id=?').get(m.file_id);
  return { id: m.id, house_id: m.house_id, user_id: m.user_id, user_name: U.userName(m.user_id), body: m.body, file: f || null, created_at: m.created_at };
}

// FR 17.5 history (with shared files)
r.get('/messages', (req, res) => {
  const h = chatHouse(req);
  const rows = db.prepare('SELECT * FROM messages WHERE house_id=? ORDER BY id DESC LIMIT 200').all(h).reverse();
  res.json(rows.map(msgView));
});

// FR 17.1 text, FR 17.2 files ≤ 10 MB, FR 17.3 real-time delivery to online members
r.post('/messages', (req, res) => {
  const h = chatHouse(req);
  const body = U.clean(req.body.body, 2000);
  if (!body && !req.body.file) throw U.bad('Write a message or attach a file');
  const fileId = req.body.file ? U.saveFile(req.body.file, { maxMB: 10, owner: req.user.id, house: h }) : null;
  const id = db.prepare('INSERT INTO messages (house_id,user_id,body,file_id) VALUES (?,?,?,?)').run(h, req.user.id, body || null, fileId).lastInsertRowid;
  const msg = msgView(db.prepare('SELECT * FROM messages WHERE id=?').get(id));
  U.emit(U.memberIds(h), 'message', msg);
  res.status(201).json(msg);
});

// FR 17.4 delete only your own messages
r.delete('/messages/:id', (req, res) => {
  const h = chatHouse(req);
  const m = db.prepare('SELECT * FROM messages WHERE id=?').get(req.params.id);
  if (!m || m.house_id !== h) throw U.notFound();
  if (m.user_id !== req.user.id) throw U.forbidden("You can't delete another member's message");
  db.transaction(() => {
    db.prepare('DELETE FROM messages WHERE id=?').run(m.id);
    if (m.file_id) db.prepare('DELETE FROM files WHERE id=?').run(m.file_id);
  })();
  U.emit(U.memberIds(h), 'message_deleted', { id: m.id });
  res.json({ ok: true });
});

// ---------------- polls ----------------
function closeIfDue(p) {                                    // FR 18.5 auto close at the deadline
  if (p.status === 'open' && p.deadline && p.deadline <= U.nowStr()) {
    db.prepare("UPDATE polls SET status='closed' WHERE id=?").run(p.id);
    U.notify(U.memberIds(p.house_id), 'poll', 'Poll closed', p.question, '#/polls');
    p.status = 'closed';
  }
  return p;
}
function pollView(p, uid) {
  closeIfDue(p);
  const options = db.prepare('SELECT * FROM poll_options WHERE poll_id=? ORDER BY id').all(p.id);
  const votes = db.prepare('SELECT option_id, COUNT(*) c FROM poll_votes WHERE poll_id=? GROUP BY option_id').all(p.id);
  const total = votes.reduce((a, v) => a + v.c, 0);
  const mine = db.prepare('SELECT option_id FROM poll_votes WHERE poll_id=? AND user_id=?').get(p.id, uid)?.option_id || null;
  const out = { ...p, creator_name: U.userName(p.creator_id), my_vote: mine, total_votes: total, can_close: p.status === 'open' && p.creator_id === uid };
  // FR 18.6 results are shown to everyone once the poll is closed
  out.options = options.map((o) => ({ id: o.id, text: o.text, votes: p.status === 'closed' ? (votes.find((v) => v.option_id === o.id)?.c || 0) : undefined }));
  if (p.status === 'closed') {
    const max = Math.max(0, ...out.options.map((o) => o.votes));
    out.winners = max > 0 ? out.options.filter((o) => o.votes === max).map((o) => o.text) : [];
  }
  return out;
}

r.get('/polls', (req, res) => {
  const h = chatHouse(req);
  res.json(db.prepare('SELECT * FROM polls WHERE house_id=? ORDER BY id DESC').all(h).map((p) => pollView(p, req.user.id)));
});

r.post('/polls', (req, res) => { // FR 18.1
  const h = chatHouse(req);
  const question = U.need(req.body.question, 'Question');
  const options = (req.body.options || []).map((o) => U.clean(o, 100)).filter(Boolean);
  if (options.length < 2) throw U.bad('A poll needs at least two options');
  if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) throw U.bad('Poll options must be different');
  let deadline = null;
  if (req.body.deadline) {
    deadline = String(req.body.deadline).replace('T', ' ').slice(0, 16);
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(deadline)) throw U.bad('Invalid deadline');
    if (deadline <= U.nowStr()) throw U.bad('The deadline must be in the future');
  }
  const id = db.transaction(() => {
    const pid = db.prepare('INSERT INTO polls (house_id,creator_id,question,deadline) VALUES (?,?,?,?)').run(h, req.user.id, question, deadline).lastInsertRowid;
    options.forEach((o) => db.prepare('INSERT INTO poll_options (poll_id,text) VALUES (?,?)').run(pid, o));
    return pid;
  })();
  U.notify(U.memberIds(h).filter((i) => i !== req.user.id), 'poll', 'New poll', question, '#/polls');
  U.emit(U.memberIds(h), 'poll', { id });
  res.status(201).json(pollView(db.prepare('SELECT * FROM polls WHERE id=?').get(id), req.user.id));
});

function getPoll(req, h) {
  const p = db.prepare('SELECT * FROM polls WHERE id=?').get(req.params.id);
  if (!p || p.house_id !== h) throw U.notFound();
  return closeIfDue(p);
}
// FR 18.2 vote, FR 18.3 change vote while open (one vote per member)
r.post('/polls/:id/vote', (req, res) => {
  const h = chatHouse(req), p = getPoll(req, h);
  if (p.status !== 'open') throw U.conflict('This poll is closed');
  if (!db.prepare('SELECT 1 FROM poll_options WHERE id=? AND poll_id=?').get(req.body.option_id, p.id)) throw U.bad('Choose one of the options');
  db.prepare('INSERT INTO poll_votes (poll_id,user_id,option_id) VALUES (?,?,?) ON CONFLICT(poll_id,user_id) DO UPDATE SET option_id=excluded.option_id')
    .run(p.id, req.user.id, req.body.option_id);
  res.json(pollView(p, req.user.id));
});
// FR 18.4 creator closes manually
r.post('/polls/:id/close', (req, res) => {
  const h = chatHouse(req), p = getPoll(req, h);
  if (p.creator_id !== req.user.id) throw U.forbidden('Only the poll creator can close it');
  if (p.status !== 'open') throw U.conflict('This poll is already closed');
  db.prepare("UPDATE polls SET status='closed' WHERE id=?").run(p.id);
  U.notify(U.memberIds(h), 'poll', 'Poll closed', p.question, '#/polls');
  res.json(pollView({ ...p, status: 'closed' }, req.user.id));
});

module.exports = r;
