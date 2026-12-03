# Session AF — Installer verification

**2026-11-07 · Artifact generation: PASS. Execution: BLOCKED (never authorized).**

## Artifact (verified, never executed)

| Field | Value |
|---|---|
| Path | `release/session-ab-rc5/SXCLAW-0.1.0-rc.ab.5-x64-unsigned.exe` |
| Size | 209,881,763 bytes |
| SHA-256 | `10a767dda55a957723d16ae10f77d1db1347d14c9b1fa30d0d02e78938c124f5` |
| Product / version | SXCLAW / `0.1.0-rc.ab.5` |
| Signature | **NotSigned** (Authenticode receipt; `win.signExecutable: false`; no certificate exists) |
| Block map | generated alongside (`…unsigned.exe.blockmap`) |
| Build log | `session-ab-evidence/installer-build-rc5.log` (electron-builder 26.15.3, exit 0) |

## Reviewed configuration (static)

- NSIS assisted wizard, per-user default, `allowElevation: false`, `runAfterFinish: false`.
- Desktop + Start-Menu shortcuts configured (creation NOT verified — no execution).
- `deleteAppDataOnUninstall: false` — user data retained by design.
- `axiom://` protocol registration owned by the installer (not by unpacked launches).
- No PATH modification, service, startup task, firewall rule, or file association configured.

## Execution status: BLOCKED

The installer has **never been executed** — not on this machine, not anywhere. Running it modifies
the OS (Program Files/user directory, registry uninstall entries, shortcuts, protocol association)
and the directive requires a **separate, explicit authorization** plus an isolated disposable
Windows environment before that happens.

**Do not claim installer certification from this artifact.** The procedure that must be executed
when authorization is granted is fully documented in `WINDOWS_INSTALLER_ACCEPTANCE.md`:
snapshot → install as standard user → verify identity/shortcuts/protocol → edit/save → restart →
extension + AI fixture → close → uninstall → verify program files removed, projects and retained
user data intact → upgrade path if a prior candidate exists.

## What the generated artifact does prove

- The packaging stack produces a structurally valid NSIS installer from the certified `win-unpacked`
  application (the same 93/93-verified tree), with correct product identity, version metadata and
  the unsigned label applied consistently.
- Signing is skipped by explicit configuration — truthfully reflected in the Authenticode receipts.
