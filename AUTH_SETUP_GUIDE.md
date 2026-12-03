# SXCLAW sign-in — production setup guide

What the code now does, and the steps only you can do (dashboards, domain, keys).
Do the steps **in order**. Nothing here needs a secret to be put into the app.

## How sign-in works now

```
SXCLAW app ──opens browser──▶ Supabase Auth ──▶ Google
                                   │
                                   ▼
             https://sidhuop.dpdns.org/auth/callback   (branded page, hands a one-time code to the app)
                                   │  (1) POST to http://127.0.0.1:47832/auth/callback   ← works even without any OS handler
                                   │  (2) axiom://auth-callback?flow=…&code=…            ← fallback
                                   ▼
                    SXCLAW app exchanges the code (PKCE) ──▶ signed in
```

The callback page tries the **loopback** receiver first: the app listens on
`127.0.0.1` (ports 47832–47843, advertises the port it got as `&port=` on the
redirect URL) and accepts the code only from this website's origin. If that
fails — app closed, port taken, browser refused local-network access — the page
falls back to the `axiom://` link, exactly as before. Both paths end in the same
PKCE exchange, so a code minted for somebody else still cannot sign anyone in.

| Flow | Where the email/browser lands | Who finishes it |
|---|---|---|
| Google sign-in | `https://sidhuop.dpdns.org/auth/callback?flow=google&port=…` | the app (PKCE code, over loopback or the `axiom://` link) |
| Confirm sign-up email | `…/auth/callback?flow=signup` | the app signs in if opened within 5 min on this PC; otherwise the page says "confirmed, sign in" |
| Change email | `…/auth/callback?flow=email_change` | Supabase; the app picks up the new address |
| Reset password | `https://sidhuop.dpdns.org/auth/reset` | the web page (works on any device, even a phone) |

Supabase sends **every** email through your Custom SMTP. The app and the website never touch SMTP.

---

## Step 1 — Supabase project URL + publishable key in `.env` (FIXED 2026-09-27)

The earlier "Invalid API key" (401) was **not** a bad key — it was the **wrong project URL**.
The publishable key belongs to project `hbaeavvobiqxrdfbclkz`, but `.env` was pointing it at
`bmdprpuehhalabhtndmf`. Verified live 2026-09-27: the same key returns **HTTP 200** against
`https://hbaeavvobiqxrdfbclkz.supabase.co/auth/v1/settings` and **401** against the old URL.

`.env` now reads (correct — no action needed unless you rotate the key):

```
MAIN_VITE_SUPABASE_URL=https://hbaeavvobiqxrdfbclkz.supabase.co
MAIN_VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_…   (client-safe publishable key)
```

If you ever rotate the key: **Project Settings → API Keys**, copy the **Publishable key**
(`sb_publishable_…`), and replace `MAIN_VITE_SUPABASE_PUBLISHABLE_KEY=` in
`C:\Users\SIDHU\Documents\NEWAP\.env`, then re-run `npm run auth-site:build`.

Never use the **secret** (`sb_secret_…`) or **service_role** key anywhere in SXCLAW. The website build refuses them.

## Step 2 — Supabase URL configuration

**Authentication → URL Configuration**

1. **Site URL**: `https://sidhuop.dpdns.org` → **Save**. (Replaces `http://localhost:3000`.)
2. **Redirect URLs** → **Add URL**, add both:
   - `https://sidhuop.dpdns.org/**` (the `?flow=…&port=…` query is covered by `/**`)
   - `axiom://auth-callback` (fallback for builds without the website)
3. Save.

## Step 3 — Email sign-in settings

**Authentication → Sign In / Providers → Email**

- **Enable Email provider**: ON
- **Confirm email**: ON
- **Secure email change**: ON (both the old and new address must confirm)
- **Minimum password length**: 8 (matches the app)

## Step 4 — Custom SMTP (you said this is set up; check these)

**Authentication → Emails → SMTP Settings**

- **Enable Custom SMTP**: ON, with host/port/username/password from your email provider (these stay in Supabase only).
- **Sender email**: an address on a domain you verified with the provider (e.g. `no-reply@sidhuop.dpdns.org`). **Sender name**: `SXCLAW`.
- Then **Authentication → Rate Limits** → raise **"Rate limit for sending emails"** to what your provider allows (the default is very low).

## Step 5 — Email templates

**Authentication → Emails → Templates.** For each template, set the subject, paste the file's contents into **Message body**, and click **Save**. The `{{ .ConfirmationURL }}` / `{{ .NewEmail }}` variables are already in the files; don't change them.

| Template | Subject (suggested) | Paste this file |
|---|---|---|
| Confirm signup | `Confirm your SXCLAW account` | `supabase/templates/confirm-signup.html` |
| Change Email Address | `Confirm your new SXCLAW email` | `supabase/templates/change-email.html` |
| Reset Password | `Reset your SXCLAW password` | `supabase/templates/reset-password.html` |

## Step 6 — Google Cloud (check, don't change the flow)

<https://console.cloud.google.com> → **APIs & Services**

1. **Credentials → your OAuth 2.0 Client ID → Authorized redirect URIs** must contain exactly
   `https://hbaeavvobiqxrdfbclkz.supabase.co/auth/v1/callback`.
   Do **not** add `sidhuop.dpdns.org` here. Google always returns to Supabase, and Supabase then sends the browser to your site.
2. **OAuth consent screen** (newer UI: **Google Auth Platform → Branding / Audience**):
   - App name `SXCLAW`, logo, support email.
   - App home page `https://sidhuop.dpdns.org`. Add `sidhuop.dpdns.org` under authorized domains if Google accepts it.
   - **Audience → Publish app** (in *Testing* mode, only listed test users can sign in).
3. The Client Secret stays only in Supabase (**Authentication → Sign In / Providers → Google**). It is not in the app.

Do **not** enable **Authentication → OAuth Server**; it is not used.

## Step 7 — Put the website on `sidhuop.dpdns.org`

Right now the domain has **no website** (no A/CNAME record), so every redirect to it would fail. Deploy it **before** shipping the new app.

1. Build the site (uses the key from Step 1):
   ```
   npm run auth-site:build
   ```
   Output: `auth-site/dist/` (static files only; `assets/config.js` holds just the project URL and the publishable key).
2. **Netlify** (free, reads the `_headers` security file):
   1. Go to <https://app.netlify.com/drop> and drag the `auth-site/dist` folder onto the page.
   2. **Domain management → Add a domain** → `sidhuop.dpdns.org` → confirm.
3. **DNS at DigitalPlat**, where your domain's nameservers are `dns1/dns2.digitalplat.org`:
   1. Open the DigitalPlat dashboard → your domain → **DNS records**.
   2. Add an **A** record for the root (`@` / `sidhuop.dpdns.org`) → `75.2.60.5` (Netlify's load balancer for root domains). If Netlify shows a different value in its DNS instructions, use Netlify's value.
4. Back in Netlify, wait for **HTTPS / Let's Encrypt certificate: provisioned**.
5. Check: <https://sidhuop.dpdns.org> shows the SXCLAW page, and <https://sidhuop.dpdns.org/auth/callback> says "Nothing to finish here".

Other hosts work too. Cloudflare Pages needs the domain's nameservers moved to Cloudflare. GitHub Pages ignores `_headers`, but each page also carries its CSP in a `<meta>` tag.

Whenever you change the Supabase key, run `npm run auth-site:build` again and re-upload `dist`.

## Step 8 — Rebuild and install the app

```
npm run package
```
Installer: `release\SXCLAW Setup 0.1.0.exe`. Uninstall the old SXCLAW first, then install this one.

## Environment variables

| Variable | Used by | Public? |
|---|---|---|
| `MAIN_VITE_SUPABASE_URL` | desktop app (build time), site build | yes |
| `MAIN_VITE_SUPABASE_PUBLISHABLE_KEY` | desktop app (build time), site build | yes (publishable key) |
| `MAIN_VITE_AUTH_SITE_URL` = `https://sidhuop.dpdns.org` | desktop app (build time) | yes |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | site build on a CI host (optional; otherwise `.env` is read) | yes |

These **never** go in the app, the site, or `.env`: the Supabase secret / service_role key, the Google Client Secret, and SMTP credentials. They live only in the Supabase and Google dashboards.

## Quick test once everything is live

1. Sign up with a new email → the "confirm" email arrives (your SMTP) → click it → the page says **Email confirmed** → SXCLAW opens signed in (or sign in manually).
2. Sign out → sign in with the password → works. Wrong password → "Incorrect email or password."
3. **Continue with Google** → Google → the page says "Signing you in…" → click **Open SXCLAW** → signed in.
4. **Forgot password?** → email → the reset page → new password → **Password updated** → sign in with it.
5. Profile → **Change email** → confirm from the inbox (both addresses) → the new email shows in Profile.
6. Close and reopen SXCLAW → still signed in. Sign out → the sign-in screen appears.
