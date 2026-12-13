// App shell: router, navigation, login state, dashboard and the real-time event stream.
const NAV = {
  student: [
    ['', [['dashboard', 'Dashboard', '🏠']]],
    ['Money', [['expenses', 'Expenses', '💸'], ['bills', 'Bills', '🧾'], ['payments', 'Payments', '🤝'], ['receipts', 'Receipts', '📎'], ['reports', 'Reports', '📊']]],
    ['Household', [['house', 'My House', '🏘️'], ['supplies', 'Supplies', '🛒'], ['routines', 'Routines', '🧹'], ['visitors', 'Visitors', '🚪'], ['safety', 'Safety', '🛟'], ['access', 'Access', '🔑'], ['rules', 'House Rules', '📜'], ['complaints', 'Complaints', '📣']]],
    ['Community', [['chat', 'Chat', '💬'], ['polls', 'Polls', '🗳️'], ['notifications', 'Notifications', '🔔'], ['reminders', 'Reminders', '⏰']]],
    ['Account', [['profile', 'Profile', '👤']]],
  ],
  admin: [
    ['', [['dashboard', 'Dashboard', '🏠']]],
    ['Administration', [['households', 'Households', '🏘️'], ['complaints', 'Complaints', '📣'], ['bills', 'Bills', '🧾'], ['visitors', 'Visitors', '🚪'], ['incidents', 'Incidents', '🚨'], ['ids', 'Student IDs', '🪪']]],
    ['Account', [['notifications', 'Notifications', '🔔'], ['profile', 'Profile', '👤']]],
  ],
};

page('dashboard', {
  async render(el) {
    const d = await GET('/dashboard');
    if (d.role === 'admin') {
      const s = (n, l, href, cls = '') => `<a class="card stat ${cls}" href="#/${href}" style="text-decoration:none;color:inherit"><b>${n}</b><span>${esc(t(l))}</span></a>`;
      el.innerHTML = head(`${t('Welcome')}, ${App.user.name}`, 'Dorm administration overview') + `<div class="grid g4">
        ${s(d.houses, 'Households', 'households')}${s(d.students, 'Students', 'households')}${s(d.unassigned, 'Unassigned students', 'households', d.unassigned ? 'warn' : '')}
        ${s(d.openComplaints, 'Open complaints', 'complaints', d.openComplaints ? 'warn' : '')}${s(d.pendingVisitors, 'Visitor requests', 'visitors', d.pendingVisitors ? 'warn' : '')}
        ${s(d.openIncidents, 'Open incidents', 'incidents', d.openIncidents ? 'bad' : '')}${s(d.pendingIds, 'IDs to verify', 'ids', d.pendingIds ? 'warn' : '')}${s(d.overdueBills, 'Overdue bills', 'bills', d.overdueBills ? 'bad' : '')}</div>`;
      return;
    }
    if (!d.house) { el.innerHTML = head(`${t('Welcome')}, ${App.user.name}`) + `<div class="card empty"><h2>${t('You are not assigned to a house group yet')}</h2><p>${t('Ask the dorm admin to assign you to an apartment.')}</p></div>`; return; }
    const b = d.balances;
    el.innerHTML = head(`${t('Welcome')}, ${App.user.name}`, `${d.house.name} · ${t('Apartment')} ${d.house.apartment_no}`,
      `<button class="btn" onclick="A.quickExpense()">＋ ${t('Add expense')}</button><button class="btn" onclick="location.hash='#/supplies'">＋ ${t('Add supply')}</button><button class="btn" onclick="location.hash='#/routines'">＋ ${t('Create routine')}</button>`) + `
      <div class="grid g4">
        <a class="card stat ${b.totalOwe ? 'bad' : ''}" href="#/payments" style="text-decoration:none;color:inherit"><b>${egp(b.totalOwe)}</b><span>${t('You owe')}</span></a>
        <a class="card stat ${b.totalOwed ? 'good' : ''}" href="#/payments" style="text-decoration:none;color:inherit"><b>${egp(b.totalOwed)}</b><span>${t('You are owed')}</span></a>
        <a class="card stat ${d.pendingPayments ? 'warn' : ''}" href="#/payments" style="text-decoration:none;color:inherit"><b>${d.pendingPayments}</b><span>${t('Payments to confirm')}</span></a>
        <a class="card stat" href="#/notifications" style="text-decoration:none;color:inherit"><b>${d.unread}</b><span>${t('Unread notifications')}</span></a>
      </div>
      <div class="grid g2 gap">
        <div class="card"><h2>${t('Upcoming bills')}</h2>${table([{ h: 'Type', f: (x) => esc(t(x.type)) }, { h: 'Amount', f: (x) => egp(x.amount) }, { h: 'Due date', f: (x) => esc(x.due_date) + (x.due_date < today() ? ' ' + pill('overdue') : '') }], d.upcomingBills, 'No pending bills')}</div>
        <div class="card"><h2>${t('My chores')}</h2>${table([{ h: 'Task', f: (x) => esc(x.task) }, { h: 'Due', f: (x) => fdt(x.due_at) + (x.due_at < new Date().toISOString().slice(0, 10) ? '' : '') }], d.myRoutines, 'No chores assigned to you')}</div>
        <div class="card"><h2>${t('Low stock')}</h2>${table([{ h: 'Name', f: (x) => esc(x.name) }, { h: 'Quantity', f: (x) => `${x.quantity} ${esc(x.unit)} ${pill('low', 'Low')}` }], d.lowStock, 'Everything is stocked')}</div>
        <div class="card"><h2>${t('Open polls')}</h2><p class="muted">${d.openPolls} ${t('Open polls').toLowerCase()}</p><a class="btn" href="#/polls">${t('Polls')}</a></div>
      </div>`;
  },
});

A.quickExpense = () => { location.hash = '#/expenses'; setTimeout(() => A.addExpense?.(), 300); };

// ---------------- router & shell ----------------
const AUTH_PAGES = ['login', 'register', 'forgot', 'reset'];
function route() { const [name, ...args] = (location.hash.replace(/^#\/?/, '') || '').split('/'); return { name: name || (App.user ? 'dashboard' : 'login'), args }; }

App.render = async function render() {
  App.live = {}; App.cleanup?.(); App.cleanup = null;
  const { name, args } = route(), root = $('#app');
  document.documentElement.lang = App.lang; document.documentElement.dir = App.lang === 'ar' ? 'rtl' : 'ltr';
  if (!App.user) {
    const p = App.pages[AUTH_PAGES.includes(name) ? name : 'login'];
    root.innerHTML = ''; await p.render(root, args); return;
  }
  let def = App.pages[name];
  if (!def || AUTH_PAGES.includes(name) || !def.roles.includes(App.user.role)) { if (name !== 'dashboard') { location.hash = '#/dashboard'; return; } def = App.pages.dashboard; }
  const groups = NAV[App.user.role].map(([g, items]) => `${g ? `<div class="grp">${esc(t(g))}</div>` : ''}${items.map(([k, l, i]) => `<a href="#/${k}" class="${k === name ? 'active' : ''}"><span>${i}</span>${esc(t(l))}${k === 'notifications' ? `<span class="badge" id="nbadge" ${App.unread ? '' : 'hidden'}>${App.unread}</span>` : ''}</a>`).join('')}`).join('');
  root.innerHTML = `<div class="shell"><aside class="side" id="side"><div class="brand"><i>🏠</i>Roommate Manager</div><nav class="nav">${groups}</nav></aside>
    <div class="main"><div id="urgent"></div><header class="top"><button class="btn menu-btn" onclick="document.getElementById('side').classList.toggle('open')" aria-label="Menu">☰</button>
      ${App.user.role === 'student' && App.user.house_id ? `<button class="btn sos" onclick="A.sos()" title="SOS">🆘 ${t('SOS')}</button>` : ''}
      <div class="who"><button class="lang" onclick="App.toggleLang()">${App.lang === 'ar' ? 'English' : 'العربية'}</button>
        <span class="small muted">${esc(App.user.name)} · ${esc(t(App.user.role === 'admin' ? 'Dorm Admin' : 'Student'))}</span><button class="btn sm" onclick="App.logout()">${t('Log out')}</button></div></header>
      <main class="page" id="page"></main></div></div>`;
  $('#side').addEventListener('click', (e) => { if (e.target.closest('a')) $('#side').classList.remove('open'); });
  const el = $('#page');
  try { await def.render(el, args); } catch (e) { el.innerHTML = `<div class="alert bad">${esc(e.message)}</div>`; }
};

App.toggleLang = () => { App.lang = App.lang === 'ar' ? 'en' : 'ar'; try { localStorage.setItem('rm_lang', App.lang); } catch (e) {} App.render(); };
App.login = (data) => {
  App.token = data.token; App.user = data.user; try { localStorage.setItem('rm_token', data.token); } catch (e) {}
  if (data.user.role !== 'admin') App.hid = null;
  App.connect(); location.hash = '#/dashboard'; App.render();
};
App.logout = (expired) => {
  try { POST('/auth/logout').catch(() => {}); } catch (e) {}
  App.es?.close(); App.token = App.user = null; try { localStorage.removeItem('rm_token'); } catch (e) {}
  location.hash = '#/login'; App.render(); if (expired) toast(t('Please log in again'), 'bad');
};

// ---------------- real-time events ----------------
App.connect = () => {
  App.es?.close(); App.es = new EventSource(`/api/stream?token=${encodeURIComponent(App.token)}`);
  App.es.addEventListener('notification', (e) => {
    const n = JSON.parse(e.data); App.unread++; App.badge(); toast(`🔔 ${n.title}`, n.type === 'safety' ? 'alert' : '');
    App.live?.notification?.(n);
  });
  App.es.addEventListener('alert', (e) => {
    const a = JSON.parse(e.data); const u = $('#urgent');
    if (u) u.innerHTML = `<div class="urgent">🚨 <div class="grow"><b>${esc(a.title)}</b><div class="small">${esc(a.body)}</div></div><button class="btn sm" onclick="this.closest('.urgent').remove()">OK</button></div>`;
  });
  for (const ev of ['message', 'message_deleted', 'poll']) App.es.addEventListener(ev, (e) => App.live?.[ev]?.(JSON.parse(e.data)));
};
App.badge = () => { const b = $('#nbadge'); if (b) { b.textContent = App.unread; b.hidden = !App.unread; } };
App.refreshUnread = async () => { try { App.unread = (await GET('/notifications')).unread; App.badge(); } catch (e) {} };

A.sos = safe(async () => {
  const r = await POST('/sos');
  toast(`🆘 ${t('SOS sent to the dorm admin.')}${r.contacts ? '' : ' ⚠ ' + t('Add emergency contacts in Safety.')}`, 'alert');
});

// ---------------- boot ----------------
window.addEventListener('hashchange', () => App.render());
(async function boot() {
  if (App.token) {
    try { App.user = await GET('/me'); App.connect(); await App.refreshUnread(); } catch (e) { App.token = null; App.user = null; }
  }
  if (!location.hash) location.hash = App.user ? '#/dashboard' : '#/login';
  App.render();
})();
