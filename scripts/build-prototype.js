// Builds the clickable UI prototype (static, no backend) from the real UI + a snapshot of API responses.
// Usage: start the server on a freshly seeded DB, then: BASE=http://localhost:3000 node scripts/build-prototype.js
const fs = require('fs'), path = require('path');
const BASE = process.env.BASE || 'http://localhost:3000', OUT = path.join(__dirname, '..', 'prototype');
const call = async (p, tok, method = 'GET', body) => (await fetch(BASE + '/api' + p, { method, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: body && JSON.stringify(body) })).json();
const key = (p) => p.split('?')[0];
const STUDENT = ['/me', '/dashboard', '/my-house', '/expenses', '/expense-categories', '/balances', '/bills', '/bill-types', '/shared-bills', '/debts', '/payments', '/receipts', '/reports', '/supplies', '/routines', '/routines/1/log', '/visitors', '/incidents', '/emergency-contacts', '/student-id', '/entry-hours', '/entries', '/rules', '/rule-categories', '/penalty-history?all=1', '/complaints', '/roommates', '/messages', '/polls', '/notifications', '/notification-prefs', '/reminders'];
const ADMIN = ['/me', '/dashboard', '/houses', '/students', '/complaints', '/bills?hid=1', '/bill-types', '/admin/visitors', '/incidents', '/student-ids', '/notifications'];
(async () => {
  const snap = {};
  for (const [role, email, pw, list] of [['student', 'ammar.moustafa.2025@aiu.edu.eg', process.env.STUDENT_PASSWORD || 'Student@123', STUDENT], ['admin', 'admin@aiu.edu.eg', process.env.ADMIN_PASSWORD || 'Admin@123', ADMIN]]) {
    const l = await call('/auth/login', null, 'POST', { email, password: pw });
    snap[role] = { user: l.user }; // no token / login data is kept in the public prototype
    for (const p of list) snap[role][key(p)] = await call(p, l.token);
  }
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.cpSync(path.join(__dirname, '..', 'public'), OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'data.js'), 'window.PROTO = ' + JSON.stringify(snap) + ';');
  fs.writeFileSync(path.join(OUT, 'shim.js'), `// Prototype mode: answers every /api call from data.js; writes are accepted but not stored.
(function () {
  const P = window.PROTO, role = () => (localStorage.getItem('rm_proto_role') || 'student');
  window.EventSource = function () { this.addEventListener = function () {}; this.close = function () {}; };
  const json = (o, s = 200) => Promise.resolve(new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json' } }));
  window.fetch = function (url, opt = {}) {
    if (!String(url).startsWith('/api')) return Promise.reject(new Error('offline'));
    const path = String(url).slice(4).split('?')[0], m = (opt.method || 'GET').toUpperCase(), body = opt.body ? JSON.parse(opt.body) : {};
    if (path === '/auth/login') { const r = /^admin/i.test(String(body.email || '')) ? 'admin' : 'student'; localStorage.setItem('rm_proto_role', r); return json({ token: 'proto', user: P[r].user }); }
    if (path === '/auth/forgot') return json({ ok: true, message: 'If this email is registered, a reset link was sent.', });
    if (path === '/auth/register') { localStorage.setItem('rm_proto_role', 'student'); return json({ token: 'proto', user: P.student.user }, 201); }
    if (m !== 'GET') { setTimeout(() => typeof toast === 'function' && toast('Prototype: change not saved', ''), 50); return json({ ok: true, id: 1, sent_to_admin: true, contacts: 1, unscheduled: false }, 201); }
    const d = P[role()][path]; return d === undefined ? json({ error: 'Not part of the prototype' }, 404) : json(d);
  };
})();`);
  const accP = path.join(OUT, 'js', 'pages', 'accounts.js');
  fs.writeFileSync(accP, fs.readFileSync(accP, 'utf8').replace("</div>`);\n    authForm('#f', async (d) => { App.login(await POST('/auth/login', d)); });", "</div>\n      <div class=\"demo\">Prototype: type any email and password. An email starting with <code>admin</code> opens the Dorm Admin view.</div>`);\n    authForm('#f', async (d) => { App.login(await POST('/auth/login', d)); });"));
  let html = fs.readFileSync(path.join(OUT, 'index.html'), 'utf8');
  html = html.replace('<script src="js/i18n.js">', '<script src="data.js"></script><script src="shim.js"></script><script src="js/i18n.js">').replace('<title>Roommate Manager</title>', '<title>Roommate Manager — UI prototype</title>');
  fs.writeFileSync(path.join(OUT, 'index.html'), html);
  console.log('Prototype written to', OUT);
})();
