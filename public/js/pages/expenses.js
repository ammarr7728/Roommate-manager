// SS3 Expenses + SS4 Bills — pages: expenses, bills. Owner: Abdo
page('expenses', {
  roles: ['student'],
  async render(el) {
    const [expenses, bal, house, cats] = await Promise.all([GET('/expenses'), GET('/balances'), GET('/my-house'), GET('/expense-categories')]);
    const members = house.members;
    el.innerHTML = head('Expenses', 'Shared household expenses, split equally', `<button class="btn primary" onclick="A.addExpense()">＋ ${t('Add expense')}</button>`) + `
      <div class="grid g3"><div class="card stat bad"><b>${egp(bal.totalOwe)}</b><span>${t('You owe')}</span></div><div class="card stat good"><b>${egp(bal.totalOwed)}</b><span>${t('You are owed')}</span></div>
      <div class="card"><h3>${t('Balances')}</h3>${[...bal.youOwe.map((x) => `<div class="row between small"><span>${t('You owe')} <b>${esc(x.name)}</b></span><b>${egp(x.amount)}</b></div>`),
        ...bal.owedToYou.map((x) => `<div class="row between small"><span><b>${esc(x.name)}</b> ${t('owes you')}</span><b>${egp(x.amount)}</b></div>`)].join('') || `<span class="muted small">${t('All settled')}</span>`}
        <a class="small" href="#/payments">${t('Go to payments')} →</a></div></div>
      <div class="card gap"><h2>${t('Expense history')}</h2>${table([
        { h: 'Date', f: (e) => esc(e.date) }, { h: 'Category', f: (e) => esc(t(e.category)) + (e.note ? `<div class="small muted">${esc(e.note)}</div>` : '') }, { h: 'Amount', f: (e) => egp(e.amount) },
        { h: 'Paid by', f: (e) => esc(e.payer_name) }, { h: 'Shared by', f: (e) => e.shares.map((s) => `${esc(s.name.split(' ')[0])} ${egp(s.share)}`).join('<br>') },
        { h: 'Your share', f: (e) => { const s = e.shares.find((x) => x.user_id === App.user.id); return s ? egp(s.share) : '—'; } },
        { h: 'Actions', f: (e) => e.editable ? `<button class="btn sm" onclick="A.editExpense(${e.id})">${t('Edit')}</button> <button class="btn sm danger" onclick="A.delExpense(${e.id})">${t('Delete')}</button>` : '' }], expenses, 'No expenses yet')}</div>`;
    const form = (e) => [
      { name: 'amount', label: 'Amount', type: 'number', step: '0.01', min: 0, value: e?.amount, required: true, half: true }, { name: 'date', label: 'Date', type: 'date', value: e?.date || today(), required: true },
      { name: 'category', label: 'Category', type: 'select', options: cats.map((c) => [c, c[0].toUpperCase() + c.slice(1)]), value: e?.category || 'groceries' },
      { name: 'payer_id', label: 'Payer', type: 'select', options: members.map((m) => [m.id, m.name]), value: e?.payer_id || App.user.id },
      { name: 'note', label: 'Note', value: e?.note || '' }, { name: 'member_ids', label: 'Shared by', type: 'checks', options: members.map((m) => [m.id, m.name]), values: e ? e.shares.map((s) => s.user_id) : members.map((m) => m.id), hint: 'The amount is split equally between the selected members.' },
    ];
    A.addExpense = () => formModal('Add expense', form(), async (d) => { if (!d.member_ids.length) throw new Error(t('Select at least one member who shares this expense')); await POST('/expenses', d); toast(t('Expense added'), 'ok'); App.render(); });
    A.editExpense = (id) => formModal('Edit expense', form(expenses.find((x) => x.id === id)), async (d) => { await PUT(`/expenses/${id}`, d); toast(t('Expense updated'), 'ok'); App.render(); });
    A.delExpense = safe(async (id) => { if (!(await confirmBox('Delete this expense?', { yes: 'Delete', danger: true }))) return; await DEL(`/expenses/${id}`); toast(t('Expense deleted'), 'ok'); App.render(); });
  },
});

page('bills', {
  async render(el) {
    const admin = App.user.role === 'admin';
    await houseGate(el, async (box) => {
      const [bills, types] = await Promise.all([GET('/bills'), GET('/bill-types')]);
      box.innerHTML = head('Bills', admin ? 'Add and manage the household bills' : 'Upcoming bills of your apartment', admin ? `<button class="btn primary" onclick="A.addBill()">＋ ${t('Add bill')}</button>` : '') +
        `<div class="card">${table([{ h: 'Type', f: (b) => `<b>${esc(t(b.type))}</b>${b.note ? `<div class="small muted">${esc(b.note)}</div>` : ''}` }, { h: 'Amount', f: (b) => egp(b.amount) }, { h: 'Due date', f: (b) => esc(b.due_date) },
          { h: 'Status', f: (b) => pill(b.display_status) + (b.paid_at ? `<div class="small muted">${fdt(b.paid_at)}</div>` : '') },
          ...(admin ? [{ h: 'Actions', f: (b) => `${b.status === 'pending' ? `<button class="btn sm primary" onclick="A.paid(${b.id})">${t('Mark as paid')}</button> ` : ''}<button class="btn sm" onclick="A.editBill(${b.id})">${t('Edit')}</button> <button class="btn sm danger" onclick="A.delBill(${b.id})">${t('Delete')}</button>` }] : [])], bills, 'No bills')}</div>`;
      const f = (b) => [{ name: 'type', label: 'Type', type: 'select', options: types.map((x) => [x, t(x)]), value: b?.type }, { name: 'amount', label: 'Amount', type: 'number', step: '0.01', min: 0, value: b?.amount, required: true },
        { name: 'due_date', label: 'Due date', type: 'date', value: b?.due_date || today(), required: true }, { name: 'note', label: 'Note', value: b?.note || '' }];
      A.addBill = () => formModal('Add bill', f(), async (d) => { await POST('/bills', d); toast(t('Bill added'), 'ok'); App.render(); }, { single: true });
      A.editBill = (id) => formModal('Edit bill', f(bills.find((x) => x.id === id)), async (d) => { await PUT(`/bills/${id}`, d); toast(t('Bill updated'), 'ok'); App.render(); }, { single: true });
      A.paid = safe(async (id) => { await POST(`/bills/${id}/paid`); toast(t('Bill marked as paid'), 'ok'); App.render(); });
      A.delBill = safe(async (id) => { if (!(await confirmBox('Delete this bill?', { yes: 'Delete', danger: true }))) return; await DEL(`/bills/${id}`); App.render(); });
    });
  },
});
