# SXCLAW — restart point

## Current checkpoint: reliability-rc22 built and packaged acceptance passed (2026-11-10)

**Current source:** `D:\NEWAP`.
**Candidate installer:** `D:\NEWAP\release\reliability-rc22\SXCLAW-0.1.0-rc.reliability.22-x64-unsigned.exe`.
**SHA-256:** `4c1cfbca62d41ef2b32e835a01dbe494e2081b26d782f0821e3984139ebb8405`.
**This pass DID NOT replace the installed app or operate on real user projects/accounts.**

Read `docs/implementation/reliability-upgrade-2026-11-10/REPORT.md` first. It supersedes historical completion claims below.

Verified:
- `npm run check` PASS: 6,196 tests passed, 18 skipped; typecheck/build/redaction/calibration PASS (`ready-check.log`).
- Exact packaged rc22: 22 passed, 1 hardware/native optional skip, 0 failed (`packaged-console.log`).
- Shared custom dropdown source gate: zero native renderer selects. Browser fixtures 4/4; charcoal color check in light/dark 1/1.
- Direct Chat/IDE + explicit context/model selection 2/2, multi-window/setup/model journeys 14/14, accessibility/typing during streaming 6/6.
- One real isolated no-winget JDK21 acceptance PASS (205,421,281 bytes verified; native java+javac; decline has no downloads; reuse; owner revocation). Temp store removed; no system installation.

Implemented: centralized custom dropdowns/menus; direct ordinary IDE chat; profile and capability-declared reasoning controls; actual attachment/reference context; indexed paginated history with success-aware delete/archive; scoped setup plan approvals and vetted Node/JDK/.NET/CMake/Gradle/Android cmdline artifacts; guarded coding bridge; primary-display correctness; fixed debugger stdout completion race and awaitable terminal shutdown; bounded motion catalog (96 presets, not 96 simultaneously wired effects).

Remaining: full Python/Flutter/compiler installers, Android package licence automation/full wrapper+sync+real emulator acceptance, selected-monitor/window control, full live desktop/model examples. Native node-pty access violation observed during one full run: lifecycle ownership fixed and final suite green, but native dependency lifetime defect not conclusively resolved. See report; do NOT say every feature is complete or all PCs supported.

Do not install/update without explicit approval and safe app close. Do not force-kill active user work. No commits/push/publication performed. Most repository files are untracked in current Git metadata; preserve them.

---

## Historical notes (not current acceptance evidence)


## Session AI-10 — rc21 INSTALLED & RUNNING (5 fixes: chat leniency, Open VSX 400, extensions filter, Trust+Dependencies flow)

**Installed app (RUNNING):** `C:\Users\SIDHU\AppData\Local\Programs\SXCLAW\SXCLAW.exe`
**Installer:** `D:\NEWAP\release\session-ai-rc21\SXCLAW-0.1.0-rc.ai.21-x64-unsigned.exe` (ship gate ✅)

### 1. "This response did not complete" on EVERY message — FIXED at the runner
`agent-runtime/src/index.ts` was strict to the point of unusability: a malformed chunk, a
SECOND finish event (usage tails), or a stream that closed without finish_reason → the whole
turn FAILED after 90% of the text was already delivered. Leniency policy now: malformed events
SKIPPED; trailing post-finish chunks ignored (only usage still processed); a stream that ends
with real text/calls but no finish → COMPLETED with finishReason 'eof'. Only a truly empty
stream stays MalformedStreamError. Tests rewritten to the new contract — 148/148 agent-runtime
+providers green.

### 2. Open VSX "answered 400" — FIXED
Empty search query → the API 400s. extension-service.search now returns an honest empty page
for an empty query instead of firing a doomed request.

### 3. Extensions tab hidden for Android/Flutter workspaces (user's explicit ask)
workspace-profile activity filter: extensions visible only for non-android/flutter kinds.

### 4. TRUST + DEPENDENCIES dedicated popups (new WorkspaceTrustFlow.tsx in code/)
- Folder opens read-only → beautiful TRUST modal (path, what trust means, Keep read-only /
  Trust folder). Dismissal remembered per session; TrustBar chip stays as the affordance.
- Trusted → DEPENDENCIES dialog once per path: lists ONLY the toolchains the detected project
  kinds need (KIND_LANGUAGES map over env.languageToolchains probe rows), Install buttons
  (winget when available), Install-all-missing, cancel, progress via onLanguageEvent, manual
  download-page fallback, "everything ready" state.
- Wired in CodeWorkspaceView (renders when a workspace is open). CSS: .trustflow-* in styles.css.
- Honest limit: Android SDK/emulator/system-images/AVD creation are NOT auto-installed
  (licensing + design law) — the dialog shows exactly what to install with sdkmanager, and
  JDK-side needs go through winget.

### 5. Still open (honest)
- Android SDK bootstrap (cmdline-tools/platform-tools/emulator/system-image + licences) is not
  automated — by design law it is user-consented; the deps dialog guides + links instead.
- Gradle wrapper generation for the Android template (needs a gradle distribution).
- Self-minimize under Playwright launch only (AI-8 note) — not reproduced in real sessions.

### rc21 verification
typecheck ✅ (0); agent-runtime 23/23 + providers 125/125 ✅; ship gate ✅; installed exit 0 ✅;
app running ✅ (screenshot: Code landing with recents, charcoal, unified).

## Session AI-9 — rc19 INSTALLED & RUNNING (provider response robustness + manual model entry restored)

**Installed app (RUNNING):** `C:\Users\SIDHU\AppData\Local\Programs\SXCLAW\SXCLAW.exe`
**Installer:** `D:\NEWAP\release\session-ai-rc19\SXCLAW-0.1.0-rc.ai.19-x64-unsigned.exe` (ship gate ✅)

### User bug: "The provider sent a response SXCLAW could not read" + models not callable
Root cause: their custom endpoint answers HTTP 200 with a NON-JSON body (HTML page or a plain
completion without SSE), and the adapter treated every non-parseable response as one opaque
"could not read" — plus rc10's removal of the manual default-model field left NO way to set a
model when fetch fails. Fixes (packages/providers):
- parseJsonResponse: HTML/empty/non-JSON now CLASSIFIED — AdapterError gains a static `detail`
  sentence (HTML page → "the base URL looks like a website, not an API root"); the no-echo rule
  holds (describeAdapterError appends ONLY the static detail, never error.message/bytes).
- OpenAICompatibleAdapter: requestCandidates('/models', '/chat/completions') retries once with
  /v1 appended for custom/local/ollama on 404/HTML/non-JSON; streamChat handles servers that
  IGNORE stream:true (non-SSE JSON completion → text deltas + tool_calls + usage + finish).
- errors.test.ts: new detail case; describeAdapterError no-echo invariant intact.
- ProviderSettings: manual default-model field RESTORED (safe now — no verify gate; a typed
  model is usable immediately and the real turn surfaces the real error). Copy updated en+hi.

### rc19 verification
typecheck ✅ (0); providers suites 125/125 ✅; ship gate ✅; installed exit 0 ✅; app running ✅.
The user's endpoint itself may still be misconfigured — the error now TELLS them why (HTML page
→ base URL; auth → key; 404 → model/endpoint), and the manual model field unblocks setup even
when /models listing is unsupported.

### Frameless title bar (rc18, still in)
titleBarStyle hidden + custom charcoal strip (brand + min/max/close, drag, dblclick-maximize,
state broadcast); gate-close fixed via preload auto-respond dirtyCount 0 (registered at preload
load). Functional test: scripts/test-titlebar.mjs — minimize/maximize/close all PASS on the
installed exe. NOTE: under Playwright launch the window self-minimizes ~5s in (no minimize()
call in code; not observed in real sessions) — tests auto-restore before clicks.

### Environment
Repo D:\NEWAP; build via C:\Users\SIDHU\.sxclaw-build-node; evidence dirs as argv[2]; old
machine-wide C:\Program Files\SXCLAW (0.1.0.0) still present — optional cleanup.

No Git changes, no commits, no publication.

## Session AI-8 — rc18 INSTALLED & RUNNING (frameless custom charcoal title bar)

**Installed app (RUNNING):** `C:\Users\SIDHU\AppData\Local\Programs\SXCLAW\SXCLAW.exe`
**Installer:** `D:\NEWAP\release\session-ai-rc18\SXCLAW-0.1.0-rc.ai.18-x64-unsigned.exe` (ship gate ✅)

### Frameless custom title bar (user: native white Windows title bar → remove, integrate dark)
- `titleBarStyle: 'hidden'` on the BrowserWindow (resizable native edges stay).
- New `TitleBar.tsx` rendered at the ROOT in main.tsx (wraps the auth gate AND the shell):
  SX mark + "SXCLAW" wordmark left; minimize / maximize-restore / close right; whole strip
  `-webkit-app-region: drag` (buttons no-drag); double-click toggles maximize; maximize state
  icon swaps via a `windowMaximizeState` broadcast (main 'maximize'/'unmaximize' events).
- Close button runs `win.close()` → the SAME unsaved-editor handshake as native close.
- **Gate-close bug fixed (pre-existing):** the close handshake's responder was registered only
  when App mounted — at the auth gate nothing answered, the window hung 15s and was REFUSED.
  Preload now registers the `windowsCloseRequest` listener at preload load and auto-responds
  dirtyCount 0 when no app surface is mounted.
- Height plumbing: .app-shell/.auth-screen = calc(100dvh − 34px).

### Functional test (scripts/test-titlebar.mjs, Playwright on the installed exe)
minimize ✅; maximize/restore toggle ✅✓ both directions; close at the auth gate ✅ (windows 0,
after the preload fix). NOTE: under Playwright launch the window self-MINIMIZES ~5s after start
(isMinimized true spontaneously; no minimize() call exists in the code) — buttons were tested
with auto-restore before each click. NOT observed in real user sessions (screenshots/captures
always non-minimized); if a real user ever reports self-minimizing, investigate with a
'minimize'-event logger in main.

### rc15 UI polish still in (see AI-7 section below this header's history)
charcoal primary buttons (--action-primary-bg #2A2E33 + --text-on-primary #E8EAED across 9
pairs), light-theme charcoal sidebars, panel-width root-cause fix, error-detail in chat, etc.

### rc18 verification
typecheck ✅ (0); ship gate ✅; screenshot: custom title bar charcoal, no white strip, all
content visible ✅; functional test: minimize/maximize/close all work (close after the
preload gate fix) ✅; app relaunched and running ✅.

## Session AI-7 — rc15 INSTALLED & RUNNING (charcoal UI polish + real error detail in chat)

**Installed app (RUNNING):** `C:\Users\SIDHU\AppData\Local\Programs\SXCLAW\SXCLAW.exe`
**Installer:** `D:\NEWAP\release\session-ai-rc15\SXCLAW-0.1.0-rc.ai.15-x64-unsigned.exe` (ship gate ✅)

### rc15 UI polish (user: white sidebar/button "unprofessional", charcoal karo)
Pixel-sampled the user's own screenshot: the white thing was the "New task" button
(--action-primary-bg #E0E0E0 in the DARK token block — a deliberate inverse-primary style the
user rejected), not the sidebar background (#202020, already dark).
- Dark tokens: --action-primary-bg #2A2E33 / pressed #1F2328; NEW --text-on-primary #E8EAED;
  --text-on-accent restored #181818 (only --accent-background pairs keep it, e.g. run-ledger).
- All 9 primary-button pairs swapped to --text-on-primary: agent-rail-new, composer send-button,
  command.css (3), primitives ap-btn--primary/--danger, aperture custody pill, dev mock panel.
- Light theme: .agent-rail (task navigator) also forced charcoal like icon-rail/right-panel.
- Error detail: chat 'error' event's REAL message (auth/unknown-model/unreachable-endpoint) is
  now stored as `turnError` in useChat and rendered under "This response did not complete"
  (.message-status.error-detail) — cleared on the next send/completion.

### Still in from rc10–rc14 (see earlier sections)
- No verification gate anywhere (send path fixed in rc14 — grep-verified zero producers).
- Panel-width root-cause fix (root-level --panel-width mirror + hydration clamp + CSS min()
  clamp + wrap/ellipsis fixes) — Playwright-measured on the user's real profile: panel right
  1600 == innerWidth, zero overflow.
- Maximize on start; charcoal sidebars in both themes; Ollama /v1 heal; per-project composer
  isolation; Google deep-link self-heal; etc.

### rc15 verification
typecheck ✅ (0 errors); ship gate ✅; asar creds ✅; screenshot pixel-check: New-task button
charcoal, no white blocks, all right-panel content visible ✅; app running ✅.

### Environment
Repo D:\NEWAP; build via C:\Users\SIDHU\.sxclaw-build-node; evidence dirs passed as argv[2];
old machine-wide C:\Program Files\SXCLAW (0.1.0.0) still present — optional cleanup.

No Git changes, no commits, no publication.

## Session AI-6 — rc14 INSTALLED & RUNNING (send-gate killed for real + panel-width overflow ROOT CAUSE fixed)

**Installed app (RUNNING):** `C:\Users\SIDHU\AppData\Local\Programs\SXCLAW\SXCLAW.exe`
**Installer:** `D:\NEWAP\release\session-ai-rc14\SXCLAW-0.1.0-rc.ai.14-x64-unsigned.exe` (ship gate ✅)

### The user's "Verify the selected model in Settings before sending a message" — FINAL kill
rc10 missed ONE gate: the SEND path in chat-service used `request.data.model` while the
replace_all pattern matched `parsed.data.model` (edit/regenerate only). chat-service:879 now has
NO verification gate — grep across the repo shows zero remaining E-CHAT-MODEL-UNVERIFIED
producers (only a comment). Verified by repo-wide grep.

### The panel-cut-at-screen-edge — ROOT CAUSE (was NOT CSS overflow)
The right panel's width is `var(--panel-width)` set INLINE on the aside (user-draggable 320–520,
persisted), while `.app-shell`'s grid column read `var(--panel-col)` from :root where
`--panel-width` is UNDEFINED → the column resolved 380px while the element rendered its real
width (user had 520) → 140px of the panel extended past the window and was clipped
("Test conne", truncated cards). Playwright measurements with the user's REAL profile proved it
(panel right = 1740 vs window 1600).
Fixes (rc13+rc14):
- RightPanel mirrors `--panel-width` onto document.documentElement (grid column and element now
  resolve identically) — measured after install: panel right = 1600 = innerWidth exactly;
  providerActions right 1553; scroll==client; no overflow.
- Hydration clamp: store hydrate() clamps persisted rightPanelWidth to 320–520 (an old build
  could persist an out-of-range width).
- CSS hard guard: --panel-col/.right-panel width = min(var(--panel-width,380px), 520px,
  calc(100vw - 824px)).
- provider-head wraps; provider-actions no-shrink + margin-left:auto; provider-grid/buttons
  minmax(0,1fr) + ellipsis; panel-content overflow-x hidden.
- App now OPENS MAXIMIZED on every start (user: "proper full screen") — ready-to-show maximize.
- Light theme: icon-rail/right-panel/computers-sidebar forced CHARCOAL (#17191C/#1B1E22) in
  both themes (user: "white sidebar nahi, charcoal") — token-level + component-level, with
  .app-shell-scoped specificity so premium.css token overrides cannot revert it.

### Verification on rc14
typecheck ✅; chat+code-chat suites ✅ (26+); grep-verified zero verify-gate producers ✅;
Playwright measurement on the user's real profile: panel right 1600 == innerWidth, actions
right 1553, docScroll 1600/1600 ✅; screenshot shows full "Test connection", complete card texts ✅;
app relaunched and running ✅. Ship gate ✅.

## Session AI-5 — USER DELIVERABLE: rc10 INSTALLED & RUNNING (verification gate REMOVED by product decision)

**Installed app (RUNNING, axiom-registered):** `C:\Users\SIDHU\AppData\Local\Programs\SXCLAW\SXCLAW.exe`
**Installer:** `D:\NEWAP\release\session-ai-rc10\SXCLAW-0.1.0-rc.ai.10-x64-unsigned.exe` (ship gate ✅)
**Portable:** `D:\NEWAP\release\session-ai-rc10\win-unpacked\`. rc9/ rc8/ rc7 remain under release/.

### POLICY CHANGE (user's explicit product decision, rc10)
**Verification is NO LONGER a usability gate anywhere.** A configured+enabled provider with a
default model is usable immediately in Chat, IDE (chat AND agent mode), Schedules and computer-use.
When a model cannot actually reply, the REAL error from the real request surfaces in the turn —
that is the feedback the user chose over any pre-verify step. The verify IPC still exists
(providersVerifyModel) but no UI calls it; `verification` remains optional recorded info.

Gate sites removed/relaxed:
- useChat toUsableProviders: enabled+configured+defaultModel (verification condition dropped);
  listens to `openassist:providers-changed` for instant chat-bar refresh.
- chat-service: all three send/edit/regenerate E-CHAT-MODEL-UNVERIFIED gates removed; runAction
  gate relaxed (model verification condition dropped; app-side tool-runner emptiness still checked);
  toolsAllowed optimistic when unverified, degraded only when verified-without-tools.
- code-chat-service: #resolveModel no longer throws E-CHAT-MODEL-UNVERIFIED; defaultRef = first
  enabled provider with a default model (verified flag kept as display info).
- code-agent-service: #resolveAdapter throws neither E-AGENT-MODEL-UNVERIFIED nor
  E-AGENT-MODEL-CAPABILITY — tools are passed and real failures surface in the turn.
- schedule-executor isConfigured: no verification condition.
- computer-use createAdapter (index.ts): enabled+configured+defaultModel only.
- providersSetDefaultModel no longer nulls verification when switching defaults (info preserved).
- CodeAIDock: unverified models selectable (verified checkmark stays as info).
- ProviderSettings: NO manual default-model field (rc9), NO Verify button (rc10) — dropdown saves
  the default directly (selectDefaultModel); row status "Ready — replies will use {model}".
- ModelSetupDialog "Ready" = a configured provider has a default model; state copy
  modelSetupPickModelNeeded (en+hi) when none picked yet.
- ai-store recovery chain: prefers verified, falls back to any listed model.
- Build script: retry-safe evidence log naming.

### Verification on rc10
typecheck ✅; 572/572 tests across chat/code-chat/code-agent/schedule/providers/contracts ✅
(code-chat test updated to the new contract); ship gate ✅; asar creds ✅; 5 VC DLLs ✅;
onnx LOAD OK ✅; packaged-startup PASS 18.8s ✅; installed exit 0 + axiom → installed exe ✅;
app running ✅.

### rc9 fixes still in (already shipped there)
Composer cross-project bleed fix; USER-scope selection gating; flutter/jdk + nested detection;
new-project brief; pre-save Test connection in ProviderSettings; Ollama /v1 heal; stale model
cache clear; startup log truthfulness.

**Installed app (RUNNING, axiom-registered):** `C:\Users\SIDHU\AppData\Local\Programs\SXCLAW\SXCLAW.exe`
**Installer:** `D:\NEWAP\release\session-ai-rc9\SXCLAW-0.1.0-rc.ai.9-x64-unsigned.exe` (ship gate ✅)
**Portable:** `D:\NEWAP\release\session-ai-rc9\win-unpacked\`. rc8/ rc7 remain under release/.

### rc9 model-availability fixes (user bug: "configured the model but chat bar always says Set up a model, non-usable in Chat AND IDE")

Root causes found (audit): (1) manual "Default model" TEXT field saved unverified defaults while
ModelSetupDialog called it ready; (2) providersUpdate wiped verification on every unchanged save
(baseUrl always re-sent from the prefilled edit form); (3) 'tools' capability was unreachable —
no adapter ever advertises capabilities → IDE agent + computer-use permanently E-AGENT-MODEL-CAPABILITY;
(4) the setup dialog's model dropdown lived in ephemeral state → gone on reopen; (5) selecting the
already-default model fired no onChange → stuck unverified; (6) ai-store kept a stale modelRef
forever (recovery chain dead); (7) verification rejected EOF-finished streams (many OpenAI-compatible
servers) → "models fetched but unusable"; (8) no live refresh in chat bar / schedule dialog.

Fixes shipped in rc9:
- ProviderSettings: manual default-model field REMOVED (models are picked from the fetched list,
  which verifies); per-row "Verify model" button appears whenever a default is unverified;
  the discovery cache now travels in providersList (`providerSchema.models` ← modelsCache) so the
  dropdown survives dialog reopen.
- index.ts providersUpdate: verification invalidated ONLY on an actual key/URL/model change.
- verification.ts: EOF-with-text accepted; REAL tool-support probe (no-op tool, best-effort) →
  'tools' capability attainable → IDE agent + computer-use usable.
- shared-contracts: modelMetadataSchema hoisted, providerSchema gains `models`; toProvider maps cache.
- ai-store: stale modelRef no longer short-circuits the recovery chain (configured default → server
  default → first verified).
- useChat + ScheduleDialog: listen to `openassist:providers-changed` (instant refresh).
- ModelSetupDialog: "Ready" now means a VERIFIED default; new state `modelSetupVerifyNeeded`
  (en+hi locales: provVerifyModelButton/Aria, modelSetupVerifyNeeded).
- Build script: retry-safe evidence log naming (a failed attempt no longer blocks the next build).

### Verification on rc9
typecheck ✅; providers+contracts+chat suites 155/155 ✅; ship gate ✅; asar creds ✅; 5 VC DLLs beside
binding ✅; onnx LOAD OK ✅; packaged-startup PASS 23.1s ✅; installed (exit 0) + axiom registry points
at the installed exe ✅; app relaunched and running ✅.

### User's next step
In the running app: existing providers show a **"Verify model"** button (one click unlocks chat+IDE);
new setups pick the model from the fetched dropdown — it verifies automatically. IDE agent mode and
computer-use now reach 'tools' only when the probe succeeds (honest capability, not assumed).

### Environment (unchanged)
- Repo at D:\NEWAP; builds via C:\Users\SIDHU\.sxclaw-build-node (node 24.22.1) + system node v26 on PATH;
  Git 2.56 at C:\Program Files\Git. Candidate evidence dirs passed as argv[2] (script EEXIST-safe now).
- Old machine-wide install C:\Program Files\SXCLAW (0.1.0.0) still present — optional manual cleanup.

No Git changes, no commits, no publication.

**Installer:** `D:\NEWAP\release\session-ai-rc8\SXCLAW-0.1.0-rc.ai.8-x64-unsigned.exe`
SHA-256 `F73F0F8EB6084F0C5393F742DF0455A05761E84FAEE15851F38D855D289E31AD` (201 MB, NSIS per-user,
SX monogram icon). **Portable:** `D:\NEWAP\release\session-ai-rc8\win-unpacked\`.

### Environment changes this session
- Repo moved by user to **D:\NEWAP** (C:\Users\SIDHU\Documents\NEWAP no longer holds it; rc7-era
  build evidence dir there moved along and blocks nothing — new builds use
  `docs/implementation/session-ai-evidence/rc8-build` as the candidate script's argv[2] because
  the script refuses an existing production-build.log).
- Git for Windows 2.56 reinstalled at C:\Program Files\Git (bash.exe present) — Bash tool works.
  node v26.13.0 also on PATH now; builds still use `C:\Users\SIDHU\.sxclaw-build-node` (24.22.1).
- **axiom:// self-registration VERIFIED LIVE**: after launching the packaged exe,
  `HKCU\Software\Classes\axiom\shell\open\command` appeared, pointing at the launched exe
  (currently `D:\NEWAP\release\win-unpacked\SXCLAW.exe "%1"` — a copy the user ran themselves;
  installing rc8 via NSIS re-points it at the installed app).

### What rc8 carries (beyond rc7, which is all still in)
1. **Google deep-link round-trip fixed**: `index.ts:8489` treats ANY existing handler
   (`isDefaultProtocolClient` OR `getApplicationNameForProtocol`) as registered → runtime self-heal
   (`packaged-startup.ts`) claims `axiom://` ONLY when nothing is registered; spec updated to allow
   self-heal of an ABSENT registration. Registry evidence above.
2. **Composer cross-project bleed fixed**: per-root requirements cache in EnvironmentService —
   each project's terminal/agent gets ITS OWN project's toolchain plan (was: one cached
   requirements list for all windows).
3. **USER-scope toolchain selections gated per project**: user-scope MSVC/JDK/etc. apply only
   where requirements/manifests call for the role (workspace-scope + IDE helpers always apply).
4. **Flutter/Android**: pubspec.yaml → jdk requirement; detectWorkspaceToolchains scans nested
   projects (depth 2, skip-list) so monorepo sub-projects get briefs.
5. **New-project brief**: codeCreateProject kicks projectBriefRefresh → first agent turn has the brief.
6. **Model adding**: pre-save "Test connection" wired in ProviderSettings (providers.preview +
   `.provider-preview-status` UI); Ollama prefill `…:11434/v1` + adapter normalizes any saved
   Ollama URL missing /v1 (heals old rows); model cache cleared on provider update.

### Verification on rc8 (all green)
typecheck full ✅; unit 121/121 (environment, composer, probe-engine, project-detection,
environment-service(+plan), toolchain-selections, language-toolchains, provisioning) ✅;
ship gate (creds in bundle) ✅; asar contains Supabase URL + publishable key + auth-site ✅;
VC runtime DLLs beside binding AND at exe root ✅; onnx binding LOAD OK ✅; icon extracted ✅;
packaged-startup acceptance PASS 22.2s ✅ (fresh profile, no dev vars, hydration reaches ready,
protocol self-heal legal); axiom registry self-registration observed ✅.

### Not done (honest)
- IDE tool show/hide overrides still global localStorage, not per workspace (audit bug 6).
- Verify-stage task ids for gradle/maven/flutter/cmake (audit bug 8) need the task-id model read.
- Azure kind / llama.cpp / vLLM presets not added.
- Installer execution + REAL Google round-trip needs a HUMAN: install rc8 via NSIS (re-registers
  axiom → installed app), then Google + email/forgot-password + relaunch-refresh.
- Still unsigned (SmartScreen "Run anyway"). rc7 installer remains at
  release/session-ai-rc7 (SHA 093AEC52…).

No Git changes, no commits, no publication.
