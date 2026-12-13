// Database layer: SQLite (file based). Schema follows the class diagrams of PM1.
const { DatabaseSync } = require('node:sqlite'); // built into Node 22.5+ (no native build needed)
const fs = require('fs');
const path = require('path');

const dbPath = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'roommate.db');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
const raw = new DatabaseSync(dbPath);
raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

// Tiny adapter so the rest of the code can use the familiar prepare/run/get/all/transaction API.
const clean = (a) => a.map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v));
const db = {
  exec: (sql) => raw.exec(sql),
  pragma: (p) => raw.exec(`PRAGMA ${p}`),
  prepare(sql) {
    const st = raw.prepare(sql);
    return {
      run: (...a) => { const r = st.run(...clean(a)); return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) }; },
      get: (...a) => st.get(...clean(a)),
      all: (...a) => st.all(...clean(a)),
    };
  },
  transaction: (fn) => (...args) => {
    if (raw.isTransaction) return fn(...args);
    raw.exec('BEGIN');
    try { const r = fn(...args); raw.exec('COMMIT'); return r; } catch (e) { raw.exec('ROLLBACK'); throw e; }
  },
};

db.exec(`
-- SS1 Accounts
CREATE TABLE IF NOT EXISTS residents (university_id TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY, name TEXT, mime TEXT, size INTEGER, data BLOB,
  owner_id INTEGER, house_id INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, university_id TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('student','admin')),
  phone TEXT, photo_file_id INTEGER, room_number TEXT,
  failed_attempts INTEGER DEFAULT 0, locked_until INTEGER DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS reset_tokens (
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at INTEGER NOT NULL, used INTEGER DEFAULT 0);

-- SS2 Households
CREATE TABLE IF NOT EXISTS houses (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, apartment_no TEXT NOT NULL,
  capacity INTEGER NOT NULL CHECK (capacity > 0), created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS memberships (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), house_id INTEGER NOT NULL REFERENCES houses(id),
  active INTEGER DEFAULT 1, joined_at TEXT DEFAULT CURRENT_TIMESTAMP, left_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_membership ON memberships(user_id) WHERE active = 1;
CREATE TABLE IF NOT EXISTS complaints (
  id INTEGER PRIMARY KEY, house_id INTEGER NOT NULL, reporter_id INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('roommate','item')),
  against_user_id INTEGER, rule_id INTEGER, item_name TEXT, description TEXT NOT NULL,
  status TEXT DEFAULT 'Open', response TEXT, penalty_requested INTEGER DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT);

-- SS3 Expenses / SS5 Payments: expenses and shared bills both create debts
CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY, house_id INTEGER NOT NULL, payer_id INTEGER NOT NULL, created_by INTEGER NOT NULL,
  amount REAL NOT NULL, category TEXT NOT NULL, date TEXT NOT NULL, note TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS expense_shares (
  expense_id INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE, user_id INTEGER NOT NULL, share REAL NOT NULL,
  PRIMARY KEY (expense_id, user_id));
CREATE TABLE IF NOT EXISTS shared_bills (
  id INTEGER PRIMARY KEY, house_id INTEGER NOT NULL, creator_id INTEGER NOT NULL, title TEXT NOT NULL,
  amount REAL NOT NULL, due_date TEXT NOT NULL, split_mode TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS shared_bill_shares (
  bill_id INTEGER NOT NULL REFERENCES shared_bills(id) ON DELETE CASCADE, user_id INTEGER NOT NULL, share REAL NOT NULL,
  PRIMARY KEY (bill_id, user_id));
CREATE TABLE IF NOT EXISTS debts (
  id INTEGER PRIMARY KEY, house_id INTEGER NOT NULL, source_type TEXT NOT NULL CHECK (source_type IN ('expense','bill')),
  source_id INTEGER NOT NULL, debtor_id INTEGER NOT NULL, creditor_id INTEGER NOT NULL,
  amount REAL NOT NULL, remaining REAL NOT NULL, status TEXT DEFAULT 'open', last_alert TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY, debt_id INTEGER NOT NULL REFERENCES debts(id) ON DELETE CASCADE,
  payer_id INTEGER NOT NULL, receiver_id INTEGER NOT NULL, amount REAL NOT NULL, date TEXT NOT NULL,
  status TEXT DEFAULT 'pending', created_at TEXT DEFAULT CURRENT_TIMESTAMP, decided_at TEXT);

-- SS4 Bills (house admin)
CREATE TABLE IF NOT EXISTS bills (
  id INTEGER PRIMARY KEY, house_id INTEGER NOT NULL, type TEXT NOT NULL, amount REAL NOT NULL, due_date TEXT NOT NULL,
  note TEXT, status TEXT DEFAULT 'pending', paid_at TEXT, created_by INTEGER,
  reminder_sent INTEGER DEFAULT 0, overdue_sent INTEGER DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP);

-- SS6 Documents
CREATE TABLE IF NOT EXISTS receipts (
  id INTEGER PRIMARY KEY, house_id INTEGER NOT NULL, file_id INTEGER NOT NULL, uploader_id INTEGER NOT NULL,
  shared_bill_id INTEGER, note TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);

-- SS7 Household management
CREATE TABLE IF NOT EXISTS supplies (
  id INTEGER PRIMARY KEY, house_id INTEGER NOT NULL, name TEXT NOT NULL, quantity REAL NOT NULL DEFAULT 0,
  unit TEXT DEFAULT 'pcs', category TEXT NOT NULL, threshold REAL DEFAULT 1, low_notified INTEGER DEFAULT 0,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS routines (
  id INTEGER PRIMARY KEY, house_id INTEGER NOT NULL, task TEXT NOT NULL,
  frequency TEXT NOT NULL CHECK (frequency IN ('daily','weekly','monthly')),
  assigned_id INTEGER NOT NULL, rotation INTEGER DEFAULT 0, status TEXT DEFAULT 'Pending',
  due_at TEXT NOT NULL, last_completed_at TEXT, overdue_sent INTEGER DEFAULT 0, created_by INTEGER);
CREATE TABLE IF NOT EXISTS routine_log (
  id INTEGER PRIMARY KEY, routine_id INTEGER NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL, completed_at TEXT NOT NULL);

-- SS8 Access
CREATE TABLE IF NOT EXISTS student_ids (
  user_id INTEGER PRIMARY KEY, number TEXT UNIQUE NOT NULL, photo_file_id INTEGER,
  status TEXT DEFAULT 'pending', reviewed_by INTEGER, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS entry_hours (
  id INTEGER PRIMARY KEY, house_id INTEGER NOT NULL, day TEXT NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL,
  created_by INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS guest_visits (
  id INTEGER PRIMARY KEY, house_id INTEGER NOT NULL, guest_name TEXT NOT NULL, date TEXT NOT NULL, time TEXT NOT NULL,
  created_by INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS entry_log (
  id INTEGER PRIMARY KEY, house_id INTEGER NOT NULL, user_id INTEGER NOT NULL, date TEXT NOT NULL, time TEXT NOT NULL,
  unscheduled INTEGER DEFAULT 0);

-- SS9 Rules
CREATE TABLE IF NOT EXISTS rules (
  id INTEGER PRIMARY KEY, house_id INTEGER NOT NULL, title TEXT NOT NULL, description TEXT, category TEXT DEFAULT 'other',
  penalty_desc TEXT, penalty_points INTEGER DEFAULT 0, created_by INTEGER NOT NULL, active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS violations (
  id INTEGER PRIMARY KEY, house_id INTEGER NOT NULL, rule_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
  recorded_by INTEGER NOT NULL, date TEXT NOT NULL, note TEXT, status TEXT DEFAULT 'pending', complaint_id INTEGER);
CREATE TABLE IF NOT EXISTS rewards (
  id INTEGER PRIMARY KEY, house_id INTEGER NOT NULL, user_id INTEGER NOT NULL, given_by INTEGER NOT NULL,
  description TEXT NOT NULL, date TEXT NOT NULL);

-- SS10 Communication
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY, house_id INTEGER NOT NULL, user_id INTEGER NOT NULL, body TEXT, file_id INTEGER,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS polls (
  id INTEGER PRIMARY KEY, house_id INTEGER NOT NULL, creator_id INTEGER NOT NULL, question TEXT NOT NULL,
  deadline TEXT, status TEXT DEFAULT 'open', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS poll_options (
  id INTEGER PRIMARY KEY, poll_id INTEGER NOT NULL REFERENCES polls(id) ON DELETE CASCADE, text TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS poll_votes (
  poll_id INTEGER NOT NULL REFERENCES polls(id) ON DELETE CASCADE, user_id INTEGER NOT NULL, option_id INTEGER NOT NULL,
  PRIMARY KEY (poll_id, user_id));

-- SS11 Notifications
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, type TEXT NOT NULL, title TEXT NOT NULL, body TEXT, link TEXT,
  read INTEGER DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS notification_prefs (
  user_id INTEGER NOT NULL, type TEXT NOT NULL, enabled INTEGER NOT NULL, PRIMARY KEY (user_id, type));
CREATE TABLE IF NOT EXISTS reminders (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, title TEXT NOT NULL, remind_at TEXT NOT NULL,
  status TEXT DEFAULT 'pending', created_at TEXT DEFAULT CURRENT_TIMESTAMP);

-- SS12 Visitors & Safety
CREATE TABLE IF NOT EXISTS visitors (
  id INTEGER PRIMARY KEY, house_id INTEGER NOT NULL, host_id INTEGER NOT NULL, visitor_name TEXT NOT NULL, date TEXT NOT NULL,
  arrive_time TEXT NOT NULL, depart_time TEXT NOT NULL, status TEXT DEFAULT 'pending', reason TEXT,
  checkin_at TEXT, checkout_at TEXT, overstay INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS incidents (
  id INTEGER PRIMARY KEY, house_id INTEGER NOT NULL, reporter_id INTEGER NOT NULL, type TEXT NOT NULL, description TEXT,
  room TEXT, status TEXT DEFAULT 'Open', response TEXT, sos INTEGER DEFAULT 0, details TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS emergency_contacts (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL, relationship TEXT NOT NULL);
`);

module.exports = db;
