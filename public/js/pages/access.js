// SS8 Access + SS9 Rules — pages: access, ids (admin), rules. Owner: Jana
page('access', {
  roles: ['student'],
  async render(el) {
    const [sid, sched, entries] = await Promise.all([GET('/student-id'), GET('/entry-hours'), GET('/entries')]);
    const tab = sessionStorage.getItem('rm_acctab') || 'id'; A.tab = (k) => { sessionStorage.setItem('rm_acctab', k); App.render(); };
    const verified = sid?.status === 'verified';
    const body = {
      id: `<div class="card" style="max-width:560px"><h2>${t('Student ID')}</h2>${sid ? `<div class="row">${pill(sid.status)}<b>${esc(sid.number)}</b></div>${sid.photo_file_id ? `<img src="${fileUrl(sid.photo_file_id)}" alt="" style="max-width:260px;border-radius:10px;margin-top:10px;display:block">` : ''}` : `<p class="muted">${t('No student ID registered yet.')}</p>`}
        <div class="row gap"><button class="btn primary" onclick="A.regId()">${sid ? t('Update') : t('Register')}</button></div>${sid ? `<p class="hint">${t('Updating your ID sends it for verification again.')}</p>` : ''}</div>`,
      hours: `<div class="grid g2"><div class="card"><div class="row between"><h2>${t('Entry hours')}</h2><button class="btn sm primary" onclick="A.addHours()">＋ ${t('Add')}</button></div>
        ${table([{ h: 'Day', f: (h) => esc(t(h.day)) }, { h: 'Time', f: (h) => `${esc(h.start_time)} – ${esc(h.end_time)}` }, { h: 'Created by', f: (h) => esc(h.creator_name) },
          { h: 'Actions', f: (h) => h.created_by === App.user.id ? `<button class="btn sm" onclick="A.editHours(${h.id})">${t('Edit')}</button> <button class="btn sm danger" onclick="A.delHours(${h.id})">${t('Cancel')}</button>` : '' }], sched.hours, 'No entry hours yet')}</div>
        <div class="card"><div class="row between"><h2>${t('Guest visits')}</h2><button class="btn sm primary" onclick="A.addGuest()">＋ ${t('Add')}</button></div>
        ${table([{ h: 'Guest name', f: (g) => esc(g.guest_name) }, { h: 'Date', f: (g) => `${esc(g.date)} ${esc(g.time)}` }, { h: 'Created by', f: (g) => esc(g.creator_name) },
          { h: 'Actions', f: (g) => g.created_by === App.user.id ? `<button class="btn sm" onclick="A.editGuest(${g.id})">${t('Edit')}</button> <button class="btn sm danger" onclick="A.delGuest(${g.id})">${t('Cancel')}</button>` : '' }], sched.guests, 'No guest visits')}</div></div>`,
      log: `<div class="card"><div class="row between"><h2>${t('Entry log')}</h2><button class="btn sm primary" onclick="A.logEntry()" ${verified ? '' : 'disabled'}>＋ ${t('Log entry')}</button></div>${verified ? '' : `<div class="alert warn">${t('Your student ID must be verified before you can log entries.')}</div>`}
        ${table([{ h: 'Name', f: (e) => esc(e.name) }, { h: 'Date', f: (e) => esc(e.date) }, { h: 'Time', f: (e) => esc(e.time) }, { h: 'Status', f: (e) => e.unscheduled ? pill('unscheduled', 'Outside allowed hours') : pill('ok', 'Scheduled') }], entries, 'No entries logged')}</div>`,
    }[tab];
    el.innerHTML = head('Access', 'Student ID, entry hours and entry log') + tabs([['id', 'Student ID'], ['hours', 'Entry hours & guests'], ['log', 'Entry log']], tab) + body;
    A.regId = () => formModal(sid ? 'Update student ID' : 'Register student ID', [{ name: 'number', label: 'ID number (7 digits)', value: sid?.number || '', required: true, maxlength: 7 }, { name: 'photo', label: 'ID card photo', type: 'file', accept: 'image/*', hint: 'Max 5 MB' }],
      async (d) => { await POST('/student-id', d); toast(t('Sent for verification'), 'ok'); App.render(); }, { single: true });
    const DAYS = sched.days.map((d) => [d, t(d)]);
    const hf = (h) => [{ name: 'day', label: 'Day', type: 'select', options: DAYS, value: h?.day }, { name: 'start_time', label: 'Start', type: 'time', value: h?.start_time || '08:00', required: true }, { name: 'end_time', label: 'End', type: 'time', value: h?.end_time || '22:00', required: true }];
    A.addHours = () => formModal('Add entry hours', hf(), async (d) => { await POST('/entry-hours', d); App.render(); }, { single: true });
    A.editHours = (id) => formModal('Edit entry hours', hf(sched.hours.find((x) => x.id === id)), async (d) => { await PUT(`/entry-hours/${id}`, d); App.render(); }, { single: true });
    A.delHours = safe(async (id) => { await DEL(`/entry-hours/${id}`); App.render(); });
    const gf = (g) => [{ name: 'guest_name', label: 'Guest name', value: g?.guest_name, required: true }, { name: 'date', label: 'Date', type: 'date', value: g?.date || today(), required: true }, { name: 'time', label: 'Time', type: 'time', value: g?.time || '18:00', required: true }];
    A.addGuest = () => formModal('Add guest visit', gf(), async (d) => { await POST('/guest-visits', d); App.render(); }, { single: true });
    A.editGuest = (id) => formModal('Edit guest visit', gf(sched.guests.find((x) => x.id === id)), async (d) => { await PUT(`/guest-visits/${id}`, d); App.render(); }, { single: true });
    A.delGuest = safe(async (id) => { await DEL(`/guest-visits/${id}`); App.render(); });
    A.logEntry = () => formModal('Log entry', [{ name: 'date', label: 'Date', type: 'date', value: today() }, { name: 'time', label: 'Time', type: 'time', value: nowLocal().slice(11) }],
      async (d) => { const r = await POST('/entries', d); toast(r.unscheduled ? '⚠ ' + t('Entry logged outside the allowed hours') : t('Entry logged'), r.unscheduled ? 'bad' : 'ok'); App.render(); }, { single: true });
  },
});

page('ids', {
  roles: ['admin'],
  async render(el) {
    const list = await GET('/student-ids');
    el.innerHTML = head('Student IDs', 'Verify the ID cards submitted by students') + `<div class="card">${table([{ h: 'Student', f: (s) => `<b>${esc(s.name)}</b><div class="small muted">${esc(s.university_id)} · ${esc(s.house_name || '')}</div>` }, { h: 'ID number (7 digits)', f: (s) => esc(s.number) },
      { h: 'ID card photo', f: (s) => s.photo_file_id ? `<a href="${fileUrl(s.photo_file_id)}" target="_blank" rel="noopener"><img src="${fileUrl(s.photo_file_id)}" alt="" style="height:50px;border-radius:6px"></a>` : '—' }, { h: 'Status', f: (s) => pill(s.status) },
      { h: 'Actions', f: (s) => `<button class="btn sm primary" onclick="A.idd(${s.user_id},'verify')">${t('Verify')}</button> <button class="btn sm danger" onclick="A.idd(${s.user_id},'reject')">${t('Reject')}</button>` }], list, 'No student IDs submitted')}</div>`;
    A.idd = safe(async (u, action) => { await POST(`/student-ids/${u}/decide`, { action }); App.render(); });
  },
});

page('rules', {
  roles: ['student'],
  async render(el) {
    const [cats, house] = await Promise.all([GET('/rule-categories'), GET('/my-house')]);
    const cat = sessionStorage.getItem('rm_rcat') || '', tab = sessionStorage.getItem('rm_rtab') || 'rules';
    A.tab = (k) => { sessionStorage.setItem('rm_rtab', k); App.render(); };
    const [rules, hist] = await Promise.all([GET('/rules' + (cat ? `?category=${cat}` : '')), GET('/penalty-history?all=1')]);
    const mem = house.members, me = App.user.id;
    const body = tab === 'rules' ? `<div class="row" style="margin-bottom:12px"><select id="rc" style="width:auto"><option value="">${t('All')}</option>${cats.map((c) => `<option value="${c}"${c === cat ? ' selected' : ''}>${esc(t(c))}</option>`).join('')}</select></div>
      <div class="grid g2">${rules.map((r) => `<div class="card"><div class="row between"><h3>${esc(r.title)}</h3>${pill('info', r.category)}</div><p class="muted">${esc(r.description || '')}</p>
        ${r.penalty_desc ? `<div class="small">⚖ <b>${t('Penalty')}:</b> ${esc(r.penalty_desc)} (${r.penalty_points} ${t('Points')})</div>` : `<div class="small muted">${t('No penalty defined')}</div>`}<div class="small muted">${t('Created by')} ${esc(r.creator_name)}</div>
        <div class="row gap"><button class="btn sm" onclick="A.violate(${r.id})">⚠ ${t('Record violation')}</button>${r.created_by === me ? `<button class="btn sm" onclick="A.editRule(${r.id})">${t('Edit')}</button><button class="btn sm danger" onclick="A.delRule(${r.id})">${t('Delete')}</button>` : ''}</div></div>`).join('') || `<div class="card empty">${t('No rules yet')}</div>`}</div>`
      : `<div class="grid g2"><div class="card"><h2>${t('Penalties')}</h2>${table([{ h: 'Roommate', f: (p) => esc(p.user_name) }, { h: 'Rule', f: (p) => esc(p.rule_title) + (p.penalty_desc ? `<div class="small muted">${esc(p.penalty_desc)}</div>` : '') }, { h: 'Date', f: (p) => esc(p.date) }, { h: 'Status', f: (p) => pill(p.status) },
        { h: 'Actions', f: (p) => p.status === 'pending' && p.recorded_by === me ? `<button class="btn sm primary" onclick="A.complete(${p.id})">${t('Mark as completed')}</button>` : '' }], hist.penalties, 'No penalties')}</div>
        <div class="card"><div class="row between"><h2>${t('Rewards')}</h2><button class="btn sm primary" onclick="A.reward()">＋ ${t('Give reward')}</button></div>${table([{ h: 'Roommate', f: (w) => esc(w.user_name) }, { h: 'Description', f: (w) => esc(w.description) }, { h: 'Date', f: (w) => esc(w.date) }], hist.rewards, 'No rewards yet')}</div></div>`;
    el.innerHTML = head('House Rules', 'Rules, penalties and rewards of your house', `<button class="btn primary" onclick="A.addRule()">＋ ${t('Add rule')}</button>`) + tabs([['rules', 'Rules'], ['history', 'Penalties & rewards']], tab) + body;
    $('#rc')?.addEventListener('change', (e) => { sessionStorage.setItem('rm_rcat', e.target.value); App.render(); });
    const rf = (r) => [{ name: 'title', label: 'Title', value: r?.title, required: true }, { name: 'category', label: 'Category', type: 'select', options: cats.map((c) => [c, t(c)]), value: r?.category || 'other' }, { name: 'description', label: 'Description', type: 'textarea', value: r?.description || '' },
      { name: 'penalty_desc', label: 'Penalty', value: r?.penalty_desc || '', placeholder: 'e.g. wash the dishes for a week' }, { name: 'penalty_points', label: 'Points', type: 'number', min: 0, value: r?.penalty_points || 0 }];
    A.addRule = () => formModal('Add rule', rf(), async (d) => { await POST('/rules', d); toast(t('Rule added — roommates notified'), 'ok'); App.render(); }, { single: true });
    A.editRule = (id) => formModal('Edit rule', rf(rules.find((x) => x.id === id)), async (d) => { await PUT(`/rules/${id}`, d); App.render(); }, { single: true });
    A.delRule = safe(async (id) => { if (!(await confirmBox('Delete this rule?', { yes: 'Delete', danger: true }))) return; await DEL(`/rules/${id}`); App.render(); });
    A.violate = (id) => formModal('Record violation', [{ name: 'user_id', label: 'Roommate', type: 'select', options: memberOptions(mem, me), required: true, blank: 'Select' }, { name: 'date', label: 'Date', type: 'date', value: today() }, { name: 'note', label: 'Note', type: 'textarea' }],
      async (d) => { await POST('/violations', { ...d, rule_id: id }); toast(t('Violation recorded'), 'ok'); A.tab('history'); }, { single: true });
    A.complete = safe(async (id) => { await POST(`/violations/${id}/complete`); App.render(); });
    A.reward = () => formModal('Give reward', [{ name: 'user_id', label: 'Roommate', type: 'select', options: memberOptions(mem, me), required: true, blank: 'Select' }, { name: 'description', label: 'Description', required: true }, { name: 'date', label: 'Date', type: 'date', value: today() }],
      async (d) => { await POST('/rewards', d); App.render(); }, { single: true });
  },
});
