-- Kiluanji Pro — multi-tenant gym client management
-- All operational data lives in D1.

-- Gyms (tenants)
CREATE TABLE IF NOT EXISTS gyms (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  logo_url TEXT,
  email TEXT NOT NULL,
  phone TEXT,
  city TEXT,
  nif TEXT,
  owner_name TEXT,
  status TEXT NOT NULL DEFAULT 'pending',  -- pending | active | suspended
  password_hash TEXT,
  subscription_start TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_gyms_status ON gyms(status);
CREATE INDEX IF NOT EXISTS idx_gyms_email ON gyms(email);

-- Plans defined by each gym
CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  gym_id TEXT NOT NULL,
  name TEXT NOT NULL,
  price REAL NOT NULL DEFAULT 0,
  cycle TEXT NOT NULL DEFAULT 'mensal',   -- mensal | trimestral | semestral | anual | personalizado
  active INTEGER NOT NULL DEFAULT 1,      -- 1 = active, 0 = archived
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (gym_id) REFERENCES gyms(id)
);

CREATE INDEX IF NOT EXISTS idx_plans_gym ON plans(gym_id);
CREATE INDEX IF NOT EXISTS idx_plans_gym_active ON plans(gym_id, active);

-- Clients (membership CRM)
CREATE TABLE IF NOT EXISTS clients (
  id TEXT PRIMARY KEY,
  gym_id TEXT NOT NULL,
  member_number INTEGER,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  area TEXT,
  age REAL,
  schedule TEXT,
  has_card TEXT,
  plan_id TEXT,
  plan_name TEXT,
  price REAL,
  billing_cycle TEXT,
  plan_start TEXT,
  plan_end TEXT,
  membership_status TEXT,
  billing_status TEXT,
  last_payment_at TEXT,
  payments_json TEXT,          -- JSON array
  notes TEXT,
  emergency_name TEXT,
  emergency_phone TEXT,
  from_import INTEGER DEFAULT 0,
  from_submission TEXT,
  deleted_at TEXT,             -- soft delete (trash)
  created_at TEXT,
  updated_at TEXT,
  FOREIGN KEY (gym_id) REFERENCES gyms(id)
);

CREATE INDEX IF NOT EXISTS idx_clients_gym ON clients(gym_id);
CREATE INDEX IF NOT EXISTS idx_clients_gym_status ON clients(gym_id, membership_status);
CREATE INDEX IF NOT EXISTS idx_clients_gym_plan_end ON clients(gym_id, plan_end);
CREATE INDEX IF NOT EXISTS idx_clients_phone ON clients(phone);
CREATE INDEX IF NOT EXISTS idx_clients_deleted ON clients(deleted_at);

-- Leads / Inscrições (manual)
CREATE TABLE IF NOT EXISTS submissions (
  id TEXT PRIMARY KEY,
  gym_id TEXT NOT NULL,
  type TEXT,                   -- lead | enrollment
  status TEXT,
  area TEXT,
  plan_id TEXT,
  plan_name TEXT,
  name TEXT,
  phone TEXT,
  email TEXT,
  message TEXT,
  subject TEXT,
  prefer_contact TEXT,
  payload_json TEXT,
  from_client_id TEXT,
  deleted_at TEXT,
  created_at TEXT,
  updated_at TEXT,
  FOREIGN KEY (gym_id) REFERENCES gyms(id)
);

CREATE INDEX IF NOT EXISTS idx_submissions_gym ON submissions(gym_id);
CREATE INDEX IF NOT EXISTS idx_submissions_gym_status ON submissions(gym_id, status);
CREATE INDEX IF NOT EXISTS idx_submissions_created ON submissions(created_at);

-- Audit log
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gym_id TEXT,
  at TEXT NOT NULL,
  action TEXT,
  entity TEXT,
  entity_id TEXT,
  detail TEXT,
  admin_name TEXT
);

CREATE INDEX IF NOT EXISTS idx_audit_gym ON audit_log(gym_id);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at);

-- Admin settings (auth_epoch etc. per gym or global)
CREATE TABLE IF NOT EXISTS admin_settings (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TEXT
);
