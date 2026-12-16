/**
 * Kiluanji Pro API — Cloudflare Worker
 * Multi-tenant gym client management
 *
 * Secrets (wrangler secret put):
 *   SUPER_ADMIN_PASSWORD
 *   CLOUDINARY_CLOUD_NAME
 *   CLOUDINARY_API_KEY
 *   CLOUDINARY_API_SECRET
 *
 * Routes:
 *   POST /admin/data   — gym staff
 *   POST /super/data   — Kiluanji Pro team
 *   POST /register     — public gym self-registration
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders },
  });
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    try {
      if (path === '/register' && request.method === 'POST') {
        return handleRegister(request, env);
      }
      if (path === '/admin/data' && request.method === 'POST') {
        return handleAdminData(request, env);
      }
      if (path === '/super/data' && request.method === 'POST') {
        return handleSuperData(request, env);
      }
      if (path === '/health') {
        return json({ ok: true, service: 'kiluanji-api' });
      }
      return json({ error: 'Not found' }, 404);
    } catch (err) {
      console.error(err);
      return json({ error: err.message || 'Server error' }, 500);
    }
  },
};

// ═══════════════════════════════════════════
// Register (public)
// ═══════════════════════════════════════════
async function handleRegister(request, env) {
  const body = await request.json();
  const { name, owner_name, email, phone, city, nif } = body || {};

  if (!name || !email || !owner_name) {
    return json({ ok: false, error: 'Campos obrigatórios em falta' }, 400);
  }

  const existing = await env.kiluanji_db.prepare(
    `SELECT id FROM gyms WHERE email = ?`
  ).bind(email.toLowerCase()).first();
  if (existing) {
    return json({ ok: false, error: 'Já existe uma academia com este email' }, 409);
  }

  const id = 'gym_' + crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  const now = new Date().toISOString();

  await env.kiluanji_db.prepare(
    `INSERT INTO gyms (id, name, email, phone, city, nif, owner_name, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
  ).bind(id, name, email.toLowerCase(), phone || null, city || null, nif || null, owner_name, now, now).run();

  return json({ ok: true, gym_id: id, status: 'pending' });
}

// ═══════════════════════════════════════════
// Gym admin
// ═══════════════════════════════════════════
async function handleAdminData(request, env) {
  const body = await request.json();
  const { action } = body || {};

  if (action === 'auth') {
    return authGym(body, env);
  }

  const gym = await verifyGymAuth(body, env);
  if (!gym) return json({ ok: false, error: 'Não autorizado' }, 401);

  switch (action) {
    case 'get_plans':
      return getPlans(gym.id, env);
    case 'save_plan':
      return savePlan(gym.id, body, env);
    case 'get_clients':
      return getClients(gym.id, env);
    case 'save_client':
      return saveClient(gym.id, body, env);
    case 'update_settings':
      return updateSettings(gym.id, body, env);
    case 'upload_logo':
      return uploadLogo(gym.id, body, env);
    case 'get_leads':
      return getLeads(gym.id, env);
    case 'save_lead':
      return saveLead(gym.id, body, env);
    default:
      return json({ ok: false, error: 'Acção desconhecida: ' + action }, 400);
  }
}

async function authGym(body, env) {
  const email = (body.email || '').trim().toLowerCase();
  const password = body.password || '';
  if (!email || !password) return json({ ok: false, error: 'Credenciais em falta' }, 400);

  const row = await env.kiluanji_db.prepare(
    `SELECT id, name, logo_url, email, phone, city, status, password_hash, subscription_start
     FROM gyms WHERE email = ?`
  ).bind(email).first();

  if (!row) return json({ ok: false, error: 'Email ou palavra-passe incorrectos' }, 401);
  if (row.status === 'pending') {
    return json({ ok: false, error: 'Academia ainda aguarda aprovação. Envie o comprovativo de pagamento.' }, 403);
  }
  if (row.status === 'suspended') {
    return json({ ok: false, error: 'Academia suspensa. Contacte o suporte Kiluanji Pro.' }, 403);
  }
  if (!row.password_hash) {
    return json({ ok: false, error: 'Palavra-passe ainda não definida. Contacte o suporte.' }, 403);
  }

  const valid = await verifyPassword(password, row.password_hash);
  if (!valid) return json({ ok: false, error: 'Email ou palavra-passe incorrectos' }, 401);

  return json({
    ok: true,
    gym: {
      id: row.id,
      name: row.name,
      logo_url: row.logo_url,
      email: row.email,
      phone: row.phone,
      city: row.city,
      status: row.status,
      subscription_start: row.subscription_start,
    },
  });
}

async function verifyGymAuth(body, env) {
  const gymId = body.gym_id;
  const password = body.password;
  if (!gymId || !password) return null;

  const row = await env.kiluanji_db.prepare(
    `SELECT id, name, logo_url, email, status, password_hash FROM gyms WHERE id = ?`
  ).bind(gymId).first();

  if (!row || row.status !== 'active' || !row.password_hash) return null;
  const valid = await verifyPassword(password, row.password_hash);
  return valid ? row : null;
}

// —— Password (PBKDF2) ——
async function hashPassword(password) {
  const enc = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  const hash = new Uint8Array(bits);
  const combined = new Uint8Array(salt.length + hash.length);
  combined.set(salt);
  combined.set(hash, salt.length);
  return btoa(String.fromCharCode(...combined));
}

async function verifyPassword(password, stored) {
  try {
    const combined = Uint8Array.from(atob(stored), c => c.charCodeAt(0));
    const salt = combined.slice(0, 16);
    const hash = combined.slice(16);
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
      keyMaterial,
      256
    );
    const test = new Uint8Array(bits);
    if (test.length !== hash.length) return false;
    let ok = true;
    for (let i = 0; i < test.length; i++) if (test[i] !== hash[i]) ok = false;
    return ok;
  } catch {
    return false;
  }
}

// —— Plans ——
async function getPlans(gymId, env) {
  const { results } = await env.kiluanji_db.prepare(
    `SELECT id, gym_id, name, price, cycle, active, created_at, updated_at
     FROM plans WHERE gym_id = ? ORDER BY name`
  ).bind(gymId).all();
  return json({ ok: true, plans: results || [] });
}

async function savePlan(gymId, body, env) {
  const p = body.plan || {};
  if (!p.name) return json({ ok: false, error: 'Nome do plano obrigatório' }, 400);
  const now = new Date().toISOString();

  if (p.id) {
    await env.kiluanji_db.prepare(
      `UPDATE plans SET name=?, price=?, cycle=?, active=?, updated_at=? WHERE id=? AND gym_id=?`
    ).bind(p.name, p.price || 0, p.cycle || 'mensal', p.active ? 1 : 0, now, p.id, gymId).run();
  } else {
    const id = 'plan_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    await env.kiluanji_db.prepare(
      `INSERT INTO plans (id, gym_id, name, price, cycle, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, gymId, p.name, p.price || 0, p.cycle || 'mensal', p.active !== false ? 1 : 0, now, now).run();
    p.id = id;
  }
  return json({ ok: true, plan: { ...p, gym_id: gymId, updated_at: now } });
}

// —— Clients ——
async function getClients(gymId, env) {
  const { results } = await env.kiluanji_db.prepare(
    `SELECT * FROM clients WHERE gym_id = ? AND (deleted_at IS NULL OR deleted_at = '')
     ORDER BY name COLLATE NOCASE`
  ).bind(gymId).all();
  return json({ ok: true, clients: results || [] });
}

async function saveClient(gymId, body, env) {
  const c = body.client || {};
  if (!c.name) return json({ ok: false, error: 'Nome do cliente obrigatório' }, 400);
  const now = new Date().toISOString();

  if (c.id) {
    const existing = await env.kiluanji_db.prepare(
      `SELECT id FROM clients WHERE id=? AND gym_id=?`
    ).bind(c.id, gymId).first();
    if (!existing) return json({ ok: false, error: 'Cliente não encontrado' }, 404);

    await env.kiluanji_db.prepare(
      `UPDATE clients SET name=?, phone=?, email=?, plan_id=?, plan_name=?, price=?, billing_cycle=?,
       plan_start=?, plan_end=?, membership_status=?, notes=?, updated_at=?
       WHERE id=? AND gym_id=?`
    ).bind(
      c.name, c.phone || null, c.email || null, c.plan_id || null, c.plan_name || null,
      c.price || 0, c.billing_cycle || null, c.plan_start || null, c.plan_end || null,
      c.membership_status || 'activo', c.notes || null, now, c.id, gymId
    ).run();
  } else {
    const id = 'cli_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    await env.kiluanji_db.prepare(
      `INSERT INTO clients (id, gym_id, name, phone, email, plan_id, plan_name, price, billing_cycle,
       plan_start, plan_end, membership_status, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      id, gymId, c.name, c.phone || null, c.email || null, c.plan_id || null, c.plan_name || null,
      c.price || 0, c.billing_cycle || null, c.plan_start || null, c.plan_end || null,
      c.membership_status || 'activo', c.notes || null, now, now
    ).run();
    c.id = id;
    c.created_at = now;
  }
  c.updated_at = now;
  c.gym_id = gymId;
  return json({ ok: true, client: c });
}

// —— Leads ——
async function getLeads(gymId, env) {
  const { results } = await env.kiluanji_db.prepare(
    `SELECT * FROM submissions WHERE gym_id = ? AND (deleted_at IS NULL OR deleted_at = '')
     ORDER BY created_at DESC`
  ).bind(gymId).all();
  return json({ ok: true, leads: results || [] });
}

async function saveLead(gymId, body, env) {
  const l = body.lead || {};
  if (!l.name) return json({ ok: false, error: 'Nome obrigatório' }, 400);
  const now = new Date().toISOString();
  const id = 'lead_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  await env.kiluanji_db.prepare(
    `INSERT INTO submissions (id, gym_id, type, status, name, phone, email, message, created_at, updated_at)
     VALUES (?, ?, 'lead', ?, ?, ?, ?, ?, ?, ?)`
  ).bind(id, gymId, l.status || 'novo', l.name, l.phone || null, l.email || null, l.message || null, now, now).run();
  return json({ ok: true, lead: { id, ...l, status: l.status || 'novo' } });
}

// —— Settings + logo ——
async function updateSettings(gymId, body, env) {
  const { name, logo_url } = body;
  const now = new Date().toISOString();
  if (name) {
    await env.kiluanji_db.prepare(`UPDATE gyms SET name=?, updated_at=? WHERE id=?`).bind(name, now, gymId).run();
  }
  if (logo_url !== undefined && logo_url !== null) {
    await env.kiluanji_db.prepare(`UPDATE gyms SET logo_url=?, updated_at=? WHERE id=?`).bind(logo_url, now, gymId).run();
  }
  return json({ ok: true });
}

async function uploadLogo(gymId, body, env) {
  const dataUrl = body.data_url;
  if (!dataUrl || !dataUrl.startsWith('data:image/')) {
    return json({ ok: false, error: 'Imagem inválida' }, 400);
  }

  const cloud = env.CLOUDINARY_CLOUD_NAME;
  const key = env.CLOUDINARY_API_KEY;
  const secret = env.CLOUDINARY_API_SECRET;
  if (!cloud || !key || !secret) {
    return json({ ok: false, error: 'Upload não configurado (Cloudinary)' }, 503);
  }

  // data:image/png;base64,....
  const match = dataUrl.match(/^data:(image\/[a-zA-Z+]+);base64,(.+)$/);
  if (!match) return json({ ok: false, error: 'Formato de imagem inválido' }, 400);

  const publicId = `kiluanji/gyms/${gymId}/logo`;
  const timestamp = Math.floor(Date.now() / 1000);
  const folder = `kiluanji/gyms/${gymId}`;

  // Signature: params sorted alphabetically, append secret
  // folder, public_id, timestamp → sign
  const toSign = `folder=${folder}&public_id=${publicId}&timestamp=${timestamp}${secret}`;
  const signature = await sha1Hex(toSign);

  const form = new FormData();
  // Convert base64 to blob
  const binary = Uint8Array.from(atob(match[2]), c => c.charCodeAt(0));
  form.append('file', new Blob([binary], { type: match[1] }), body.filename || 'logo.png');
  form.append('api_key', key);
  form.append('timestamp', String(timestamp));
  form.append('signature', signature);
  form.append('public_id', publicId);
  form.append('folder', folder);
  form.append('overwrite', 'true');
  form.append('invalidate', 'true');

  const uploadRes = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, {
    method: 'POST',
    body: form,
  });
  const uploadData = await uploadRes.json();
  if (!uploadRes.ok || !uploadData.secure_url) {
    console.error('Cloudinary error', uploadData);
    return json({ ok: false, error: uploadData.error?.message || 'Falha no upload' }, 502);
  }

  const logoUrl = uploadData.secure_url;
  const now = new Date().toISOString();
  await env.kiluanji_db.prepare(`UPDATE gyms SET logo_url=?, updated_at=? WHERE id=?`).bind(logoUrl, now, gymId).run();

  return json({ ok: true, logo_url: logoUrl });
}

async function sha1Hex(str) {
  const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(str));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// ═══════════════════════════════════════════
// Super-admin
// ═══════════════════════════════════════════
async function handleSuperData(request, env) {
  const body = await request.json();
  const superPw = env.SUPER_ADMIN_PASSWORD;
  if (!superPw || body.password !== superPw) {
    return json({ ok: false, error: 'Não autorizado' }, 401);
  }

  switch (body.action) {
    case 'list_gyms':
      return listGyms(env);
    case 'approve_gym':
      return approveGym(body, env);
    case 'suspend_gym':
      return suspendGym(body, env);
    case 'activate_gym':
      return activateGym(body, env);
    case 'set_password':
      return setGymPassword(body, env);
    default:
      return json({ ok: false, error: 'Acção desconhecida' }, 400);
  }
}

async function listGyms(env) {
  const { results } = await env.kiluanji_db.prepare(
    `SELECT id, name, email, phone, city, owner_name, status, subscription_start, created_at, logo_url
     FROM gyms ORDER BY created_at DESC`
  ).all();
  return json({ ok: true, gyms: results || [] });
}

async function approveGym(body, env) {
  const { gym_id, subscription_start } = body;
  // gym_password = password for the gym (not super-admin auth)
  const gymPassword = body.gym_password || body.gymPassword;
  if (!gym_id || !gymPassword) {
    return json({ ok: false, error: 'gym_id e gym_password obrigatórios' }, 400);
  }
  if (gymPassword.length < 6) {
    return json({ ok: false, error: 'Password deve ter pelo menos 6 caracteres' }, 400);
  }

  const hash = await hashPassword(gymPassword);
  const now = new Date().toISOString();
  const start = subscription_start || now.slice(0, 10);

  const result = await env.kiluanji_db.prepare(
    `UPDATE gyms SET status='active', password_hash=?, subscription_start=?, updated_at=? WHERE id=?`
  ).bind(hash, start, now, gym_id).run();

  if (!result.meta?.changes) {
    return json({ ok: false, error: 'Academia não encontrada' }, 404);
  }
  return json({ ok: true });
}

async function suspendGym(body, env) {
  const { gym_id } = body;
  if (!gym_id) return json({ ok: false, error: 'gym_id obrigatório' }, 400);
  const now = new Date().toISOString();
  await env.kiluanji_db.prepare(`UPDATE gyms SET status='suspended', updated_at=? WHERE id=?`).bind(now, gym_id).run();
  return json({ ok: true });
}

async function activateGym(body, env) {
  const { gym_id } = body;
  if (!gym_id) return json({ ok: false, error: 'gym_id obrigatório' }, 400);
  const now = new Date().toISOString();
  await env.kiluanji_db.prepare(
    `UPDATE gyms SET status='active', updated_at=? WHERE id=? AND password_hash IS NOT NULL`
  ).bind(now, gym_id).run();
  return json({ ok: true });
}

async function setGymPassword(body, env) {
  const { gym_id } = body;
  const gymPassword = body.gym_password || body.gymPassword;
  if (!gym_id || !gymPassword) return json({ ok: false, error: 'gym_id e gym_password obrigatórios' }, 400);
  if (gymPassword.length < 6) return json({ ok: false, error: 'Password deve ter pelo menos 6 caracteres' }, 400);
  const hash = await hashPassword(gymPassword);
  const now = new Date().toISOString();
  await env.kiluanji_db.prepare(`UPDATE gyms SET password_hash=?, updated_at=? WHERE id=?`).bind(hash, now, gym_id).run();
  return json({ ok: true });
}
