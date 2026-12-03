# Session AH — master scorecard scope

## USER DELIVERABLE — AH rc6 installer + portable app (supersedes rc4/rc5 as the shipping candidate)

**Installer:** `release/session-ah-rc6/SXCLAW-0.1.0-rc.ah.6-x64-unsigned.exe` — 64-bit NSIS, per-user, bundles app + Node 24.22.1 runtime + task owner + ripgrep + node-pty + ONNX Runtime + license texts. SHA-256 `e03d28d426976d23ab97a40647d54a0d7fcbd6e104ef8a8429cf07a0bab3ff46`. NEVER executed in AH (install acceptance = separate authorization).

**Portable:** `release/session-ah-rc6/win-unpacked/` (whole tree; exe SHA-256 `775f0e414c41ef466f6fe326fc69abf64f52aef6ec3e19b903037867a46b91d2`).

**Icon:** the user's SX monogram is the exe/installer/shortcut icon (7 sizes verified; extracted exe icon visually confirmed).

**Offline guarantee:** the rc5 build silently baked hosted-auth config from a root .env (sign-in-only gate, no Continue offline). rc6 forces an offline build, asserts the shipped asar carries no hosted endpoint, and the packaged-startup regression test now passes: 106/106 packaged journeys green on this exact build. Source `b6f4c3bf1ea064977633ae94b85745bc2ed6d5afc7f875f0919d465e8ed0dd61` line of testing carried through rc6's own freeze receipt (`rc6-verify/source.json`).

## AH rc4 final chain — GREEN (supersedes every earlier AH interim total)

**PARTIALLY COMPLETE — NO-GO for public release; controlled engineering testing only.**

Candidate **0.1.0-rc.ah.4** (`release/session-ah-rc4/win-unpacked`, unsigned). 13/13 gate stages green across `ah-final-attempt5` + `ah-final-resume2` (failed intermediate attempts retained). Frozen source **1558 inputs**, `b6f4c3bf1ea064977633ae94b85745bc2ed6d5afc7f875f0919d465e8ed0dd61`, verified unchanged at chain end. Unit **5897 passed / 0 failed / 6 skipped**. Full source suite **187 passed / 0 failed / 9 skipped / 0 flaky**. Full packaged suite on the actual rc4 executable **106 passed / 0 failed / 0 skipped / 0 flaky**. Visuals 23/23 + 23/23, zero approvals. 114 bundle byte-matches, 324 artifact hashes, candidate reuse re-verified in-receipt.

New client-facing capabilities this push: single logged auto-retry for transient linker output locks on builds; live mid-task typed guidance delivered to the Computer-Use agent at the next step boundary; explicit user-initiated local screen preview. Standing limits unchanged (physical voice, model-driven desktop/video tasks, account partition, installer/signing — each needs its own authorization or further engineering).

## Current RC3 status — supersedes interim green RC1 references

**PARTIALLY COMPLETE / NO-GO.** Current source: **1556 inputs**, `042717b02fb7f6c6dec308bcff0ef74b81a7d6b2fe97fa7bc6a981ec8b1c1e89`. Unit **5888 passed / 0 failed / 6 skipped**. Latest full source run: **185 passed / 1 failed / 9 skipped / 0 flaky**. The failure is a real MSVC **LNK1168 cannot open answer.exe for writing**; root cause remains unresolved. Full current packaged suite did not run.

Corrected offline candidate **0.1.0-rc.ah.3** at `release/session-ah-rc3/win-unpacked` passed **11 targeted package tests / 0 failed / 0 skipped** (UI, consent, recording, scheduling, startup). RC2's normal startup failed due to inherited hosted-auth build settings; RC3 explicitly cleared those settings and revalidated normal startup. Neither correction erases the native build failure. Earlier RC1 full source185/9skip and package104/104 are retained historical results, not current certification.

Canonical receipts: `session-ah-titan-evidence/final-gates.json`, `rc2-final/source.json`, `rc3-checks/commands.json`, `rc3-checks/package.json`, `rc2-native-build-failure.md`. Remaining account/browser/desktop/physical-voice and release gaps remain open.

Two ledgers deliberately answer different questions:

1. `SESSION_AH_MASTER_CAPABILITY_MATRIX.json`: 87 discovered product features with source/UI/backend/persistence/permission/dependency/runtime/security/package fields.
2. `session-ah-titan-evidence/directive-acceptance.json`: 86 explicitly numbered directive cases (AUT20, VOICE20, CROSS10, EDIT10, EXT14, AUTH12). Partial evidence is not counted passed.

`source-test-families.json` additionally partitions the 194 discovered source tests by a documented filename rule. It is test accounting, not a percentage of product completion.

| Required family | Current evidence and coverage limitation |
|---|---|
| AUTO | One cron gateway source E2E, real browser and Windows UIA adapter checks; full agent desktop/file workflow incomplete. |
| VOICE | Three source recording lifecycle/encoder E2Es plus units; synthetic input, physical STT/TTS incomplete. |
| CROSS | Ten spoken directive cases not tested; typed AI→build proof is separate. |
| IDE | Broad source workspace/editor/project/terminal journeys; full source185pass/9skip total includes other families. |
| EDIT | Ten directive cases mapped to passing source tests. |
| AI | Exact provider/model, context, streaming and cancellation fixtures; no live hosted provider claim. |
| EXT | Compatible VSIX source tests; live registry and universal APIs not certified; package suite pending. |
| LANG | 24 pass/6 skip in exclusive source filename bucket; other compiler/debug tests also live under IDE_OTHER. Do not sum overlapping capability claims. |
| AUTH | Nine auth-site fixture tests pass; actual signup/login/session/account isolation not certified. |
| DATA | Unit repositories/migrations and source persistence; account partition and downgrade unverified. |
| WIN | 15 pass/1 skip in exclusive source bucket, including ownership tests; not all app-global services isolated. |
| SEC | Six exclusive source tests pass plus many unit/path/extension negatives; unresolved account/browser/desktop scope remains. |
| PERF | Five exclusive source tests pass, real metric receipts retained; no long voice/desktop mixed soak. |
| A11Y | Five source tests pass; manual screen-reader/WCAG certification absent. |
| PKG | New actual AH candidate full104/104; focused10 overlaps. Installer blocked. |
| REC | Two source tests pass with log-only/assisted limitations; no full automatic crash/rollback certification. |
| PRD | Structural check115groups/30areas; not capability proof. |
| REL | Unsigned hashes/build receipts present; full-product/public NO-GO. |

No arbitrary completion percentage is reported. A required family with incomplete acceptance remains incomplete even if its tests pass.
