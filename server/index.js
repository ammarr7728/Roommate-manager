process.env.TZ = process.env.TZ || 'Africa/Cairo';
const express = require('express');
const path = require('path');
const db = require('./db');
const U = require('./util');
const D = require('./debts');
const { runJobs } = require('./jobs');
const { seedIfEmpty } = require('./seed');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '25mb' }));
app.use((req, res, next) => { res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' }); next(); });

const api = express.Router();
const accounts = require('./routes/accounts');
api.get('/health', (req, res) => res.json({ ok: true, time: U.nowStr() }));
api.use(accounts.pub);                                 // register, login, forgot, reset
api.use(U.auth);                                       // everything below needs a valid login
api.use(accounts.priv);
for (const f of ['households', 'expenses', 'bills', 'payments', 'documents', 'household-mgmt', 'safety', 'access', 'rules', 'communication', 'notifications'])
  api.use(require(`./routes/${f}`));

// Real-time stream (chat messages, notifications, urgent alerts) — Server-Sent Events
api.get('/stream', (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  res.write('retry: 3000\n\n');
  U.addClient(req.user.id, res);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => { clearInterval(ping); U.removeClient(req.user.id, res); });
});

// Dashboard numbers for the home screen
api.get('/dashboard', (req, res) => {
  if (req.user.role === 'admin') {
    const c = (sql) => db.prepare(sql).get().c;
    return res.json({
      role: 'admin',
      houses: c('SELECT COUNT(*) c FROM houses'), students: c("SELECT COUNT(*) c FROM users WHERE role='student'"),
      unassigned: c("SELECT COUNT(*) c FROM users u WHERE role='student' AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.user_id=u.id AND m.active=1)"),
      openComplaints: c("SELECT COUNT(*) c FROM complaints WHERE status IN ('Open','Under Review')"),
      pendingVisitors: c("SELECT COUNT(*) c FROM visitors WHERE status='pending'"),
      openIncidents: c("SELECT COUNT(*) c FROM incidents WHERE status!='Resolved'"),
      pendingIds: c("SELECT COUNT(*) c FROM student_ids WHERE status='pending'"),
      overdueBills: c("SELECT COUNT(*) c FROM bills WHERE status='pending' AND due_date < date('now','localtime')"),
    });
  }
  const h = U.houseOfUser(req.user.id);
  if (!h) return res.json({ role: 'student', house: null });
  res.json({
    role: 'student', house: db.prepare('SELECT * FROM houses WHERE id=?').get(h),
    balances: D.balances(h, req.user.id),
    upcomingBills: db.prepare("SELECT * FROM bills WHERE house_id=? AND status='pending' ORDER BY due_date LIMIT 3").all(h),
    myRoutines: db.prepare("SELECT * FROM routines WHERE house_id=? AND assigned_id=? AND status='Pending' ORDER BY due_at LIMIT 4").all(h, req.user.id),
    lowStock: db.prepare('SELECT * FROM supplies WHERE house_id=? AND quantity < threshold').all(h),
    openPolls: db.prepare("SELECT COUNT(*) c FROM polls WHERE house_id=? AND status='open'").get(h).c,
    pendingPayments: db.prepare("SELECT COUNT(*) c FROM payments WHERE receiver_id=? AND status='pending'").get(req.user.id).c,
    unread: db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND read=0').get(req.user.id).c,
  });
});

// Run the background jobs right now (used in the demo video to show reminders instantly)
api.post('/admin/run-jobs', (req, res) => { U.requireAdmin(req); res.json(runJobs()); });

api.use((req, res) => res.status(404).json({ error: 'Not found' }));
app.use('/api', api);

app.use(express.static(path.join(__dirname, '..', 'public')));
app.use((err, req, res, next) => { // one place that turns errors into JSON
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'File is too large' });
  if (err instanceof U.HttpError) return res.status(err.status).json({ error: err.message, ...(err.extra || {}) });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid request' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server' });
});

seedIfEmpty();
const PORT = process.env.PORT || 3000;
if (require.main === module) {
  app.listen(PORT, () => console.log(`Roommate Manager running on http://localhost:${PORT}`));
  setInterval(() => { try { runJobs(); } catch (e) { console.error('job error', e); } }, 30000);
}
module.exports = app;
