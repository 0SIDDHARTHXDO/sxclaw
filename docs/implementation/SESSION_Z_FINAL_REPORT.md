# Session Z — final engineering report

**Date:** 2026-11-06  
**Status:** **COMPLETE for the independently feasible scope; live hosted AI and mobile/native runtimes remain externally blocked.**  
**Directive:** `SESSION_Z_DIRECTIVE.md`  
**Machine-readable gate receipt:** `session-z-evidence/final-gates.json`  
**Frozen source receipt:** `session-z-evidence/final-source-hashes.json`

No hosted provider credential, extension package, SDK, browser tool or license was downloaded, installed
or accepted. No Git object was cleaned, no file staged or committed, and no app was signed, published or
deployed. Deterministic fixtures and Electron journeys are not proof of arbitrary Marketplace or VS Code
compatibility.

## A. Executive summary

Session Z audited the existing AI and extension architecture and closed the highest-value trust gap
without duplicating services: Open VSX discovery can no longer bypass manifest/permission review. The
Extensions search result opens the production review flow; the main service refuses direct registry
installs with a typed boundary. Marketplace details now separate publisher identity, unavailable
registry verification, checksum, compatibility review, permission ratio and runtime activation instead
of synthesizing one badge.

The shared AI provider registry, exact model routing, no-silent-fallback behavior, grounded activity,
inline Monaco red/green proposals, hunk approval, source-write approval, secure webviews and multi-window
ownership were verified and preserved. Real VSIX activation, update rollback, uninstall cleanup and
incompatible-API reporting remain covered by existing journeys.

## B. Starting architecture audit

Verified before changes: provider/model registry (`CodeChatService`), streaming/cancel/persistence,
grounded activity, multi-file patch engine, inline/hunk approval, atomic patch writes, VSIX extraction,
contribution audit, Tier 1 sandboxed host, tree/views/webviews/output/prompts, scoped secrets/state,
local auth, marketplace catalog/detail, staged install/update/rollback and per-window extension hosts.

The audit found that the Extensions sidebar search still exposed `installRegistry`, which downloaded and
installed without the Marketplace manifest/permission review. The trust panel also combined some facts
rather than showing each evidence class separately. These were the implementation targets.

## C. Marketplace

Live bounded evidence is archived: `GET https://open-vsx.org/api/-/search?query=python&size=3` returned
HTTP 200, totalSize 926 and real `ms-python` hits; detail returned `ms-python.python@2026.4.0` and
metadata. The record's `verification` field is null, so SXCLAW continues to state publisher verification
unavailable. No package was downloaded/installed in this live receipt.

Production search/pagination/detail behavior is covered by the loopback Marketplace journey. Publisher
verification is not invented; checksum presence means byte consistency, not publisher authenticity.

## D. VSIX lifecycle

Review-first enforcement is new. `installFromRegistry` now refuses direct registry installation with
`E-EXT-REVIEW-REQUIRED`; only `reviewRegistryInstall` + sender-bound single-use `installReviewed` writes
a package. Existing install/update/uninstall remains transactional, with staged rollback, prior-version
restore, permission deltas, typed unsupported-API refusals, host stop before uninstall and contribution
cleanup.

## E. Extension API compatibility

The existing compatibility subset and explicit unsupported list are unchanged. No permissive stub was
added. Unsupported manifests still fail during review with named reasons; the capability report remains
per-package.

## F. Extension GUI

Real contributed views, trees, commands, menus, settings, webviews, output channels, prompts and local
authentication journeys remain in the accepted suite. Uninstall stops owned hosts everywhere before
deleting the package/state/config. Existing two-window and host-failure isolation journeys passed.

## G. AI provider registry

All enabled provider models are listed from the shared BYOK store, including configured custom Base
URLs. Unverified models remain visible but refused at send. A new unit test proves no silent fallback:
when the selected adapter fails, a second verified provider receives zero requests; the turn ends in
`error` and the assistant row is preserved interrupted. The existing custom-provider E2E proves the exact
selected endpoint receives the request.

## H. AI chat activity

Existing grounded activity and tool provenance remain unchanged: model, real context blocks, request and
complete/error events; agent file/search/test/patch/verify rows originate from real tools. No fabricated
activity was added.

## I. Monaco inline AI editing

Inline red/green preview, per-hunk decisions, stale base refusal, dirty-buffer refusal, path confinement
and atomic approved writes remain unchanged and covered by unit/E2E. No AI direct-write path was added.

## J. AI execution security

Model output and repository/marketplace content remain untrusted context. Approval is the write
boundary; tools remain permission-gated; credentials remain in the secure store and redaction boundaries
remain in place.

## K. Multi-window isolation

Per-window AI, patch, extension-host, output and webview ownership remains. Multi-window debugger and
VSIX-scoped settings journeys passed in the final suite; pending proposal/workspace isolation tests
remain retained.

## L. UX and accessibility

The Marketplace detail now presents seven separate trust/lifecycle facts. The Extensions search action
is “Review before install” and opens the same production detail/review surface. Existing graphite
styling, keyboard accessibility and reduced-motion behavior were not regressed. Five Marketplace
baseline views changed intentionally and were approved with an explicit documented reason; the final
comparator is 23/23.

## M. Performance

No new performance claim. The final suite includes existing Marketplace virtualization, AI streaming,
typing latency, soak and extension-runtime performance journeys. No leak/cleanup regression was
observed.

## N. Security audit

Direct registry install bypass closed; review token remains sender-bound/single-use. No credential or
private state crosses windows. Webview remains opaque-origin, bounded and package-confined. Prompt
injection, source write and permission boundaries remain unchanged.

## O. Quality gates

| Gate | Exact final result |
|---|---|
| Typecheck | exit 0 |
| Unit | **5,802 passed + 6 skipped**; 457 files passed + 4 skipped (461 total); 179.86 s |
| Build | exit 0; main 2,868,822 B, preload 598,905 B, renderer entry 2,362,830 B, Code 1,531,556 B, Monaco 7,666,972 B |
| Electron/UI | **173 passed, 0 failed, 8 skipped**, 181 total; **21.6 m**; no retries/flaky |
| Visual | initial 18/23 exposed five intentional Marketplace changes; explicit approval documented; final **23/23** |
| Redaction | 108 files / 36,390,181 B / 4 canaries; zero matches |
| Calibration | exit 0, **INSUFFICIENT-EVIDENCE 19/60**, gates not earned |
| PRD structure | exit 0, **115 groups / 30 backlog areas**, not feature acceptance |
| Source freeze | **1,472 source/test files** SHA-256 unchanged during the gate |

First complete attempt: 169/4/8. Three old journeys still used the removed direct Install bypass and
were converted to the review flow; CTest cancellation failed under load and passed standalone and in the
clean rerun. Raw attempt and repairs are retained.

Eight E2E skips are six mobile/.NET/native environment blockers plus two independent missing-ESLint
fixture journeys; none is a pass.

## P. Changed files

Implementation: `extension-service.ts`, `CodeExtensionsPanel.tsx`, `CodeMarketplace.tsx`,
`extensions-store.ts`, `locales/en.ts`, `locales/hi.ts`.  
Tests: `extension-service.test.ts`, `code-chat-service.test.ts`, `extension-marketplace.spec.ts`,
`extensions.spec.ts`, `textmate.spec.ts`, `tier1-host.spec.ts`.  
Docs/evidence: this report, `SESSION_Z_ACCEPTANCE.md`, `SESSION_Z_ASTRA_REVIEW_BRIEF.md`, ADR-033, AI/
extension matrices, traceability, roadmap, risk register, handoff/RESUME/NEXT/memory, and
`session-z-evidence/` receipts, live reads and failed-attempt records.

## Q. Known limitations

No signature-verification implementation; Open VSX signature/public-key assets are not treated as
verified publisher identity. No live hosted AI credentials. Most real VS Code extensions still require
unsupported APIs. Mobile, native debugger, .NET SDK and Flutter/Dart runtimes remain absent.

## R. Remaining roadmap

Session AA should prioritize explicit cryptographic verification only with a documented trust chain,
optional larger supported API surfaces behind per-API fixtures/ADRs, and real hosted provider acceptance
after the user supplies credentials.

## S. Repository integrity

No unauthorized Git maintenance, staging, commit, push, signing, release, deployment, SDK install,
license acceptance or machine-wide PATH change. No user-owned source, untracked file, ignored secret or
Git object was deleted.
