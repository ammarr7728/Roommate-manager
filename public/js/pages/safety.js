// SS12 Visitors & Safety — pages: visitors, safety (student), incidents (admin). Owner: Aya
page('visitors', {
  async render(el) {
    const admin = App.user.role === 'admin', st = sessionStorage.getItem('rm_vst') || '';
    const list = await GET(admin ? '/admin/visitors' : '/visitors' + (st ? `?status=${st}` : ''));
    const STAT = ['pending', 'approved', 'rejected', 'inside', 'left', 'overstay'];
    const cols = [{ h: 'Visitor name', f: (v) => `<b>${esc(v.visitor_name)}</b>` }, ...(admin ? [{ h: 'Household', f: (v) => esc(v.house_name) }] : []), { h: 'Host', f: (v) => esc(v.host_name) },
      { h: 'Date', f: (v) => esc(v.date) }, { h: 'Time', f: (v) => `${esc(v.arrive_time)} – ${esc(v.depart_time)}` }, { h: 'Status', f: (v) => pill(v.status) + (v.reason ? `<div class="small muted">${esc(v.reason)}</div>` : '') },
      { h: 'Actions', f: (v) => admin ? (v.status === 'pending' ? `<button class="btn sm primary" onclick="A.decideV(${v.id},'approve')">${t('Approve')}</button> <button class="btn sm danger" onclick="A.decideV(${v.id},'reject')">${t('Reject')}</button>` : '')
        : v.host_id === App.user.id ? (v.status === 'approved' ? `<button class="btn sm primary" onclick="A.vAct(${v.id},'checkin')">${t('Check in')}</button>` : ['inside', 'overstay'].includes(v.status) && !v.checkout_at ? `<button class="btn sm" onclick="A.vAct(${v.id},'checkout')">${t('Check out')}</button>` : '') : '' }];
    el.innerHTML = head('Visitors', admin ? 'Approve or reject visitor requests' : 'Request visitors and track their visit',
      (admin ? '' : `<button class="btn primary" onclick="A.addVisitor()">＋ ${t('Request visitor')}</button>`) + (admin ? '' : `<select id="vs" style="width:auto"><option value="">${t('All')}</option>${STAT.map((s) => `<option value="${s}"${s === st ? ' selected' : ''}>${esc(t(s))}</option>`).join('')}</select>`)) + `<div class="card">${table(cols, list, 'No visitors')}</div>`;
    $('#vs')?.addEventListener('change', (e) => { sessionStorage.setItem('rm_vst', e.target.value); App.render(); });
    A.addVisitor = () => formModal('Request visitor', [{ name: 'visitor_name', label: 'Visitor name', required: true }, { name: 'date', label: 'Date', type: 'date', min: today(), value: today(), required: true }, { name: 'arrive_time', label: 'Arrival', type: 'time', required: true }, { name: 'depart_time', label: 'Departure', type: 'time', required: true }],
      async (d) => { await POST('/visitors', d); toast(t('Request sent to the dorm admin'), 'ok'); App.render(); });
    A.decideV = (id, action) => action === 'approve' ? safe(async () => { await POST(`/visitors/${id}/decide`, { action }); App.render(); })()
      : formModal('Reject', [{ name: 'reason', label: 'Reason', type: 'textarea' }], async (d) => { await POST(`/visitors/${id}/decide`, { action, reason: d.reason }); App.render(); }, { single: true });
    A.vAct = safe(async (id, a) => { await POST(`/visitors/${id}/${a}`); App.render(); });
  },
});

const INCIDENT_TYPES = [['fire', 'Fire'], ['medical', 'Medical'], ['gas leak', 'Gas leak'], ['break-in', 'Break-in'], ['other', 'Other']];
page('safety', {
  roles: ['student'],
  async render(el) {
    const [inc, contacts] = await Promise.all([GET('/incidents'), GET('/emergency-contacts')]);
    el.innerHTML = head('Safety', 'Report incidents and keep emergency contacts up to date', `<button class="btn danger" onclick="A.report()">🚨 ${t('Report incident')}</button>`) +
      (contacts.length ? '' : `<div class="alert warn">⚠ ${t('You have no emergency contacts. Add one so it is sent with your SOS.')}</div>`) + `
      <div class="grid g2"><div class="card"><div class="row between"><h2>${t('Emergency contacts')}</h2><button class="btn sm" onclick="A.addContact()">＋ ${t('Add contact')}</button></div>
        ${table([{ h: 'Name', f: (c) => esc(c.name) }, { h: 'Phone', f: (c) => esc(c.phone) }, { h: 'Relationship', f: (c) => esc(c.relationship) },
          { h: 'Actions', f: (c) => `<button class="btn sm" onclick="A.editContact(${c.id})">${t('Edit')}</button> <button class="btn sm danger" onclick="A.delContact(${c.id})">${t('Delete')}</button>` }], contacts, 'No contacts yet')}</div>
        <div class="card"><h2>${t('SOS')}</h2><p class="muted">${t('The red SOS button at the top sends your name, room and emergency contacts to the dorm admin with one click.')}</p><button class="btn sos" onclick="A.sos()">🆘 ${t('SOS')}</button></div></div>
      <div class="card gap"><h2>${t('Incident history')}</h2>${table([{ h: 'Date', f: (i) => fdt(i.created_at) }, { h: 'Type', f: (i) => (i.sos ? '🆘 SOS' : '🚨 ' + esc(t(i.type))) + `<div class="small muted">${esc(i.reporter_name)}</div>` }, { h: 'Description', f: (i) => esc(i.description || '') },
        { h: 'Status', f: (i) => pill(i.status) }, { h: 'Response', f: (i) => esc(i.response || '—') }], inc, 'No incidents reported')}</div>`;
    A.report = () => formModal('Report incident', [{ name: 'type', label: 'Incident type', type: 'select', options: INCIDENT_TYPES, required: true }, { name: 'room', label: 'Room', value: App.user.room_number || '' }, { name: 'description', label: 'Description', type: 'textarea' }],
      async (d) => { await POST('/incidents', d); toast(t('Urgent alert sent to everyone in the house and the admin'), 'alert'); App.render(); }, { single: true, submit: 'Send alert' });
    const cf = (c) => [{ name: 'name', label: 'Name', value: c?.name, required: true }, { name: 'phone', label: 'Phone', value: c?.phone, required: true, maxlength: 11, hint: '11 digits' }, { name: 'relationship', label: 'Relationship', value: c?.relationship, required: true }];
    A.addContact = () => formModal('Add contact', cf(), async (d) => { await POST('/emergency-contacts', d); App.render(); }, { single: true });
    A.editContact = (id) => formModal('Edit contact', cf(contacts.find((x) => x.id === id)), async (d) => { await PUT(`/emergency-contacts/${id}`, d); App.render(); }, { single: true });
    A.delContact = safe(async (id) => { await DEL(`/emergency-contacts/${id}`); App.render(); });
  },
});

page('incidents', {
  roles: ['admin'],
  async render(el) {
    const list = await GET('/incidents');
    el.innerHTML = head('Incidents', 'Incidents and SOS alerts of all households') + `<div class="card">${table([{ h: 'Date', f: (i) => fdt(i.created_at) }, { h: 'Household', f: (i) => esc(i.house_name) },
      { h: 'Type', f: (i) => (i.sos ? '🆘 SOS' : '🚨 ' + esc(t(i.type))) + `<div class="small muted">${esc(i.reporter_name)} ${i.room ? '· ' + esc(i.room) : ''}</div>` }, { h: 'Details', f: (i) => esc(i.details || i.description || '') },
      { h: 'Status', f: (i) => pill(i.status) + (i.response ? `<div class="small muted">${esc(i.response)}</div>` : '') }, { h: 'Actions', f: (i) => `<button class="btn sm" onclick="A.upd(${i.id})">${t('Update')}</button>` }], list, 'No incidents')}</div>`;
    A.upd = (id) => formModal('Update', [{ name: 'status', label: 'Status', type: 'select', options: [['Open', 'Open'], ['Acknowledged', 'Acknowledged'], ['Resolved', 'Resolved']], value: list.find((x) => x.id === id).status }, { name: 'response', label: 'Response', type: 'textarea' }],
      async (d) => { await PUT(`/incidents/${id}`, d); App.render(); }, { single: true });
  },
});
