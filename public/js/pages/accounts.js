// SS1 Accounts — pages: login, register, forgot password, reset password, profile. Owner: Sondos
const authShell = (title, body) => `<div class="auth"><div class="card"><div class="brand" style="color:var(--ink)"><i style="color:#fff">🏠</i>Roommate Manager</div><h1>${esc(t(title))}</h1><div class="err" id="autherr"></div>${body}
  <div class="row" style="margin-top:14px;justify-content:space-between"><span></span><button class="lang" type="button" onclick="App.toggleLang()">${App.lang === 'ar' ? 'English' : 'العربية'}</button></div></div></div>`;
const authErr = (m) => { const e = $('#autherr'); e.textContent = m; e.classList.add('show'); };
function authForm(id, onSubmit) {
  $(id).addEventListener('submit', async (ev) => {
    ev.preventDefault(); $('#autherr').classList.remove('show'); const btn = $('button.primary', ev.target); btn.disabled = true;
    try { await onSubmit(await collect(ev.target)); } catch (e) { authErr(e.message); } finally { btn.disabled = false; }
  });
}

page('login', {
  roles: [],
  render(el) {
    el.innerHTML = authShell('Log in', `<form id="f">${fields([{ name: 'email', label: 'Email', type: 'email', required: true, autocomplete: 'username' }, { name: 'password', label: 'Password', type: 'password', required: true, autocomplete: 'current-password' }])}
      <button class="btn primary" style="width:100%;justify-content:center">${t('Log in')}</button></form>
      <div class="row between" style="margin-top:12px"><a href="#/forgot">${t('Forgot your password?')}</a><a href="#/register">${t('Create an account')}</a></div>
      <div class="demo"><b>Demo accounts</b><br>Admin: <code>admin@aiu.edu.eg</code> / <code>Admin@123</code><br>Student: <code>shada.shabaan.2025@aiu.edu.eg</code> / <code>Student@123</code></div>`);
    authForm('#f', async (d) => { App.login(await POST('/auth/login', d)); });
  },
});

page('register', {
  roles: [],
  render(el) {
    el.innerHTML = authShell('Create an account', `<form id="f">${fields([{ name: 'university_id', label: 'University ID', required: true, hint: 'Only IDs in the dorm residents list can register.' }, { name: 'name', label: 'Full name', required: true },
      { name: 'email', label: 'University email', type: 'email', required: true, placeholder: 'name@aiu.edu.eg' }, { name: 'password', label: 'Password', type: 'password', required: true, hint: 'At least 8 characters, with letters and digits.', autocomplete: 'new-password' }])}
      <button class="btn primary" style="width:100%;justify-content:center">${t('Register')}</button></form><p class="small" style="margin-top:12px"><a href="#/login">${t('Back to log in')}</a></p>
      <div class="demo">Demo: unregistered resident <code>24100620</code> (Salma Ehab)</div>`);
    authForm('#f', async (d) => { App.login(await POST('/auth/register', d)); });
  },
});

page('forgot', {
  roles: [],
  render(el) {
    el.innerHTML = authShell('Reset password', `<form id="f">${fields([{ name: 'email', label: 'Email', type: 'email', required: true }])}<button class="btn primary" style="width:100%;justify-content:center">${t('Send reset link')}</button></form>
      <div id="out"></div><p class="small" style="margin-top:12px"><a href="#/login">${t('Back to log in')}</a></p>`);
    authForm('#f', async (d) => {
      const r = await POST('/auth/forgot', d);
      $('#out').innerHTML = `<div class="alert ok" style="margin-top:12px">${esc(r.message)} (${t('valid for 30 minutes')})</div>${r.demo_link ? `<div class="demo">Demo mode — no e-mail server: <a href="${esc(r.demo_link)}">open the reset link</a></div>` : ''}`;
    });
  },
});

page('reset', {
  roles: [],
  render(el, [token]) {
    el.innerHTML = authShell('Reset password', `<form id="f">${fields([{ name: 'password', label: 'New password', type: 'password', required: true, hint: 'At least 8 characters, with letters and digits.', autocomplete: 'new-password' }])}<button class="btn primary" style="width:100%;justify-content:center">${t('Reset password')}</button></form>`);
    authForm('#f', async (d) => { await POST('/auth/reset', { token, password: d.password }); toast(t('Password changed. You can log in now.'), 'ok'); location.hash = '#/login'; });
  },
});

page('profile', {
  async render(el) {
    const me = await GET('/me'); App.user = me;
    el.innerHTML = head('Profile', 'Your account details') + `<div class="grid g2">
      <div class="card"><div class="row" style="margin-bottom:14px">${avatar(me.name, me.photo_file_id)}<div><b>${esc(me.name)}</b><div class="muted small">${esc(t(me.role === 'admin' ? 'Dorm Admin' : 'Student'))}</div></div></div>
        <table><tbody><tr><th>${t('University ID')}</th><td>${esc(me.university_id)}</td></tr><tr><th>${t('Email')}</th><td>${esc(me.email)}</td></tr><tr><th>${t('Phone')}</th><td>${esc(me.phone || '—')}</td></tr>
        <tr><th>${t('Room')}</th><td>${esc(me.room_number || '—')}</td></tr>${me.house ? `<tr><th>${t('My House')}</th><td>${esc(me.house.name)} (${esc(me.house.apartment_no)})</td></tr>` : ''}</tbody></table>
        <div class="row gap"><button class="btn primary" onclick="A.editProfile()">${t('Edit')}</button><button class="btn" onclick="A.changePw()">${t('Change password')}</button></div>
        <p class="hint">${t('University ID and email cannot be changed.')}</p></div></div>`;
    A.editProfile = () => formModal('Edit profile', [{ name: 'name', label: 'Name', value: me.name, required: true }, { name: 'phone', label: 'Phone', value: me.phone || '' }, { name: 'photo', label: 'Photo', type: 'file', accept: 'image/*' }],
      async (d) => { await PUT('/me', d); toast(t('Profile updated'), 'ok'); App.render(); }, { single: true });
    A.changePw = () => formModal('Change password', [{ name: 'current', label: 'Current password', type: 'password', required: true }, { name: 'password', label: 'New password', type: 'password', required: true, hint: 'At least 8 characters, with letters and digits.' }],
      async (d) => { await POST('/me/password', d); toast(t('Password changed'), 'ok'); });
  },
});
