/**
 * Runtime feature flags for the renderer.
 *
 * `DOMAIN_AUTH_FLOWS_ENABLED` guards the auth flows that route through the
 * hosted sign-in domain (https://sidhuop.dpdns.org): Google OAuth, password
 * reset, and change-email. When it is `false` the sign-in screen still *shows*
 * those entry points but disables them with an "available once online" note, so
 * email/password remains the working path.
 *
 * ENABLED 2026-10-30 after verifying the site itself, not assuming it:
 *   - the certificate's SAN is `DNS:sidhuop.dpdns.org` (valid to 2026-12-26) and
 *     `curl -sI https://sidhuop.dpdns.org/` returns 200 with ssl_verify_result 0;
 *   - `GET /auth/callback?flow=google` resolves (301 -> 200) to the callback page,
 *     whose CSP is locked to the project's Supabase host with `form-action 'none'`.
 * If that domain ever loses its certificate again, set this back to `false`: the
 * entry points stay visible but disabled, and email/password keeps working.
 *
 * Two prerequisites live outside this repository for the Google round trip: the
 * Supabase URL Configuration must allow `https://sidhuop.dpdns.org/auth/callback**`,
 * and the Google provider must be enabled in Supabase -> Auth -> Providers. The
 * `axiom://` deep-link return is registered only by a PACKAGED build
 * (`app.setAsDefaultProtocolClient` runs when `app.isPackaged`), so consent completes
 * into the installed app rather than into `electron-vite dev`.
 */
export const DOMAIN_AUTH_FLOWS_ENABLED = true
