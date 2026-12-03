# Session AH — security report (partial)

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

## Audited and repaired

- Main IPC rejects unrecognized senders, child frames and foreign documents before payload validation.
- Audio-only, main-document, managed-window media permission with native deny-default consent and revocation.
- Recordings release tracks on stop/unmount/error without waiting for persistence. Late permission results are disposed.
- Recognition callbacks cannot mutate later sessions or deliver interim/duplicate phrases as final.
- Approval gateway binds native request/response ownership, cancels closed/navigated/switched owners, and registers before delivery to avoid synchronous races.
- Computer Use pending consent can be stopped before capture/model setup.
- Scheduler cancellation/backoff/drain ownership; exact provider/model routing without ambiguous silent substitution.
- Unverified custom and absent/zero-change evidence no longer produces verifier success.
- Binary admission counts backing allocation; unsupported nonplain containers fail closed. This remains post-deserialization and is not a transport DoS defense.

## Verified scope

Full unit regression-03: 5,888 passed / 6 skips / 0 failed. Targeted source Electron: 16 passed. AH packaged safety/startup: 10 passed. These include real sender/approval/media denial and synthetic recording paths. Tests are not a security certification.

## Open findings / uncertainty

1. **P0 for multi-account isolation claims:** common OS-profile database repositories are not account-partitioned; ProfileService namespacing alone is insufficient. No migration or live cross-account test completed.
2. **P1 browser request boundary:** inspected BrowserWorker checks destination after navigation/action; per-request redirect/subresource confinement is not established. Local browser fixture passed, but was not a hostile-network boundary test.
3. **P1 desktop privacy/ownership:** Windows host broad UIA enumeration, elevation detection, display selection and app-global Computer Use view/control require deeper review.
4. **P1 full Voice promise:** physical recognition/output, Hindi/Hinglish, duplex turns, acoustic interruption and spoken tools not accepted.
5. **P1 recovery/distribution:** installer/version-pair migration/rollback, signed update trust, native notices/advisories and clean-machine acceptance absent.
6. **P2 lifecycle:** simultaneous synthesis-hook arbitration, unbounded verifier cache, renderer crash usable recovery and long mixed workloads need acceptance.

## Privacy actions

No real credentials or microphone content were collected. Local fixture providers used loopback HTTP. No binary uploaded, installer executed, external SDK installed, Git maintenance, signing or publication. Corrected unsafe cutover/rollback/backup/feedback claims. Logs still require personal review before sharing; redaction is not guaranteed complete.

**Full SXCLAW three-pillar release: NO-GO.** Local engineering may continue in disposable profiles; passing narrow safety checks does not close remaining P0/P1 scope.
