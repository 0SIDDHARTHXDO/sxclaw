# Session AH — engineering continuation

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

## Current work and completed proof

- Full directive preserved; 87-row source-backed feature inventory and separate 86-case exact directive ledger.
- Production fixes cover native sender/frame IPC, audio-only explicit media consent, recording bytes/lifetime, recognition session state, native-owner approvals/delivery races, pending desktop consent, scheduler cancellation/backoff/drain, cron executor and exact provider identity, verifier false-success semantics.
- Root tests now include gateway services. Seven extension screenshot catches removed; per-test artifacts retained.
- Current frozen source: 1555 files, `7bc15b65adf801790b72fea3097002d37dca610dbe6b0066289f6d231588bd96`.
- Unit5888/6skip/0fail; full source185/9skip/0fail/0flaky; visual23/23, zero approvals.
- New `release/session-ah-rc1/win-unpacked`, `0.1.0-rc.ah.1`, NotSigned. 114 bundle matches/324 hashes; package focused10/10. Full selected packaged104/104 has completed with zero fail/skip/flaky; use package-01/full.json.
- Real controlled BrowserWorker Chromium form and owned WinForms UIA button passed as adapter checks. Real MediaRecorder passed with synthetic audio, not physical speech.
- Local package scan5906 files/zero hits/read errors; ONNX exact notice included in resources, wider binary/advisory review remains.

## Immediate next steps

1. Read completed `package-01/full.json` and full.log; keep prior receipts immutable.
2. Read final-gates.json, packaged performance and final visual/hash receipts. Do not reuse old counts for changed source.
3. Update package report, master matrix, exact directive ledger, family scorecard and final gate JSON from actual receipts.
4. Finalize remaining reports with PARTIALLY COMPLETE / full-product NO-GO and user actions only where truly needed.

## Next production work after current frozen gates

- **Account/data ownership:** shared repository data is not account-partitioned. Trace every auth transition; implement safe non-destructive migration/partition policy, test with fake accounts. Do not arbitrarily assign old offline data to an account or reset profiles.
- **Browser request policy:** post-navigation guards are too late to establish SSRF/redirect/subresource safety. Extend the existing driver/guard without a second browser architecture; use owned loopback negative fixtures.
- **Windows host scope:** validate exact monitor/display match, bound UIA traversal, verify elevation/secure-desktop/lock semantics and global session ownership. Keep capture/action visible and interruptible.
- **Voice:** physical capture/recognition/speaker acceptance needs explicit audio authorization. Implement a genuinely supported STT/TTS conversation path using shared provider/tool permissions; browser API presence is not service availability. Never send private audio without consent.
- **Cross-pillar:** voice draft→intent→review/permission→actual tool→verified spoken/visual result remains unaccepted. Do not turn typed fixtures into spoken acceptance.
- **Recovery:** real usable renderer reload, orphan cleanup, account migration/schema rollback and safe version-pair restore still need controlled tests.
- **Release:** unsigned directory candidate only; installer/upgrade/uninstall/sign/publish each needs independent authorization. External SDK installs are not authorized.

## Evidence discipline

All attempts use unique directories. Do not delete/overwrite failed receipts. Root Git remains unborn/untracked; never clean/stage/commit/push without explicit permission. Do not relabel old report totals as AH. Distinguish units, service fixtures, synthetic audio, real adapters, source Electron, packaged executable and installer acceptance.
