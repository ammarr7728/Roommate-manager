// SS1 Accounts Management — FR 1 (Manage Authentication) and FR 2 (Manage Profile). Owner: Sondos
const crypto = require('crypto');
const express = require('express');
const db = require('../db');
const U = require('../util');

const pub = express.Router();   // no login needed
const priv = express.Router();  // login needed

const MAX_ATTEMPTS = 5, LOCK_MIN = 15, RESET_MIN = 30;
const strongEnough = (pw) => typeof pw === 'string' && pw.length >= 8 && /[A-Za-z]/.test(pw) && /\d/.test(pw);

// FR 1.1 register — only IDs listed in the dorm residents list are accepted
pub.post('/auth/register', (req, res) => {
  const university_id = U.need(req.body.university_id, 'University ID');
  const name = U.need(req.body.name, 'Name');
  const email = U.need(req.body.email, 'Email').toLowerCase();
  const password = req.body.password;
  if (!/^[^@\s]+@aiu\.edu\.eg$/.test(email)) throw U.bad('Use your university email (@aiu.edu.eg)');
  if (!strongEnough(password)) throw U.bad('Password must be at least 8 characters with letters and digits');
  if (!db.prepare('SELECT 1 FROM residents WHERE university_id=?').get(university_id))
    throw U.bad('This university ID is not in the dorm residents list');
  if (db.prepare('SELECT 1 FROM users WHERE university_id=? OR email=?').get(university_id, email))
    throw U.conflict('An account with this university ID or email already exists');
  const r = db.prepare('INSERT INTO users (university_id,name,email,password_hash,role) VALUES (?,?,?,?,?)')
    .run(university_id, name, email, U.hashPassword(password), 'student');
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(r.lastInsertRowid);
  res.status(201).json({ token: U.signToken(user.id), user: U.publicUser(user) });
});

// FR 1.2 login + FR 1.4 lock for 15 min after 5 failed attempts
pub.post('/auth/login', (req, res) => {
  const email = U.clean(req.body.email).toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if (user && user.locked_until > Date.now()) {
    const mins = Math.ceil((user.locked_until - Date.now()) / 60000);
    throw new U.HttpError(423, `Account locked after too many failed attempts. Try again in ${mins} minute(s).`);
  }
  if (!user || !U.checkPassword(String(req.body.password || ''), user.password_hash)) {
    if (user) {
      const n = user.failed_attempts + 1;
      if (n >= MAX_ATTEMPTS) {
        db.prepare('UPDATE users SET failed_attempts=0, locked_until=? WHERE id=?').run(Date.now() + LOCK_MIN * 60000, user.id);
        throw new U.HttpError(423, `Account locked for ${LOCK_MIN} minutes after ${MAX_ATTEMPTS} failed attempts.`);
      }
      db.prepare('UPDATE users SET failed_attempts=? WHERE id=?').run(n, user.id);
    }
    throw new U.HttpError(401, 'Wrong email or password');
  }
  db.prepare('UPDATE users SET failed_attempts=0, locked_until=0 WHERE id=?').run(user.id);
  res.json({ token: U.signToken(user.id), user: U.publicUser(user), home: user.role === 'admin' ? 'admin' : 'student' });
});

priv.post('/auth/logout', (req, res) => res.json({ ok: true })); // tokens are stateless; client discards it

// FR 1.3 forgot / reset password (link valid 30 minutes). The link is only returned in the response when DEMO_MODE=true (local demos); otherwise it is only written to the server log.
pub.post('/auth/forgot', (req, res) => {
  const email = U.clean(req.body.email).toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  const out = { ok: true, message: 'If this email is registered, a reset link was sent.' };
  if (user) {
    const token = crypto.randomBytes(24).toString('hex');
    db.prepare('INSERT INTO reset_tokens (token,user_id,expires_at) VALUES (?,?,?)').run(token, user.id, Date.now() + RESET_MIN * 60000);
    const link = `/#/reset/${token}`;
    console.log(`[mail] password reset link for ${email}: ${link}`);
    if (process.env.DEMO_MODE === 'true') out.demo_link = link; // never enable on a public site: it hands out reset links
  }
  res.json(out);
});
pub.post('/auth/reset', (req, res) => {
  const t = db.prepare('SELECT * FROM reset_tokens WHERE token=?').get(String(req.body.token || ''));
  if (!t || t.used || t.expires_at < Date.now()) throw U.bad('This reset link is invalid or expired');
  if (!strongEnough(req.body.password)) throw U.bad('Password must be at least 8 characters with letters and digits');
  db.prepare('UPDATE users SET password_hash=?, failed_attempts=0, locked_until=0 WHERE id=?').run(U.hashPassword(req.body.password), t.user_id);
  db.prepare('UPDATE reset_tokens SET used=1 WHERE token=?').run(t.token);
  res.json({ ok: true });
});

// FR 2.1 view profile
priv.get('/me', (req, res) => {
  const u = U.publicUser(req.user);
  const h = u.house_id && db.prepare('SELECT id,name,apartment_no FROM houses WHERE id=?').get(u.house_id);
  res.json({ ...u, house: h || null });
});

// FR 2.2 edit name / phone / photo, FR 2.3 university ID and email are read-only
priv.put('/me', (req, res) => {
  const b = req.body;
  if ((b.university_id !== undefined && b.university_id !== req.user.university_id) ||
      (b.email !== undefined && String(b.email).toLowerCase() !== req.user.email))
    throw U.bad('University ID and university email cannot be changed');
  const name = b.name !== undefined ? U.need(b.name, 'Name') : req.user.name;
  const phone = b.phone !== undefined ? U.clean(b.phone, 20) : req.user.phone;
  if (phone && !/^[0-9+\- ]{7,20}$/.test(phone)) throw U.bad('Invalid phone number');
  let photo = req.user.photo_file_id;
  if (b.photo) photo = U.saveFile(b.photo, { maxMB: 3, owner: req.user.id, kinds: 'image' });
  db.prepare('UPDATE users SET name=?, phone=?, photo_file_id=? WHERE id=?').run(name, phone, photo, req.user.id);
  res.json(U.publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id)));
});

// FR 2.4 change password (current one required)
priv.post('/me/password', (req, res) => {
  if (!U.checkPassword(String(req.body.current || ''), req.user.password_hash)) throw U.bad('Current password is wrong');
  if (!strongEnough(req.body.password)) throw U.bad('New password must be at least 8 characters with letters and digits');
  db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(U.hashPassword(req.body.password), req.user.id);
  res.json({ ok: true });
});

module.exports = { pub, priv };
