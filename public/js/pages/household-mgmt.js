// SS7 Household Management — pages: supplies, routines. Owner: Aya
page('supplies', {
  roles: ['student'],
  async render(el) {
    const list = await GET('/supplies');
    el.innerHTML = head('Supplies', 'Shared household inventory', `<button class="btn primary" onclick="A.addSupply()">＋ ${t('Add supply')}</button>`) +
      `<div class="card">${table([{ h: 'Name', f: (s) => `<b>${esc(s.name)}</b>` }, { h: 'Category', f: (s) => esc(s.category) },
        { h: 'Quantity', f: (s) => `<span class="row" style="gap:6px"><button class="btn sm" onclick="A.qty(${s.id},${s.quantity - 1})">−</button><b>${s.quantity} ${esc(s.unit)}</b><button class="btn sm" onclick="A.qty(${s.id},${s.quantity + 1})">+</button></span>` },
        { h: 'Low-stock threshold', f: (s) => s.threshold }, { h: 'Status', f: (s) => s.low ? pill('low', 'Low stock') : pill('ok', 'OK') },
        { h: 'Actions', f: (s) => `<button class="btn sm" onclick="A.editSupply(${s.id})">${t('Edit')}</button> <button class="btn sm danger" onclick="A.delSupply(${s.id})">${t('Delete')}</button>` }], list, 'No supplies yet')}</div>`;
    const f = (s) => [{ name: 'name', label: 'Name', value: s?.name, required: true }, { name: 'category', label: 'Category', value: s?.category, required: true, placeholder: 'kitchen, bathroom, cleaning…' },
      { name: 'quantity', label: 'Quantity', type: 'number', step: 'any', min: 0, value: s?.quantity ?? 1, required: true }, { name: 'unit', label: 'Unit', value: s?.unit || 'pcs' },
      { name: 'threshold', label: 'Low-stock threshold', type: 'number', step: 'any', min: 0, value: s?.threshold ?? 1, required: true }];
    A.addSupply = () => formModal('Add supply', f(), async (d) => {
      try { await POST('/supplies', d); } catch (e) {                       // FR 11.6 duplicate warning
        if (!e.data?.duplicate) throw e;
        if (!(await confirmBox(`${e.message} ${t('Add it anyway?')}`, { yes: 'Add anyway' }))) return;
        await POST('/supplies', { ...d, force: true });
      }
      toast(t('Supply added'), 'ok'); App.render();
    });
    A.editSupply = (id) => formModal('Edit supply', f(list.find((x) => x.id === id)), async (d) => { await PUT(`/supplies/${id}`, d); App.render(); });
    A.qty = safe(async (id, q) => { if (q < 0) return; await PUT(`/supplies/${id}`, { quantity: q }); App.render(); });
    A.delSupply = safe(async (id) => { if (!(await confirmBox('Delete this supply?', { yes: 'Delete', danger: true }))) return; await DEL(`/supplies/${id}`); App.render(); });
  },
});

page('routines', {
  roles: ['student'],
  async render(el) {
    const [list, house] = await Promise.all([GET('/routines'), GET('/my-house')]);
    const opts = house.members.map((m) => [m.id, m.name]);
    el.innerHTML = head('Routines', 'Recurring chores with optional rotation', `<button class="btn primary" onclick="A.addRoutine()">＋ ${t('Create routine')}</button>`) +
      `<div class="card">${table([{ h: 'Task', f: (r) => `<b>${esc(r.task)}</b>${r.rotation ? ` <span class="pill info">🔄 ${t('Rotation')}</span>` : ''}` }, { h: 'Frequency', f: (r) => esc(t(r.frequency)) }, { h: 'Assigned to', f: (r) => esc(r.assigned_name) },
        { h: 'Due', f: (r) => fdt(r.due_at) }, { h: 'Status', f: (r) => pill(r.status) + (r.last_completed_at ? `<div class="small muted">${t('Last done')} ${fdt(r.last_completed_at)}</div>` : '') },
        { h: 'Actions', f: (r) => `${r.assigned_id === App.user.id && r.status !== 'Completed' ? `<button class="btn sm primary" onclick="A.done(${r.id})">✓ ${t('Mark as completed')}</button> ` : ''}<button class="btn sm" onclick="A.log(${r.id})">${t('History')}</button> <button class="btn sm" onclick="A.editRoutine(${r.id})">${t('Edit')}</button> <button class="btn sm danger" onclick="A.delRoutine(${r.id})">${t('Delete')}</button>` }], list, 'No routines yet')}</div>`;
    const f = (r) => [{ name: 'task', label: 'Task', value: r?.task, required: true }, { name: 'frequency', label: 'Frequency', type: 'select', options: [['daily', 'daily'], ['weekly', 'weekly'], ['monthly', 'monthly']], value: r?.frequency || 'weekly' },
      { name: 'assigned_id', label: 'Assigned to', type: 'select', options: opts, value: r?.assigned_id || App.user.id }, { name: 'due_at', label: 'Due', type: 'datetime-local', value: r ? r.due_at.replace(' ', 'T') : '' },
      { name: 'rotation', label: 'Rotate between members', type: 'checkbox', value: r?.rotation, hint: 'After it is completed the task moves to the next member.' }];
    A.addRoutine = () => formModal('Create routine', f(), async (d) => { await POST('/routines', d); toast(t('Routine created'), 'ok'); App.render(); }, { single: true });
    A.editRoutine = (id) => formModal('Edit routine', f(list.find((x) => x.id === id)), async (d) => { await PUT(`/routines/${id}`, d); App.render(); }, { single: true });
    A.done = safe(async (id) => { const r = await POST(`/routines/${id}/complete`); toast(`✓ ${t('Completed')}${r.assigned_id !== App.user.id ? ' → ' + r.assigned_name : ''}`, 'ok'); App.render(); });
    A.delRoutine = safe(async (id) => { if (!(await confirmBox('Delete this routine?', { yes: 'Delete', danger: true }))) return; await DEL(`/routines/${id}`); App.render(); });
    A.log = safe(async (id) => { const l = await GET(`/routines/${id}/log`); modal({ title: 'History', body: table([{ h: 'Name', f: (x) => esc(x.name) }, { h: 'Completed', f: (x) => fdt(x.completed_at) }], l, 'Not completed yet') }); });
  },
});
