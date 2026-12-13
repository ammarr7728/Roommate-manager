// SS5 Payments + SS6 Documents — pages: payments (shared bills & settlements), receipts, reports. Owner: Ammar
page('payments', {
  roles: ['student'],
  async render(el) {
    let tab = sessionStorage.getItem('rm_paytab') || 'debts';
    const [bills, debts, history, bal, house] = await Promise.all([GET('/shared-bills'), GET('/debts'), GET('/payments'), GET('/balances'), GET('/my-house')]);
    const me = App.user.id, members = house.members;
    A.tab = (k) => { sessionStorage.setItem('rm_paytab', k); App.render(); };
    const toConfirm = history.filter((p) => p.receiver_id === me && p.status === 'pending');
    const myDebts = debts.filter((d) => d.debtor_id === me), owedToMe = debts.filter((d) => d.creditor_id === me);
    const debtRow = (mine) => [{ h: 'For', f: (d) => esc(d.label || '') + (d.due_date ? `<div class="small muted">${t('Due')} ${esc(d.due_date)}</div>` : '') }, { h: mine ? 'Owed to' : 'Owed by', f: (d) => esc(mine ? d.creditor_name : d.debtor_name) },
      { h: 'Amount', f: (d) => egp(d.amount) }, { h: 'Remaining', f: (d) => `<b>${egp(d.remaining)}</b>${d.pending_amount ? `<div class="small muted">${egp(d.pending_amount)} ${t('awaiting confirmation')}</div>` : ''}` },
      { h: 'Status', f: (d) => pill(d.status) }, ...(mine ? [{ h: 'Actions', f: (d) => d.remaining - d.pending_amount > 0 ? `<button class="btn sm primary" onclick="A.pay(${d.id})">${t('Record payment')}</button>` : '' }] : [])];
    const body = {
      debts: `${toConfirm.length ? `<div class="card" style="margin-bottom:14px;border-color:var(--warn)"><h2>${t('Payments to confirm')}</h2>${table([{ h: 'From', f: (p) => esc(p.payer_name) }, { h: 'Amount', f: (p) => egp(p.amount) }, { h: 'Date', f: (p) => esc(p.date) },
        { h: 'Actions', f: (p) => `<button class="btn sm primary" onclick="A.decide(${p.id},'confirm')">${t('Confirm')}</button> <button class="btn sm danger" onclick="A.decide(${p.id},'reject')">${t('Reject')}</button>` }], toConfirm)}</div>` : ''}
        <div class="grid g2"><div class="card"><h2>${t('My debts')} · ${egp(bal.totalOwe)}</h2>${table(debtRow(true), myDebts, 'You owe nothing')}</div>
        <div class="card"><h2>${t('Owed to me')} · ${egp(bal.totalOwed)}</h2>${table(debtRow(false), owedToMe, 'Nobody owes you')}</div></div>`,
      bills: `<div class="card">${table([{ h: 'Title', f: (b) => `<b>${esc(b.title)}</b><div class="small muted">${t('Created by')} ${esc(b.creator_name)}</div>` }, { h: 'Total amount', f: (b) => egp(b.amount) }, { h: 'Due date', f: (b) => esc(b.due_date) },
        { h: 'Split', f: (b) => `${pill('info', t(b.split_mode === 'equal' ? 'Equal' : b.split_mode === 'custom' ? 'Custom amounts' : 'Percentages'))}<div class="small">${b.shares.map((s) => `${esc(s.name.split(' ')[0])}: ${egp(s.share)}`).join('<br>')}</div>` },
        { h: 'Actions', f: (b) => b.creator_id === me && !b.has_payments ? `<button class="btn sm" onclick="A.editBill(${b.id})">${t('Edit')}</button> <button class="btn sm danger" onclick="A.delBill(${b.id})">${t('Delete')}</button>` : (b.creator_id === me ? `<span class="small muted">${t('Has payments')}</span>` : '') }], bills, 'No shared bills yet')}</div>`,
      history: `<div class="card">${table([{ h: 'Date', f: (p) => esc(p.date) }, { h: 'From', f: (p) => esc(p.payer_name) }, { h: 'To', f: (p) => esc(p.receiver_name) }, { h: 'Amount', f: (p) => egp(p.amount) }, { h: 'Status', f: (p) => pill(p.status) }], history, 'No payments yet')}</div>`,
    }[tab];
    el.innerHTML = head('Payments', 'Split bills with your roommates and settle debts', `<button class="btn primary" onclick="A.newBill()">＋ ${t('New shared bill')}</button>`) +
      tabs([['debts', 'Balances & debts'], ['bills', 'Shared bills'], ['history', 'Settlement history']], tab) + body;

    A.pay = (id) => { const d = myDebts.find((x) => x.id === id); formModal('Record payment', [{ name: 'amount', label: 'Amount', type: 'number', step: '0.01', min: 0, value: (d.remaining - d.pending_amount).toFixed(2), required: true }, { name: 'date', label: 'Date', type: 'date', value: today(), required: true }],
      async (v) => { await POST('/payments', { ...v, debt_id: id }); toast(t('Payment recorded — waiting for confirmation'), 'ok'); App.render(); }, { single: true }); };
    A.decide = safe(async (id, action) => { await POST(`/payments/${id}/decide`, { action }); toast(t(action === 'confirm' ? 'Payment confirmed' : 'Payment rejected'), 'ok'); App.render(); });
    A.delBill = safe(async (id) => { if (!(await confirmBox('Delete this bill?', { yes: 'Delete', danger: true }))) return; await DEL(`/shared-bills/${id}`); App.render(); });
    A.newBill = () => billForm(); A.editBill = (id) => billForm(bills.find((b) => b.id === id));

    function billForm(b) {
      const mode0 = b?.split_mode || 'equal', shareOf = (id) => b?.shares.find((s) => s.user_id === id);
      modal({ title: b ? 'Edit shared bill' : 'New shared bill', wide: true, submit: 'Save', body: `<div class="fgrid">${fields([{ name: 'title', label: 'Title', value: b?.title, required: true }, { name: 'amount', label: 'Total amount', type: 'number', step: '0.01', min: 0, value: b?.amount, required: true }, { name: 'due_date', label: 'Due date', type: 'date', value: b?.due_date || today(), required: true },
        { name: 'mode', label: 'Split', type: 'select', options: [['equal', 'Equal'], ['custom', 'Custom amounts'], ['percent', 'Percentages']], value: mode0 }])}</div>
        <div id="eq"><label class="f"><span>${t('Shared by')}</span><div class="checks">${members.map((m) => `<label><input type="checkbox" data-g="member_ids" value="${m.id}" ${(!b || shareOf(m.id)) ? 'checked' : ''}> ${esc(m.name)}</label>`).join('')}</div></label></div>
        <div id="cu" hidden><table><tbody>${members.map((m) => `<tr><td>${esc(m.name)}</td><td><input type="number" step="0.01" min="0" data-split="${m.id}" value="${b && b.split_mode !== 'equal' ? shareOf(m.id)?.share ?? '' : ''}" style="max-width:130px"></td></tr>`).join('')}</tbody></table><div class="hint" id="sumhint"></div></div>`,
        onSubmit: async (d) => {
          const payload = { title: d.title, amount: d.amount, due_date: d.due_date, mode: d.mode, member_ids: d.member_ids };
          if (d.mode !== 'equal') payload.splits = $$('[data-split]').map((i) => ({ user_id: Number(i.dataset.split), value: Number(i.value || 0) })).filter((s) => s.value > 0);
          b ? await PUT(`/shared-bills/${b.id}`, payload) : await POST('/shared-bills', payload); toast(t('Shared bill saved'), 'ok'); App.render();
        },
        after: (form) => {
          const sync = () => { const m = form.elements.mode.value; $('#eq', form).hidden = m !== 'equal'; $('#cu', form).hidden = m === 'equal';
            const sum = $$('[data-split]', form).reduce((a, i) => a + Number(i.value || 0), 0); $('#sumhint', form).textContent = m === 'percent' ? `${t('Total')}: ${sum}% (${t('must be 100%')})` : `${t('Total')}: ${sum.toFixed(2)} / ${Number(form.elements.amount.value || 0).toFixed(2)}`; };
          form.addEventListener('input', sync); form.addEventListener('change', sync); sync();
        } });
    }
  },
});

page('receipts', {
  roles: ['student'],
  async render(el) {
    const [list, bills] = await Promise.all([GET('/receipts'), GET('/shared-bills')]);
    el.innerHTML = head('Receipts', 'Photos and PDFs of your household payments (max 10 MB)', `<button class="btn primary" onclick="A.upload()">＋ ${t('Upload receipt')}</button>`) +
      `<div class="grid g3">${list.length ? list.map((r) => `<div class="card"><div class="center" style="height:150px;overflow:hidden;background:#f1f4f6;border-radius:8px;margin-bottom:10px;display:grid;place-items:center">
        ${r.mime.startsWith('image/') ? `<img src="${fileUrl(r.file_id)}" alt="" style="max-width:100%;max-height:150px">` : '<span style="font-size:48px">📄</span>'}</div>
        <b>${esc(r.file_name)}</b><div class="small muted">${esc(r.uploader_name)} · ${fdt(r.created_at)} · ${(r.size / 1024).toFixed(0)} KB</div>${r.note ? `<div class="small">${esc(r.note)}</div>` : ''}
        <div class="small">${r.bill_title ? `🔗 ${esc(r.bill_title)}` : `<span class="muted">${t('Not linked to a bill')}</span>`}</div>
        <div class="row gap"><a class="btn sm" href="${fileUrl(r.file_id)}" target="_blank" rel="noopener">${t('Open')}</a><button class="btn sm" onclick="A.link(${r.id})">${t('Link to bill')}</button>${r.uploader_id === App.user.id ? `<button class="btn sm danger" onclick="A.delRec(${r.id})">${t('Delete')}</button>` : ''}</div></div>`).join('') : `<div class="card empty" style="grid-column:1/-1">${t('No receipts yet')}</div>`}</div>`;
    const billOpts = bills.map((b) => [b.id, b.title]);
    A.upload = () => formModal('Upload receipt', [{ name: 'file', label: 'Receipt (image or PDF)', type: 'file', accept: 'image/*,application/pdf', required: true }, { name: 'shared_bill_id', label: 'Link to bill', type: 'select', options: billOpts, blank: 'Not linked' }, { name: 'note', label: 'Note' }],
      async (d) => { if (d.file && d.file.data.length * 0.75 > 10 * 1024 * 1024) throw new Error(t('File is larger than 10 MB')); await POST('/receipts', d); toast(t('Receipt uploaded'), 'ok'); App.render(); }, { single: true });
    A.link = (id) => formModal('Link to bill', [{ name: 'shared_bill_id', label: 'Shared bill', type: 'select', options: billOpts, blank: 'Not linked', value: list.find((r) => r.id === id).shared_bill_id || '' }],
      async (d) => { await PUT(`/receipts/${id}/link`, d); App.render(); }, { single: true });
    A.delRec = safe(async (id) => { if (!(await confirmBox('Delete this receipt?', { yes: 'Delete', danger: true }))) return; await DEL(`/receipts/${id}`); App.render(); });
  },
});

page('reports', {
  roles: ['student'],
  async render(el) {
    const house = await GET('/my-house'), q = JSON.parse(sessionStorage.getItem('rm_rq') || '{}');
    q.month = q.month || today().slice(0, 7);
    const qs = () => new URLSearchParams(Object.fromEntries(Object.entries(q).filter(([, v]) => v))).toString();
    const rep = await GET('/reports?' + qs());
    el.innerHTML = head('Reports', `${rep.from} → ${rep.to}`, `<button class="btn primary" onclick="A.pdf()">⬇ ${t('Export PDF')}</button>`) + `
      <form class="card row" id="rf" style="margin-bottom:14px;align-items:end">
        <label class="f" style="margin:0"><span>${t('Month')}</span><input type="month" name="month" value="${q.month}"></label>
        <label class="f" style="margin:0"><span>${t('From')}</span><input type="date" name="from" value="${q.from || ''}"></label><label class="f" style="margin:0"><span>${t('To')}</span><input type="date" name="to" value="${q.to || ''}"></label>
        <label class="f" style="margin:0"><span>${t('Roommate')}</span><select name="user_id"><option value="">${t('All')}</option>${house.members.map((m) => `<option value="${m.id}"${String(q.user_id) === String(m.id) ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
        <button class="btn primary">${t('Generate')}</button></form>
      <div class="grid g4"><div class="card stat"><b>${egp(rep.total)}</b><span>${t('Total spending')}</span></div><div class="card stat good"><b>${rep.debts.settledCount}</b><span>${t('Settled debts')} · ${egp(rep.debts.settledAmount)}</span></div>
        <div class="card stat ${rep.debts.overdueCount ? 'bad' : ''}"><b>${rep.debts.overdueCount}</b><span>${t('Overdue debts')} · ${egp(rep.debts.overdueAmount)}</span></div><div class="card stat"><b>${rep.debts.openCount}</b><span>${t('Open debts')}</span></div></div>
      <div class="grid g2 gap"><div class="card"><h2>${t('Paid by each member')}</h2>${rep.paidBy.map((p) => `<div style="margin-bottom:10px"><div class="row between small"><span>${esc(p.name)}</span><b>${egp(p.paid)}</b></div><div class="bar"><i style="width:${rep.total ? Math.round(100 * p.paid / rep.total) : 0}%"></i></div></div>`).join('')}</div>
        <div class="card"><h2>${t('By category')}</h2>${Object.entries(rep.byCategory).map(([k, v]) => `<div class="row between small" style="padding:4px 0"><span>${esc(t(k))}</span><b>${egp(v)}</b></div>`).join('') || `<div class="empty">${t('No expenses in this period')}</div>`}</div></div>
      <div class="card gap"><h2>${t('Expenses')}</h2>${table([{ h: 'Date', f: (e) => esc(e.date) }, { h: 'Category', f: (e) => esc(t(e.category)) }, { h: 'Amount', f: (e) => egp(e.amount) }, { h: 'Paid by', f: (e) => esc(e.payer) }], rep.expenses, 'No expenses in this period')}</div>`;
    $('#rf').addEventListener('submit', (e) => { e.preventDefault(); const f = new FormData(e.target); const n = { month: f.get('month'), from: f.get('from'), to: f.get('to'), user_id: f.get('user_id') };
      if (n.from || n.to) delete n.month; sessionStorage.setItem('rm_rq', JSON.stringify(n)); App.render(); });
    A.pdf = safe(async () => { // fetch with the auth header, then download the blob
      const r = await fetch('/api/reports/pdf?' + qs(), { headers: { Authorization: 'Bearer ' + App.token } });
      if (!r.ok) throw new Error((await r.json()).error); const u = URL.createObjectURL(await r.blob()); const a = document.createElement('a'); a.href = u; a.download = `report-${rep.from}_${rep.to}.pdf`; a.click(); URL.revokeObjectURL(u);
    });
  },
});
