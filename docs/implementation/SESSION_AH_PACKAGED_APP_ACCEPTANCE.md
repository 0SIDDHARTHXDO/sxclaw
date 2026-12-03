# Session AH — packaged application acceptance (working)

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

## New artifact, not reused rc5

- Candidate: `release/session-ah-rc1/win-unpacked/`, version `0.1.0-rc.ah.1`.
- Built with existing local Electron/electron-builder; no install, signing or publication.
- 324 files, 701,303,205 bytes inventoried; 114 production bundles match `out/` byte-for-byte.
- Frozen source: 1,555 inputs, `7bc15b65adf801790b72fea3097002d37dca610dbe6b0066289f6d231588bd96`.
- `SXCLAW.exe`: SHA-256 `af2bb85131175db97feefe96596cbd149c571c34145ff53a240ecfa14912ee73`.
- `app.asar`: SHA-256 `f3d8b6ca0756f638fc69da34fab5514843c25539c4da89a39f570fb22f428dac`.
- Authenticode: executable and task helper **NotSigned**.
- Exact retained ONNX v1.29.0 MIT text now included at `resources/licenses/onnxruntime-v1.29.0-LICENSE.txt`; hash matches the retained receipt. Broader native-binary licensing/advisory review remains open.

The generated merged configuration is `session-ah-titan-evidence/package-01/electron-builder.ah.json`, SHA-256 `663a5cdd89ced9ffd09a69dec2485f5ba5adeec7a7a7fb4b881dff64cc276cb5`. The generic artifact script's `configSha256` hashes the historical rc config, not this merged config; use the package receipt/config hash for actual AH provenance.

## Completed focused package tests

**10 passed, 0 failed, 0 skipped, 0 flaky (113.55 s).**

Includes normal packaged startup/native modules/worker behavior, unmanaged IPC denial, two-window approval ownership, recording bytes, camera/mic denial, exact-provider cron gateway execution, pending/stop recording cleanup and actual MediaRecorder with synthetic device input.

Receipt: `session-ah-titan-evidence/package-01/focused.json`. Reporter initially wrote under the config-relative nested `session-ah-titan-evidence/docs/...` directory. Completed evidence was copied to the canonical package-01 folder; original nested files remain retained. No failed attempt was deleted.

## Full packaged regression

**104 passed, 0 failed, 0 skipped, 0 flaky.** Receipt: `session-ah-titan-evidence/package-01/full.json`; actual launch identities: `package-01/launches.jsonl`. This extends the focused ten tests through the established IDE/AI/extension/toolchain/refusal/ownership/soak suite.

## Pending

Physical audio, model-driven desktop/browser task, end-to-end spoken IDE work, live hosted auth, account isolation, full supply-chain review and installer/upgrade/uninstall. The directory candidate is not a signed/public release or an installer certification. Checksum identity does not authenticate a publisher.
