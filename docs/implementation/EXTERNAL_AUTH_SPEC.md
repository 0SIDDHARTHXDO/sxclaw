# External extension OAuth/OIDC — implementation-ready specification

**Status:** design complete, **not implemented, not verified**. The product still
uses the local `sxclaw.local` extension authentication provider from Session M.
No client id, secret, issuer, callback registration or token exists in this
repository.

## 1. Why this is blocked

A real external flow needs something only the operator can provide:

- a registered OAuth/OIDC client (issuer, client id, allowed redirect URIs);
- a decision whether the client is public (PKCE, no secret) or confidential;
- the provider's consent-screen branding and scope policy;
- a callback listener reachable by the system browser (loopback only in this
  design).

Inventing any of those values would be a fabricated integration. Session N
therefore ships the protocol pieces that can be proven without a provider:
`apps/desktop/src/main/external-auth-pkce.ts` and its 4 focused unit tests (RFC 7636
test vector, state mismatch, issuer/redirect/discovery validation).

## 2. Trust model

| Boundary | Rule |
|---|---|
| Renderer | Never receives a token, refresh token or client secret. Receives only provider label, account label, scopes and expiry. |
| Main process | Owns the authorization request, state, PKCE verifier, callback server and token exchange. |
| System browser | The only place the provider's credentials are typed. The app never embeds a login page in a privileged webview. |
| Callback | Loopback HTTP only (`http://127.0.0.1:<ephemeral>/...` or `localhost`), explicit port, no credentials, no fragment, no remote host. One request, then the server closes. |
| Token storage | Encrypted file secret store under a dash-only reference, e.g. `ext-oauth-<sha256(extensionId)>`. Never SQLite plaintext, never logs. |
| Extension | Sees only `getSession` results for its own extension id; another extension cannot read, refresh or revoke it. |

## 3. Flow

1. Extension calls `authentication.getSession(providerId, scopes, { createIfNone })`.
2. Main checks the extension's `authentication` permission and the declared
   provider registration. Unknown provider → `E-EXT-AUTH-PROVIDER`.
3. Main creates a 32-byte base64url `state`, a 64-character PKCE verifier and
   its S256 challenge (`createPkcePair`).
4. Main validates the configured issuer and discovery document
   (`validateIssuer`, `validateDiscovery`, S256 required).
5. Main opens the system browser at the authorization endpoint with
   `response_type=code`, `client_id`, `redirect_uri`, `scope`, `state`,
   `code_challenge`, `code_challenge_method=S256`.
6. The loopback callback validates the exact path, rejects duplicate/foreign
   requests, and compares `state` byte-for-byte
   (`validateAuthorizationResponse`). Provider errors are surfaced without
   token material.
7. Main exchanges the code at the token endpoint with the verifier, over HTTPS,
   with a bounded timeout and no redirect following.
8. Response validation: non-empty access token, optional refresh token,
   `expires_in` within bounds, granted scopes recorded. ID-token claims, if
   requested, are verified against the discovery `jwks_uri` (issuer, audience,
   expiry, nonce) before any account label is shown.
9. The access/refresh token is written to the encrypted secret store; SQLite
   stores only provider id, extension id, scopes, account label, expiry and the
   token reference.
10. `onDidChangeSessions` fires to the owning extension; revoke deletes the
    secret and the row, then broadcasts.

## 4. Required controls

- **Consent:** the native dialog names the extension, provider, account and
  exact scopes. Denial returns `E-EXT-AUTH-DENIED`; no silent retry.
- **Expiry/refresh:** refresh only when a refresh token exists and the extension
  still holds the grant; refresh failure clears the row and asks for consent.
- **Revocation:** per extension and per account; removing the extension deletes
  its rows and secret references (same uninstall hook as Session M).
- **Scopes:** provider registration carries an allowlist. A request outside it
  is refused, not widened.
- **Multi-window:** the broker is process-wide, but every IPC call is scoped to
  the owning window and extension host; a window cannot read another window's
  session metadata beyond the shared provider list.
- **Redirect ownership:** the callback is owned by the main process for the
  duration of one authorization attempt. A second attempt cancels the first;
  the server binds an ephemeral loopback port with `exclusive: true`.
- **PKCE downgrade:** only S256 is accepted. `plain` is refused.
- **Logging:** log provider id, extension id, outcome and error code only.
  Never authorization codes, tokens, claims, verifier or state values.

## 5. Deterministic fixture (protocol only)

`apps/desktop/src/main/external-auth-pkce.test.ts` proves:

- the RFC 7636 S256 vector;
- state mismatch/refusal ordering;
- provider error vs missing code;
- HTTPS issuer enforcement and explicit loopback test exception;
- loopback redirect with explicit port;
- discovery issuer echo + S256 advertisement.

A full local OIDC fixture is intentionally **not** wired into the product until
a registered client is authorized; a fixture alone would not prove sign-in.

## 6. Acceptance checklist for the future implementation

- [ ] Registered issuer/client id and redirect URI supplied out-of-band.
- [ ] Browser consent completed by a real account.
- [ ] Callback state/PKCE verified; token exchange succeeds.
- [ ] Session survives restart (encrypted store) and expires/refreshes.
- [ ] Revocation removes access; another extension cannot read it.
- [ ] No token appears in renderer state, logs, screenshots or reports.
- [ ] E2E uses the real provider or a documented deterministic fixture; a mock
      is never acceptance evidence.
