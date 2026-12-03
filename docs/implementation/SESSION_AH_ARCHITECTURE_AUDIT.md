# Session AH — architecture audit (working)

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

## Production topology

Electron `apps/desktop/src/main/index.ts` composes the database, encrypted secret store, shared providers/tool runner, approval gateway, Computer Use, scheduling gateway, and window-scoped IDE services. The preload exposes schema-validated IPC. The production renderer entry is `apps/renderer/src/main.tsx` → `AuthGate`/`App`; primary surfaces are Agent, Computer, Meetings and Code. The screenFixtures-based `shell/Shell.tsx` is not a production feature inventory.

The initial capability matrix contains 87 rows with 282 existence-checked implementation/test paths. It is a discovery ledger, not a claim of exhaustive runtime verification.

## Current safety repairs

- All `handle` IPC calls now require a live managed sender, the actual main frame, and the configured renderer document before bounded payload/schema parsing.
- Default-session media is audio-only, managed/main-document scoped and explicit-consent gated. Camera and unrelated frames/windows are denied. Consent is not persisted and is revoked on navigation/crash/destruction.
- Binary payload admission counts backing-buffer bytes instead of rejecting all typed arrays. Unsupported non-plain structured-clone containers fail closed.
- Meeting capture has a resource owner separate from persistence. Pending permission, stop, unmount and recorder errors terminate tracks. Capture is capped to a 24 MB recording payload.
- Recognition callbacks are session-identity fenced. Only final, previously undelivered results are emitted; microphone request and actual listening are distinct.
- Gateway tests are now included by the root Vitest configuration. Scheduler cancellation/backoff/drain tests exposed genuine lifecycle defects and drove repairs.

## Unresolved audit findings — do not release

### Approval recipient and responder ownership (repaired; broader regression pending)

The initial shared ApprovalGateway chose the first BrowserWindow, and pending entries lacked native ownership. AH now binds each request to a main-selected window, passes sender-derived identity on response, and cancels requests on window close/navigation/workspace change. A two-native-window Electron test passed: only the originating window receives the request, the other window cannot respond even with its ID, and denial starts no capture. Single/batch ownership and synchronous delivery/abort unit tests pass. Full regression and packaged proof remain pending.

### Account isolation (P0/P1 depending on declared scope)

ProfileService namespaces profile records by current user, but SessionsRepository stores/list sessions without account identifiers. The shared database constructor creates one set of providers/messages/meetings/settings repositories for the profile. This is not evidence of account-separated workspace data. Trace auth transitions and define safe migration/isolation before promising multi-account privacy. No real account or secret was used in this audit.

### Automation completion verification (repaired; real-world acceptance open)

AH reproduced and repaired false success for unverified custom claims, absent expected file text, zero/absent screen change and code writes/runs treated as observations. Valid read-only observations remain supported. Computer Use package1263/1263 and unchanged synthetic calibration62/62 pass. Real-world completion accuracy, host scope and cache bounds remain unverified.

### Computer-use pending consent cancellation (repaired; real controlled runtime pending)

AH added a separately owned pending AbortController. Stop/disable can cancel consent and release the machine lock before any session begins. The snapshot reports consent honestly. A unit regression verifies cancellation, no model setup, and a subsequent fresh request. No actual desktop control was exercised by that test.

### Scheduled model routing and cron integration (repaired)

AppScheduleExecutor now uses the existing timezone validator for cron. Schedule UI writes the same exact providerId/modelId format used by IDE chat into the existing field; legacy model-only/default rows are accepted only when unambiguous. Missing/ambiguous selections fail without fallback. Source and actual AH package tests with duplicate model names passed. Scheduled arbitrary tools remain deny-by-default.

## Limits

No full account audit, integrated model-driven desktop task, physical microphone/STT acceptance or end-to-end multilingual conversation has completed. Real controlled Windows UIA/browser adapter tests and a new AH package have been executed; those are scoped evidence, not full task acceptance. The old rc5 artifact predates repairs. Current local tests are not release or security certification.
