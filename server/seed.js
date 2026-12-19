// Demo data. Runs automatically on an empty database. `npm run seed:reset` wipes and re-seeds.
const db = require('./db');
const U = require('./util');
const D = require('./debts');

// Demo passwords: set ADMIN_PASSWORD / STUDENT_PASSWORD in the environment (see render.yaml). The defaults are for local use only.
const PW_STUDENT = process.env.STUDENT_PASSWORD || 'Student@123', PW_ADMIN = process.env.ADMIN_PASSWORD || 'Admin@123';

function seed() {
  const t = U.today(), d = (n) => U.addDays(t, n);
  const hp = U.hashPassword;

  const residents = [
    ['24100564', 'Sondos Ali'], ['24100572', 'Abdurahman Mohmmed'], ['24100585', 'Ammar Moustafa'],
    ['24100509', 'Aya Ali'], ['24100519', 'Jana Abdelal'], ['24100565', 'Shada Shabaan'],
    ['24100611', 'Nour Hassan'], ['24100620', 'Salma Ehab'], ['24100621', 'Mariam Samir'], ['24100622', 'Omar Tarek'],
  ];
  residents.forEach(([id, name]) => db.prepare('INSERT INTO residents VALUES (?,?)').run(id, name));

  const addUser = (uid, name, email, role, pw, extra = {}) => db.prepare(
    'INSERT INTO users (university_id,name,email,password_hash,role,phone,room_number) VALUES (?,?,?,?,?,?,?)')
    .run(uid, name, email, hp(pw), role, extra.phone || null, extra.room || null).lastInsertRowid;
  const admin = addUser('ADMIN001', 'Dorm Admin', 'admin@aiu.edu.eg', 'admin', PW_ADMIN, { phone: '01000000000' });
  const sondos = addUser('24100564', 'Sondos Ali', 'sondos.ali.2025@aiu.edu.eg', 'student', PW_STUDENT, { phone: '01011111111', room: 'B1' });
  const abdo = addUser('24100572', 'Abdurahman Mohmmed', 'abdurahman.mohmmed.2025@aiu.edu.eg', 'student', PW_STUDENT, { phone: '01022222222', room: 'A1' });
  const ammar = addUser('24100585', 'Ammar Moustafa', 'ammar.moustafa.2025@aiu.edu.eg', 'student', PW_STUDENT, { phone: '01033333333', room: 'A2' });
  const aya = addUser('24100509', 'Aya Ali', 'aya.ali.2025@aiu.edu.eg', 'student', PW_STUDENT, { phone: '01044444444', room: 'A3' });
  const jana = addUser('24100519', 'Jana Abdelal', 'jana.abdelal.2025@aiu.edu.eg', 'student', PW_STUDENT, { phone: '01055555555', room: 'A4' });
  const shada = addUser('24100565', 'Shada Shabaan', 'shada.shabaan.2025@aiu.edu.eg', 'student', PW_STUDENT, { phone: '01066666666', room: 'B2' });
  addUser('24100611', 'Nour Hassan', 'nour.hassan.2025@aiu.edu.eg', 'student', PW_STUDENT, { phone: '01077777777' }); // not assigned yet

  const house = (n, apt, cap) => db.prepare('INSERT INTO houses (name,apartment_no,capacity,created_by) VALUES (?,?,?,?)').run(n, apt, cap, admin).lastInsertRowid;
  const A = house('Palm House', '12A', 4), B = house('Olive House', '7B', 3);
  [[A, abdo], [A, ammar], [A, aya], [A, jana], [B, sondos], [B, shada]].forEach(([h, u]) =>
    db.prepare('INSERT INTO memberships (user_id,house_id) VALUES (?,?)').run(u, h));

  // rules (needed by complaints)
  const rule = (h, title, desc, cat, pd, pp, by) => db.prepare('INSERT INTO rules (house_id,title,description,category,penalty_desc,penalty_points,created_by) VALUES (?,?,?,?,?,?,?)').run(h, title, desc, cat, pd, pp, by).lastInsertRowid;
  const rQuiet = rule(A, 'Quiet hours 11 PM - 7 AM', 'No loud music or calls in the common areas at night.', 'noise', 'Clean the kitchen for a week', 3, ammar);
  rule(A, 'Wash your dishes the same day', 'Dishes must not stay in the sink overnight.', 'kitchen', 'Take out the trash twice', 2, abdo);
  rule(A, 'Guests must leave by midnight', 'Tell your roommates before inviting guests.', 'guests', '', 0, jana);
  rule(B, 'No shoes inside the apartment', 'Keep shoes on the rack at the door.', 'cleaning', 'Mop the floor', 2, sondos);

  // expenses + debts (equal split)
  const expense = (h, payer, creator, amount, cat, date, ids, note = '') => {
    const id = db.prepare('INSERT INTO expenses (house_id,payer_id,created_by,amount,category,date,note) VALUES (?,?,?,?,?,?,?)').run(h, payer, creator, amount, cat, date, note).lastInsertRowid;
    const shares = U.splitEqual(amount, ids);
    shares.forEach((s) => db.prepare('INSERT INTO expense_shares VALUES (?,?,?)').run(id, s.user_id, s.amount));
    D.createDebts(h, 'expense', id, payer, shares, `expense "${cat}"`);
    return id;
  };
  expense(A, ammar, ammar, 480, 'groceries', d(-6), [abdo, ammar, aya, jana], 'Weekly shopping');
  expense(A, abdo, abdo, 200, 'cleaning', d(-3), [abdo, ammar, aya, jana], 'Cleaning products');
  expense(B, shada, shada, 150, 'food', d(-2), [sondos, shada], 'Pizza night');

  // shared bill with custom split + a partly paid debt
  const sb = db.prepare('INSERT INTO shared_bills (house_id,creator_id,title,amount,due_date,split_mode) VALUES (?,?,?,?,?,?)').run(A, ammar, 'Internet router replacement', 600, d(1), 'custom').lastInsertRowid;
  const sh = [{ user_id: abdo, amount: 200 }, { user_id: aya, amount: 200 }, { user_id: jana, amount: 100 }, { user_id: ammar, amount: 100 }];
  sh.forEach((s) => db.prepare('INSERT INTO shared_bill_shares VALUES (?,?,?)').run(sb, s.user_id, s.amount));
  D.createDebts(A, 'bill', sb, ammar, sh, '"Internet router replacement"');
  const dj = db.prepare("SELECT id FROM debts WHERE source_type='bill' AND source_id=? AND debtor_id=?").get(sb, jana).id;
  db.prepare("INSERT INTO payments (debt_id,payer_id,receiver_id,amount,date,status) VALUES (?,?,?,?,?, 'pending')").run(dj, jana, ammar, 100, t);

  // admin bills
  const bill = (h, type, amount, due) => db.prepare('INSERT INTO bills (house_id,type,amount,due_date,created_by) VALUES (?,?,?,?,?)').run(h, type, amount, due, admin);
  bill(A, 'rent', 4000, d(10)); bill(A, 'electricity', 520.5, d(2)); bill(A, 'water', 130, d(-3)); bill(B, 'rent', 3000, d(12)); bill(B, 'internet', 350, d(4));

  // supplies, routines
  const supply = (h, n, q, c, th) => db.prepare('INSERT INTO supplies (house_id,name,quantity,unit,category,threshold) VALUES (?,?,?,?,?,?)').run(h, n, q, 'pcs', c, th);
  supply(A, 'Dish soap', 1, 'kitchen', 2).changes; supply(A, 'Toilet paper', 8, 'bathroom', 3); supply(A, 'Rice', 3, 'food', 1); supply(B, 'Trash bags', 10, 'cleaning', 4);
  db.prepare('UPDATE supplies SET low_notified=1 WHERE name=?').run('Dish soap');
  const routine = (h, task, freq, who, rot, due) => db.prepare('INSERT INTO routines (house_id,task,frequency,assigned_id,rotation,due_at,created_by) VALUES (?,?,?,?,?,?,?)').run(h, task, freq, who, rot, due, who);
  routine(A, 'Take out the trash', 'daily', ammar, 1, `${t} 21:00`); routine(A, 'Clean the bathroom', 'weekly', aya, 1, `${d(3)} 18:00`);
  routine(A, 'Deep-clean the kitchen', 'weekly', abdo, 0, `${d(-1)} 18:00`); routine(B, 'Vacuum the living room', 'weekly', sondos, 1, `${d(2)} 17:00`);

  // access
  const sid = (u, n, st) => db.prepare('INSERT INTO student_ids (user_id,number,status,reviewed_by) VALUES (?,?,?,?)').run(u, n, st, st === 'verified' ? admin : null);
  sid(ammar, '2410585', 'verified'); sid(aya, '2410509', 'pending'); sid(shada, '2410565', 'verified');
  ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Sunday'].forEach((day) => db.prepare('INSERT INTO entry_hours (house_id,day,start_time,end_time,created_by) VALUES (?,?,?,?,?)').run(A, day, '06:00', '23:30', ammar));
  db.prepare('INSERT INTO guest_visits (house_id,guest_name,date,time,created_by) VALUES (?,?,?,?,?)').run(A, 'Hana (Aya\'s cousin)', d(2), '17:30', aya);

  // visitors, emergency contacts
  db.prepare('INSERT INTO visitors (house_id,host_id,visitor_name,date,arrive_time,depart_time,status) VALUES (?,?,?,?,?,?,?)').run(A, aya, 'Hana Mostafa', d(2), '17:00', '20:00', 'pending');
  db.prepare("INSERT INTO visitors (house_id,host_id,visitor_name,date,arrive_time,depart_time,status,reason) VALUES (?,?,?,?,?,?, 'approved', 'OK')").run(A, ammar, 'Karim Ahmed', t, '12:00', '23:00');
  db.prepare('INSERT INTO emergency_contacts (user_id,name,phone,relationship) VALUES (?,?,?,?)').run(aya, 'Mona Ali', '01099998888', 'Mother');
  db.prepare('INSERT INTO emergency_contacts (user_id,name,phone,relationship) VALUES (?,?,?,?)').run(sondos, 'Mr. Ali', '01088887777', 'Father');

  // complaint
  db.prepare('INSERT INTO complaints (house_id,reporter_id,kind,against_user_id,rule_id,description) VALUES (?,?,?,?,?,?)').run(A, jana, 'roommate', abdo, rQuiet, 'Loud music after midnight on Tuesday.');

  // chat + poll
  const msg = (h, u, b) => db.prepare('INSERT INTO messages (house_id,user_id,body) VALUES (?,?,?)').run(h, u, b);
  msg(A, ammar, 'Welcome to the Palm House chat! Remember the electricity bill is due soon.'); msg(A, aya, 'Thanks Ammar, I will pay my share today 👍'); msg(A, jana, 'Can we agree on cleaning days? I made a poll.');
  const poll = db.prepare('INSERT INTO polls (house_id,creator_id,question,deadline) VALUES (?,?,?,?)').run(A, jana, 'Which day should be the weekly cleaning day?', `${d(3)} 20:00`).lastInsertRowid;
  const opts = ['Friday', 'Saturday', 'Sunday'].map((o) => db.prepare('INSERT INTO poll_options (poll_id,text) VALUES (?,?)').run(poll, o).lastInsertRowid);
  db.prepare('INSERT INTO poll_votes VALUES (?,?,?)').run(poll, jana, opts[0]); db.prepare('INSERT INTO poll_votes VALUES (?,?,?)').run(poll, aya, opts[1]);

  // a reminder for Shada
  db.prepare('INSERT INTO reminders (user_id,title,remind_at) VALUES (?,?,?)').run(shada, 'Submit the Software Engineering bonus', `${d(1)} 09:00`);
}

function seedIfEmpty() {
  if (db.prepare('SELECT COUNT(*) c FROM users').get().c === 0) db.transaction(seed)();
}

if (require.main === module) {
  if (process.argv.includes('--reset')) {
    db.pragma('foreign_keys = OFF');
    for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all()) db.exec(`DELETE FROM ${name}`);
    db.pragma('foreign_keys = ON');
  }
  seedIfEmpty();
  console.log('Seeded. See DEMO_ACCOUNTS.private.md (not committed) for the demo logins.');
}
module.exports = { seedIfEmpty };
