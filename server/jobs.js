// Background jobs (run every 30 s): reminders, overdue notices, auto-closing polls, overstay flags.
const db = require('./db');
const U = require('./util');

function runJobs() {
  const out = {};
  const t = U.today(), now = U.nowStr(), in2 = U.addDays(t, 2), tomorrow = U.addDays(t, 1);

  // FR 6.5 reminder 2 days before due date
  out.billReminders = 0;
  for (const b of db.prepare("SELECT * FROM bills WHERE status='pending' AND reminder_sent=0 AND due_date<=? AND due_date>=?").all(in2, t)) {
    U.notify(U.memberIds(b.house_id), 'bill', `Bill due soon: ${b.type}`, `${b.amount.toFixed(2)} EGP due on ${b.due_date}`, '#/bills');
    db.prepare('UPDATE bills SET reminder_sent=1 WHERE id=?').run(b.id); out.billReminders++;
  }
  // FR 6.6 overdue notice
  out.billOverdue = 0;
  for (const b of db.prepare("SELECT * FROM bills WHERE status='pending' AND overdue_sent=0 AND due_date<?").all(t)) {
    U.notify(U.memberIds(b.house_id), 'bill', `Bill overdue: ${b.type}`, `${b.amount.toFixed(2)} EGP was due on ${b.due_date}`, '#/bills');
    db.prepare('UPDATE bills SET overdue_sent=1 WHERE id=?').run(b.id); out.billOverdue++;
  }

  // FR 20.4 payment reminder 24 h before the due date, FR 19.1 alert for unpaid overdue debt
  out.paymentReminders = 0; out.debtAlerts = 0;
  const debts = db.prepare(`SELECT d.*, b.due_date, b.title FROM debts d JOIN shared_bills b ON d.source_type='bill' AND b.id=d.source_id WHERE d.remaining>0`).all();
  for (const d of debts) {
    if (d.due_date === tomorrow && d.last_alert !== 'pre') {
      U.notify(d.debtor_id, 'reminder', 'Payment due tomorrow', `${d.remaining.toFixed(2)} EGP for "${d.title}" to ${U.userName(d.creditor_id)}`, '#/payments');
      db.prepare("UPDATE debts SET last_alert='pre' WHERE id=?").run(d.id); out.paymentReminders++;
    } else if (d.due_date < t && d.last_alert !== `od:${t}`) {
      U.notify(d.debtor_id, 'debt', 'You have an unpaid debt', `${d.remaining.toFixed(2)} EGP for "${d.title}" is overdue`, '#/payments');
      db.prepare('UPDATE debts SET last_alert=? WHERE id=?').run(`od:${t}`, d.id); out.debtAlerts++;
    }
  }

  // Routines: re-open completed ones in the second half of the cycle, FR 19.2 overdue chores
  const HALF = { daily: 12 * 3600e3, weekly: 3.5 * 86400e3, monthly: 15 * 86400e3 };
  for (const x of db.prepare("SELECT * FROM routines WHERE status='Completed'").all())
    if (U.parseLocal(x.due_at).getTime() - HALF[x.frequency] <= Date.now()) db.prepare("UPDATE routines SET status='Pending' WHERE id=?").run(x.id);
  out.choreOverdue = 0;
  for (const x of db.prepare("SELECT * FROM routines WHERE status='Pending' AND overdue_sent=0 AND due_at<?").all(now)) {
    U.notify(x.assigned_id, 'chore', 'Chore overdue', `"${x.task}" passed its deadline and is not done.`, '#/routines');
    db.prepare('UPDATE routines SET overdue_sent=1 WHERE id=?').run(x.id); out.choreOverdue++;
  }

  // FR 20.3 reminders whose time arrived
  out.reminders = 0;
  for (const rm of db.prepare("SELECT * FROM reminders WHERE status='pending' AND remind_at<=?").all(now)) {
    U.notify(rm.user_id, 'reminder', `Reminder: ${rm.title}`, '', '#/reminders');
    U.emit(rm.user_id, 'alert', { title: `Reminder: ${rm.title}`, body: '', at: Date.now(), reminder_id: rm.id });
    db.prepare("UPDATE reminders SET status='sent' WHERE id=?").run(rm.id); out.reminders++;
  }

  // FR 18.5 polls past their deadline
  out.polls = 0;
  for (const p of db.prepare("SELECT * FROM polls WHERE status='open' AND deadline IS NOT NULL AND deadline<=?").all(now)) {
    db.prepare("UPDATE polls SET status='closed' WHERE id=?").run(p.id);
    U.notify(U.memberIds(p.house_id), 'poll', 'Poll closed', p.question, '#/polls');
    U.emit(U.memberIds(p.house_id), 'poll', { id: p.id }); out.polls++;
  }

  // FR 21.5 overstay: not checked out 1 hour after expected departure
  out.overstays = 0;
  for (const v of db.prepare("SELECT * FROM visitors WHERE overstay=0 AND checkout_at IS NULL AND status='inside'").all()) {
    const limit = U.nowStr(new Date(U.parseLocal(`${v.date} ${v.depart_time}`).getTime() + 3600e3));
    if (now > limit) {
      db.prepare('UPDATE visitors SET overstay=1 WHERE id=?').run(v.id);
      U.notify([v.host_id, ...U.adminIds()], 'visitor', 'Visitor overstay', `${v.visitor_name} did not check out on time.`, '#/visitors'); out.overstays++;
    }
  }
  return out;
}

module.exports = { runJobs };
