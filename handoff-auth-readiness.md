# SXCLAW Auth — Shift Handoff & Readiness Read

> **Superseded 2026-09-26.** Auth was reworked for production (Google PKCE fix, password reset, resend
> confirmation, change email, refresh-token rotation fix, offline-safe restore, server-side sign-out, the
> `auth-site/` website for https://sidhuop.dpdns.org). Current setup steps and status: **AUTH_SETUP_GUIDE.md**.
> The read below is kept for history only.

**Date:** 2026-11-21
**Scope:** Supabase auth integration built this session (env-var creds, email/password + Google sign-in, pre-app gate, self-heal, UI polish).
**Verdict:** 🟡 **NOT production-ready to ship this week as-is.** The *code* is in good shape and all automated checks are green, but the integration has **never been exercised end-to-end against the live Supabase project**, and the auth gate is **not a security boundary**. Ship only after the go/no-go checklist below is cleared. Do not present this as a security feature until then.

---

## What is genuinely solid (verified)

- **Secrets posture is correct.** Supabase URL + *publishable* key are sourced from `.env` (gitignored) via `import.meta.env.MAIN_VITE_*`; `.env.example` documents the shape. The publishable key is client-safe by design (RLS protects data). No `service_role`/secret key anywhere in the app. The redaction gate scans the shipped `out/` bundle and passes (no value-shaped secrets).
- **Password handling.** Passwords are forwarded to Supabase over HTTPS from the main process only; never persisted, logged, or returned to the renderer. A unit test asserts the password appears in the request body exactly once and never in the stored token. Only the encrypted refresh token + public profile persist (same pattern as the pre-existing Google PKCE flow).
- **Automated checks (this session):** `tsc` clean across all workspaces; `677/677` unit tests pass; `electron-vite build` clean; redaction gate clean. Env injection confirmed in the built bundle (new project ref present, old ref gone).

## What was NOT verified — and I could not verify here

These are the reasons I won't call it production-ready. **All of these are unproven:**

1. **No live sign-in has ever run.** Every auth-service test uses a *mocked* `fetch`. I never completed a real email/password round-trip, a real Google OAuth round-trip, or a token refresh against `bmdprpuehhalabhtndmf.supabase.co`. A green unit suite does not prove the live endpoint contract.
2. **Supabase dashboard config is unknown to me.** I cannot see whether email/password auth is *enabled* on the project, whether email confirmation is on/off, or whether the `axiom://auth-callback` redirect is registered for Google. If any of these is misconfigured, sign-in fails for real users while every test stays green.
3. **Email-confirmation deep link is unhandled.** Sign-up returns a "check your inbox" notice, but the deep-link handler only processes the OAuth `code` param. The click-through from a confirmation email has **not** been designed or tested. New users may confirm and then have no clear path back in.
4. **No integration/E2E test exists for the gate.** The renderer `AuthGate` flow (splash → form → app) was never run in an actual Electron window in this session.

## Security reality check (important — don't overstate to stakeholders)

- **The auth gate is a UX gate, not a security control.** It is client-side React in the renderer. The main-process IPC handlers (chat, providers, etc.) are **not** gated on auth state. Anyone able to load the renderer gets full app function regardless of sign-in.
- **It is trivially bypassable by design.** If Supabase is unreachable, `getStatus` fails → the screen offers **"Continue offline"** → full app access. That's the right call for a local-first app, but it means auth ≠ "hard to hack." Data is local anyway; sign-in currently *links an account*, it does not *protect* anything.
- Net: the request to "make it very hard to hack" is **not** satisfied by this gate. If gating access is a real requirement, that's a separate design (gate in main, or accept that local data is local).

## Go / No-Go checklist before shipping

- [ ] Complete one real **email sign-up + sign-in** against the live project on a clean machine.
- [ ] Complete one real **Google sign-in** round-trip (confirm `axiom://` redirect is registered in Supabase).
- [ ] Confirm Supabase dashboard: email/password provider enabled; decide confirmation on/off; if on, **design and test the confirmation-email return path**.
- [ ] Confirm token **refresh on relaunch** restores a session (not just unit-mocked).
- [ ] Decide explicitly: is auth a security boundary? If yes, gate in the main process. If no, say so in release notes so no one over-claims.
- [ ] One manual pass of the sign-in UI in a real window (layout, error states, offline path).

## My recommendation

Hold the auth-gated installer from a **this-week** ship *as a security/login feature*. The engineering is sound and close, but shipping on unverified live behavior — to users who won't re-review — is how a silent misconfig becomes a launch-day outage. Budget ~half a day for the checklist above; most items are minutes if the dashboard is already configured. If the business only needs the *local-first app* (not gated login) this week, ship with auth presented as optional/beta and the "continue offline" path as the default — that's defensible today.

*Prepared as an honest read at the end of the session. Confidence is high on the code and secrets handling, low on live-behavior claims because none were exercised.*
