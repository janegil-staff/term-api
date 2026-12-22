# term-api

REST API for **TERM — Total Enterprise Risk Manager** (modern rewrite of term.swissnor.com).
Node 20.6+, Express 5, Mongoose 9.

## Setup

```bash
cp .env.example .env
# fill in AUTH_SECRET (openssl rand -base64 48) and TWOFA_ENCRYPTION_KEY (openssl rand -base64 32)
npm install
npm run seed:superadmin -- jan jan@example.com "Jan Egil" --company "Test Company" --licenses 5
npm run dev   # http://localhost:4000
```

The seed prints a generated password once (or set `SEED_PASSWORD`). The superadmin is asked to set up 2FA at first sign-in.

## Structure

```
src/
  server.js            boot: env check, DB connect, listen, graceful shutdown
  app.js               express app, security middleware, /api router
  config/              env + MongoDB connection
  routes/              route files only — map URLs to controllers
  controllers/         all request logic
  middleware/          authenticate / requireRole, origin check, rate limits, errors
  models/              User, Company
  lib/                 roles, JWT sessions, cookies, AES-GCM, TOTP (RFC 6238)
scripts/seed-superadmin.js
```

## Auth model

- **Roles:** `superadmin` (whole platform, no company) › `admin` › `user` › `readonly` (company-scoped).
  You can only create or manage roles ranked below yours. Superadmin can do anything, but the last active superadmin can't be removed.
- **Companies** are tenants with a user-license limit (`maxUsers`). Superadmins don't use a license.
- **Login** with login name *or* email. 5 failed attempts lock the account for 15 min. Rate limits are per IP too.
- **2FA:** TOTP (any authenticator app) + 10 one-time recovery codes (stored as SHA-256 hashes).
  TOTP secrets are encrypted at rest with AES-256-GCM. Reusing a code is blocked.
  **Required for `superadmin` and `admin`.** Until it's set up, only `/auth/me`, `/auth/2fa/setup` and `/auth/2fa/enable` work.
- **Sessions:** HS256 JWT in an httpOnly, SameSite=Lax cookie (8 h). `Authorization: Bearer` is also accepted for future mobile clients.
  Every request reloads the user, so disabling a user, changing their role or password, or "sign out everywhere" takes effect at once (`tokenVersion`).
- **CSRF:** SameSite cookies + an Origin allowlist (`CORS_ORIGINS`) on state-changing requests.

## Endpoints (`/api`)

| Method | Path | Who |
|---|---|---|
| GET | `/health` | public |
| POST | `/auth/login` | public — `{ identifier, password }` → session, or `{ requires2fa: true }` |
| POST | `/auth/2fa/verify` | pending 2FA — `{ code }` (TOTP or recovery code) |
| POST | `/auth/logout` | `{ everywhere?: true }` |
| GET | `/auth/me` | signed in |
| POST | `/auth/password` | signed in — `{ currentPassword, newPassword }` |
| POST | `/auth/2fa/setup` · `/auth/2fa/enable` | signed in (also before required 2FA) |
| POST | `/auth/2fa/disable` · `/auth/2fa/recovery-codes` | signed in |
| GET / POST | `/users` | admin+ (admins see their own company) |
| GET / PATCH / DELETE | `/users/:id` | admin+ |
| POST | `/users/:id/reset-2fa` | admin+ |
| GET / POST | `/companies` · PATCH `/companies/:id` | superadmin |
| GET | `/history` | signed in, own company. Filters: `area`, `action`, `user`, `entity`, `from`, `to`, `q`, `cursor`, `limit` |

Errors are always `{ error, code, fields? }`.

## Change history

Controllers call `recordHistory()` (`src/lib/history.js`) after each successful save. It compares the record before and
after, and stores the difference in words, with the user's name and the time. To follow a new field, add it to its
type in `src/lib/historyFields.js`. Entries can't be edited or deleted through the API. Changes to users and licenses are
only shown to admins, and passwords are never stored, only that they changed.

## Deploy (DigitalOcean App Platform)

The app spec is in `.do/app.yaml` (Frankfurt, smallest instance, health check on `/api/health`, auto-deploy on push to `main`).

1. Commit `package-lock.json` (the buildpack then runs `npm ci`) and push to `janegil-staff/term-api`.
2. Create the app, either:
   - `doctl apps create --spec .do/app.yaml`, or
   - Control panel → **Create App** → GitHub → `term-api`, then **Edit app spec** and paste `.do/app.yaml`.
3. Fill in the secrets on the `api` component: `MONGODB_URI`, `AUTH_SECRET`, `TWOFA_ENCRYPTION_KEY`, `PROXY_SECRET`.
   Set `CORS_ORIGINS` to your Vercel URL(s).
4. MongoDB: Atlas or DigitalOcean Managed MongoDB. Allow the app's outbound traffic. For a DO database, add the app under **Trusted sources**.
5. Seed the first superadmin from your machine, pointing at the production database:
   `MONGODB_URI="<prod uri>" SEED_PASSWORD="<strong password>" node scripts/seed-superadmin.js jan jan@example.com "Jan Egil" --company "Test Company"`

In production the API only accepts requests that carry `PROXY_SECRET`, which term-web adds, so the public
`*.ondigitalocean.app` URL only answers `/api/health`. term-web also sends the visitor's IP, so rate limits apply per visitor
and not to Vercel's servers as a whole.
