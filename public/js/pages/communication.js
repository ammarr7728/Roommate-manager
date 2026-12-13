// SS10 Communication — pages: chat (real time) and polls. Owner: Shada
page('chat', {
  roles: ['student'],
  async render(el) {
    const [msgs, house] = await Promise.all([GET('/messages'), GET('/my-house')]);
    el.innerHTML = head('Chat', `${house.name} · ${house.members.length} ${t('Members')}`) + `<div class="chat"><div class="msgs" id="msgs"></div>
      <form class="composer" id="cf"><label class="btn" title="${t('Attach file')}">📎<input type="file" id="cfile" hidden></label><input id="cbody" placeholder="${esc(t('Type a message…'))}" autocomplete="off" maxlength="2000"><button class="btn primary">${t('Send')}</button></form><div class="small muted" id="cfname"></div></div>`;
    const box = $('#msgs'), bottom = () => { box.scrollTop = box.scrollHeight; };
    const add = (m) => {
      if ($(`[data-m="${m.id}"]`, box)) return; const mine = m.user_id === App.user.id;
      const d = document.createElement('div'); d.className = `msg${mine ? ' mine' : ''}`; d.dataset.m = m.id;
      d.innerHTML = `<div class="meta"><b>${esc(mine ? t('You') : m.user_name)}</b><span>${fdt(m.created_at).slice(11)}</span>${mine ? `<a href="#" data-del="${m.id}" title="${t('Delete')}">🗑</a>` : ''}</div>${m.body ? `<div>${esc(m.body)}</div>` : ''}
        ${m.file ? (m.file.mime.startsWith('image/') && ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(m.file.mime) ? `<a href="${fileUrl(m.file.id)}" target="_blank" rel="noopener"><img src="${fileUrl(m.file.id)}" alt=""></a>` : `<a href="${fileUrl(m.file.id)}" target="_blank" rel="noopener">📄 ${esc(m.file.name)} (${(m.file.size / 1024).toFixed(0)} KB)</a>`) : ''}`;
      box.appendChild(d); bottom();
    };
    msgs.forEach(add); bottom();
    App.live.message = add;                                              // FR 17.3 real-time delivery
    App.live.message_deleted = ({ id }) => $(`[data-m="${id}"]`, box)?.remove();
    box.addEventListener('click', safe(async (e) => { const a = e.target.closest('[data-del]'); if (!a) return; e.preventDefault(); await DEL(`/messages/${a.dataset.del}`); $(`[data-m="${a.dataset.del}"]`, box)?.remove(); }));
    $('#cfile').addEventListener('change', (e) => { const f = e.target.files[0]; $('#cfname').textContent = f ? `📎 ${f.name}${f.size > 10 * 1024 * 1024 ? ' — ' + t('File is larger than 10 MB') : ''}` : ''; });
    $('#cf').addEventListener('submit', safe(async (e) => {
      e.preventDefault(); const body = $('#cbody').value.trim(), f = $('#cfile').files[0];
      if (!body && !f) return; if (f && f.size > 10 * 1024 * 1024) throw new Error(t('File is larger than 10 MB'));
      const m = await POST('/messages', { body, file: f ? await readFile(f) : undefined }); add(m); $('#cbody').value = ''; $('#cfile').value = ''; $('#cfname').textContent = '';
    }));
  },
});

page('polls', {
  roles: ['student'],
  async render(el) {
    const list = await GET('/polls');
    el.innerHTML = head('Polls', 'Decide together — results are shown when a poll closes', `<button class="btn primary" onclick="A.newPoll()">＋ ${t('New poll')}</button>`) +
      `<div class="grid g2">${list.map((p) => `<div class="card"><div class="row between"><h3>${esc(p.question)}</h3>${pill(p.status)}</div><div class="small muted">${t('Created by')} ${esc(p.creator_name)}${p.deadline ? ` · ${t('Deadline')} ${fdt(p.deadline)}` : ''}</div>
        <div class="gap">${p.options.map((o) => p.status === 'open'
          ? `<label class="row" style="padding:5px 0"><input type="radio" name="p${p.id}" ${p.my_vote === o.id ? 'checked' : ''} onchange="A.vote(${p.id},${o.id})"> ${esc(o.text)}</label>`
          : `<div style="margin-bottom:8px"><div class="row between small"><span>${esc(o.text)} ${(p.winners || []).includes(o.text) ? '🏆' : ''}${p.my_vote === o.id ? ` <span class="muted">(${t('your vote')})</span>` : ''}</span><b>${o.votes}</b></div><div class="bar"><i style="width:${p.total_votes ? Math.round(100 * o.votes / p.total_votes) : 0}%"></i></div></div>`).join('')}</div>
        <div class="row between small muted"><span>${p.total_votes} ${t('votes')}${p.status === 'open' ? ' · ' + t('results appear when the poll closes') : ''}</span>${p.can_close ? `<button class="btn sm" onclick="A.closePoll(${p.id})">${t('Close poll')}</button>` : ''}</div></div>`).join('') || `<div class="card empty" style="grid-column:1/-1">${t('No polls yet')}</div>`}</div>`;
    A.vote = safe(async (id, option_id) => { await POST(`/polls/${id}/vote`, { option_id }); toast(t('Vote saved — you can change it until the poll closes'), 'ok'); App.render(); });
    A.closePoll = safe(async (id) => { if (!(await confirmBox('Close this poll now?', { yes: 'Close poll' }))) return; await POST(`/polls/${id}/close`); App.render(); });
    A.newPoll = () => modal({ title: 'New poll', submit: 'Create', body: fields([{ name: 'question', label: 'Question', required: true }, { name: 'o1', label: 'Option 1', required: true }, { name: 'o2', label: 'Option 2', required: true }, { name: 'o3', label: 'Option 3' }, { name: 'o4', label: 'Option 4' },
      { name: 'deadline', label: 'Deadline (optional)', type: 'datetime-local', min: nowLocal() }]),
      onSubmit: async (d) => { await POST('/polls', { question: d.question, options: [d.o1, d.o2, d.o3, d.o4], deadline: d.deadline || undefined }); toast(t('Poll created'), 'ok'); App.render(); } });
    App.live.poll = () => App.render();
  },
});
