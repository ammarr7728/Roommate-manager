// SS2 Households — pages: my house + roommates, admin households, complaints (student + admin). Owner: Sondos
const MEMBER_ROW = (m) => `<div class="row" style="padding:8px 0;border-bottom:1px solid var(--line)">${avatar(m.name, m.photo_file_id)}<div class="grow"><b>${esc(m.name)}</b> ${m.room_number ? `<span class="muted small">· ${t('Room')} ${esc(m.room_number)}</span>` : ''}
  <div class="small muted">${esc(m.email)}${m.phone ? ' · ' + esc(m.phone) : ''}</div></div></div>`;

page('house', {
  roles: ['student'],
  async render(el) {
    const h = await GET('/my-house');
    if (!h) { el.innerHTML = head('My House') + `<div class="card empty">${t('You are not assigned to a house group yet')}</div>`; return; }
    el.innerHTML = head('My House', `${h.name} · ${t('Apartment')} ${h.apartment_no}`) + `<div class="grid g2"><div class="card"><h2>${t('House details')}</h2>
      <table><tbody><tr><th>${t('House name')}</th><td>${esc(h.name)}</td></tr><tr><th>${t('Apartment number')}</th><td>${esc(h.apartment_no)}</td></tr>
      <tr><th>${t('Capacity')}</th><td>${h.members.length} / ${h.capacity}</td></tr></tbody></table></div>
      <div class="card"><h2>${t('Roommates')}</h2>${h.members.map(MEMBER_ROW).join('')}</div></div>`;
  },
});

page('households', {
  roles: ['admin'],
  async render(el) {
    const [houses, students] = await Promise.all([GET('/houses'), GET('/students')]);
    const free = students.filter((s) => !s.house_id);
    el.innerHTML = head('Households', 'Create apartments and manage who lives where', `<button class="btn primary" onclick="A.newHouse()">＋ ${t('Create house group')}</button>`) + `
      <div class="grid g2">${houses.map((h) => `<div class="card"><div class="row between"><div><h2 style="margin:0">${esc(h.name)}</h2><div class="muted small">${t('Apartment')} ${esc(h.apartment_no)} · ${h.members.length}/${h.capacity} ${t('Members')}</div></div>
        <div class="bar" style="width:90px"><i style="width:${Math.round(100 * h.members.length / h.capacity)}%"></i></div></div>
        ${h.members.length ? table([{ h: 'Name', f: (m) => `${esc(m.name)}<div class="small muted">${esc(m.room_number ? t('Room') + ' ' + m.room_number : '')}</div>` },
          { h: 'Actions', f: (m) => `<button class="btn sm" onclick="A.move(${h.id},${m.id})">${t('Move')}</button> <button class="btn sm danger" onclick="A.removeFrom(${h.id},${m.id})">${t('Remove')}</button>` }], h.members) : `<div class="empty">${t('No members yet')}</div>`}
        <div class="row gap"><button class="btn" onclick="A.assign(${h.id})" ${h.members.length >= h.capacity ? 'disabled' : ''}>＋ ${t('Assign student')}</button></div></div>`).join('')}</div>
      <div class="card gap"><h2>${t('Unassigned students')} (${free.length})</h2>${table([{ h: 'Name', f: (s) => esc(s.name) }, { h: 'University ID', f: (s) => esc(s.university_id) }, { h: 'Email', f: (s) => esc(s.email) }], free, 'Everyone is assigned')}</div>`;
    const reload = () => App.render();
    A.newHouse = () => formModal('Create house group', [{ name: 'name', label: 'House name', required: true }, { name: 'apartment_no', label: 'Apartment number', required: true }, { name: 'capacity', label: 'Capacity', type: 'number', min: 1, max: 20, value: 4, required: true }],
      async (d) => { await POST('/houses', d); toast(t('House group created'), 'ok'); reload(); }, { single: true });
    A.assign = (hid) => formModal('Assign student', [{ name: 'user_id', label: 'Student', type: 'select', options: free.map((s) => [s.id, `${s.name} (${s.university_id})`]), required: true, blank: 'Select' }, { name: 'room_number', label: 'Room', placeholder: 'e.g. A2' }],
      async (d) => { await POST(`/houses/${hid}/assign`, d); toast(t('Student assigned'), 'ok'); reload(); }, { single: true });
    A.move = (from, uid) => formModal('Move student', [{ name: 'to_house_id', label: 'Move to', type: 'select', options: houses.filter((h) => h.id !== from).map((h) => [h.id, `${h.name} (${h.members.length}/${h.capacity})`]), required: true, blank: 'Select' }],
      async (d) => { await POST(`/houses/${from}/move`, { user_id: uid, to_house_id: d.to_house_id }); toast(t('Student moved'), 'ok'); reload(); }, { single: true });
    A.removeFrom = safe(async (hid, uid) => { if (!(await confirmBox('Remove this student from the house group?', { yes: 'Remove', danger: true }))) return; await POST(`/houses/${hid}/remove`, { user_id: uid }); toast(t('Student removed'), 'ok'); reload(); });
  },
});

// ---------------- complaints (FR 4) ----------------
page('complaints', {
  async render(el) {
    const admin = App.user.role === 'admin';
    let status = admin ? (sessionStorage.getItem('rm_cstatus') || '') : '';
    const STATUSES = ['Open', 'Under Review', 'Confirmed', 'Rejected', 'Resolved'];
    const list = await GET('/complaints' + (admin && status ? `?status=${encodeURIComponent(status)}` : ''));
    const cols = [
      { h: '#', f: (c) => c.id }, ...(admin ? [{ h: 'Household', f: (c) => esc(c.house_name) }] : []),
      { h: 'Type', f: (c) => c.kind === 'item' ? `📦 ${esc(c.item_name)}` : `👥 ${esc(c.reporter_name)} → ${esc(c.against_name)}<div class="small muted">${esc(c.rule_title || '')}</div>` },
      { h: 'Description', f: (c) => esc(c.description) }, { h: 'Status', f: (c) => pill(c.status) },
      { h: 'Response', f: (c) => esc(c.response || '—') },
      ...(admin ? [{ h: 'Actions', f: (c) => `<button class="btn sm" onclick="A.review(${c.id})">${t('Review')}</button>${c.status === 'Confirmed' && c.kind === 'roommate' && !c.penalty_requested ? ` <button class="btn sm danger" onclick="A.penalty(${c.id})">${t('Request penalty')}</button>` : ''}${c.penalty_requested ? ' ' + pill('info', 'Penalty requested') : ''}` }] : []),
    ];
    el.innerHTML = head('Complaints', admin ? 'Review complaints of every household' : 'Report a problem with a roommate or the apartment',
      admin ? `<select id="cs" style="width:auto"><option value="">${t('All')}</option>${STATUSES.map((s) => `<option${s === status ? ' selected' : ''}>${s}</option>`).join('')}</select>`
        : `<button class="btn primary" onclick="A.newComplaint('roommate')">＋ ${t('New complaint')}</button><button class="btn" onclick="A.newComplaint('item')">📦 ${t('Report missing/damaged item')}</button>`) +
      `<div class="card">${table(cols, list, 'No complaints')}</div>`;
    $('#cs')?.addEventListener('change', (e) => { sessionStorage.setItem('rm_cstatus', e.target.value); App.render(); });
    A.newComplaint = safe(async (kind) => {
      const [roommates, rules] = kind === 'roommate' ? await Promise.all([GET('/roommates'), GET('/rules')]) : [[], []];
      const f = kind === 'roommate'
        ? [{ name: 'against_user_id', label: 'Roommate', type: 'select', options: memberOptions(roommates), required: true, blank: 'Select' }, { name: 'rule_id', label: 'Violated rule', type: 'select', options: rules.map((r) => [r.id, r.title]), required: true, blank: 'Select', hint: rules.length ? '' : 'Your house has no rules yet — add one in House Rules.' }, { name: 'description', label: 'Description', type: 'textarea', required: true }]
        : [{ name: 'item_name', label: 'Item name', required: true }, { name: 'description', label: 'Description', type: 'textarea', required: true }];
      formModal(kind === 'item' ? 'Report missing/damaged item' : 'New complaint', f, async (d) => { await POST('/complaints', { ...d, kind }); toast(t('Complaint submitted'), 'ok'); App.render(); }, { single: true });
    });
    A.review = (id) => { const c = list.find((x) => x.id === id); formModal('Review', [{ name: 'status', label: 'Status', type: 'select', options: STATUSES.map((s) => [s, s]), value: c.status }, { name: 'response', label: 'Response', type: 'textarea', value: c.response || '' }],
      async (d) => { await PUT(`/complaints/${id}`, d); toast(t('Complaint updated'), 'ok'); App.render(); }, { single: true }); };
    A.penalty = safe(async (id) => { await POST(`/complaints/${id}/penalty`); toast(t('Penalty requested'), 'ok'); App.render(); });
  },
});
