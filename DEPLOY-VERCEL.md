# Vecho on Vercel — deployment guide

Four GitHub repos → four Vercel projects. All share one MySQL database and one R2 bucket.

| Repo | Vercel project | Domain |
|---|---|---|
| `vecho-web` | vecho-web | `vecho.pk`, `www.vecho.pk` |
| `vecho-admin` | vecho-admin | `admin.vecho.pk` |
| `vecho-app` | vecho-app | `app.vecho.pk` |
| `vecho-store` | vecho-store | `*.vecho.pk` + merchants' own domains |

Hostinger is no longer used for hosting. You can keep using its MySQL database (step 1) or move it later.

## 1. Database (MySQL)

Vercel runs your code on its own servers, so the database must accept connections from outside Hostinger.

1. hPanel → **Databases → Remote MySQL** → add **Any host (%)** for your Vecho database user. Vercel has no fixed IP address, so a specific IP won't work.
2. Use the **MySQL host name** hPanel shows (e.g. `srv123.hstgr.io`), **not** `localhost`:
   `DATABASE_URL=mysql://USER:PASSWORD@srv123.hstgr.io:3306/DATABASE`
3. Use a long password (letters + numbers; percent-encode `@ # / :` if you use them).
4. Import in phpMyAdmin, in order (skip any you already imported): admin `db/schema.sql`, `db/seed.sql`, `db/migrations/002-website.sql`, then `vecho-app/db/003-merchant-app.sql`, then `vecho-app/db/004-action-plan.sql`.

> Opening MySQL to any host is the main risk of this setup. Keep the password strong and the database user limited to the Vecho database. A managed MySQL host with SSL (set `DATABASE_SSL=true`) is the safer long-term option.

## 2. Secrets
Create one secret and use the **same value** in vecho-admin, vecho-app and vecho-store:
```
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```
→ `APP_SECRET=...` It encrypts the AI key (Admin → AI & Studio) and merchants' courier passwords. Don't change it later (saved keys would stop working).

## 3. Cloudflare R2 (photos)
Bucket `vecho-media` → Settings → Public access → custom domain `media.vecho.pk`. R2 → Manage API tokens → Object Read & Write for this bucket. Put the 5 `R2_*` values in **vecho-app and vecho-store**.

## 4. Create the Vercel projects
For each repo: Vercel → **Add New → Project** → import from GitHub → Framework **Next.js** (auto) → add the environment variables from that repo's `.env.example` → **Deploy**. Every push to `main` redeploys.

## 5. Domains
**vecho.pk, admin, app:** Vercel project → Settings → Domains → add the domain → add the DNS record Vercel shows (A for `vecho.pk`, CNAME for subdomains) at your DNS provider. In Cloudflare set these records to **DNS only** (grey cloud).

**Store subdomains `*.vecho.pk` (vecho-store project):**
1. vecho-store → Settings → Domains → add `*.vecho.pk`.
2. Keep DNS at Cloudflare: Vercel → Domains → `vecho.pk` → **Enable Vercel DNS** but keep your nameservers, then in Cloudflare add (DNS only):
   - `NS  _acme-challenge  ns1.vercel-dns.com`
   - `NS  _acme-challenge  ns2.vercel-dns.com`
   - `CNAME  *  ` + the CNAME value Vercel shows for the wildcard (e.g. `cname.vercel-dns-0.com`)
   (Or move vecho.pk's nameservers to Vercel; then add all records, including email, in Vercel DNS.)
3. Reserved names (`app`, `admin`, `www`) have their own records, so they keep pointing to their own projects.

**Merchants' own domains:** set `STORE_IP` and `STORE_CNAME_TARGET` in vecho-app to the values Vercel shows in vecho-store → Settings → Domains. Add `VERCEL_TOKEN` (Account → Settings → Tokens), `VERCEL_STORE_PROJECT_ID` (vecho-store → Settings → General) and `VERCEL_TEAM_ID` if you use a team: the dashboard then registers each merchant domain on the storefront project automatically so it gets SSL.

## 6. Shared login and AI
- `COOKIE_DOMAIN=.vecho.pk` in vecho-web and vecho-app → one login works on both.
- Admin → **AI & Studio**: choose provider, paste the API key, edit prompts, **Test connection**. Product Studio turns on for Grow/Scale merchants.
- Admin → **Website**: demo video, demo stores, industries, testimonials (real quotes only).

## 7. Check
- `https://admin.vecho.pk/api/health` → `{"ok":true,...}`
- Log in at `app.vecho.pk`, add a product with a photo (tests R2), open `yourstore.vecho.pk`, place a test order.
