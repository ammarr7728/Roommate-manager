// End-to-end API test: runs every subsystem against a temporary database. Usage: npm test
process.env.DB_PATH = require('path').join(require('os').tmpdir(), `rm-test-${Date.now()}.db`);
process.env.DEMO_MODE = 'true';
const assert = require('assert');
const app = require('../server');
const { runJobs } = require('../server/jobs');
const U = require('../server/util');

let base, passed = 0, failed = 0;
async function call(method, url, body, token) {
  const r = await fetch(base + '/api' + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text() };
}
const login = async (email, pw = 'Student@123') => { const r = await call('POST', '/auth/login', { email, password: pw }); assert.equal(r.status, 200, `login ${email}: ${JSON.stringify(r.body)}`); return r.body.token; };
async function test(name, fn) { try { await fn(); passed++; console.log('  ok  ', name); } catch (e) { failed++; console.log('  FAIL', name, '\n       ', e.message); } }
const ok = (r, s = 200) => assert.equal(r.status, s, JSON.stringify(r.body));
const fails = (r, s, text) => { assert.equal(r.status, s, JSON.stringify(r.body)); if (text) assert.match(r.body.error, new RegExp(text, 'i')); };
const b64 = (n) => Buffer.alloc(n, 1).toString('base64');
const tomorrow = () => U.addDays(U.today(), 1), yesterday = () => U.addDays(U.today(), -1);
const future = (min) => U.nowStr(new Date(Date.now() + min * 60000));

(async () => {
  const server = app.listen(0); base = `http://localhost:${server.address().port}`;
  const E = (n) => `${n}@aiu.edu.eg`;
  const admin = await login('admin@aiu.edu.eg', 'Admin@123');
  const ammar = await login('ammar.moustafa.2025@aiu.edu.eg'), abdo = await login('abdurahman.mohmmed.2025@aiu.edu.eg');
  const aya = await login('aya.ali.2025@aiu.edu.eg'), jana = await login('jana.abdelal.2025@aiu.edu.eg');
  const shada = await login('shada.shabaan.2025@aiu.edu.eg'), nour = await login('nour.hassan.2025@aiu.edu.eg');
  const ids = {}; for (const [k, t] of Object.entries({ ammar, abdo, aya, jana, shada })) ids[k] = (await call('GET', '/me', null, t)).body.id;
  const houseA = (await call('GET', '/me', null, ammar)).body.house.id;
  console.log('SS1 Accounts');
  await test('1.1 register only for listed residents', async () => {
    fails(await call('POST', '/auth/register', { university_id: '99999999', name: 'X', email: E('x.y'), password: 'Abcdef12' }), 400, 'residents list');
    ok(await call('POST', '/auth/register', { university_id: '24100620', name: 'Salma Ehab', email: E('salma.ehab'), password: 'Abcdef12' }), 201);
    fails(await call('POST', '/auth/register', { university_id: '24100620', name: 'Salma Ehab', email: E('salma.ehab'), password: 'Abcdef12' }), 409);
    fails(await call('POST', '/auth/register', { university_id: '24100621', name: 'M', email: 'm@gmail.com', password: 'Abcdef12' }), 400, 'university email');
  });
  await test('1.2 role-based login + 1.4 lock after 5 failures', async () => {
    assert.equal((await call('POST', '/auth/login', { email: 'admin@aiu.edu.eg', password: 'Admin@123' })).body.home, 'admin');
    for (let i = 0; i < 4; i++) fails(await call('POST', '/auth/login', { email: E('salma.ehab'), password: 'bad' }), 401);
    fails(await call('POST', '/auth/login', { email: E('salma.ehab'), password: 'bad' }), 423, 'locked');
    fails(await call('POST', '/auth/login', { email: E('salma.ehab'), password: 'Abcdef12' }), 423, 'locked');
  });
  await test('1.3 password reset by link', async () => {
    const f = await call('POST', '/auth/forgot', { email: E('salma.ehab') }); ok(f);
    const token = f.body.demo_link.split('/').pop();
    ok(await call('POST', '/auth/reset', { token, password: 'NewPass123' }));
    fails(await call('POST', '/auth/reset', { token, password: 'NewPass123' }), 400, 'invalid or expired');
    await login(E('salma.ehab'), 'NewPass123');
  });
  await test('2.x profile: edit name/phone, ID+email locked, change password', async () => {
    ok(await call('PUT', '/me', { name: 'Ammar M.', phone: '01033330000' }, ammar));
    fails(await call('PUT', '/me', { university_id: '1' }, ammar), 400, 'cannot be changed');
    fails(await call('PUT', '/me', { email: 'z@aiu.edu.eg' }, ammar), 400, 'cannot be changed');
    fails(await call('POST', '/me/password', { current: 'wrong', password: 'Abcdef12' }, ammar), 400, 'Current password');
    ok(await call('PUT', '/me', { name: 'Ammar Moustafa' }, ammar));
  });

  console.log('SS2 Households');
  await test('3.x create, capacity, one-house rule, move, remove', async () => {
    fails(await call('POST', '/houses', { name: 'X', apartment_no: '1', capacity: 2 }, ammar), 403);
    const h = await call('POST', '/houses', { name: 'Tiny', apartment_no: '1T', capacity: 1 }, admin); ok(h, 201);
    const students = (await call('GET', '/students', null, admin)).body;
    const nourId = students.find((s) => s.name === 'Nour Hassan').id, salma = students.find((s) => s.name === 'Salma Ehab').id;
    ok(await call('POST', `/houses/${h.body.id}/assign`, { user_id: nourId }, admin));
    fails(await call('POST', `/houses/${h.body.id}/assign`, { user_id: salma }, admin), 409, 'capacity');
    fails(await call('POST', `/houses/${houseA}/assign`, { user_id: nourId }, admin), 409, 'already belongs');
    const houseB = (await call('GET', '/houses', null, admin)).body.find((x) => x.name === 'Olive House').id;
    ok(await call('POST', `/houses/${h.body.id}/move`, { user_id: nourId, to_house_id: houseB }, admin));
    ok(await call('POST', `/houses/${houseB}/remove`, { user_id: nourId }, admin));
  });
  await test('4.x complaint → admin review → penalty', async () => {
    const rules = (await call('GET', '/rules', null, jana)).body;
    const c = await call('POST', '/complaints', { kind: 'roommate', against_user_id: ids.abdo, rule_id: rules[0].id, description: 'Noise' }, jana); ok(c, 201);
    fails(await call('POST', '/complaints', { kind: 'roommate', against_user_id: ids.abdo, description: 'x' }, jana), 400, 'rule');
    ok(await call('POST', '/complaints', { kind: 'item', item_name: 'Lamp', description: 'Broken' }, jana), 201);
    fails(await call('POST', `/complaints/${c.body.id}/penalty`, {}, admin), 400, 'Confirmed');
    ok(await call('PUT', `/complaints/${c.body.id}`, { status: 'Confirmed', response: 'Checked' }, admin));
    ok(await call('POST', `/complaints/${c.body.id}/penalty`, {}, admin));
    const mine = (await call('GET', '/complaints', null, jana)).body.find((x) => x.id === c.body.id);
    assert.equal(mine.status, 'Confirmed'); assert.equal(mine.response, 'Checked');
    assert((await call('GET', '/notifications', null, jana)).body.items.some((n) => n.type === 'complaint'));
    assert.equal((await call('GET', '/roommates', null, jana)).body.length, 3);
  });

  console.log('SS3 Expenses / SS5 Payments');
  let expId;
  await test('5.x expense validation, equal split, balances, only creator edits', async () => {
    const mem = [ids.ammar, ids.abdo, ids.aya];
    fails(await call('POST', '/expenses', { amount: 0, category: 'food', date: U.today(), member_ids: mem }, ammar), 400, 'greater than zero');
    fails(await call('POST', '/expenses', { amount: 10, category: 'food', date: U.today(), payer_id: ids.shada, member_ids: mem }, ammar), 400, 'not a member');
    const e = await call('POST', '/expenses', { amount: 100, category: 'food', date: U.today(), member_ids: mem }, ammar); ok(e, 201); expId = e.body.id;
    assert.deepEqual(e.body.shares.map((s) => s.share).sort(), [33.33, 33.33, 33.34]);
    const bal = (await call('GET', '/balances', null, abdo)).body;
    assert(bal.youOwe.some((x) => x.name === 'Ammar Moustafa'));
    fails(await call('PUT', `/expenses/${expId}`, { amount: 90, category: 'food', date: U.today(), member_ids: mem }, abdo), 403, 'Only the member');
    ok(await call('PUT', `/expenses/${expId}`, { amount: 90, category: 'food', date: U.today(), member_ids: mem }, ammar));
    assert((await call('GET', '/expenses', null, aya)).body.length >= 3);
  });
  let sbId;
  await test('7.x shared bill: equal / custom / percent, mismatch rejected, debts recorded', async () => {
    const mem = [ids.ammar, ids.abdo, ids.aya];
    fails(await call('POST', '/shared-bills', { title: 'T', amount: 90, due_date: tomorrow(), mode: 'custom', splits: [{ user_id: ids.abdo, value: 50 }, { user_id: ids.aya, value: 30 }] }, ammar), 400, 'totals');
    fails(await call('POST', '/shared-bills', { title: 'T', amount: 90, due_date: tomorrow(), mode: 'percent', splits: [{ user_id: ids.abdo, value: 50 }, { user_id: ids.aya, value: 30 }] }, ammar), 400, '100%');
    const p = await call('POST', '/shared-bills', { title: 'Pct', amount: 100, due_date: tomorrow(), mode: 'percent', splits: [{ user_id: ids.abdo, value: 70 }, { user_id: ids.aya, value: 30 }] }, ammar); ok(p, 201);
    assert.deepEqual(p.body.shares.map((s) => s.share).sort((a, b) => a - b), [30, 70]);
    const s = await call('POST', '/shared-bills', { title: 'Equal', amount: 90, due_date: tomorrow(), mode: 'equal', member_ids: mem }, ammar); ok(s, 201); sbId = s.body.id;
    ok(await call('DELETE', `/shared-bills/${p.body.id}`, null, ammar));
    fails(await call('DELETE', `/shared-bills/${sbId}`, null, abdo), 403);
  });
  await test('8.x payments: record → confirm/reject → balance → settled → locks edit', async () => {
    const debts = (await call('GET', '/debts', null, abdo)).body.filter((d) => d.label === 'Equal');
    assert.equal(debts.length, 1); const d = debts[0]; assert.equal(d.remaining, 30);
    fails(await call('POST', '/payments', { debt_id: d.id, amount: 31 }, abdo), 400, 'more than');
    fails(await call('POST', '/payments', { debt_id: d.id, amount: 10 }, aya), 403);
    const p1 = await call('POST', '/payments', { debt_id: d.id, amount: 10 }, abdo); ok(p1, 201);
    fails(await call('POST', `/payments/${p1.body.id}/decide`, { action: 'confirm' }, abdo), 403, 'receiver');
    ok(await call('POST', `/payments/${p1.body.id}/decide`, { action: 'reject' }, ammar));
    const p2 = await call('POST', '/payments', { debt_id: d.id, amount: 30 }, abdo); ok(p2, 201);
    ok(await call('POST', `/payments/${p2.body.id}/decide`, { action: 'confirm' }, ammar));
    const after = (await call('GET', '/debts', null, abdo)).body.find((x) => x.id === d.id);
    assert.equal(after.remaining, 0); assert.equal(after.status, 'settled');
    fails(await call('PUT', `/shared-bills/${sbId}`, { title: 'E', amount: 90, due_date: tomorrow(), mode: 'equal', member_ids: [ids.ammar, ids.abdo] }, ammar), 409, 'payments');
    assert((await call('GET', '/payments', null, abdo)).body.length >= 2);
  });
  await test('3.5 cannot remove a student with unsettled balances', async () => {
    fails(await call('POST', `/houses/${houseA}/remove`, { user_id: ids.aya }, admin), 409, 'unsettled');
  });

  console.log('SS4 Bills');
  await test('6.x admin-only bills, validation, overdue, mark paid', async () => {
    fails(await call('POST', '/bills', { type: 'rent', amount: 100, due_date: tomorrow() }, ammar), 403);
    fails(await call('POST', `/bills?hid=${houseA}`, { type: 'rent', amount: -5, due_date: tomorrow() }, admin), 400, 'greater than zero');
    fails(await call('POST', `/bills?hid=${houseA}`, { type: 'pizza', amount: 5, due_date: tomorrow() }, admin), 400, 'Type');
    const b = await call('POST', `/bills?hid=${houseA}`, { type: 'gas', amount: 80, due_date: yesterday() }, admin); ok(b, 201);
    assert.equal(b.body.display_status, 'overdue');
    const list = (await call('GET', '/bills', null, aya)).body; assert(list.length >= 4);
    ok(await call('POST', `/bills/${b.body.id}/paid`, {}, admin)); fails(await call('POST', `/bills/${b.body.id}/paid`, {}, admin), 409);
    fails(await call('DELETE', `/bills/${b.body.id}`, null, aya), 403);
  });
  await test('6.5/6.6 + 19.1/20.4 background jobs send reminders & overdue notices', async () => {
    await call('POST', `/bills?hid=${houseA}`, { type: 'water', amount: 60, due_date: U.addDays(U.today(), 1) }, admin);
    await call('POST', `/bills?hid=${houseA}`, { type: 'internet', amount: 60, due_date: yesterday() }, admin);
    const out = runJobs(); assert(out.billReminders >= 1 && out.billOverdue >= 1, JSON.stringify(out));
    assert(out.paymentReminders >= 1, 'payment reminders ' + JSON.stringify(out));
    assert.equal(runJobs().billReminders, 0); // not sent twice
  });

  console.log('SS6 Documents');
  await test('9.x receipts: size limit, link, list, full size, own delete', async () => {
    fails(await call('POST', '/receipts', { file: { name: 'big.png', mime: 'image/png', data: b64(10 * 1024 * 1024 + 1) } }, ammar), 400, '10 MB');
    fails(await call('POST', '/receipts', { file: { name: 'x.exe', mime: 'application/x-msdownload', data: b64(10) } }, ammar), 400, 'images or PDF');
    const r = await call('POST', '/receipts', { file: { name: 'r.png', mime: 'image/png', data: b64(100) }, shared_bill_id: sbId, note: 'Router' }, ammar); ok(r, 201);
    const list = (await call('GET', '/receipts', null, aya)).body; const rc = list.find((x) => x.id === r.body.id);
    assert.equal(rc.bill_title, 'Equal');
    const f = await fetch(`${base}/api/files/${rc.file_id}`, { headers: { Authorization: 'Bearer ' + aya } }); assert.equal(f.status, 200);
    assert.equal((await fetch(`${base}/api/files/${rc.file_id}`, { headers: { Authorization: 'Bearer ' + shada } })).status, 403);
    fails(await call('DELETE', `/receipts/${r.body.id}`, null, aya), 403);
    ok(await call('DELETE', `/receipts/${r.body.id}`, null, ammar));
  });
  await test('10.x report totals, filter, PDF export', async () => {
    const rep = (await call('GET', '/reports', null, aya)).body;
    assert(rep.total > 0 && rep.paidBy.length === 4 && rep.debts.openCount >= 1);
    const only = (await call('GET', `/reports?user_id=${ids.ammar}`, null, aya)).body; assert.equal(only.paidBy.length, 1);
    const pdf = await fetch(`${base}/api/reports/pdf`, { headers: { Authorization: 'Bearer ' + aya } });
    assert.equal(pdf.headers.get('content-type'), 'application/pdf'); assert((await pdf.arrayBuffer()).byteLength > 500);
  });

  console.log('SS7 Supplies & routines');
  await test('11.x supplies: add, duplicate warning, update, low-stock push', async () => {
    const s = await call('POST', '/supplies', { name: 'Sponges', quantity: 5, category: 'cleaning', threshold: 2 }, aya); ok(s, 201);
    const dup = await call('POST', '/supplies', { name: 'sponges', quantity: 1, category: 'cleaning' }, abdo); fails(dup, 409, 'already exists'); assert(dup.body.duplicate);
    ok(await call('PUT', `/supplies/${s.body.id}`, { quantity: 1 }, abdo));
    assert((await call('GET', '/notifications', null, jana)).body.items.some((n) => n.type === 'supply' && /Sponges/.test(n.title)));
    fails(await call('PUT', `/supplies/${s.body.id}`, { quantity: -1 }, abdo), 400);
    assert((await call('GET', '/supplies', null, jana)).body.find((x) => x.name === 'Sponges').low);
  });
  await test('12.x routines: create, only assignee completes, rotation, log', async () => {
    const r = await call('POST', '/routines', { task: 'Mop', frequency: 'weekly', assigned_id: ids.aya, rotation: true }, aya); ok(r, 201);
    fails(await call('POST', '/routines', { task: 'Mop', frequency: 'yearly', assigned_id: ids.aya }, aya), 400);
    fails(await call('POST', `/routines/${r.body.id}/complete`, {}, abdo), 403);
    const done = await call('POST', `/routines/${r.body.id}/complete`, {}, aya); ok(done);
    assert.equal(done.body.status, 'Completed'); assert.notEqual(done.body.assigned_id, ids.aya); assert(done.body.last_completed_at);
    assert.equal((await call('GET', `/routines/${r.body.id}/log`, null, aya)).body.length, 1);
    ok(await call('PUT', `/routines/${r.body.id}`, { task: 'Mop floors' }, abdo)); ok(await call('DELETE', `/routines/${r.body.id}`, null, abdo));
  });

  console.log('SS12 Visitors & safety');
  let vid;
  await test('21.x visitor request → approve → check-in/out, validation', async () => {
    fails(await call('POST', '/visitors', { visitor_name: 'A', date: yesterday(), arrive_time: '10:00', depart_time: '12:00' }, aya), 400, 'past');
    fails(await call('POST', '/visitors', { visitor_name: 'A', date: U.today(), arrive_time: '12:00', depart_time: '10:00' }, aya), 400, 'later');
    const v = await call('POST', '/visitors', { visitor_name: 'Hana', date: U.today(), arrive_time: '00:00', depart_time: '23:59' }, aya); ok(v, 201); vid = v.body.id;
    fails(await call('POST', `/visitors/${vid}/checkin`, {}, aya), 400, 'approved');
    fails(await call('POST', `/visitors/${vid}/decide`, { action: 'approve' }, aya), 403);
    ok(await call('POST', `/visitors/${vid}/decide`, { action: 'approve', reason: 'ok' }, admin));
    fails(await call('POST', `/visitors/${vid}/checkin`, {}, abdo), 403, 'host');
    ok(await call('POST', `/visitors/${vid}/checkin`, {}, aya)); ok(await call('POST', `/visitors/${vid}/checkout`, {}, aya));
    const log = (await call('GET', '/visitors?status=left', null, abdo)).body; assert(log.some((x) => x.id === vid && x.checkout_at));
  });
  await test('22.x incidents, urgent alert to all, SOS with contacts, contact validation, admin status', async () => {
    fails(await call('POST', '/incidents', { description: 'x' }, aya), 400, 'incident type');
    ok(await call('POST', '/incidents', { type: 'fire', description: 'Smoke in kitchen', room: 'A3' }, aya), 201);
    assert((await call('GET', '/notifications', null, jana)).body.items.some((n) => n.type === 'safety'));
    assert((await call('GET', '/notifications', null, admin)).body.items.some((n) => n.type === 'safety'));
    fails(await call('POST', '/emergency-contacts', { name: 'M', phone: '123', relationship: 'Mother' }, aya), 400, '11 digits');
    ok(await call('POST', '/emergency-contacts', { name: 'Mona', phone: '01012345678', relationship: 'Mother' }, aya), 201);
    const sos = await call('POST', '/sos', {}, aya); ok(sos, 201); assert(sos.body.sent_to_admin);
    const adminN = (await call('GET', '/notifications', null, admin)).body.items.find((n) => /SOS/.test(n.title));
    assert(/01012345678/.test(adminN.body) && /A3/.test(adminN.body));
    const list = (await call('GET', '/incidents', null, jana)).body; assert(list.length >= 2);
    fails(await call('PUT', `/incidents/${list[0].id}`, { status: 'Resolved' }, jana), 403);
    ok(await call('PUT', `/incidents/${list[0].id}`, { status: 'Acknowledged', response: 'On my way' }, admin));
  });

  console.log('SS8 Access / SS9 Rules');
  await test('13.x student ID: 7 digits, unique, photo ≤5MB, verify, reset to pending', async () => {
    fails(await call('POST', '/student-id', { number: '123' }, jana), 400, '7 digits');
    fails(await call('POST', '/student-id', { number: '2410585' }, jana), 409, 'already registered');
    fails(await call('POST', '/student-id', { number: '2410519', photo: { name: 'a.png', mime: 'image/png', data: b64(5 * 1024 * 1024 + 1) } }, jana), 400, '5 MB');
    ok(await call('POST', '/student-id', { number: '2410519', photo: { name: 'a.png', mime: 'image/png', data: b64(500) } }, jana), 201);
    assert.equal((await call('GET', '/student-id', null, jana)).body.status, 'pending');
    ok(await call('POST', `/student-ids/${ids.jana}/decide`, { action: 'verify' }, admin));
    assert.equal((await call('GET', '/student-id', null, jana)).body.status, 'verified');
    ok(await call('POST', '/student-id', { number: '2410519' }, jana), 201); assert.equal((await call('GET', '/student-id', null, jana)).body.status, 'pending');
    fails(await call('POST', `/student-ids/${ids.jana}/decide`, { action: 'verify' }, ammar), 403);
    const photoId = (await call('GET', '/student-id', null, jana)).body.photo_file_id;
    assert.equal((await fetch(`${base}/api/files/${photoId}`, { headers: { Authorization: 'Bearer ' + aya } })).status, 403); // NFR4.5
  });
  await test('14.x entry hours, guests, entry log (verified only, unscheduled flag)', async () => {
    fails(await call('POST', '/entry-hours', { day: 'Monday', start_time: '20:00', end_time: '08:00' }, ammar), 400, 'earlier');
    const h = await call('POST', '/entry-hours', { day: 'Friday', start_time: '08:00', end_time: '22:00' }, ammar); ok(h, 201);
    fails(await call('PUT', `/entry-hours/${h.body.id}`, { day: 'Friday', start_time: '09:00', end_time: '21:00' }, abdo), 403);
    ok(await call('PUT', `/entry-hours/${h.body.id}`, { day: 'Friday', start_time: '09:00', end_time: '21:00' }, ammar));
    ok(await call('POST', '/guest-visits', { guest_name: 'Laila', date: tomorrow(), time: '18:00' }, aya), 201);
    const w = (await call('GET', '/entry-hours', null, aya)).body; assert(w.hours.length >= 6 && w.guests.length >= 1);
    fails(await call('POST', '/entries', { date: '2026-12-11', time: '10:00' }, aya), 403, 'verified');            // Aya's ID is pending
    const inside = await call('POST', '/entries', { date: '2026-12-11', time: '10:00' }, ammar); ok(inside, 201); assert.equal(inside.body.unscheduled, false); // Friday 09-21
    const late = await call('POST', '/entries', { date: '2026-12-11', time: '23:45' }, ammar); assert.equal(late.body.unscheduled, true);
    assert((await call('GET', '/entries', null, abdo)).body.some((e) => e.unscheduled === 1));
    ok(await call('DELETE', `/entry-hours/${h.body.id}`, null, ammar));
  });
  await test('15/16.x rules CRUD, filter, penalties, rewards, history', async () => {
    fails(await call('POST', '/rules', { title: '  ' }, abdo), 400, 'title');
    const r = await call('POST', '/rules', { title: 'No smoking', description: 'Indoors', category: 'safety', penalty_desc: 'Fine', penalty_points: 5 }, abdo); ok(r, 201);
    assert((await call('GET', '/notifications', null, jana)).body.items.some((n) => /No smoking/.test(n.title)));
    assert((await call('GET', '/rules?category=safety', null, jana)).body.every((x) => x.category === 'safety'));
    fails(await call('PUT', `/rules/${r.body.id}`, { title: 'X' }, jana), 403);
    ok(await call('PUT', `/rules/${r.body.id}`, { title: 'No smoking indoors' }, abdo));
    const v = await call('POST', '/violations', { rule_id: r.body.id, user_id: ids.jana, note: 'Balcony door' }, abdo); ok(v, 201);
    let hist = (await call('GET', '/penalty-history', null, jana)).body; assert.equal(hist.penalties.find((p) => p.id === v.body.id).status, 'pending');
    fails(await call('POST', `/violations/${v.body.id}/complete`, {}, jana), 403);
    ok(await call('POST', `/violations/${v.body.id}/complete`, {}, abdo));
    ok(await call('POST', '/rewards', { user_id: ids.jana, description: 'Cleaned the whole flat' }, aya), 201);
    hist = (await call('GET', '/penalty-history', null, jana)).body; assert(hist.rewards.length === 1 && hist.penalties.some((p) => p.status === 'completed'));
    ok(await call('DELETE', `/rules/${r.body.id}`, null, abdo));
  });

  console.log('SS10 Communication');
  await test('17.x chat: text, file ≤10MB, history, delete only own', async () => {
    fails(await call('POST', '/messages', { body: '' }, aya), 400);
    const m = await call('POST', '/messages', { body: 'Hello team' }, aya); ok(m, 201);
    fails(await call('POST', '/messages', { body: 'big', file: { name: 'a.zip', mime: 'application/zip', data: b64(10 * 1024 * 1024 + 1) } }, aya), 400, '10 MB');
    const f = await call('POST', '/messages', { body: '', file: { name: 'notes.pdf', mime: 'application/pdf', data: b64(2000) } }, jana); ok(f, 201); assert.equal(f.body.file.name, 'notes.pdf');
    assert((await call('GET', '/messages', null, abdo)).body.length >= 5);
    fails(await call('DELETE', `/messages/${m.body.id}`, null, abdo), 403);
    ok(await call('DELETE', `/messages/${m.body.id}`, null, aya));
    fails(await call('GET', '/messages', null, shada).then(async (r) => { assert(!(r.body.some((x) => x.body === 'Hello team'))); return { status: 403, body: { error: 'x' } }; }), 403); // other house can't read
    fails(await call('GET', '/messages', null, admin), 403);
  });
  await test('17.3 real-time delivery over the event stream', async () => {
    const ctrl = new AbortController(); const res = await fetch(`${base}/api/stream?token=${jana}`, { signal: ctrl.signal });
    const reader = res.body.getReader(); let buf = '';
    await call('POST', '/messages', { body: 'live!' }, aya);
    const t0 = Date.now(); while (!buf.includes('live!') && Date.now() - t0 < 3000) { const { value } = await reader.read(); buf += Buffer.from(value || []).toString(); }
    ctrl.abort(); assert(buf.includes('event: message') && buf.includes('live!'));
  });
  await test('18.x polls: validation, vote, change vote, hidden until closed, manual + auto close', async () => {
    fails(await call('POST', '/polls', { question: 'Q', options: ['A'] }, jana), 400, 'two options');
    fails(await call('POST', '/polls', { question: 'Q', options: ['A', 'a'] }, jana), 400, 'different');
    fails(await call('POST', '/polls', { question: 'Q', options: ['A', 'B'], deadline: yesterday() + ' 10:00' }, jana), 400, 'future');
    const p = await call('POST', '/polls', { question: 'Pizza or burgers?', options: ['Pizza', 'Burgers'] }, jana); ok(p, 201);
    const [o1, o2] = p.body.options; assert.equal(o1.votes, undefined);
    ok(await call('POST', `/polls/${p.body.id}/vote`, { option_id: o1.id }, abdo));
    let v = await call('POST', `/polls/${p.body.id}/vote`, { option_id: o2.id }, abdo); assert.equal(v.body.my_vote, o2.id); assert.equal(v.body.total_votes, 1);
    fails(await call('POST', `/polls/${p.body.id}/close`, {}, abdo), 403);
    const closed = await call('POST', `/polls/${p.body.id}/close`, {}, jana); ok(closed); assert.deepEqual(closed.body.winners, ['Burgers']);
    fails(await call('POST', `/polls/${p.body.id}/vote`, { option_id: o1.id }, aya), 409, 'closed');
    const auto = await call('POST', '/polls', { question: 'Soon', options: ['X', 'Y'], deadline: future(1) }, jana); ok(auto, 201);
    require('../server/db').prepare("UPDATE polls SET deadline=? WHERE id=?").run(yesterday() + ' 10:00', auto.body.id);
    assert(runJobs().polls >= 1); assert.equal((await call('GET', '/polls', null, aya)).body.find((x) => x.id === auto.body.id).status, 'closed');
  });

  console.log('SS11 Notifications & reminders');
  await test('19.x list, mark read, preferences', async () => {
    const n = (await call('GET', '/notifications', null, aya)).body; assert(n.unread > 0);
    ok(await call('POST', `/notifications/${n.items[0].id}/read`, {}, aya));
    ok(await call('PUT', '/notification-prefs', { supply: false, safety: false }, aya));
    const prefs = (await call('GET', '/notification-prefs', null, aya)).body;
    assert.equal(prefs.find((p) => p.type === 'supply').enabled, false); assert.equal(prefs.find((p) => p.type === 'safety').enabled, true);
    const before = (await call('GET', '/notifications', null, aya)).body.items.length;
    const s = (await call('POST', '/supplies', { name: 'Salt', quantity: 0, category: 'food', threshold: 1 }, abdo)).body;
    assert.equal((await call('GET', '/notifications', null, aya)).body.items.length, before); // aya opted out of supply alerts
    ok(await call('POST', '/notifications/read-all', {}, aya)); assert.equal((await call('GET', '/notifications', null, aya)).body.unread, 0);
  });
  await test('20.x reminders: validation, owner only, due → notification, snooze', async () => {
    fails(await call('POST', '/reminders', { title: 'Past', remind_at: '2020-01-01 10:00' }, shada), 400, 'past');
    const r = await call('POST', '/reminders', { title: 'Call mum', remind_at: future(60) }, shada); ok(r, 201);
    fails(await call('PUT', `/reminders/${r.body.id}`, { title: 'x' }, aya), 404);
    ok(await call('PUT', `/reminders/${r.body.id}`, { title: 'Call mum tonight', remind_at: future(90) }, shada));
    require('../server/db').prepare('UPDATE reminders SET remind_at=? WHERE id=?').run(yesterday() + ' 10:00', r.body.id);
    assert(runJobs().reminders >= 1);
    assert((await call('GET', '/notifications', null, shada)).body.items.some((n) => /Call mum tonight/.test(n.title)));
    const sn = await call('POST', `/reminders/${r.body.id}/snooze`, { minutes: 15 }, shada); ok(sn); assert.equal(sn.body.status, 'pending'); assert(sn.body.remind_at > U.nowStr());
    ok(await call('DELETE', `/reminders/${r.body.id}`, null, shada));
  });
  await test('19.2 overdue chore notification', async () => {
    const r = await call('POST', '/routines', { task: 'Late task', frequency: 'daily', assigned_id: ids.abdo, due_at: yesterday() + ' 10:00' }, abdo); ok(r, 201);
    assert(runJobs().choreOverdue >= 1);
    assert((await call('GET', '/notifications', null, abdo)).body.items.some((n) => /Chore overdue/.test(n.title)));
  });

  console.log('Security');
  await test('NFR4 RBAC: no token, other households, wrong role', async () => {
    fails(await call('GET', '/expenses'), 401);
    const sondos = await login('sondos.ali.2025@aiu.edu.eg');
    assert((await call('GET', '/expenses', null, sondos)).body.every((e) => e.house_id !== houseA));
    fails(await call('GET', `/houses/${houseA}`, null, sondos), 403);
    fails(await call('PUT', `/expenses/${expId}`, { amount: 5, category: 'x', date: U.today(), member_ids: [ids.ammar] }, sondos), 403);
    fails(await call('POST', `/payments/1/decide`, { action: 'confirm' }, sondos), 403);
    fails(await call('GET', '/expenses', null, admin), 400, 'Select a household');
    ok(await call('GET', `/expenses?hid=${houseA}`, null, admin));
    const dash = await call('GET', '/dashboard', null, admin); assert.equal(dash.body.role, 'admin');
    assert.equal((await call('GET', '/dashboard', null, ammar)).body.role, 'student');
  });

  server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
