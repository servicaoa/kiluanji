# Kiluanji Pro — Blueprint

Product and architecture blueprint for the multi-tenant gym client management system.

**Rule:** Update this file **and** `README.md` on every significant change.

---

## 1. Purpose

**Kiluanji Pro** is a subscription SaaS for gyms in Angola to manage clients and memberships.

- Name inspired by Ngola Kiluanji
- Price: **3 000 Kz / month** per gym
- Gyms register → send payment proof (WhatsApp/email) → Kiluanji Pro team approves → gym gets access
- Core job: create/manage clients + assign plans

No public brochure website in this product (marketing site will be built separately later).

Live (planned): app.kiluanjipro.ao (TBD)

---

## 2. System architecture

```
[Browser admin.html]  ──POST /admin/data──► [Cloudflare Worker]
[Browser super.html]  ──POST /super/data──► [Worker]
[Browser register]    ──POST /register───► [Worker]
         │                        │
         │                        ├─ Ops write → D1 (gyms, plans, clients, leads, audit)
         │                        └─ Ops read  → D1
         └── login via action "auth" (password hashed per gym in D1)
Cloudflare D1 (kiluanji-db)   ← all operational data
[Static HTML/CSS/JS] ◄── Cloudflare Pages
```

| Layer | Tech |
|-------|------|
| Static admin | HTML / CSS / JS, Cloudflare Pages |
| API | Cloudflare Worker `kiluanji-api` |
| Operational data | **Cloudflare D1 only** |
| Auth | Per-gym password hash in D1 + separate super-admin credentials |
| Comms / payments | WhatsApp + email (no payment gateway in v1) |

**Multi-tenancy:** Shared instance. All tables carry `gym_id`. Worker enforces isolation on every query.

---

## 3. Locked product decisions

| Topic | Decision |
|-------|----------|
| Multi-tenancy | Shared, isolated by `gym_id` |
| Super-admin | Separate panel at `/super`, own credentials |
| Gym staff auth | Single shared password **per gym**, hashed in D1 |
| Branding | Set at signup + editable in **Definições** (name + logo) |
| Plans | Dedicated tab **“Planos da academia”** |
| Plan fields (v1) | Nome, Preço (Kz), Ciclo, Activo/Arquivado |
| Inscrições | Keep as manual leads / waitlist |
| Language | Portuguese + some English |
| PWA | Yes (“Kiluanji Pro”) |
| Pricing | 3 000 Kz / month |
| Payment proof | WhatsApp or email → manual approval |

---

## 4. Admin panels (gym staff)

| Panel | Function |
|-------|----------|
| **Inscrições** | Manual leads / waitlist |
| **Clientes** | Full membership CRM |
| **Planos da academia** | CRUD plans (name, price, cycle, active) |
| **Definições** | Gym name + logo |
| Histórico | Light audit log |
| Guia | In-app help |

**Removed from Búzios:** Contactos, Newsletter, Planos (public catalog), Imagens, Textos, Publish-to-website.

---

## 5. Super-admin panel

- List all gyms
- Approve (`pending` → `active`) / Suspend
- Set subscription start date
- View basic status
- Protected by separate strong credentials (Worker secret)

---

## 6. Data model (D1) — core tables

### gyms
- id, name, logo_url, email, phone, city, nif, owner_name
- status (`pending` | `active` | `suspended`)
- password_hash
- subscription_start, created_at, updated_at

### plans
- id, gym_id, name, price, cycle, active, created_at, updated_at

### clients
- All Búzios client fields + **gym_id**

### submissions (leads / Inscrições)
- Existing fields + **gym_id**

### audit_log
- + gym_id

---

## 7. Key flows

**Gym onboarding**
1. Register (name, email, phone, city, NIF, owner, optional logo)
2. Status = `pending`
3. Pay 3 000 Kz + send proof via WhatsApp/email
4. Super-admin approves → status = `active` + sets password + subscription_start
5. Gym logs in with shared password

**Daily gym use**
1. Login → header shows their logo + name
2. Planos da academia → define plans once
3. Clientes → create clients → select plan from dropdown
4. Definições → change name/logo later

---

## 8. Security notes

- Never expose secrets in client bundles
- All admin routes require valid gym session or super-admin
- Gym can only read/write its own `gym_id` rows
- Passwords stored as hashes only
- Soft-delete + 30-day trash retained from Búzios patterns
