/**
 * Kiluanji Pro — Super Admin
 */

(function () {
  'use strict';

  try {
    const stored = localStorage.getItem('kp_worker_base');
    if (stored && stored.includes('servicao.workers.dev') && !stored.includes('servicaoa')) {
      localStorage.removeItem('kp_worker_base');
    }
  } catch (_) {}
  const WORKER_BASE = localStorage.getItem('kp_worker_base') || 'https://kiluanji-api.servicaoa.workers.dev';
  const AUTH_KEY = 'kp_super_auth';
  const PW_KEY = 'kp_super_pw';

  let password = sessionStorage.getItem(PW_KEY) || '';
  let gyms = [];
  let pendingApproveId = null;
  let pendingPwId = null;

  const $ = (s) => document.querySelector(s);

  async function api(action, extra = {}) {
    const res = await fetch(WORKER_BASE + '/super/data', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...extra, action, password })  // password last = super-admin auth
    });
    const data = await res.json();
    if (!res.ok || data.ok === false) throw new Error(data.error || 'Erro');
    return data;
  }

  async function login() {
    password = ($('#superPass')?.value || '').trim();
    const err = $('#superErr');
    if (err) err.style.display = 'none';
    if (!password) {
      if (err) { err.textContent = 'Indique a palavra-passe'; err.style.display = 'block'; }
      return;
    }
    try {
      await api('list_gyms');
      sessionStorage.setItem(AUTH_KEY, '1');
      sessionStorage.setItem(PW_KEY, password);
      showApp();
      await loadGyms();
    } catch (e) {
      if (err) { err.textContent = e.message || 'Palavra-passe incorrecta'; err.style.display = 'block'; }
    }
  }

  function logout() {
    sessionStorage.removeItem(AUTH_KEY);
    sessionStorage.removeItem(PW_KEY);
    password = '';
    location.reload();
  }

  function showApp() {
    $('#loginWrap').style.display = 'none';
    $('#superApp').classList.add('visible');
  }

  async function loadGyms() {
    try {
      const data = await api('list_gyms');
      gyms = data.gyms || [];
      renderStats();
      renderGyms();
    } catch (e) {
      alert(e.message || 'Erro ao carregar');
    }
  }

  function renderStats() {
    const pending = gyms.filter(g => g.status === 'pending').length;
    const active = gyms.filter(g => g.status === 'active').length;
    const suspended = gyms.filter(g => g.status === 'suspended').length;
    $('#stats').innerHTML = `
      <div class="stat"><div class="n">${gyms.length}</div><div class="l">Total</div></div>
      <div class="stat"><div class="n" style="color:var(--warn)">${pending}</div><div class="l">Pendentes</div></div>
      <div class="stat"><div class="n" style="color:var(--ok)">${active}</div><div class="l">Activas</div></div>
      <div class="stat"><div class="n" style="color:var(--danger)">${suspended}</div><div class="l">Suspensas</div></div>
    `;
  }

  function statusBadge(st) {
    const map = { pending: 'badge-pending', active: 'badge-active', suspended: 'badge-suspended' };
    const label = { pending: 'Pendente', active: 'Activa', suspended: 'Suspensa' };
    return `<span class="badge ${map[st] || ''}">${label[st] || st}</span>`;
  }

  function renderGyms() {
    const list = $('#gymList');
    if (!gyms.length) {
      list.innerHTML = '<div class="empty">Nenhuma academia registada.</div>';
      return;
    }
    list.innerHTML = gyms.map(g => `
      <div class="gym-card" data-id="${g.id}">
        <div class="gym-info">
          <strong>${esc(g.name)} ${statusBadge(g.status)}</strong>
          <div class="meta">${esc(g.owner_name || '')} · ${esc(g.email)} · ${esc(g.phone || '')} · ${esc(g.city || '')}</div>
          <div class="meta">Registo: ${esc((g.created_at || '').slice(0, 10))}${g.subscription_start ? ' · Sub: ' + esc(g.subscription_start) : ''}</div>
        </div>
        <div class="actions">
          ${g.status === 'pending' ? `<button type="button" class="primary" data-approve="${g.id}">Aprovar</button>` : ''}
          ${g.status === 'active' ? `<button type="button" class="danger" data-suspend="${g.id}">Suspender</button>` : ''}
          ${g.status === 'suspended' ? `<button type="button" class="primary" data-activate="${g.id}">Reactivar</button>` : ''}
          <button type="button" data-setpw="${g.id}">Password</button>
        </div>
      </div>
    `).join('');
  }

  function esc(s) {
    return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  function openApprove(id) {
    const g = gyms.find(x => x.id === id);
    if (!g) return;
    pendingApproveId = id;
    $('#approveGymName').textContent = g.name + ' · ' + g.email;
    $('#approvePassword').value = '';
    $('#approveStart').value = new Date().toISOString().slice(0, 10);
    $('#approveModal').classList.remove('hidden');
  }

  async function confirmApprove() {
    const pw = ($('#approvePassword')?.value || '').trim();
    const start = $('#approveStart')?.value || null;
    if (pw.length < 6) { alert('Password com pelo menos 6 caracteres'); return; }
    try {
      await api('approve_gym', { gym_id: pendingApproveId, gym_password: pw, subscription_start: start });
      $('#approveModal').classList.add('hidden');
      await loadGyms();
    } catch (e) {
      alert(e.message);
    }
  }

  function openPw(id) {
    const g = gyms.find(x => x.id === id);
    if (!g) return;
    pendingPwId = id;
    $('#pwGymName').textContent = g.name;
    $('#newPassword').value = '';
    $('#pwModal').classList.remove('hidden');
  }

  async function confirmPw() {
    const pw = ($('#newPassword')?.value || '').trim();
    if (pw.length < 6) { alert('Password com pelo menos 6 caracteres'); return; }
    try {
      await api('set_password', { gym_id: pendingPwId, gym_password: pw });
      $('#pwModal').classList.add('hidden');
      alert('Palavra-passe actualizada');
    } catch (e) {
      alert(e.message);
    }
  }

  function bind() {
    $('#superLoginBtn')?.addEventListener('click', login);
    $('#superPass')?.addEventListener('keydown', e => { if (e.key === 'Enter') login(); });
    $('#superLogout')?.addEventListener('click', logout);
    $('#confirmApprove')?.addEventListener('click', confirmApprove);
    $('#confirmPw')?.addEventListener('click', confirmPw);

    document.addEventListener('click', async (e) => {
      if (e.target.dataset?.close) {
        document.getElementById(e.target.dataset.close)?.classList.add('hidden');
      }
      const approve = e.target.dataset?.approve;
      if (approve) openApprove(approve);
      const suspend = e.target.dataset?.suspend;
      if (suspend) {
        if (!confirm('Suspender esta academia?')) return;
        try { await api('suspend_gym', { gym_id: suspend }); await loadGyms(); } catch (err) { alert(err.message); }
      }
      const activate = e.target.dataset?.activate;
      if (activate) {
        try { await api('activate_gym', { gym_id: activate }); await loadGyms(); } catch (err) { alert(err.message); }
      }
      const setpw = e.target.dataset?.setpw;
      if (setpw) openPw(setpw);
    });
  }

  function init() {
    bind();
    if (sessionStorage.getItem(AUTH_KEY) === '1' && sessionStorage.getItem(PW_KEY)) {
      password = sessionStorage.getItem(PW_KEY);
      showApp();
      loadGyms();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
