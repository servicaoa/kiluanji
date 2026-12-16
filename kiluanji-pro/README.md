# Kiluanji Pro

Multi-tenant client management system for gyms in Angola.

**Inspired by Ngola Kiluanji · 3 000 Kz / month**

**Pages:** https://kiluanjipro.pages.dev/

## Documentation rule

Update this README and `BLUEPRINT.md` on every significant change.

| Doc | Role |
|-----|------|
| `README.md` | Setup, deploy, smoke tests, stack |
| `BLUEPRINT.md` | Product/architecture decisions |

## Stack

- Pure HTML / CSS / JS (no build step)
- **Cloudflare Pages** — static admin (`kiluanjipro.pages.dev`)
- **Cloudflare Worker** (`kiluanji-api`) — API + auth
- **Cloudflare D1** (`kiluanji-db`) — all operational data
- **Cloudinary** — gym logo uploads only (signed via Worker)
- **PWA** — installable as “Kiluanji Pro”

## Project structure

```
kiluanji-pro/
├── admin.html          # Gym staff panel
├── super.html          # Kiluanji Pro team panel
├── register.html       # Gym self-registration
├── css/admin.css
├── js/admin.js
├── js/super.js
├── icons/              # Logo + app icons
├── worker/
│   ├── src/index.js
│   ├── wrangler.toml
│   └── migrations/
├── BLUEPRINT.md
└── README.md
```

## Status

- [x] Product decisions locked
- [x] Data model + migrations
- [x] Multi-tenant admin shell
- [x] Planos da academia (CRUD → Worker)
- [x] Clientes (CRUD → Worker)
- [x] Definições (name + logo upload via Worker → Cloudinary)
- [x] Registration page → Worker
- [x] Super-admin panel (`super.html`)
- [x] Logo / icons from Gemini sheet
- [ ] Deploy D1 + Worker secrets + Pages
- [x] WORKER_BASE → https://kiluanji-api.servicaoa.workers.dev

## Deploy checklist

### 1. D1 database

```bash
cd worker
npx wrangler d1 create kiluanji-db
# paste database_id into wrangler.toml
npx wrangler d1 migrations apply kiluanji-db --remote
```

### 2. Worker secrets (never commit these)

```bash
cd worker
npx wrangler secret put SUPER_ADMIN_PASSWORD
npx wrangler secret put CLOUDINARY_CLOUD_NAME    # b9ehyxic
npx wrangler secret put CLOUDINARY_API_KEY       # 356962134837926
npx wrangler secret put CLOUDINARY_API_SECRET    # (your secret — only via CLI)
npx wrangler deploy
```

Note the Worker URL (e.g. `https://kiluanji-api.servicaoa.workers.dev`).

### 3. Point frontend to Worker

After deploy, either:

- Browser console once: `localStorage.setItem('kp_worker_base', 'https://kiluanji-api.servicaoa.workers.dev')`
- Or edit `WORKER_BASE` in `js/admin.js`, `js/super.js`, and `register.html`

### 4. Cloudflare Pages

Connect the `kiluanji-pro` folder (or repo) to Pages project **kiluanjipro**.  
Root directory = project root (static files).

### 5. Smoke tests

1. `/register.html` → register a test gym  
2. `/super.html` → login with SUPER_ADMIN_PASSWORD → approve + set password  
3. `/admin.html` → login as gym → create plan → create client  

## Security

- **Cloudinary API secret and SUPER_ADMIN_PASSWORD live only in Worker secrets**
- Never put secrets in HTML/JS or public git
- Gym passwords stored as PBKDF2 hashes in D1
- Each gym only reads/writes its own `gym_id` rows

## Branding

Logo sheet processed into:

- `icons/icon-192.png` / `icon-512.png` — PWA
- `icons/logo-light.png` / `logo-dark.png` — full wordmark
- Accent: teal `#0d9488` + gold from logo
