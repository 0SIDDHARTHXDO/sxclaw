# Session AF — security sign-off and source integrity

**2026-11-07 · Certification scope: the trust boundaries verified in the accepted AF chain. No
penetration test or formal security audit was performed; this sign-off covers what was actually
verified.**

## Verified trust boundaries (all re-passed in the AF chain, packaged unless noted)

| Boundary | Verification |
|---|---|
| IPC admission + validation | `assertIpcPayload` unit tests (bounds/functions/typed arrays/limits); per-channel zod schemas; malformed/oversized rejected before handler work |
| Sender/window/workspace scope | handlers derive state from `event.sender`; cross-window proposal read/apply refused (journey); forged-window E2E remains a carried depth item (mapping PASS only) |
| Filesystem confinement | traversal, symlink-escape, outside-workspace refusals (journeys); confined-path service layer |
| AI write approval | preview writes nothing; reject writes nothing; accept writes exact approved hunks; stale revision refused; dirty-buffer conflict refuses; multi-file isolation (journeys) |
| AI command/permission gates | task/consent gates; no hidden shell path; no fabricated tool activity (journeys) |
| Extension sandbox | review-first install (`E-EXT-REVIEW-REQUIRED`), permission enforcement, host crash containment, webview CSP/isolation, uninstall cleanup (journeys) |
| Secrets | safeStorage-backed store; redaction gate (108 files, 0 matches); `sanitiseEnv` family unit tests; no secrets in logs/webviews/messages |
| Local endpoints | preview servers loopback-confined; debugger ports validated (node-attach journey); subframe navigation guard (loopback-only) |
| Process ownership | Job-Object task ownership (ADR-036); owned-tree kill on Stop/quit; stale-cleanup refusal journeys; closing one window never kills another's debugger |
| Package contents | value-shaped secret scan of the actual ASAR: 0 matches (5 canaries armed); no .env/Git/dev-path/map/test artifacts |

## Source integrity

- Frozen identity `a841ca24d1b5d90d4c995cfc62dffb91e5731d3338149ab8f126ada18c2cf0ea` (1,544 inputs),
  verified unchanged immediately before and after the accepted 12-gate chain.
- 114 ASAR bundle files byte-match the rebuilt output — the shipped candidate is the audited source.
- task-job helper provenance: source + compiler + binary SHA-256 receipts match the shipped binary.
- Product source unchanged across AD/AE/AF (three consecutive sessions without a product regression).

## Open items (not resolved, explicitly carried)

- Real forged-sender E2E depth (current evidence is unit-level scoping + ownership journeys).
- ONNX license text and full binary/transitive license/advisory review.
- Installer execution testing (would extend IPC/permission verification to the installed context).
- No fuzzing of IPC/VSIX/patch parsers.

**Sign-off:** no known P0 security defect; no release-blocking security finding. The residual items
above are tracked in `SESSION_AD_BLOCKER_LEDGER.md` / `SXCLAW_KNOWN_LIMITATIONS.md` and do not
involve unapproved writes, credential exposure, sandbox escape or privilege escalation.
