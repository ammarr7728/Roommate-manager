// Prototype mode: answers every /api call from data.js; writes are accepted but not stored.
(function () {
  const P = window.PROTO, role = () => (localStorage.getItem('rm_proto_role') || 'student');
  window.EventSource = function () { this.addEventListener = function () {}; this.close = function () {}; };
  const json = (o, s = 200) => Promise.resolve(new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json' } }));
  window.fetch = function (url, opt = {}) {
    if (!String(url).startsWith('/api')) return Promise.reject(new Error('offline'));
    const path = String(url).slice(4).split('?')[0], m = (opt.method || 'GET').toUpperCase(), body = opt.body ? JSON.parse(opt.body) : {};
    if (path === '/auth/login') { const r = body.email === P.admin.email ? 'admin' : 'student'; localStorage.setItem('rm_proto_role', r); return json({ token: 'proto', user: P[r].user }); }
    if (path === '/auth/forgot') return json({ ok: true, message: 'If this email is registered, a reset link was sent.', demo_link: '#/login' });
    if (path === '/auth/register') { localStorage.setItem('rm_proto_role', 'student'); return json({ token: 'proto', user: P.student.user }, 201); }
    if (m !== 'GET') { setTimeout(() => typeof toast === 'function' && toast('Prototype: change not saved', ''), 50); return json({ ok: true, id: 1, sent_to_admin: true, contacts: 1, unscheduled: false }, 201); }
    const d = P[role()][path]; return d === undefined ? json({ error: 'Not part of the prototype' }, 404) : json(d);
  };
})();