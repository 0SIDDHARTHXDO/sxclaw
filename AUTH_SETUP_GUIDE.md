# SXCLAW sign-in and recovery

Use this guide for the Windows desktop app and the Vercel site in [website](website/). The canonical origin is `https://www.sxclawai.com`. Keep the app and its callback pages on compatible releases.

## Desktop configuration

Set the public Supabase project URL and its matching publishable key in the ignored root `.env` file or in the Windows build environment. The client reads `MAIN_VITE_SUPABASE_URL` and `MAIN_VITE_SUPABASE_PUBLISHABLE_KEY`. The website reset configuration must use the same project.

The desktop receiver accepts browser posts only from the canonical origin. The old `MAIN_VITE_AUTH_SITE_URL` variable cannot extend that list. A Windows build check rejects the retired domain in the compiled main bundle.

Keep the service-role key, Supabase secret keys, Google client secret and SMTP credentials out of the app, website, logs and version control.

## Supabase settings

1. In [URL Configuration](https://supabase.com/dashboard/project/hbaeavvobiqxrdfbclkz/auth/url-configuration), set the Site URL to `https://www.sxclawai.com`. Keep these return paths for supported clients.
   - `https://www.sxclawai.com/auth/callback`
   - `https://www.sxclawai.com/auth/callback/**`
   - `https://www.sxclawai.com/auth/reset/`
2. In Authentication → Providers, enable Google and Email. Google Cloud must return to the exact OAuth callback URL shown by the Supabase Google provider. Keep the client secret in the provider dashboard.
3. Enable email confirmation. For the current desktop signup flow, configure a six-digit code and 600-second expiration. Follow [the email template guide](supabase/templates/README.md) for signup links, codes and password reset. Use [change-email.html](supabase/templates/change-email.html) for email changes. Set the SMTP sender to an address on a domain verified with the mail provider.
4. In [Auth Hooks](https://supabase.com/dashboard/project/hbaeavvobiqxrdfbclkz/auth/hooks), verify that **Before User Created** is enabled for `public.sxclaw_before_user_created`. Run the [read-only SQL check](supabase/tests/release_readiness.sql) on the matching project. Expect both booleans to be true, nine signup cases to pass and zero tables needing review. When new tables are added, review their row policies individually.

## Verify the release

Build from the repository root with `npm run build`. The desktop app uses its own PKCE verifier for the Google exchange. Keep the requesting app open while the browser returns on the same PC. A registered application link provides a fallback for compatible packaged clients.

After deploying the matching website and headers, run `node scripts/check-deployed-auth.mjs`. Compare any reported differences before distributing an installer. This command reads public pages and scripts. It sends no email.

With a dedicated account, verify Google return, sign-out, fresh email recovery, sign-in using the new password and session restoration. Use separate unused inboxes for signup by code and by link. Verify that each email contains only the selected method. Treat callback URLs, codes, password fields and recovery emails as private. Keep them out of test reports.
