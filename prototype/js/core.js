// Core helpers shared by all pages: API client, modal/forms, toasts, tables, i18n.
const App = { user: null, token: null, lang: 'en', hid: null, pages: {}, houses: [], cleanup: null, unread: 0 };
try { App.token = localStorage.getItem('rm_token'); App.lang = localStorage.getItem('rm_lang') || 'en'; App.hid = localStorage.getItem('rm_hid'); } catch (e) {}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const t = (s) => (App.lang === 'ar' && window.AR && window.AR[s]) || s;
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const A = {};                                   // handlers called from inline onclick="A.name()"
const egp = (n) => `${Number(n || 0).toLocaleString(App.lang === 'ar' ? 'ar-EG' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${t('EGP')}`;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const nowLocal = (min = 0) => { const d = new Date(Date.now() + min * 60000); return `${today()}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const fdt = (s) => esc(String(s || '').replace('T', ' ').slice(0, 16));
const initials = (n) => String(n || '?').split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const fileUrl = (id) => `/api/files/${id}?token=${encodeURIComponent(App.token)}`;
const avatar = (name, fileId) => `<span class="avatar">${fileId ? `<img src="${fileUrl(fileId)}" alt="">` : esc(initials(name))}</span>`;
const pill = (status, label) => `<span class="pill ${esc(String(status).toLowerCase().replace(/\s+/g, '-'))}">${esc(t(label || status))}</span>`;

async function api(method, url, body) {
  if (App.user?.role === 'admin' && App.hid && !/[?&]hid=/.test(url)) url += (url.includes('?') ? '&' : '?') + 'hid=' + App.hid;
  let res;
  try {
    res = await fetch('/api' + url, { method, headers: { 'Content-Type': 'application/json', ...(App.token ? { Authorization: 'Bearer ' + App.token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (e) { throw new Error(t('Cannot reach the server. Check your connection.')); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && App.user) { App.logout(true); throw new Error(data.error || 'Please log in'); }
  if (!res.ok) { const err = new Error(data.error || `Error ${res.status}`); err.data = data; err.status = res.status; throw err; }
  return data;
}
const GET = (u) => api('GET', u), POST = (u, b = {}) => api('POST', u, b), PUT = (u, b = {}) => api('PUT', u, b), DEL = (u) => api('DELETE', u);

function toast(msg, type = '') {
  const el = document.createElement('div'); el.className = `toast ${type}`; el.textContent = msg;
  $('#toasts').appendChild(el); setTimeout(() => el.remove(), type === 'alert' ? 12000 : 4500);
}
const fail = (e) => toast(e.message || String(e), 'bad');
/** Wrap an async handler so its errors show as a toast. */
const safe = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { fail(e); } };

// ---------------- forms ----------------
function field(f) {
  const v = f.value ?? '', req = f.required ? ' required' : '', ph = f.placeholder ? ` placeholder="${esc(t(f.placeholder))}"` : '';
  let c;
  switch (f.type) {
    case 'select': c = `<select name="${f.name}"${req}>${f.blank ? `<option value="">${esc(t(f.blank))}</option>` : ''}${(f.options || []).map(([val, lab]) => `<option value="${esc(val)}"${String(val) === String(v) ? ' selected' : ''}>${esc(t(lab))}</option>`).join('')}</select>`; break;
    case 'textarea': c = `<textarea name="${f.name}" rows="${f.rows || 3}"${req}${ph}>${esc(v)}</textarea>`; break;
    case 'checks': c = `<div class="checks" data-group="${f.name}">${(f.options || []).map(([val, lab]) => `<label><input type="checkbox" data-g="${f.name}" value="${esc(val)}"${(f.values || []).map(String).includes(String(val)) ? ' checked' : ''}> ${esc(lab)}</label>`).join('')}</div>`; break;
    case 'checkbox': return `<label class="f"><span class="checks"><label><input type="checkbox" name="${f.name}"${v ? ' checked' : ''}> ${esc(t(f.label))}</label></span>${f.hint ? `<div class="hint">${esc(t(f.hint))}</div>` : ''}</label>`;
    case 'file': c = `<input type="file" name="${f.name}"${f.accept ? ` accept="${f.accept}"` : ''}${req}>`; break;
    default: c = `<input type="${f.type || 'text'}" name="${f.name}" value="${esc(v)}"${req}${ph}${f.step ? ` step="${f.step}"` : ''}${f.min !== undefined ? ` min="${f.min}"` : ''}${f.max !== undefined ? ` max="${f.max}"` : ''}${f.maxlength ? ` maxlength="${f.maxlength}"` : ''}${f.autocomplete ? ` autocomplete="${f.autocomplete}"` : ''}>`;
  }
  return `<label class="f"${f.half ? ' data-half' : ''}><span>${esc(t(f.label))}${f.required ? ' *' : ''}</span>${c}${f.hint ? `<div class="hint">${esc(t(f.hint))}</div>` : ''}</label>`;
}
const fields = (list) => list.map(field).join('');

const readFile = (file) => new Promise((ok, no) => {
  const r = new FileReader(); r.onload = () => ok({ name: file.name, mime: file.type || 'application/octet-stream', data: String(r.result).split(',')[1] }); r.onerror = () => no(new Error('Could not read the file')); r.readAsDataURL(file);
});
async function collect(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name && !el.dataset.g) continue;
    if (el.dataset.g) { (out[el.dataset.g] ||= []); if (el.checked) out[el.dataset.g].push(Number(el.value) || el.value); continue; }
    if (el.type === 'checkbox') out[el.name] = el.checked;
    else if (el.type === 'file') { if (el.files[0]) out[el.name] = await readFile(el.files[0]); }
    else if (el.type === 'radio') { if (el.checked) out[el.name] = el.value; }
    else out[el.name] = el.value;
  }
  return out;
}

/** Open a modal form. onSubmit(data) may throw — the message is shown inside the dialog. */
function modal({ title, body, onSubmit, submit = 'Save', wide = false, cancel = 'Cancel', after }) {
  const root = $('#modal-root'), ov = document.createElement('div'); ov.className = 'overlay';
  ov.innerHTML = `<form class="modal${wide ? ' wide' : ''}" novalidate role="dialog" aria-label="${esc(t(title))}"><h2>${esc(t(title))}</h2><div class="err"></div>${body}
    <div class="actions"><button type="button" class="btn" data-x>${esc(t(cancel))}</button>${onSubmit ? `<button class="btn primary">${esc(t(submit))}</button>` : ''}</div></form>`;
  const close = () => ov.remove(); const form = $('form', ov), err = $('.err', ov);
  $('[data-x]', ov).onclick = close; ov.addEventListener('mousedown', (e) => { if (e.target === ov) close(); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); err.classList.remove('show');
    const btn = $('button.primary', form); if (btn) btn.disabled = true;
    try { if (!form.reportValidity()) { if (btn) btn.disabled = false; return; } const data = await collect(form); await onSubmit?.(data); close(); }
    catch (ex) { err.textContent = ex.message; err.classList.add('show'); if (btn) btn.disabled = false; }
  });
  root.appendChild(ov); (form.querySelector('input:not([type=hidden]),select,textarea') || form).focus?.();
  after?.(form, close);
  return { close, form };
}
const formModal = (title, list, onSubmit, opts = {}) => modal({ title, body: `<div class="${list.length > 4 && !opts.single ? 'fgrid' : ''}">${fields(list)}</div>`, onSubmit, ...opts });
function confirmBox(message, { yes = 'Confirm', danger = false } = {}) {
  return new Promise((res) => {
    let done = false; const m = modal({ title: 'Please confirm', body: `<p>${esc(t(message))}</p>`, submit: yes, onSubmit: () => { done = true; res(true); } });
    $('.btn.primary', m.form).classList.toggle('danger', danger);
    const ov = m.form.parentElement; new MutationObserver(() => { if (!document.body.contains(ov) && !done) res(false); }).observe($('#modal-root'), { childList: true });
  });
}

// ---------------- tables & misc rendering ----------------
function table(cols, rows, empty = 'Nothing here yet') {
  if (!rows.length) return `<div class="empty">${esc(t(empty))}</div>`;
  return `<div class="tablewrap"><table><thead><tr>${cols.map((c) => `<th>${esc(t(c.h))}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${cols.map((c) => `<td>${c.f(r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
const head = (title, sub, actions = '') => `<div class="row between" style="margin-bottom:16px"><div><h1>${esc(t(title))}</h1>${sub ? `<div class="muted">${esc(t(sub))}</div>` : ''}</div><div class="row">${actions}</div></div>`;
const tabs = (items, cur) => `<div class="tabs">${items.map(([k, l]) => `<button type="button" class="${k === cur ? 'on' : ''}" onclick="A.tab('${k}')">${esc(t(l))}</button>`).join('')}</div>`;
const memberOptions = (members, skipId) => members.filter((m) => m.id !== skipId).map((m) => [m.id, m.name]);

/** Register a page. def = { roles, group, label, icon, render(el, params) } */
function page(name, def) { App.pages[name] = { roles: ['student', 'admin'], ...def }; }

/** Admin pages that work inside one household show a house picker first. */
async function houseGate(el, render) {
  if (App.user.role !== 'admin') return render(el);
  if (!App.houses.length) App.houses = await GET('/houses');
  const bar = `<div class="card row" style="margin-bottom:14px"><b>${esc(t('Household'))}:</b>
    <select style="max-width:260px" onchange="App.setHid(this.value)"><option value="">${esc(t('Select a household'))}</option>${App.houses.map((h) => `<option value="${h.id}"${String(h.id) === String(App.hid) ? ' selected' : ''}>${esc(h.name)} (${esc(h.apartment_no)})</option>`).join('')}</select></div>`;
  if (!App.hid) { el.innerHTML = bar + `<div class="card empty">${esc(t('Select a household to continue'))}</div>`; return; }
  const holder = document.createElement('div'); el.innerHTML = bar; el.appendChild(holder); await render(holder);
}
App.setHid = (v) => { App.hid = v || null; try { v ? localStorage.setItem('rm_hid', v) : localStorage.removeItem('rm_hid'); } catch (e) {} App.render(); };
