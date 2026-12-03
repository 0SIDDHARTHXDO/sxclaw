# Session AF — AI and extension certification

**2026-11-07 · Both certifications were executed against the packaged rc5 executable in the accepted
AF chain (93/93, 0 flaky). Controlled fixtures are used where no live credentials exist — declared,
never hidden.**

## AI certification (AF7/AF8 evidence)

| Requirement | Verdict | Evidence |
|---|---|---|
| All configured providers/models selectable | **PASS** | shared registry journeys; custom endpoints + model IDs appear in the default Chat selector |
| Exact endpoint + model receives the request | **PASS** | custom-provider journey captures the request; second provider receives nothing |
| Streaming / cancellation | **PASS** | 100-chunk streaming journey; Stop ends the turn `stopped` |
| Credentials secure | **PASS** | safeStorage-backed store; redaction gate; no secrets in logs/webviews/resources |
| Inline red/green in central Monaco | **PASS** | real proposals render in the editor; no fullscreen diff, no split editor |
| Reject writes nothing / Accept writes approved hunks only | **PASS** | hunk-level + reject-keeps-bytes journeys |
| Stale/dirty/conflict refusals | **PASS** | stale, dirty, traversal, symlink journeys |
| Multi-file integrity + window ownership | **PASS** | accept-one/reject-other; cross-window refusal |
| **AI edit → real build → real test** | **PASS** | `ai-build-integration` journey: approval → MSVC rebuild → run 42→43 → ctest (both suites) |
| No silent fallback | **PASS** | no-fallback policy + routing unit tests (no fallback path exists) |

**Limits:** controlled loopback fixtures only — no live hosted-provider acceptance (no credentials).
`Analyzing` indicators describe high-level work; no fabricated tool activity; no chain-of-thought
disclosure.

## Extension certification (AF9 evidence)

| Requirement | Verdict | Evidence |
|---|---|---|
| Compatible VSIX installs | **PASS** | production extractor + staging (real fixture archives) |
| Permission review enforced | **PASS** | review UI; unreviewed extensions cannot run |
| Extension activates | **PASS** | real activation through the packaged extension host (utility process) |
| Activity-bar icon / tree | **PASS** | contributed container + async tree provider journeys |
| Commands execute | **PASS** | command/output/prompt journeys |
| Secure webview + messages | **PASS** | opaque origin, CSP, two-way bounded messaging |
| Configuration updates | **PASS** | configuration-change journeys |
| Disable/uninstall cleanup | **PASS** | contributions/hosts/state removed; verified after restart |
| Host crash containment | **PASS** | denied-permission and killed-host journeys; workbench unaffected |
| Multi-window isolation | **PASS** | per-window extension state and output |
| Unsupported APIs transparent | **PASS** | typed `E-EXT-*` refusals; no silent stubs |

**Limits:** deterministic fixture VSIXes; live Open VSX search receipts are from prior sessions
(metadata-read only, never an install); no universal VS Code compatibility claim; no signature-
verified publisher identity (review-first model only).

## Security boundary notes (AF13 evidence)

Both surfaces preserve: workspace confinement, secret isolation, no unrestricted Node in webviews,
bounded messages, per-window ownership, and process cleanup on disable/uninstall/shutdown.
