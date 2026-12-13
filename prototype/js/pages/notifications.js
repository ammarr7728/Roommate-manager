// SS11 Notifications — pages: notifications (with preferences) and reminders. Owner: Shada
const TYPE_ICON = { bill: '🧾', debt: '💸', payment: '🤝', chore: '🧹', complaint: '📣', reminder: '⏰', supply: '🛒', rule: '📜', visitor: '🚪', poll: '🗳️', safety: '🚨' };

page('notifications', {
  async render(el) {
    const tab = sessionStorage.getItem('rm_ntab') || 'list'; A.tab = (k) => { sessionStorage.setItem('rm_ntab', k); App.render(); };
    const d = await GET('/notifications'); App.unread = d.unread; App.badge();
    let body;
    if (tab === 'list') {
      body = `<div class="card">${d.items.length ? d.items.map((n) => `<div class="notif ${n.read ? 'read' : 'unread'}"><span class="dot"></span><div class="grow"><div><span>${TYPE_ICON[n.type] || '🔔'}</span> <b>${esc(n.title)}</b></div>
        ${n.body ? `<div class="small muted">${esc(n.body)}</div>` : ''}<div class="small muted">${fdt(n.created_at)} · ${esc(t(n.type))}</div></div>
        <div>${n.link && App.pages[n.link.replace('#/', '')]?.roles.includes(App.user.role) ? `<a class="btn sm" href="${esc(n.link)}" onclick="A.markRead(${n.id})">${t('Open')}</a> ` : ''}${n.read ? '' : `<button class="btn sm" onclick="A.markRead(${n.id},true)">${t('Mark as read')}</button>`}</div></div>`).join('') : `<div class="empty">${t('No notifications')}</div>`}</div>`;
    } else {
      const prefs = await GET('/notification-prefs');
      body = `<div class="card" style="max-width:520px"><h2>${t('Which notifications do you want?')}</h2>${prefs.map((p) => `<label class="row between" style="padding:8px 0;border-bottom:1px solid var(--line)"><span>${TYPE_ICON[p.type]} ${esc(t(p.type))}${p.locked ? ` <span class="small muted">(${t('always on')})</span>` : ''}</span>
        <input type="checkbox" ${p.enabled ? 'checked' : ''} ${p.locked ? 'disabled' : ''} onchange="A.pref('${p.type}',this.checked)"></label>`).join('')}</div>`;
    }
    el.innerHTML = head('Notifications', `${d.unread} ${t('unread')}`, `<button class="btn" onclick="A.readAll()">${t('Mark all as read')}</button>`) + tabs([['list', 'Notifications'], ['prefs', 'Preferences']], tab) + body;
    A.markRead = safe(async (id, reload) => { await POST(`/notifications/${id}/read`); if (reload) App.render(); });
    A.readAll = safe(async () => { await POST('/notifications/read-all'); App.render(); });
    A.pref = safe(async (type, on) => { await PUT('/notification-prefs', { [type]: on }); toast(t('Preference saved'), 'ok'); });
    App.live.notification = () => { if (tab === 'list') App.render(); };
  },
});

page('reminders', {
  roles: ['student'],
  async render(el) {
    const list = await GET('/reminders');
    el.innerHTML = head('Reminders', 'Personal reminders — you get a notification at the chosen time', `<button class="btn primary" onclick="A.addRem()">＋ ${t('New reminder')}</button>`) +
      `<div class="card">${table([{ h: 'Title', f: (r) => `<b>${esc(r.title)}</b>` }, { h: 'Remind me at', f: (r) => fdt(r.remind_at) }, { h: 'Status', f: (r) => pill(r.status === 'sent' ? 'completed' : 'pending', r.status === 'sent' ? 'Sent' : 'Pending') },
        { h: 'Actions', f: (r) => `${r.status === 'sent' ? `<button class="btn sm" onclick="A.snooze(${r.id})">💤 ${t('Snooze')}</button> ` : ''}<button class="btn sm" onclick="A.editRem(${r.id})">${t('Edit')}</button> <button class="btn sm danger" onclick="A.delRem(${r.id})">${t('Delete')}</button>` }], list, 'No reminders')}</div>`;
    const f = (r) => [{ name: 'title', label: 'Title', value: r?.title, required: true }, { name: 'remind_at', label: 'Remind me at', type: 'datetime-local', min: nowLocal(), value: r ? r.remind_at.replace(' ', 'T') : nowLocal(60), required: true }];
    A.addRem = () => formModal('New reminder', f(), async (d) => { await POST('/reminders', d); toast(t('Reminder set'), 'ok'); App.render(); }, { single: true });
    A.editRem = (id) => formModal('Edit reminder', f(list.find((x) => x.id === id)), async (d) => { await PUT(`/reminders/${id}`, d); App.render(); }, { single: true });
    A.delRem = safe(async (id) => { await DEL(`/reminders/${id}`); App.render(); });
    A.snooze = (id) => formModal('Snooze', [{ name: 'minutes', label: 'Snooze for (minutes)', type: 'select', options: [[10, '10'], [30, '30'], [60, '60'], [180, '180'], [1440, '1440']], value: 10 }], async (d) => { await POST(`/reminders/${id}/snooze`, d); App.render(); }, { single: true });
    App.live.notification = () => App.render();
  },
});
