// Shared helpers: errors, dates, money, files, notifications, realtime hub, auth middleware.
const crypto = require('crypto');
const db = require('./db');

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const bad = (m) => new HttpError(400, m);
const forbidden = (m = 'You are not allowed to do this') => new HttpError(403, m);
const notFound = (m = 'Not found') => new HttpError(404, m);
const conflict = (m) => new HttpError(409, m);

// ---------- dates (all local server time, TZ defaults to Africa/Cairo) ----------
const pad = (n) => String(n).padStart(2, '0');
const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fmtTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const today = () => fmtDate(new Date());
const nowStr = (d = new Date()) => `${fmtDate(d)} ${fmtTime(d)}`;
const parseLocal = (s) => { // 'YYYY-MM-DD' or 'YYYY-MM-DD HH:MM'
  const [d, t = '00:00'] = String(s).replace('T', ' ').split(' ');
  const [y, m, dd] = d.split('-').map(Number); const [h, mi] = t.split(':').map(Number);
  return new Date(y, m - 1, dd, h || 0, mi || 0);
};
const addDays = (s, n) => { const d = parseLocal(s); d.setDate(d.getDate() + n); return fmtDate(d); };
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(parseLocal(s));
const isTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s || '');

// ---------- money ----------
const money = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const positive = (n, label = 'Amount') => {
  const v = Number(n);
  if (!isFinite(v) || v <= 0) throw bad(`${label} must be greater than zero`);
  return money(v);
};
function splitEqual(total, ids) {
  const cents = Math.round(total * 100), base = Math.floor(cents / ids.length), rem = cents - base * ids.length;
  return ids.map((id, i) => ({ user_id: id, amount: (base + (i < rem ? 1 : 0)) / 100 }));
}

// ---------- text ----------
const clean = (s, max = 2000) => String(s ?? '').trim().slice(0, max);
const need = (v, label) => { const s = clean(v); if (!s) throw bad(`${label} is required`); return s; };

// ---------- files (stored in the database) ----------
const SAFE_INLINE = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf']);
function saveFile(file, { maxMB, owner, house, kinds }) {
  if (!file || !file.data) throw bad('File is required');
  const buf = Buffer.from(String(file.data).replace(/^data:[^,]*,/, ''), 'base64');
  if (!buf.length) throw bad('File is empty');
  if (buf.length > maxMB * 1024 * 1024) throw bad(`File is larger than ${maxMB} MB`);
  const mime = clean(file.mime || 'application/octet-stream', 100);
  if (kinds === 'image-pdf' && !SAFE_INLINE.has(mime)) throw bad('Only images or PDF files are allowed');
  if (kinds === 'image' && !mime.startsWith('image/')) throw bad('Only image files are allowed');
  const r = db.prepare('INSERT INTO files (name, mime, size, data, owner_id, house_id) VALUES (?,?,?,?,?,?)')
    .run(clean(file.name || 'file', 120).replace(/[\\/]/g, '_'), mime, buf.length, buf, owner, house || null);
  return r.lastInsertRowid;
}

// ---------- realtime (Server-Sent Events) ----------
const clients = new Map(); // userId -> Set(res)
function addClient(uid, res) { if (!clients.has(uid)) clients.set(uid, new Set()); clients.get(uid).add(res); }
function removeClient(uid, res) { clients.get(uid)?.delete(res); }
function emit(userIds, event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const uid of new Set([].concat(userIds))) for (const res of clients.get(uid) || []) res.write(payload);
}

// ---------- households ----------
const memberIds = (hid) => db.prepare('SELECT user_id FROM memberships WHERE house_id=? AND active=1').all(hid).map((r) => r.user_id);
const members = (hid) => db.prepare(
  `SELECT u.id, u.name, u.email, u.phone, u.photo_file_id, u.room_number FROM memberships m JOIN users u ON u.id=m.user_id
   WHERE m.house_id=? AND m.active=1 ORDER BY u.id`).all(hid);
const adminIds = () => db.prepare("SELECT id FROM users WHERE role='admin'").all().map((r) => r.id);
const houseOfUser = (uid) => db.prepare('SELECT house_id FROM memberships WHERE user_id=? AND active=1').get(uid)?.house_id || null;
const userName = (id) => db.prepare('SELECT name FROM users WHERE id=?').get(id)?.name || '?';

/** Household of the request: a student's own house, or the admin's selected house (?hid=). */
function hid(req) {
  if (req.user.role === 'admin') {
    const h = Number(req.query.hid || req.body?.hid);
    if (!h) throw bad('Select a household first');
    if (!db.prepare('SELECT 1 FROM houses WHERE id=?').get(h)) throw notFound('Household not found');
    return h;
  }
  const h = houseOfUser(req.user.id);
  if (!h) throw forbidden('You are not assigned to a house group yet');
  return h;
}
const requireAdmin = (req) => { if (req.user.role !== 'admin') throw forbidden('Dorm admin only'); };
const requireStudent = (req) => { if (req.user.role !== 'student') throw forbidden('Students only'); };
const assertMember = (h, uid, label = 'User') => {
  if (!memberIds(h).includes(Number(uid))) throw bad(`${label} is not a member of this household`);
};

// ---------- notifications (FR 19) ----------
const NOTIFICATION_TYPES = ['bill', 'debt', 'payment', 'chore', 'complaint', 'reminder', 'supply', 'rule', 'visitor', 'poll', 'safety'];
const ALWAYS_ON = new Set(['safety']);
function notify(userIds, type, title, body = '', link = '') {
  const ins = db.prepare('INSERT INTO notifications (user_id, type, title, body, link) VALUES (?,?,?,?,?)');
  for (const uid of new Set([].concat(userIds).filter(Boolean))) {
    const pref = db.prepare('SELECT enabled FROM notification_prefs WHERE user_id=? AND type=?').get(uid, type);
    if (pref && !pref.enabled && !ALWAYS_ON.has(type)) continue;
    const r = ins.run(uid, type, title, body, link);
    emit(uid, 'notification', { id: r.lastInsertRowid, type, title, body, link });
  }
}

// ---------- auth ----------
const SECRET = process.env.SESSION_SECRET || 'dev-secret-change-me';
const b64 = (b) => Buffer.from(b).toString('base64url');
function signToken(uid, hours = 12) {
  const body = b64(JSON.stringify({ uid, exp: Date.now() + hours * 3600e3 }));
  return `${body}.${crypto.createHmac('sha256', SECRET).update(body).digest('base64url')}`;
}
function verifyToken(token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const good = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  try { const p = JSON.parse(Buffer.from(body, 'base64url')); return p.exp > Date.now() ? p : null; } catch { return null; }
}
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
function checkPassword(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  const h = crypto.scryptSync(pw, salt, 64);
  return crypto.timingSafeEqual(h, Buffer.from(hash, 'hex'));
}
function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const p = verifyToken(h.startsWith('Bearer ') ? h.slice(7) : req.query.token);
  const user = p && db.prepare('SELECT * FROM users WHERE id=?').get(p.uid);
  if (!user) return res.status(401).json({ error: 'Please log in' });
  req.user = user; next();
}
const publicUser = (u) => u && ({
  id: u.id, university_id: u.university_id, name: u.name, email: u.email, role: u.role, phone: u.phone,
  room_number: u.room_number, photo_file_id: u.photo_file_id, house_id: houseOfUser(u.id),
});

module.exports = {
  HttpError, bad, forbidden, notFound, conflict, today, nowStr, parseLocal, fmtDate, fmtTime, addDays, isDate, isTime,
  money, positive, splitEqual, clean, need, saveFile, SAFE_INLINE, addClient, removeClient, emit, memberIds, members,
  adminIds, houseOfUser, userName, hid, requireAdmin, requireStudent, assertMember, notify, NOTIFICATION_TYPES, ALWAYS_ON,
  signToken, verifyToken, hashPassword, checkPassword, auth, publicUser,
};
