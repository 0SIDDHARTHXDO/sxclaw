# Session AA — critical architecture review brief

**2026-11-06 · Three changes and one residual decision for independent review. Not a release claim.**

## 1. Global IPC admission backstop (P0) — ADR-034

**Locations:** `apps/desktop/src/main/ipc-payload.ts` (new), `apps/desktop/src/main/index.ts`
(global `ipcMain.handle` wrapper), `apps/desktop/src/main/ipc-payload.test.ts`.

**Change:** every IPC invocation's raw arguments pass `assertIpcPayload` before sender resolution and
zod parsing: conservative byte estimate, 32 MB default cap, depth 24, 100 000 nodes, functions and
`ArrayBuffer`/typed-array views rejected, invalid limits rejected. Measured cost 6.7 µs typical /
39.4 µs for a realistic 4.8 MB AI context.

**Why server-side:** preload allowlisting constrains channels, not payload volume. Without admission,
a compromised or buggy renderer can force unbounded main-process allocation before any schema runs —
a whole-app denial of service across all windows.

**Review questions:**
1. Is a 32 MB default appropriate for every channel, or should AI-context channels receive an explicit
   higher bound while everything else tightens (e.g. 8 MB)? Current choice favors not breaking
   legitimate large-context sends.
2. Should the estimator's node cap (100 000) be exposed per-channel, or is one global value the right
   simplicity/coverage trade-off?
3. The backstop is heuristic sizing, not a memory guarantee — is a stricter structural allowlist
   (plain JSON only) worth the compatibility cost?

## 2. Extension host reactivation regression (P1)

**Location:** `apps/desktop/src/main/extension-sandbox.test.ts`.

Pins activate → invoke → deactivate → fresh activate: exactly the contributed command set is
re-registered and a new invocation is served. This is the path update/rollback/uninstall rely on; the
test guards against stale command registration or leaked host handles after dispose.

**Review question:** should reactivation after a *failed* deactivation (crash/kill) also get an
explicit regression, or is the existing crash-isolation journey sufficient coverage?

## 3. AI stream shutdown regression (P1)

**Location:** `apps/desktop/src/main/code-chat-service.test.ts`.

Pins `service.shutdown()` mid-stream: turn outcome `stopped`, assistant row persisted
`interrupted: true`, no post-shutdown writes. Prevents quit/close from orphaning a stream that could
hang in `streaming` state in persisted history.

**Review question:** is `interrupted: true` plus `stopped` the right durable record for crash-time
shutdown, or should a distinct `cancelled-by-shutdown` reason be persisted for diagnostics?

## 4. Residual risk the reviewer should weigh

- **No signature verification** remains the largest unsuppressed supply-chain risk. Review-first
  install plus permission review is a human gate, not a cryptographic one. A future ADR should define
  the trust chain before any "verified publisher" claim.
- **Attempt-1 environment failure** (missing `%TEMP%\sxclaw-lsp-real` fixture) exposed that the LSP
  fixture is not self-provisioning and can silently vanish with OS temp cleanup; the unit tests skip
  visibly, but the visual-baseline capture hard-fails. Reviewer decision: keep hard-fail (honest) vs
  add a harness-level provisioning step with explicit consent.
- **No fuzzing** of IPC admission, VSIX extraction or patch parsing.

## 5. Repository safety

Read-only baseline: unborn HEAD, zero refs/tracked/staged, 32-byte index, no lock; all 1,472 Session Z
hashes unchanged before AA edits. Accepted final tree: 1,474 files SHA-256, unchanged before/after the
eight-gate chain. No Git maintenance, staging, commit, push, signing, release, deployment, SDK install,
license acceptance or PATH/virtualization change.
