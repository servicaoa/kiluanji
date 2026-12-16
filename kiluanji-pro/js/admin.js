/**
 * Kiluanji Pro — Gym Admin
 * Multi-tenant client management (shared instance, isolated by gym_id)
 */

(function () {
  'use strict';

  // —— Config ——
  // After `wrangler deploy`, set this to your Worker URL (e.g. https://kiluanji-api.<subdomain>.workers.dev)
  const DEFAULT_WORKER = 'https://kiluanji-api.servicaoa.workers.dev';
  // Drop stale overrides that pointed at the typo host
  try {
    const stored = localStorage.getItem('kp_worker_base');
    if (stored && stored.includes('servicao.workers.dev') && !stored.includes('servicaoa')) {
      localStorage.removeItem('kp_worker_base');
    }
  } catch (_) {}
  const WORKER_BASE = localStorage.getItem('kp_worker_base') || DEFAULT_WORKER;
  const AUTH_KEY = 'kp_admin_auth';
  const GYM_KEY = 'kp_gym';
  const PW_KEY = 'kp_admin_pw';

  // —— State ——
  let gym = null;
  let plans = [];
  let clients = [];
  let leads = [];
  let currentPanel = 'clients';
  let editingClientId = null;
  let editingPlanId = null;
  let syncing = false;

  // —— DOM ——
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  function show(el) { if (el) el.classList.remove('hidden'); }
  function hide(el) { if (el) el.classList.add('hidden'); }

  function toast(msg, type = 'info') {
    const t = document.createElement('div');
    t.className = 'toast toast-' + type;
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.classList.add('show'), 10);
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2800);
  }

  function setSync(state, label) {
    const el = $('#syncStatus');
    if (!el) return;
    el.dataset.state = state || 'idle';
    el.textContent = label || (state === 'ok' ? 'Sincronizado' : state === 'syncing' ? 'A sincronizar…' : state === 'error' ? 'Sem ligação' : '—');
  }

  async function fetchWithTimeout(url, options = {}, ms = 12000) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try {
      return await fetch(url, { ...options, signal: ctrl.signal });
    } finally {
      clearTimeout(t);
    }
  }

  /** All authenticated admin calls carry gym_id + password */
  async function api(action, extra = {}) {
    const password = sessionStorage.getItem(PW_KEY) || '';
    const body = {
      action,
      gym_id: gym?.id,
      password,
      ...extra
    };
    setSync('syncing', 'A sincronizar…');
    try {
      const res = await fetchWithTimeout(WORKER_BASE + '/admin/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || ('Erro ' + res.status));
      }
      setSync('ok', 'Sincronizado');
      return data;
    } catch (e) {
      setSync('error', 'Sem ligação');
      throw e;
    }
  }

  // —— Auth ——
  function isAuthed() {
    return sessionStorage.getItem(AUTH_KEY) === '1' && !!getStoredGym();
  }

  function getStoredGym() {
    try {
      const raw = sessionStorage.getItem(GYM_KEY) || localStorage.getItem(GYM_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  }

  function setSession(gymData, password) {
    sessionStorage.setItem(AUTH_KEY, '1');
    sessionStorage.setItem(GYM_KEY, JSON.stringify(gymData));
    if (password) sessionStorage.setItem(PW_KEY, password);
    localStorage.setItem(GYM_KEY, JSON.stringify(gymData));
    document.documentElement.classList.add('admin-authed');
  }

  function clearSession() {
    sessionStorage.removeItem(AUTH_KEY);
    sessionStorage.removeItem(GYM_KEY);
    sessionStorage.removeItem(PW_KEY);
    document.documentElement.classList.remove('admin-authed');
    gym = null;
  }

  async function login() {
    const email = ($('#gymEmail')?.value || '').trim().toLowerCase();
    const password = $('#adminPass')?.value || '';
    const errEl = $('#loginError');
    if (errEl) errEl.style.display = 'none';

    if (!email || !password) {
      if (errEl) { errEl.textContent = 'Preencha email e palavra-passe'; errEl.style.display = 'block'; }
      return;
    }

    const btn = $('#loginBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'A entrar…'; }

    try {
      const res = await fetchWithTimeout(WORKER_BASE + '/admin/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'auth', email, password })
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Credenciais inválidas');

      setSession(data.gym, password);
      gym = data.gym;
      applyGymBranding();
      hide($('#loginScreen'));
      show($('#adminApp'));
      await loadInitialData();
    } catch (e) {
      console.error(e);
      if (errEl) {
        let msg = e.message || 'Erro de ligação';
        if (e.name === 'AbortError') msg = 'Servidor não respondeu. Verifique a ligação.';
        else if (msg === 'Failed to fetch' || e.name === 'TypeError') {
          msg = 'Sem ligação ao servidor. Confirme a URL do Worker.';
        }
        errEl.textContent = msg;
        errEl.style.display = 'block';
      }
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Entrar'; }
    }
  }

  function logout() {
    clearSession();
    location.reload();
  }

  // —— Branding ——
  function applyGymBranding() {
    if (!gym) return;
    const name = gym.name || 'Kiluanji Pro';
    const logo = gym.logo_url || 'icons/icon-192.png';

    ['barGymName', 'navGymName'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.textContent = name;
    });
    ['barLogo', 'navLogo', 'settingsLogoPreview'].forEach(id => {
      const el = document.getElementById(id);
      if (el) { el.src = logo; el.onerror = () => { el.src = 'icons/icon-192.png'; }; }
    });
    const settingsName = $('#settingsName');
    if (settingsName) settingsName.value = name;
  }

  // —— Navigation ——
  function switchPanel(panelId) {
    currentPanel = panelId;
    $$('.panel').forEach(p => p.classList.remove('active'));
    const panel = document.getElementById('panel-' + panelId);
    if (panel) panel.classList.add('active');

    $$('.admin-nav [data-panel]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.panel === panelId);
    });

    const titles = {
      inbox: 'Inscrições',
      clients: 'Clientes',
      plans: 'Planos da academia',
      settings: 'Definições',
      audit: 'Histórico',
      guide: 'Guia'
    };
    const titleEl = $('#sectionTitle');
    if (titleEl) titleEl.textContent = titles[panelId] || panelId;
    sessionStorage.setItem('kp_panel', panelId);

    if (panelId === 'plans') renderPlans();
    if (panelId === 'clients') renderClients();
    if (panelId === 'inbox') renderLeads();
  }

  // —— Data load ——
  async function loadInitialData() {
    try {
      const [plansRes, clientsRes] = await Promise.all([
        api('get_plans'),
        api('get_clients')
      ]);
      plans = plansRes.plans || [];
      clients = clientsRes.clients || [];
      leads = [];
      renderPlans();
      renderClients();
      renderLeads();
      populatePlanSelect();
    } catch (e) {
      console.error(e);
      toast(e.message || 'Não foi possível carregar dados', 'error');
    }
  }

  // —— Plans ——
  function renderPlans() {
    const list = $('#plansList');
    if (!list) return;
    if (!plans.length) {
      list.innerHTML = `<div class="empty-state"><p>Ainda não tem planos definidos.</p><p class="muted">Crie o primeiro plano para poder atribuí-lo aos clientes.</p></div>`;
      return;
    }
    list.innerHTML = plans.map(p => `
      <div class="prod-card" data-id="${escapeAttr(p.id)}">
        <div class="prod-card-main">
          <strong>${escapeHtml(p.name)}</strong>
          <span class="meta">${formatPrice(p.price)} · ${escapeHtml(p.cycle)}${Number(p.active) ? '' : ' · <em>arquivado</em>'}</span>
        </div>
        <div class="prod-card-actions">
          <button type="button" class="btn-icon" data-edit-plan="${escapeAttr(p.id)}" title="Editar">✎</button>
        </div>
      </div>`).join('');
  }

  function openPlanModal(plan = null) {
    editingPlanId = plan ? plan.id : null;
    $('#planModalTitle').textContent = plan ? 'Editar plano' : 'Novo plano';
    $('#pName').value = plan?.name || '';
    $('#pPrice').value = plan?.price ?? '';
    $('#pCycle').value = plan?.cycle || 'mensal';
    $('#pActive').checked = plan ? !!Number(plan.active) : true;
    show($('#planModal'));
  }

  async function savePlan() {
    const name = ($('#pName')?.value || '').trim();
    const price = parseFloat($('#pPrice')?.value) || 0;
    const cycle = $('#pCycle')?.value || 'mensal';
    const active = $('#pActive')?.checked ? 1 : 0;
    if (!name) { toast('Indique o nome do plano', 'error'); return; }

    const plan = { id: editingPlanId || undefined, name, price, cycle, active };
    const btn = $('#savePlanBtn');
    if (btn) btn.disabled = true;
    try {
      const data = await api('save_plan', { plan });
      const saved = data.plan;
      if (editingPlanId) {
        const idx = plans.findIndex(p => p.id === editingPlanId);
        if (idx >= 0) plans[idx] = { ...plans[idx], ...saved };
      } else {
        plans.push(saved);
      }
      hide($('#planModal'));
      renderPlans();
      populatePlanSelect();
      toast(editingPlanId ? 'Plano actualizado' : 'Plano criado');
    } catch (e) {
      toast(e.message || 'Erro ao guardar', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function populatePlanSelect() {
    const sel = $('#cPlanSelect');
    if (!sel) return;
    const current = sel.value;
    sel.innerHTML = '<option value="">— Escolher plano —</option>' +
      plans.filter(p => Number(p.active)).map(p =>
        `<option value="${escapeAttr(p.id)}" data-price="${p.price}" data-cycle="${escapeAttr(p.cycle)}">${escapeHtml(p.name)} — ${formatPrice(p.price)}</option>`
      ).join('') +
      '<option value="__custom__">Plano personalizado…</option>';
    if (current) sel.value = current;
  }

  // —— Clients ——
  function renderClients() {
    const list = $('#clientsList');
    if (!list) return;
    const q = ($('#clientSearch')?.value || '').trim().toLowerCase();
    const filter = $('#clientFilters .chip.active')?.dataset?.filter || 'all';

    let listData = clients.slice();
    if (q) {
      listData = listData.filter(c =>
        (c.name || '').toLowerCase().includes(q) ||
        (c.phone || '').includes(q) ||
        (c.email || '').toLowerCase().includes(q)
      );
    }
    if (filter !== 'all') {
      listData = listData.filter(c => {
        const st = c.membership_status || '';
        if (filter === 'activo') return st === 'activo';
        if (filter === 'expirado') return st === 'expirado';
        if (filter === 'suspenso') return st === 'suspenso' || st === 'cancelado';
        if (filter === 'arquivado') return st === 'arquivado';
        if (filter === 'a_expirar') return st === 'activo' && isExpiringSoon(c);
        if (filter === 'em_divida') return c.billing_status === 'em_divida';
        return true;
      });
    }

    if (!listData.length) {
      list.innerHTML = `<div class="empty-state"><p>${clients.length ? 'Nenhum resultado.' : 'Nenhum cliente ainda.'}</p><p class="muted">${clients.length ? '' : 'Clique em “+ Novo cliente” para começar.'}</p></div>`;
      return;
    }

    list.innerHTML = listData.map(c => `
      <div class="prod-card" data-id="${escapeAttr(c.id)}">
        <div class="prod-card-main">
          <strong>${escapeHtml(c.name)}</strong>
          <span class="meta">${escapeHtml(c.plan_name || '—')} · <span class="status-badge status-${escapeAttr(c.membership_status || '')}">${escapeHtml(c.membership_status || '')}</span>${c.plan_end ? ' · até ' + escapeHtml(c.plan_end) : ''}</span>
        </div>
        <div class="prod-card-actions">
          <button type="button" class="btn-icon" data-edit-client="${escapeAttr(c.id)}" title="Editar">✎</button>
        </div>
      </div>`).join('');
  }

  function isExpiringSoon(c) {
    if (!c.plan_end) return false;
    const end = new Date(c.plan_end + 'T00:00:00');
    const days = (end - new Date()) / 86400000;
    return days >= 0 && days <= 7;
  }

  function openClientModal(client = null) {
    editingClientId = client ? client.id : null;
    $('#clientModalTitle').textContent = client ? 'Editar cliente' : 'Novo cliente';
    $('#cName').value = client?.name || '';
    $('#cPhone').value = client?.phone || '';
    $('#cEmail').value = client?.email || '';
    $('#cPrice').value = client?.price ?? '';
    $('#cBillingCycle').value = client?.billing_cycle || 'mensal';
    $('#cPlanStart').value = client?.plan_start || '';
    $('#cPlanEnd').value = client?.plan_end || '';
    $('#cMembershipStatus').value = client?.membership_status || 'activo';
    $('#cNotes').value = client?.notes || '';

    populatePlanSelect();
    if (client?.plan_id) {
      $('#cPlanSelect').value = client.plan_id;
      $('#cPlanCustomRow').style.display = 'none';
    } else if (client?.plan_name) {
      $('#cPlanSelect').value = '__custom__';
      $('#cPlanCustomRow').style.display = '';
      $('#cPlan').value = client.plan_name;
    } else {
      $('#cPlanCustomRow').style.display = 'none';
    }
    show($('#clientModal'));
  }

  async function saveClient() {
    const name = ($('#cName')?.value || '').trim();
    if (!name) { toast('Indique o nome do cliente', 'error'); return; }

    const planSel = $('#cPlanSelect');
    let planId = planSel?.value || '';
    let planName = '';
    let price = parseFloat($('#cPrice')?.value) || 0;
    let cycle = $('#cBillingCycle')?.value || 'mensal';

    if (planId === '__custom__') {
      planName = ($('#cPlan')?.value || '').trim() || 'Personalizado';
      planId = '';
    } else if (planId) {
      const p = plans.find(x => x.id === planId);
      if (p) {
        planName = p.name;
        if (!price) price = p.price;
        cycle = p.cycle || cycle;
      }
    }

    const client = {
      id: editingClientId || undefined,
      name,
      phone: ($('#cPhone')?.value || '').trim(),
      email: ($('#cEmail')?.value || '').trim(),
      plan_id: planId || null,
      plan_name: planName,
      price,
      billing_cycle: cycle,
      plan_start: $('#cPlanStart')?.value || null,
      plan_end: $('#cPlanEnd')?.value || null,
      membership_status: $('#cMembershipStatus')?.value || 'activo',
      notes: ($('#cNotes')?.value || '').trim()
    };

    const btn = $('#saveClientBtn');
    if (btn) btn.disabled = true;
    try {
      const data = await api('save_client', { client });
      const saved = data.client;
      if (editingClientId) {
        const idx = clients.findIndex(c => c.id === editingClientId);
        if (idx >= 0) clients[idx] = { ...clients[idx], ...saved };
      } else {
        clients.push(saved);
      }
      hide($('#clientModal'));
      renderClients();
      toast(editingClientId ? 'Cliente actualizado' : 'Cliente criado');
    } catch (e) {
      toast(e.message || 'Erro ao guardar', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function renderLeads() {
    const list = $('#inboxList');
    if (!list) return;
    if (!leads.length) {
      list.innerHTML = `<div class="empty-state"><p>Nenhum lead.</p><p class="muted">Use “+ Novo lead” para registar potenciais clientes.</p></div>`;
      return;
    }
    list.innerHTML = leads.map(l => `
      <div class="prod-card"><div class="prod-card-main"><strong>${escapeHtml(l.name || '—')}</strong>
      <span class="meta">${escapeHtml(l.phone || '')} · ${escapeHtml(l.status || 'novo')}</span></div></div>`).join('');
  }

  // —— Settings ——
  async function saveSettings() {
    const name = ($('#settingsName')?.value || '').trim();
    if (!name) { toast('Indique o nome da academia', 'error'); return; }

    const btn = $('#saveSettingsBtn');
    if (btn) btn.disabled = true;
    try {
      await api('update_settings', { name, logo_url: gym?.logo_url || null });
      gym.name = name;
      setSession(gym, sessionStorage.getItem(PW_KEY));
      applyGymBranding();
      toast('Definições guardadas');
    } catch (e) {
      toast(e.message || 'Erro ao guardar', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function uploadLogo(file) {
    if (!file || !file.type.startsWith('image/')) {
      toast('Escolha uma imagem', 'error');
      return;
    }
    // Send to Worker as base64 for signed Cloudinary upload (secret never in browser)
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = reader.result;
      try {
        setSync('syncing', 'A carregar logo…');
        const data = await api('upload_logo', { data_url: dataUrl, filename: file.name });
        if (data.logo_url) {
          gym.logo_url = data.logo_url;
          setSession(gym, sessionStorage.getItem(PW_KEY));
          applyGymBranding();
          toast('Logótipo actualizado');
        }
      } catch (e) {
        toast(e.message || 'Falha no upload', 'error');
      }
    };
    reader.readAsDataURL(file);
  }

  // —— Utils ——
  function escapeHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function escapeAttr(s) {
    return escapeHtml(s).replace(/'/g, '&#39;');
  }
  function formatPrice(n) {
    if (n == null || n === '') return '—';
    return Number(n).toLocaleString('pt-AO') + ' Kz';
  }

  // —— Events ——
  function bindEvents() {
    $('#loginBtn')?.addEventListener('click', login);
    $('#adminPass')?.addEventListener('keydown', e => { if (e.key === 'Enter') login(); });
    $('#gymEmail')?.addEventListener('keydown', e => { if (e.key === 'Enter') login(); });

    $('#passToggle')?.addEventListener('click', () => {
      const input = $('#adminPass');
      if (!input) return;
      const showPw = input.type === 'password';
      input.type = showPw ? 'text' : 'password';
      $('#passToggle').textContent = showPw ? 'Ocultar' : 'Mostrar';
    });

    $('#logoutAdminBtn')?.addEventListener('click', logout);

    $$('.admin-nav [data-panel]').forEach(btn => {
      btn.addEventListener('click', () => switchPanel(btn.dataset.panel));
    });

    $('#addPlanBtn')?.addEventListener('click', () => openPlanModal());
    $('#savePlanBtn')?.addEventListener('click', savePlan);
    $('#addClientBtn')?.addEventListener('click', () => openClientModal());
    $('#saveClientBtn')?.addEventListener('click', saveClient);
    $('#saveSettingsBtn')?.addEventListener('click', saveSettings);

    $('#clientSearch')?.addEventListener('input', () => renderClients());
    $('#clientFilters')?.addEventListener('click', e => {
      const chip = e.target.closest('.chip');
      if (!chip) return;
      $$('#clientFilters .chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      renderClients();
    });

    $('#cPlanSelect')?.addEventListener('change', () => {
      const v = $('#cPlanSelect').value;
      const customRow = $('#cPlanCustomRow');
      if (v === '__custom__') {
        customRow.style.display = '';
      } else {
        customRow.style.display = 'none';
        const opt = $('#cPlanSelect').selectedOptions[0];
        if (opt && opt.dataset.price) {
          $('#cPrice').value = opt.dataset.price;
          $('#cBillingCycle').value = opt.dataset.cycle || 'mensal';
        }
      }
    });

    $('#settingsLogoBtn')?.addEventListener('click', () => $('#settingsLogoFile')?.click());
    $('#settingsLogoFile')?.addEventListener('change', e => {
      const f = e.target.files?.[0];
      if (f) uploadLogo(f);
    });

    document.addEventListener('click', e => {
      const closeId = e.target.dataset?.close;
      if (closeId) hide(document.getElementById(closeId));
      if (e.target.classList.contains('modal-backdrop')) {
        const modal = e.target.closest('.modal');
        if (modal) hide(modal);
      }
      const planId = e.target.dataset?.editPlan;
      if (planId) {
        const p = plans.find(x => x.id === planId);
        if (p) openPlanModal(p);
      }
      const clientId = e.target.dataset?.editClient;
      if (clientId) {
        const c = clients.find(x => x.id === clientId);
        if (c) openClientModal(c);
      }
    });
  }

  function init() {
    bindEvents();
    if (isAuthed()) {
      gym = getStoredGym();
      applyGymBranding();
      hide($('#loginScreen'));
      show($('#adminApp'));
      const savedPanel = sessionStorage.getItem('kp_panel') || 'clients';
      switchPanel(savedPanel);
      loadInitialData();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
