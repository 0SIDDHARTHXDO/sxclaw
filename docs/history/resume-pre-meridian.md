# SXCLAW — RESUME HERE (authoritative live handoff)

> This file is the single source of truth for resuming work if the PC shuts down
> (electricity cut). It is overwritten with the latest state as work progresses.
> Detailed chronological log lives in `memory.txt`; the PRD build plan lives in
> `workflow.txt`. The design spec is `SXCLAW — Next-Generation Desktop UI UX PRD.md`.

> **⚡ EMERGENCY PACK-UP (2026-09-28, power cut imminent). Full handoff = memory.txt bottom block
> "⚡ EMERGENCY HANDOFF" — a NEXT AI BUILDER without context should read that first, plus this PRD:
> `SXCLAW — Next-Generation Desktop UI UX PRD.md`.**
>
> **▶ LATEST POSITION: APERTURE SHELL — mounting real PRD screens into `shell/Shell.tsx` Stage.**
> **LATEST VERIFIED INCREMENT (2026-09-29):** Files, Context, and Skills mounted screens now wire their
> existing pure keyboard models into real roving focus and optional host actions (§11.3/§11.5). Files/Context
> support J/K, Enter, optional Space quick-look, Ctrl+Shift+A attach, Delete (exclude/delete), and click
> Ctrl/Cmd + Shift range selection; Skills supports J/K, Alt+Up/Down class jumps, Enter detail, Space toggle,
> Ctrl+Enter optional command insertion, and Ctrl+F filter focus. Final retry gate: typecheck 0; `npm test`
> 262 files/3690 tests pass; `npm run build` exit 0. Logs: `final-test-retry-2026-09-29.log` and
> `final-build-retry-2026-09-29.log`. One prior full-test run hit a Windows temp-secret rename race;
> auth-service rerun 46/46 and full retry passed. Estimate: 90–95% buildable PRD surface complete;
> 5–10% pending mostly production auth/QA/deferred integrations. Work SOLO, no subagents. Additional
> checkpoint: PRDIDE §13.3 CODE journey selector fix is complete; `npx playwright test
> tests/e2e/code-journeys.spec.ts` passed 3/3. Live probes now confirm `https://sidhuop.dpdns.org`
> and `/auth/callback` serve successfully; Supabase settings returned HTTP 200 with email/google
> enabled and signup enabled. Dashboard SMTP/redirect/template/Google consent still need real
> verification. Next: auth-site build, package, then real auth tests. Update memory.txt every 10 minutes
> and after each increment; do not fake external PASS. New verified browser regression checkpoint:
> `tests/ui/screens.spec.ts` mounts production Files, Context, and Skills through a credential-free Vite
> host; it passes 3/3 and catches nested-control bubbling, duplicate Recently-used focus, and row-focus
> state errors. `playwright.config.ts` now starts/reuses that host automatically. Full Playwright is now
> 21/21 green (auth-site 9, CODE 3, Electron smoke 6, mounted PRD UI 3): `final-playwright-prd-2026-09-29.log`.
> Final gate is now green: typecheck 0, Vitest 262 files/3690 tests, electron-vite build 0
> (`final-gate-prd-keyboard-2026-09-29.log`). Installer rebuilt afterward: `release/SXCLAW Setup 0.1.0.exe`,
> SHA-256 `07F69FA0E440602DF038AF55FCAC8C4D373C39B3F8BCCA73EBD20DD1A0DDC7D5`, evidence
> `package-final-prd-2026-09-29.log`. Authenticode Status=2/no signer, so signing remains pending.
> Live domain probes are green; dashboard SMTP/redirect/template/Google and PROMPPTWA §22 A–J remain
> externally gated and are not claimed complete. Redaction gate is OK (101 shipped files); calibration
> exited 0 but honestly reports INSUFFICIENT-EVIDENCE (19/60 cases), so calibration is not green.
> Remaining explicit work: live dashboard auth/tests, unsigned installer signing/auto-update, L-1
> model-driven E2E, remaining NFR performance benches, and runtime/GPU/accessibility/human QA.
> New FR-CODE-026 increment is complete: Code Search now transports up to 50,000 hits, renders a
> bounded virtual result window, and has a real ripgrep 50k-match test. Final gate: typecheck 0,
> Vitest 263 files/3693 tests, build 0; Playwright 21/21. Installer rebuilt with SHA-256
> `C5143AAF0A1486773244F2A987CCF000935171596CB59CC20EB13CDC2703B126`.
> `screenBody` switch renders REAL screens (placeholder FALLBACK for the rest). `shell/screenFixtures.ts`
> holds DETERMINISTIC typed demo data (FIXTURE_NOW=1_700_000_000_000; no Date.now/Math.random).
> **Wired + R4-VERIFIED (17 — EVERY route now mounts a real screen; ZERO placeholder routes left):**
> command (CommandCenter), tasks, run (MissionControl), **task (Mission Control if live, else §10.10
> Summary)**, computer, files, context, workspaces, skills, models, settings, automations, agents,
> model (ModelInspector), skill (SkillInspector), agent (AgentProfileEditor), automation
> (AutomationDetail). The labelled placeholder is now a pure defensive fallback — no route reaches it.
> **Plus the shell Inspector renders REAL per-tab content (§4.7/§4.8)** for every selection kind, the
> shell chrome (Rail badges + Recent, Spine run pips) is a deterministic projection of the task ledger,
> the Top-Chrome breadcrumb is a real §4.5 trail (detail route = [parent list › entity], parent hop
> navigable), the Spine's active-model segment (provider/name/reachability) is derived from the same
> Models catalogue the Models screen renders (§11.6 Reasoning default), the workspace name + tint accent
> come from the active workspace in the ledger (§11.4 Core Platform / volt), AND the Spine's custody +
> residency segments read `FIXTURE_CUSTODY` / the active workspace's residency (so the Spine custody word and
> the Rail Computer badge agree), the Spine's routable segments (workspace, model, computer, runs) now
> navigate the Stage like the Rail, AND its notification bell reads the live toast-store count, AND the
> TopChrome search trigger + its advertised Ctrl+K chord open the command surface (the workspace chip opens
> Workspaces), AND the Top-Chrome Core agent-status headline + custody ring project the SAME task ledger +
> custody (needs-you → "Needs you: <title>", running → "Running: …", live custody → "Ready", else "Idle") —
> not hand-written stubs. **Plus the real command-palette OVERLAY** (§12.1) is now mounted in
> `shell/Shell.tsx`: Ctrl+K (and the TopChrome search trigger) open the controlled `<Palette>`, which searches
> a projection of `COMMAND_REGISTRY` (`shell/paletteCommands.ts`) and, on activation, resolves the command to a
> typed honest `PaletteIntent` (navigate / rail / inspector / focus-mode toggle, else `{none}` — no faked
> action) that drives the shell's own `setPath`/`setRailCollapsed`/`setInspectorOpen`/`setFocusMode`. Selection
> is pinned across re-ranks, the input is focused on open, a SCREEN-AWARE, honesty-filtered Suggested list fills
> the empty state (§12.3 — `paletteSuggestions(screen)`, only commands the shell can truly perform), and
> the palette engine under `palette/` is reused UNMODIFIED. The palette also has a REAL in-session usage store
> (`shell/paletteUsageModel.ts`): activations that do something are recorded, driving frecency ranking + a
> Recent list in the empty state (local-only, never persisted). AND the §12.7 global keyboard shortcuts the
> shell can honestly perform are live: Ctrl+1–9 jump to the nine Rail screens, Ctrl+, → Settings, Ctrl+N → new
> task (Command Center), Ctrl+Shift+F → Focus mode, Ctrl+Shift+W → Workspaces, Ctrl+L → Focus the Composer (Command Center), Ctrl+J → jump to the next needs-you task (cycled from the ledger), Alt+Left / Alt+Right (macOS Cmd+[ / Cmd+]) walk the route history Back / Forward (via `shell/shellShortcutModel.ts` + `shellChromeModel.nextNeedsYouTaskId` + `shell/navHistoryModel.ts`).
> AND the palette now boosts by a REAL §12.3 live context (`shell/paletteContextModel.ts`): a live custody
> session (take-over/hand-back) > a running run (pause/stop) > the Command screen's Composer (model/mode/context)
> > a list screen (task/file results), else no boost — derived from the same ledger + custody the chrome reads.
> AND the palette is now a REAL §12.2 UNIVERSAL SEARCH: alongside the action commands it indexes the live task
> ledger (each task → a 'task' result — title, `workspace · relative-time` subtitle [PRD §12.2 Task line, via
> formatRelativeTime(taskTimestamp, FIXTURE_NOW) → "2m ago" / "scheduled"], state/workspace/model keywords,
> activating → its detail route) and the indexed files (each → a 'file' result — name.ext title, folder subtitle,
> kind+ext keywords, activating → the Files LIST, no per-file route exists yet), and Ctrl+P opens it scoped to
> 'go' (tasks+files) while Ctrl+Shift+P opens it scoped to 'action' (`shell/paletteCommands.ts`). AND every
> rendered palette row now carries its §12.2 context line (text.tertiary, after the title) via the `<Palette>`
> `contextFor` seam: an action command shows its registry Section (Navigate / Run control / Layout / …), the
> Ask SXCLAW row shows the fixed reassurance "Ask mode: changes nothing", and task/file rows fall back to the
> `workspace · relative-time` / folder subtitle their projection already built (`paletteContextLine` in
> `shell/paletteCommands.ts`) — before this, action rows had NO secondary line at all (Palette.tsx never read
> `subtitle`; it renders the context line only from `contextFor`, which the shell wasn't passing).
> AND the palette footer's §12.2 Ctrl+Enter (alternate action) is now HONEST: the shell feeds `<Palette>` an
> `alternateFor` seam (`paletteAlternateLabel`, `shell/paletteCommands.ts`) that returns null for every type the
> additive shell can't perform an alternate for, so the footer DROPS its Ctrl+Enter hint instead of advertising
> "Open in new window / Run now / Insert command …" that Ctrl+Enter wouldn't actually do (Ctrl+Enter still falls
> through to the primary open — never worse than Enter, never a false promise).
> AND the universal search now also indexes the Skills catalogue (§11.5): each skill → a 'skill' result — name
> title, Capability Class subtitle/context line (§12.2 Skill → Class), class+slash-command keywords — and the
> `/` scope (§12.4 Skills) that the palette engine already defined now actually finds them; activating a skill
> opens its inspector detail route (`/skills/:skillId`, SkillInspector). AND it now also indexes the Agent
> Profiles (§11.7): each profile → an 'agent' result — name title, "<mode> mode" subtitle/context line (§12.2
> Agent → Default mode), mode + Built-in keywords — and activating one opens its profile editor
> (`/agents/:profileId`, AgentProfileEditor). AND it now indexes the Models catalogue (§11.6): each model → a
> 'model' result — name title, Residency (+ placement badge for a local model) subtitle/context line (§12.2 Model
> → Residency/placement), residency+provider+quant keywords — and activating one opens its inspector; because the
> model route takes TWO params (`/models/:providerId/:modelId`), the item id encodes BOTH as `providerId/modelId`
> and resolvePaletteResult splits it back. AND it now indexes the Automations catalogue (§11.8): each automation →
> an 'automation' result — name title (or "Untitled automation"), trigger-SENTENCE subtitle/context line
> (triggerSentence — "Every weekday at 09:00" / "When a file matching *.pdf appears in ~/Downloads" / "At login";
> deterministic, chosen over the relative "Next run" label so a memoized index doesn't freeze), trigger-label +
> Enabled/Disabled + Autopilot keywords — and activating one opens its detail route (`/automations/:id`,
> AutomationDetail). AND the skill + agent + model + automation detail routes now HONOUR their `:id` param(s) — the
> Stage selects the entity by route param (`FIXTURE_SKILLS.find` / `BUILTIN_PROFILES.find` / `FIXTURE_MODELS.find`
> by providerId+modelId / `FIXTURE_AUTOMATIONS.find`, fixture fallback) instead of always rendering one fixed
> fixture, so activating a specific skill/agent/model/automation (and a deep-link like `sxclaw://agents/:id`) shows
> THAT entity, not a stand-in. **All six §12.2 entity types the shell owns a screen for are now indexed +
> activation-honest + param-aware** (task, skill, agent, model, automation; file → Files list, no per-file route).
> **JUST DONE (2026-09-29 session, R4-VERIFIED — tsc 0 · vitest 126 files/1526 tests 0 · build 0 ~41.52s):**
> **§11.1 Tasks keyboard navigation WIRED into TasksScreen.tsx** (turning already-modeled pure logic into real
> user-facing behaviour — the pivot away from thin wrap-extractions). `taskModel.ts` had modeled the whole §11.1
> pt14 keyboard (`matchTasksShortcut` / `moveTaskSelection` / `flatTaskOrder` / `rangeTaskIds` / `cycleTaskView` /
> `toggleTaskLayout` + `can{Archive,Retry,ReRun}Task`) but the screen only wired Ctrl+N — the rest was "pure logic,
> .tsx wiring still to build". Now the mounted Tasks screen is fully keyboard-navigable: J/K/↑/↓ roving focus, Enter
> open, Space quick-look (ONLY if the caller passes `onQuickLook` — never faked), X toggle-select, Shift+X range,
> E archive, Ctrl+R retry / Ctrl+Shift+R re-run (guarded, via onBulkAction/onRowAction), `[` `]` prev/next view,
> V List/Board toggle, Ctrl+F focus the filter field, Esc clear-selection→clear-focus. Roving tabindex = one tab stop
> (`rovingId`); `TaskRow` gained `tabIndex?` + `data-task-id` + Enter `stopPropagation` (so the screen handler doesn't
> double-open). NEW pure export `ROW_NAV_SHORTCUTS` (row-focus intents, suppressed in Board layout; screen-level ones
> stay live) + test (+1, 1525→1526). Board 2-D nav still out of scope (documented). Honest: the action shortcuts fire
> the caller's OPTIONAL callbacks — no-ops in the demo shell, real once the live app wires them. COPY-FREE (no new
> user-facing string; locale parity N/A). App.tsx / Electron main untouched.
> NEXT: wire the SAME modeled resolvers into the OTHER mounted screens whose .tsx still lack keyboard nav — Files &
> Context (`filesModel`/`contextModel` matchFilesShortcut/matchContextShortcut + selection helpers), then Skills
> (`matchSkillsShortcut`), then optionally Board 2-D nav. Keep each an additive, R4-gated increment.
> **EARLIER (2026-09-28, R4-VERIFIED — tsc 0 · vitest 126 files/1520 tests 0 · build 0 ~41.79s):**
> **Appearance accent-swatch keyboard, modeled + ProfilePanel.tsx thinned.** Last inline roving-index handler I'd
> flagged: `components/ProfilePanel.tsx onAccentKeyDown` (the Appearance accent radiogroup) did index-wrap + Home/End
> arithmetic inline, untested. Added `accentByKey(key, current: ProfileAccent) → ProfileAccent | null` to `accent.ts`
> (the module ProfilePanel already imports — in-feature, no cross-feature smell): Right/Down → next id, Left/Up → prev id
> (wrap), Home→first, End→last, null otherwise; unknown current → first swatch. id-based, pure, COPY-FREE (locale parity
> N/A). NEW `accent.test.ts` (accent.ts had no sibling test), +6 tests. `onAccentKeyDown` now a 6-line router.
> Behaviour-preserving (same preventDefault set; `?? null` never fires for recognised keys). DECISION (honest): did NOT
> route through radioModel (semantically a radiogroup but it lacks Home/End → would be a behaviour change) nor through
> settings' segmentedKeyIndex (cross-feature import smell). **This EXHAUSTS the inline roving-index keyboard vein**
> (Radio/Segmented/StepTrack/tablist/swatches all now modeled+tested) — NEXT should PIVOT to a substantive under-built
> §-section or a deliberate decision on the UNUSED `stepTreeModel.stepTreeArrow`, not a 5th wrap extraction.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 125 files/1514 tests 0 · build 0 ~41.92s):**
> §10.13 **Inspector tablist keyboard, modeled + MissionControl.tsx thinned.** Same vein (Switcher → Scrubber →
> Radio → Segmented → StepTrack → tablist). The last inline key handler in mission/: MissionControl's Inspector
> `<div role=tablist> onKeyDown` did untested findIndex/%-length arithmetic (Right/Left wrap over MISSION_TABS,
> Home/End). Added `missionTabByKey(key, current: MissionTab) → MissionTab | null` to `missionModel.ts` beside
> MISSION_TABS: Right/Left wrap ((i±1+n)%n), Home→first, End→last, null for any other key. Returns the tab id (not a
> string) → COPY-FREE, locale parity N/A. `MissionControl.tsx onKeyDown` now a 4-line router (missionTabByKey → if
> null return → preventDefault → setTab). Behaviour-preserving (same preventDefault set; not-found i=-1 edge mirrored;
> `?? null` never fires for recognised keys). +4 tests (missionModel.test.ts 18→22). mission/ inline key logic now
> fully modeled+tested. NEXT: ProfilePanel accent swatches still hold the same index-wrap nav inline — but BEWARE
> over-mining the tiny wrap pattern (3 resolvers already cover it); prefer a substantive under-built §-section, or a
> deliberate decision on the UNUSED stepTreeModel.stepTreeArrow (§10.14 richer tree resolver wired to no component).
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 125 files/1510 tests 0 · build 0 ~41.22s):**
> §10.3 **Step Track spine keyboard, modeled + StepTrack.tsx thinned.** Same vein (Switcher → Scrubber → Radio →
> Segmented → StepTrack). StepTrack (the vertical plan spine, one row per step) held a rich UNTESTED inline tree
> keyboard in onKeyDown: Up/Down clamped focus, Home/End, Enter/Space toggle, Right expand-if-collapsed, Left
> collapse-if-expanded, L jump-to-live. NEW `mission/stepTrackModel.ts` (realises the file the StepTrack header already
> names): `StepTrackKeyDecision = focus|toggle|live|none`, `stepTrackKeyDecision(key, ids, currentId, currentExpanded)`
> → null for other keys/empty; `none` = recognised no-op key (caller still preventDefaults, preserving old behaviour).
> `StepTrack.tsx onKeyDown` now a router. Behaviour-preserving. COPY-FREE, locale parity N/A. New test file, +7 tests.
> HONEST FINDING: `stepTreeModel.stepTreeArrow` (§10.14 step+action ARIA tree) is fully tested but wired to NO
> component — a DIFFERENT/richer tree than this flat spine; did NOT rewire StepTrack onto it (would be a behaviour
> change). Flagged for a future honest increment. NEXT: ProfilePanel accent swatches + MissionControl MISSION_TABS hold
> the same index-wrap radiogroup nav inline; or Rail/Menu/Tabs/Table arrow nav; or an under-built §-section.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 124 files/1503 tests 0 · build 0 ~41.55s):**
> §11.9 **Segmented control keyboard, modeled + Segmented.tsx thinned.** Settings' Segmented control had untested
> inline arrow/Home/End nav in `Segmented.tsx onKeyDown` — navigates by INDEX, wraps unconditionally, no per-option
> disabled skip, adds Home/End. Added `segmentedKeyIndex(key, index, count)` → number|null to `settingsModel.ts`:
> Right/Down → (index+1+count)%count, Left/Up → (index-1+count)%count (wrap), Home→0, End→count-1, null for other keys +
> count≤0. `Segmented.tsx onKeyDown` now a router keeping the `if (disabled) return` guard + `focusAt(next)`.
> Behaviour-preserving. COPY-FREE, locale parity N/A. +4 tests.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 124 files/1499 tests 0 · build 0 ~41.16s):**
> §13.31 **RadioGroup arrow navigation, modeled + Radio.tsx thinned.** Swept: every `*Model.ts` still has a sibling
> test, and `Select.tsx` already routes through `menuModel`; the one primitive with a real, untested, un-modeled
> decision was the RadioGroup — its WAI-ARIA arrow nav (Down/Right = next · Up/Left = prev · wrap · skip disabled) lived
> entirely inline in `Radio.tsx onKeyDown` with NO radioModel. NEW `primitives/radioModel.ts`: `RADIO_NEXT_KEYS`/
> `RADIO_PREV_KEYS`, `RadioGroupKeyResult {value: string|null}`, `radioGroupKeyDecision(key, current, enabled)` → null
> for non-arrow keys, wrap-around next enabled value for arrows, `{value:null}` on empty, current-not-in-enabled →
> first. `Radio.tsx RadioGroup.onKeyDown` now a router owning only the focus move; dead ARROW_NEXT/ARROW_PREV consts
> removed. Behaviour-preserving. COPY-FREE, locale parity N/A. New test file, +6 tests.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 123 files/1493 tests 0 · build 0 ~41.77s):**
> §11.4 **Workspace Switcher combobox keyboard, modeled + .tsx thinned.** `workspacesModel.ts` owned the switcher's
> filter/sort, `switchShortcut` (Ctrl+Shift+1..8 hint strings), `MAX_SWITCH_HINTS`, subtitles, T20 & a11y — but the
> switcher's actual key handling (§11.4 pt9 combobox arrows / pt14 Up·Down·Enter·Esc + the direct Ctrl+Shift+1..8 switch)
> lived INLINE + UNTESTED in `WorkspaceSwitcher.tsx onKeyDown` — the one §11.4 keyboard surface off the pure-model split
> every other screen follows. NEW `clampSwitcherFocus`, `moveSwitcherFocus` (clamped at both ends, never wrapping — a
> combobox listbox, not the palette's wrapping list), and `switcherKeyDecision(e, focus, shownCount)` → discriminated
> union `{switch,fullIndex}` (Ctrl/Cmd+Shift+1..8, checked FIRST, FULL-list index) · `{move,focus}` (arrows) ·
> `{confirm,shownIndex}` (Enter) · `{close}` (Esc) · null (falls through to the filter field). Two index spaces named
> explicitly. Then thinned `WorkspaceSwitcher.tsx` to a 6-line router over the model. COPY-FREE, no new string → locale
> parity N/A. Behaviour-preserving; the direct switch was ALREADY inline (calls onSwitch — caller owns the store swap),
> so the "workspace switch needs live state" deferral is untouched. Tests +6. NEXT: screen keyboard/decision models are
> now broadly covered — prefer a genuinely under-built §-section over thin helpers; Google-domain-auth after a REAL probe.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 123 files/1482 tests 0 · build 0 ~40.47s):**
> §10.13/§13.18 **Approval Card A/E/D keyboard decision, modeled.** `approvalModel.ts` projected the whole card
> (preview/consequence/remember/lifecycle/editable fields) + knew `APPROVE_LOCKOUT_MS=400`, but the §10.13 row "A, E, D
> (Approval Card focused) → Approve, Edit, Deny" was unmodeled. NEW `ApprovalKey` + `approvalKeyDecision(key)` (a→approve,
> e→edit, d→deny, case-insensitive, null else — pure key→intent, routed ONLY while a card is focused so no collision with
> `missionHotkey`) + `isApproveLocked(msSinceShown)` (§13.18 400ms lockout as a separate predicate — the resolver+guard
> split; "Edit only when editable" stays in `isEditable`). Direct analog of `contextModel.memoryKeyDecision`. Also
> barrelled inc-41's `stepTreeModel` (`export * from './stepTreeModel'` in `mission/index.ts`). Tests +2. COPY-FREE, locale
> parity N/A. Pure logic only — no approve/edit/deny mutation or focus wiring (ApprovalCard.tsx / run store, still to wire).
> NEXT: §10.13 "1 to 5 Live Surface switch view" ties to §10.4 streaming (deferred); custody keys deferred; prefer an
> UNBUILT/under-built PRD §-section, or a real honest wiring.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 123 files/1480 tests 0 · build 0 ~40.64s):**
> §10.13/§10.14 **Mission Control Step Track: ARIA-tree navigation, modeled.** `missionModel.missionHotkey` resolved the
> keyboard INTENT and `stepTrackModel.ts` rendered the track, but NOTHING resolved WHICH tree node focus lands on, nor the
> ARIA arrow pattern, nor Enter expand/collapse. PRD §10.13: "J·K next/prev step; Shift+J·Shift+K next/prev action; Enter on
> a step expand/collapse; L jump to live." PRD §10.14: "the Step Track is a `tree` … arrow keys follow the ARIA tree pattern."
> NEW `mission/stepTreeModel.ts` (DOM-free, deterministic): lightweight `StepTreeStep {id, actionIds[], expanded, live?}` input
> (caller adapts RunStore) + `StepTreeNode` (kind/stepId/stepIndex/hasChildren/expanded/level 1|2/live). `visibleStepTreeNodes`
> (every step + actions of EXPANDED steps, aria-levels); `stepIndexOfNode`; `moveStepFocus` (J/K, owning-step index, clamped,
> action→its step anchor, null→first/last); `moveActionFocus` (Shift+J/K over visible action nodes only, null past ends);
> `stepEnterAction` (expand/collapse/null on leaf-action-null); `toggleStepExpanded`; `liveStepId` (L); `stepTreeArrow` (§10.14
> ARIA pattern → discriminated {focus|expand|collapse}|null: Down/Up through visible nodes+clamp, Right expand-collapsed-else-
> focus-first-child, Left collapse-expanded-else-action→parent, null/unknown entry). +1 test file, +11 tests (net 1469→1480).
> COPY-FREE (node ids / discriminated results / enums → the .tsx owns wording → NO new user-facing string, locale parity N/A).
> Pure focus/expand-collapse logic only — no key-event wiring / focus ring / scroll-into-view / RunStore adapter (mission .tsx,
> still to build). Complements `missionHotkey` (intent) — this resolves the target node. App.tsx/AuthGate + Electron main
> untouched; not yet imported by any component (tree-shaken).
> NEXT: §11.2 Computer custody keys, domain-auth, §10.4 streaming, §7.4 shader, §12.8 sheet/toast still need real live state /
> probes → deferred; prefer an UNBUILT/under-built PRD §-section, or a real honest wiring.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 122 files/1469 tests 0 · build 0 ~41.99s):**
> §11.3 **Files & Context: keyboard resolver + multi-select / range / action-guards, modeled** (ONE increment — pt14 is
> a single PRD keyboard row over both sibling models). Neither `filesModel.ts` nor `contextModel.ts` had a resolver or
> selection model despite rich query/sort/menu/empty logic. PRD §11.3 pt14: "J·K move, Enter opens, Space quick look,
> Ctrl+Shift+A attaches the selection to the Composer, Delete excludes (Files) / deletes after confirmation (Context)."
> `filesModel.ts`: `FilesShortcut` + `matchFilesShortcut(key, ctrlOrMeta, shift=false)` (Ctrl+Shift+A→attach; j/k/arrows
> →down/up, Enter→open, Space→quick-look, Delete|Backspace→**exclude**); `flatFileOrder` (filtered+sorted ids),
> `moveFileSelection` (clamp+null-wrap), `toggleFileSelection`, `fileRangeIds` (Shift+click inclusive), `selectedFiles`
> (list-order), guards `canExcludeFile` (!excluded) + `canAttachFile` (!missing). `contextModel.ts`: `ContextShortcut` +
> `matchContextShortcut(...)` identical but Delete|Backspace→**delete** (deletes after confirm, not exclude); A/D stay
> in the existing `memoryKeyDecision` (nav resolver deliberately does not claim them — caller checks the proposed
> memory first); `flatContextOrder`/`moveContextSelection`/`toggleContextSelection`/`contextRangeIds`/`selectedContext`
> mirror the files helpers. COPY-FREE (enums/ids/booleans → the .tsx owns wording → NO new user-facing string, locale
> parity N/A). Tests net +8: resolver incl. Ctrl-wins + Ctrl+A-alone→null; flat + J/K clamp+null-wrap; toggle + range
> edges; selectedX list-order + exclude/attach guards; A/D kept separate from the nav resolver. Pure resolver/selection
> logic only — no key-event wiring / focus ring / attach·exclude·delete-with-confirm mutation / folder-scope-list nav /
> quick-look preview (those are the files/context .tsx, still to build). App.tsx/AuthGate + Electron main untouched.
> NEXT: §11.2 Computer keyboard is borderline (stop/pause/custody keys need real live custody state → deferred); prefer
> an UNBUILT/under-built PRD §-section next, or a real honest wiring.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 122 files/1461 tests 0 · build 0 ~40.04s):**
> §11.1 **Tasks: keyboard resolver + multi-select / view-cycle / layout-toggle / action-guards, modeled.** taskModel.ts
> had all its query/group/board/row logic but no resolver/selection model despite PRD §11.1 pt14 (the richest keyboard
> spec: J·K / Enter / Space / X / Shift+X / E / Ctrl+R / Ctrl+Shift+R / [ ] / V / Ctrl+F / Esc). NEW `toggleTaskLayout`
> (V), `TasksShortcut` + `matchTasksShortcut` (Ctrl+R→retry, Ctrl+Shift+R→re-run, Ctrl+F→filter; nav + x/Shift+X select
> + e→archive + [/]→prev/next-view + Esc→clear), `cycleTaskView` (wraps 6-view ring), `flatTaskOrder`/`moveTaskSelection`
> /`toggleTaskSelection`/`rangeTaskIds`/`selectedTasks`, guards `canArchiveTask`/`canRetryTask`/`canReRunTask`. COPY-FREE,
> locale parity N/A. Tests +6. Pure logic only — .tsx wiring still to build.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 122 files/1455 tests 0 · build 0 ~41.35s):**
> §11.5 **Skills: keyboard resolver + selection / class-jump / range helpers, modeled.** `skillsModel.ts` had only
> `SKILLS_SHORTCUTS` (labels), no logic, despite PRD §11.5 pt14/pt6. NEW discriminated `SkillsShortcut` +
> `matchSkillsShortcut(key, ctrlOrMeta, alt=false)` (Alt+Arrow→jump-class, Ctrl+7→open, Ctrl+Enter→insert-command,
> Ctrl+F→filter, j/k→down/up, Enter→open-detail, Space→toggle); `flatSkillOrder` (canonical class-grouped order, recent
> group display-only); `moveSkillSelection` (clamp); `jumpToClass` (prev/next populated class, clamped); `skillRangeIds`
> (Shift+click range). COPY-FREE, locale parity N/A. Tests +5. Pure logic only — .tsx wiring still to build.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 122 files/1450 tests 0 · build 0 ~40.25s):**
> §11.7 **Agents: delete-a-profile-in-use → reassignment plan, modeled.** PRD §11.7 pt6 (line 2030) had NO pure
> logic. `agentsModel.ts`: `ProfileUsageKind` (`workspace|automation|task`) + `PROFILE_USAGE_ORDER` + `ProfileUsage`;
> discriminated `ProfileDeletePlan` = `{blocked}` | `{confirm}` | `{reassign, usageCount, replacementIds,
> defaultReplacementId}`; `canDeleteProfile` (`!builtIn`); `planProfileDeletion(target, usages, allProfiles)` —
> built-in→blocked (wins over usage), unused→confirm, in-use→reassign (replacementIds = sortProfiles(every OTHER
> profile); default = General when it survives, else first remaining, else null); `usageCountsByKind`. COPY-FREE
> (dialog .tsx owns localised wording, locale parity N/A) — same pattern as §11.4 `planWorkspaceTaskMove`. Tests +5.
> Pure decision only — no delete mutation / re-pointing / reassignment UI. App.tsx/AuthGate + Electron main untouched.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 122 files/1445 tests 0 · build 0 ~40.83s):**
> §11.4 **Workspace switcher: drop-a-task-to-move decision + hover pre-fetch, modeled.** Re-reading PRD §11.4 end to
> end, two behaviours had NO pure logic: pt6 "dropping a task onto a workspace row moves the task (confirmation if it
> is running)" and pt18 "pre-fetch the first page of tasks after its switcher row has been hovered for 150 ms". Grep
> confirmed nothing in `workspaces/` or `tasks/` covered either. `workspacesModel.ts`: NEW `WorkspaceTaskMovePlan` =
> `'noop' | 'move' | 'confirm'` + pure `planWorkspaceTaskMove({fromWorkspaceId, toWorkspaceId, isRunning})` — same
> workspace → `noop`, a RUNNING task on a different workspace → `confirm` (pt6), else → `move`; deliberately COPY-FREE
> (returns a decision, not a dialog string, so the .tsx layer owns the localised wording → NO new user-facing string,
> locale parity genuinely N/A). NEW `WORKSPACE_HOVER_PREFETCH_MS = 150` (pt18). Tests net +4: noop when target==source
> (running + idle), confirm for a running move, move for an idle move, prefetch const === 150. Pure decision logic
> only — no drag-drop wiring / store transaction / confirmation UI (those are the switcher .tsx, still to build). NOT
> the deferred live workspace-SWITCH. App.tsx/AuthGate + Electron main untouched. NEXT: a switcher .tsx can call
> `planWorkspaceTaskMove` to gate a move; else more §11.x model-fidelity audits or an UNBUILT PRD §-section.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 122 files/1441 tests 0 · build 0 ~40.90s):**
> §12.2 **Workspace palette context line aligned to the PRD** — a fidelity fix on the just-indexed workspaces.
> Re-reading PRD §12.2's result-types table, the Workspace row's Context line is "Running and waiting counts", not the
> "N folders · residency" line the previous increment shipped (that was clock-free and honest, but the wrong facts).
> `workspacesModel.ts`: NEW exported `workspaceActivityLine(ws)` — CLOCK-FREE "N running · N waiting" with either half
> dropped at 0 and "Idle" when both are 0 (never an empty line), mirroring the existing `switcherRowAccessibleName`
> wording and the automations `triggerSentence` clock-free discipline. `paletteCommands.ts`: `paletteWorkspaceItems`
> swapped `folderCountLabel` → `workspaceActivityLine`, subtitle now `workspaceActivityLine(w)` ("2 running · 1
> waiting" / "Idle"); keywords + `resolvePaletteResult(id,'workspace')` → `{kind:'navigate', screen:'workspaces'}`
> unchanged. Tests net +1: `workspacesModel.test.ts` asserts '2 running · 1 waiting' / '3 running' / '4 waiting' /
> 'Idle'; `paletteCommands.test.ts` fixtures carry running/waiting counts, subtitle asserted as the literal and
> cross-checked against `workspaceActivityLine(...)`, with items[1] → 'Idle'. No NEW user-facing strings ("running"/
> "waiting"/"Idle" match the PRD table + existing accessible-name wording) → locale parity N/A. Still honest
> NAVIGATION to the Workspaces overview (NOT the deferred workspace-SWITCH, Ctrl+Shift+1-8). App.tsx/AuthGate +
> Electron main untouched. NEXT: palette universal search is now feature-complete AND PRD-faithful for indexing +
> context lines + activation; remaining palette-adjacent gaps are the §12.2 Ctrl+Enter ALTERNATE actions
> (`paletteAlternateLabel` still all null — each needs a real second action) and per-screen §12.3 Suggested relevance;
> else an UNBUILT PRD §-section or deeper Stage/Inspector interactivity.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 122 files/1440 tests 0 · build 0 ~41.18s):**
> §12.2 **Workspaces indexed in the command palette — the LAST un-indexed result type is gone, universal search is
> COMPLETE.** The `'workspace'` result type, its "Workspaces" group (GROUP_LABEL) and its slot in RESULT_GROUP_ORDER
> all already existed, but the shell never projected `FIXTURE_WORKSPACES`, so the group was always empty and a
> workspace result resolved to a dead `{kind:'none'}`. `paletteCommands.ts`: NEW `paletteWorkspaceItems(workspaces)`
> projects each as a `'workspace'` SearchItem — title = name, subtitle = `"${folderCountLabel} · ${residency}"`
> ("3 folders · On-device"), CLOCK-FREE on purpose (NOT `switcherSubtitle`, whose relative "last active" tail would
> freeze in a memoized index — same rule automations follow with `triggerSentence`), keywords = [residency, default
> agent, default model]; `resolvePaletteResult(id,'workspace')` → `{kind:'navigate', screen:'workspaces'}` (reuses
> navigate, like file→'files' / context→'context', no new intent variant). `Shell.tsx`: `paletteItems` now spreads
> `...paletteWorkspaceItems(FIXTURE_WORKSPACES)` (fixture already imported for the mounted WorkspacesScreen); the
> existing navigate path handles activation → routes through the SAME Back/Forward NavHistory, no new activation
> case. This is honest NAVIGATION to the Workspaces overview, NOT the deferred workspace-SWITCH (Ctrl+Shift+1-8 stays
> deferred). Tests net +3: NEW `paletteWorkspaceItems` describe (one item per input; clock-free "N folders ·
> residency" subtitle + [residency, agent, model] keywords, singular "1 folder"); workspace → navigate 'workspaces';
> and the obsolete "resolves to none for types the shell does not act on" test (its list had emptied) REPLACED by a
> REGRESSION GUARD — "resolves every declared ResultType to a real (non-none) action" over all 11 types. No NEW
> user-facing strings → locale parity N/A. **MILESTONE: every declared §12.2 result type (action/task/file/skill/
> setting/agent/model/automation/context/workspace/ask) is now projected AND resolves to a real Shell action** —
> the guard test locks it in. App.tsx/AuthGate + Electron main untouched. NEXT: palette indexing/activation is
> feature-complete; remaining palette-adjacent gaps are the §12.2 Ctrl+Enter ALTERNATE actions (`paletteAlternateLabel`
> still all null — each needs a real second action) and per-screen §12.3 Suggested relevance for the new types; else
> an UNBUILT PRD §-section or deeper Stage/Inspector interactivity.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 122 files/1437 tests 0 · build 0 ~41.38s):**
> §12.2/§12.4 **Context indexed in the command palette** — the `@` scope is defined `scopeAllows('file', type) ===
> (type==='file' || type==='context')`, i.e. its "Files & Context" label ALREADY promised both, but the shell only
> projected FILES; Context items were never in the search index, so `@` surfaced files only, the "Context" group
> (already declared in GROUP_LABEL/RESULT_GROUP_ORDER) was always empty, and a `'context'` result resolved to a dead
> `{kind:'none'}`. `contextModel.ts` is rich (`ContextItem`, `CONTEXT_KIND_LABEL`, `contextScopeLabel`) and
> `FIXTURE_CONTEXT_ITEMS` already feeds the mounted ContextScreen, so projecting them is honest now. `paletteCommands.ts`:
> NEW `paletteContextItems(items)` projects each as a `'context'` SearchItem — title = item title, subtitle =
> `"${kindLabel} · ${scope}"` ("Instruction · This workspace" / "Memory · Pinned to <profile>", reads like the §11.3
> row), keywords = [kind, scope, +'Proposed' when proposed]; `resolvePaletteResult(id,'context')` →
> `{kind:'navigate', screen:'context'}` (NO new intent variant — reuses navigate, exactly like file→'files').
> `Shell.tsx`: `paletteItems` now spreads `...paletteContextItems(FIXTURE_CONTEXT_ITEMS)` after the file projection
> (fixture already imported for the mounted screen); the existing navigate activation path handles it → routes
> through the SAME Back/Forward-aware NavHistory, no new activation case. Tests +5 (one 'context' item per input;
> "kind · scope" subtitle + keywords for workspace scope; agent-profile "Pinned to <profile>" + Proposed keyword;
> scope tail matches §11.3 `contextScopeLabel`; context → navigate 'context'; the old "does not yet act on" list
> dropped 'context' → now just workspace). No NEW user-facing strings (titles/kind labels/scope line all reuse the
> model, English-only as before) → locale parity N/A. Activating a context item opens the Context SCREEN, not the
> item (no per-item route — honest best-effort, like a file result → Files screen). App.tsx/AuthGate + Electron main
> untouched. NEXT: only `'workspace'` remains an un-indexed result type (its honest target is workspace-SWITCH,
> borderline — Ctrl+Shift+1-8 is the matching §12.7 gap, both deferred); else an UNBUILT PRD §-section, or deeper
> Stage/Inspector interactivity wiring a real honest action.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 122 files/1432 tests 0 · build 0 ~40.90s):**
> §12.2/§12.4 **Settings indexed in the command palette** — the palette already declared the `'setting'` result
> type, the "Settings" group, AND the `:` scope prefix, but the shell never projected settings into the index, so
> `:appearance` showed an EMPTY group and activating a setting was a dead `{kind:'none'}` (and the model's
> `settingsPaletteEntries()` was exported-but-unused). Now that inc-31 makes `/settings/<section>` actually open a
> section, this is honest. `paletteCommands.ts`: `PaletteIntent` gains `{kind:'open-setting', section}`; NEW
> `paletteSettingItems()` projects every setting as a `'setting'` SearchItem (title = setting label, subtitle =
> section label, keywords = section label + slug so `:appearance` matches). The id encodes `section::key` because
> the key alone can't name the section (sound-cue keys live under 'notifications'); `resolvePaletteResult(id,
> 'setting')` splits it back and resolves via inc-31's `sectionFromParam` (→ 'general' on anything odd, `none` if
> the id has no `::`). `Shell.tsx`: `paletteItems` spreads `...paletteSettingItems()` and the activation switch
> gains `case 'open-setting': setPath(settingsPathForSection(intent.section))` — so setting rows navigate through
> the SAME Back/Forward-aware NavHistory. Tests +5 (project one typed item per entry with `::` id + correct
> title/subtitle/keywords, every id round-trips to a real declared section, open-setting for appearance/
> notifications, general-fallback for a bogus section, none for a delimiter-less id; the old "does not yet act on"
> list dropped 'setting' → now just context/workspace). No NEW user-facing strings (labels reuse the model, English
> -only as before) → locale parity N/A. Activating a setting opens its SECTION, not the individual control (no
> per-setting scroll wired — honest best-effort, like a file result → Files screen). App.tsx/AuthGate + Electron
> main untouched. NEXT: index Context + Workspaces (the last two 'none' result types — verify honest targets first);
> or an UNBUILT PRD §-section; or deeper Stage/Inspector interactivity.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 122 files/1427 tests 0 · build 0 ~40.92s):**
> §11.9 **Settings section ↔ route sync** — the router already declared `/settings/:section` (parseRoute/buildPath
> round-trip it) and SettingsScreen already had a 12-section list + dropdown + arrow-key nav, but they were NEVER
> connected: Shell mounted a bare `<SettingsScreen />`, so deep-linking `/settings/appearance` opened General and
> picking a section never touched the route (so inc-30 Back/Forward had nothing to traverse for Settings). NEW pure
> `settings/settingsSectionRoute.ts`: `sectionFromParam(param|undefined)→SettingsSection` (valid slug else `'general'`
> fallback) and `settingsPathForSection(section)` → `'general'`→ param-free `/settings` (so it doesn't mint a duplicate
> history entry vs. where Ctrl+, lands), every other section → `/settings/<section>` via the real `buildPath` (a true
> inverse of parseRoute). `SettingsScreen.tsx`: props gain `initialSection` + `onNavigateSection`; state seeds from
> `initialSection ?? 'general'`, a `useEffect` re-selects on route change (Back/Forward), and a new `selectSection`
> helper (setSection + onNavigateSection) now backs all three entry points (nav click, dropdown, ArrowUp/Down).
> `Shell.tsx` settings case mounts `initialSection={sectionFromParam(parsed.params['section'])}` +
> `onNavigateSection={(s)=>setPath(settingsPathForSection(s))}`. Loop-safe: navPush no-ops the current path (same ref,
> no re-render) and the route→state effect only re-sets the already-selected value. Tests +5 (settingsSectionRoute NEW:
> every real slug, junk→general, path mapping + a real-parseRoute round-trip for all 12 sections). No NEW user-facing
> strings (section labels already English-only in the model) → locale parity N/A. App.tsx/AuthGate + Electron main
> untouched. NEXT: verify the palette's `settingsPaletteEntries` now navigate to their sections; or an UNBUILT PRD
> §-section; or deeper Stage/Inspector interactivity.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 121 files/1422 tests 0 · build 0 ~40.89s):**
> §12.7 **Back / Forward route history** (Alt+Left / Alt+Right; macOS Cmd+[ / Cmd+]) now WIRED — the Navigation-map
> "Back, forward" row that had no backing (the shell kept `path` as a lone `useState<string>`, so there was nothing
> to go back to). NEW pure `shell/navHistoryModel.ts`: a browser-style linear history — `NavHistory {entries,index}`,
> `initNavHistory`, `navCurrent`, `navPush` (no-op same-ref on the current path; else truncates the forward stack,
> appends, caps at 100 oldest-drops), `navBack`/`navForward` (clamp at the ends → SAME reference, so a functional
> setState is a genuine no-op). `shell/shellShortcutModel.ts`: `ShortcutIntent` gains `{kind:'nav-back'}` +
> `{kind:'nav-forward'}`; `resolveShortcut` maps **Alt+Left/Right** (the only Alt-held chord it honours — every other
> Alt combo still → null) and **Ctrl+[ / Ctrl+]** (macOS Cmd+[/] folded to ctrl). `Shell.tsx`: `path` is now a
> `NavHistory` (`path = navCurrent(navHistory)`); `setPath` became a `useCallback` wrapper preserving its EXACT prior
> signature (string OR `(prev)=>next` updater) by pushing onto history, so ALL ~15 existing navigation call sites are
> unchanged — every Rail click / palette activation / breadcrumb hop / Ctrl+J jump / Spine segment now records into
> the shared trail. Keydown switch gains nav-back/nav-forward (inline `setNavHistory`, stable setter → no new dep);
> the `isTypingTarget` guard keeps Alt+Left from firing while typing. Tests +13 (navHistoryModel NEW +10: seed, push
> append/no-op/re-push/forward-truncation/100-cap, back+forward walk + clamp-both-ends-same-ref + push-after-back;
> shellShortcutModel +3: Alt+arrows, Ctrl+[/], null with extra modifier or bare arrow). Keyboard-only (§4.3 Top Chrome
> specifies no back/forward buttons — a follow-up could add them bound to the same navBack/navForward). Palette engine
> unchanged; App.tsx/AuthGate + Electron main untouched. NEXT: an UNBUILT PRD §-section, or deeper Stage/Inspector
> interactivity wiring a real action.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 120 files/1409 tests 0 · build 0 ~41.01s):**
> §12.7 **Ctrl+L (Focus the Composer) + Ctrl+J (jump to the next needs-you task)** now WIRED — two registry-advertised
> shortcuts (`nav.focusComposer`, `nav.needsYou`) the global resolver had never mapped are now live and honest.
> `shell/shellShortcutModel.ts`: `ShortcutIntent` gains `{ kind:'jump-needs-you' }`; `resolveShortcut` maps plain-Ctrl
> **Ctrl+L → {navigate,'command'}** (surfaces the Composer, same honest target as Ctrl+N) and **Ctrl+J → {jump-needs-you}**
> (both case-insensitive; null with Shift/Alt held). `shell/shellChromeModel.ts` gains pure `nextNeedsYouTaskId(tasks,
> currentTaskId?)` — the NEXT needs-you task id after the open one (cyclic, wraps), the FIRST when the open task isn't
> needs-you/null, null when nothing needs you (→ Ctrl+J is a no-op, never a false jump). `Shell.tsx`'s global-keydown
> intent handler became a `switch` over navigate/toggle-focus-mode/jump-needs-you; jump uses the `setPath` UPDATER
> (reads the freshest route via `parseRoute(prev)` so repeated presses ADVANCE with no stale closure) →
> `buildPath('task',{taskId})`, prev unchanged when there's no target. Tests +6 (shellShortcutModel +3: Ctrl+L/Ctrl+J
> case-insensitive, null w/ Shift/Alt; shellChromeModel +3: fixture lone t-docs, null-when-none, cyclic wrap + first).
> §12.7 shell-performable global-shortcut coverage is now COMPLETE for honest targets (run controls/zoom/workspace-switch
> /§12.8 sheet stay honestly unwired). Palette engine unchanged; App.tsx/AuthGate + Electron main untouched. NEXT:
> advance to an UNBUILT PRD §-section (scan for highest value), or deeper Stage/Inspector interactivity wiring a real action.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 120 files/1403 tests 0 · build 0 ~41.00s):**
> §12.3 empty-query **"line of prefix hints"** now RENDERED — the palette empty query is COMPLETE (Recent + Suggested
> + prefix hints). A discoverability row under Recent/Suggested names each leading-character scope from the engine's
> own `SCOPE_PREFIXES` (`> Actions  # Tasks  @ Files & Context  / Skills  : Settings  ? Shortcuts`). `paletteNav.ts`
> gained pure `shouldShowPrefixHints(query, scope)` = `scope == null && query.trim() === ''` (hints show ONLY on the
> empty, unscoped query — typing or scoping hides them). `Palette.tsx` renders the row between the results listbox and
> the footer (aria-hidden, NOT a listbox option since it's informational), mapping SCOPE_PREFIXES → a mono keycap +
> label per scope; `palette.css` +3 rules (`.ap-palette-prefix-hints/-hint/-key`, established tokens only). Ctrl+P
> ('go') / Ctrl+Shift+P ('action') scoped opens correctly suppress it; plain Ctrl+K shows it. `paletteNav.test.ts` +1
> test. The command palette (§12) is now feature-complete for what the additive shell can honestly back: §12.2 context
> line + §12.2 Ctrl+Enter footer are PRD-honest, §12.3 empty query is Recent + Suggested + prefix hints, universal
> search indexes all six entity types, scopes work. Palette engine now has 3 additive optional seams total
> (`alternateFor` prop, `footerHints` 3rd arg, `shouldShowPrefixHints`) — no behavior change for any existing caller;
> App.tsx/AuthGate + Electron main untouched. NEXT: advance to an UNBUILT PRD §-section (scan for highest value).
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 120 files/1402 tests 0 · build 0 ~40.69s):**
> §12.2 **Ctrl+Enter (ALTERNATE action) made HONEST** — the palette footer no longer advertises an alternate the
> additive shell can't perform. The engine already showed "Ctrl+Enter · Open in new window / Run now / Insert command
> / Use for next task / Attach to Composer …" AND passed the modifier to `onActivate(id, alternate)`, but `Shell.tsx`
> DROPPED the flag, so Ctrl+Enter silently did the PRIMARY action while the footer PROMISED a different one (a lie —
> the exact thing this session forbids). Since the additive shell can perform NONE of the §12.2 alternates (no 2nd
> window, no live Composer, no run engine), the fix STOPS ADVERTISING them and lets Ctrl+Enter fall through to the
> primary action (never a broken no-op). `shell/paletteCommands.ts` gained pure `paletteAlternateLabel(type): string
> | null` (backed by an empty `ALTERNATE_PERFORMABLE` map → null for every type today → footer drops the hint; the
> single seam to add a real label when the shell can honestly perform that alternate). `palette/paletteNav.ts`
> `footerHints` gained an OPTIONAL 3rd arg `altLabel?` (undefined = exact legacy 5-hint row; null/'' = drop the
> Ctrl+Enter hint; string = advertise it) — backward-compatible, legacy tests untouched. `palette/Palette.tsx` gained
> an OPTIONAL `alternateFor?: (result) => string | null` prop (no existing caller passes it → legacy footer
> unchanged). `Shell.tsx` passes `alternateFor={(r) => paletteAlternateLabel(r.type)}`. Tests: paletteNav +2 (null/''
> drops the hint; string used verbatim), paletteCommands +1 (every ResultType → null). Result: the palette footer now
> shows move/open/scope/close with NO false Ctrl+Enter promise, and Ctrl+Enter still opens. §12.2 context line + §12.2
> Ctrl+Enter footer are now BOTH PRD-honest. Palette engine gained 2 additive optional seams only (still no behavior
> change for any existing caller); App.tsx/AuthGate + Electron main untouched. REMAINING §12.3 gap unchanged: the
> empty-query "line of prefix hints" (presentational — additive Palette.tsx empty-state slot + css).
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 120 files/1399 tests 0 · build 0 ~40.78s):**
> §12.3 empty-query **Suggested** list made SCREEN-AWARE + honesty-filtered (was a hardcoded global 4-command
> constant). `shell/paletteCommands.ts` gained `paletteSuggestions(screen, limit = GROUP_PAGE_SIZE): string[]`:
> a per-screen relevance table (`SCREEN_SUGGESTED`) most-relevant-first, then a universal backstop
> (`UNIVERSAL_SUGGESTED = [run.new, go.command, go.tasks, go.settings]`) — then it drops the current screen's own
> `go.${screen}` (never suggest navigating where you already are; only fires on list/home screens, not detail
> routes), de-dupes order-preserving, and FILTERS to ids the additive shell can honestly perform
> (`resolvePaletteCommand(id).kind !== 'none'`) so no dead row is ever promoted, capped at `limit`. The run screen's
> PRD Mission-Control set (Pause/Stop/Take over) is listed but filters OUT in the additive shell (leaving the nav
> backstop) — honest, and auto-surfaces if live-run control is ever wired. `Shell.tsx` drops the `PALETTE_SUGGESTED`
> constant, adds `const paletteSuggested = useMemo(() => paletteSuggestions(screen), [screen])`, and feeds it to
> `searchPalette({ suggested: paletteSuggested })` (added to the deps). `paletteCommands.test.ts` +5 tests
> (every screen non-empty/≤5/deduped/all-honest/never its own go-command; run filters Mission-Control controls yet
> keeps go.tasks+run.new; a detail route keeps go.tasks; limit honoured). §12.3 empty query is now Recent (real
> usage) + Suggested (screen-aware). REMAINING §12.3 gap: the "line of prefix hints" under the empty query
> (presentational — Palette.tsx/paletteNav + css). Palette engine reused UNMODIFIED; App.tsx/AuthGate + Electron
> main untouched.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 120 files/1394 tests 0 · build 0 ~40.77s):**
> §12.2 Task context line made PRD-faithful — "workspace · relative-time" (was "workspace · state").
> `shell/paletteCommands.ts` `paletteTaskItems` now takes `(tasks, nowMs)` and builds its subtitle as
> `t.workspaceName ? \`${workspaceName} · ${when}\` : when`, where `when = formatRelativeTime(taskTimestamp(t), nowMs)`
> ("2m ago" / "just now" / future→"scheduled" / date). State stays SEARCHABLE via keywords (`[state, workspace?,
> model?]`) — only the visible secondary line changed, so §12.2 Task → "Workspace/relative time" is now honoured
> exactly. Stays PURE: nowMs is passed in (no `Date.now` in the bridge), so node tests pass a fixed NOW and the label
> is deterministic. `Shell.tsx` passes `FIXTURE_NOW` — the SAME fixed clock `TasksScreen` renders with and that
> `FIXTURE_TASKS` are anchored to — so the palette's relative labels match the Tasks screen and read sensibly (no
> wall-clock-vs-fixture drift, no index-memo freeze). `paletteCommands.test.ts` `paletteTaskItems` describe rebuilt
> with explicit timestamps (NOW−2m → "2m ago", future → "scheduled", NOW → "just now"); paletteContextLine passthrough
> updated to the new task subtitle. No net test delta (rebuilt, not added — 1394 unchanged). **MILESTONE: all six
> §12.2 context lines the shell owns are now PRD-table-faithful** (Action→Section, Task→workspace·relative-time,
> File→Folder, Skill→Class, Agent→Default mode, Model→Residency/placement, Automation→trigger sentence, Ask→fixed
> reassurance). Palette engine reused UNMODIFIED; App.tsx/AuthGate + Electron main untouched.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 120 files/1394 tests 0 · build 0 ~40.78s):**
> §12.2 palette universal search extended to AUTOMATIONS + automation detail route made param-aware.
> `shell/paletteCommands.ts` gained `paletteAutomationItems(automations)` (pure: → 'automation' SearchItems — id =
> a.id, title = name || "Untitled automation", subtitle = `triggerSentence(a.trigger)` [deterministic, no clock —
> the relative "Next run" label would freeze in a memoized index], keywords = [`TRIGGER_LABEL[kind]`,
> Enabled|Disabled, 'Autopilot' if autopilot]) and a new `open-automation` PaletteIntent variant;
> `resolvePaletteResult` now routes type 'automation' → `{open-automation, automationId}` (removed from the {none}
> set). `Shell.tsx` adds `...paletteAutomationItems(FIXTURE_AUTOMATIONS)` to the combined index, an `open-automation`
> case → `setPath(buildPath('automation', {id}))`, and makes the `automation` Stage case pick the entity by route
> param (`FIXTURE_AUTOMATIONS.find(a => a.id === params.id)`, FIXTURE_AUTOMATION fallback) instead of always
> rendering FIXTURE_AUTOMATION — the honesty fix, matching inc-22/23. `screenFixtures.ts` supplies deterministic
> `FIXTURE_AUTOMATIONS = sampleAutomations(FIXTURE_NOW)` (stable ids). No dedicated automation scope prefix exists,
> so automations surface in UNSCOPED universal search grouped under 'Automations' (honest — no fake scope). +5 tests
> (1389→1394; file count 120 unchanged). Palette engine reused UNMODIFIED; App.tsx/AuthGate + Electron main untouched.
> **EARLIER STILL this session (R4-VERIFIED — tsc 0 · vitest 120 files/1389 tests 0 · build 0 ~40.98s):**
> §12.2 palette universal search extended to MODELS + model detail route made param-aware. `shell/paletteCommands.ts`
> gained `paletteModelItems(models, providers)` (pure: → 'model' SearchItems — id = `${providerId}/${id}` [carries
> both route params], title = name, subtitle = residency label [+ ` · ${placementBadgeLabel}` for a local model],
> keywords = [residency, provider name if known, quant if set]) and a new `open-model` PaletteIntent variant;
> `resolvePaletteResult` now routes type 'model' → splits the id at the first '/' (guards malformed ids → {none}) →
> `{open-model, providerId, modelId}` (removed from the {none} set). `Shell.tsx` adds
> `...paletteModelItems(FIXTURE_MODELS, FIXTURE_PROVIDERS)` to the combined index, an `open-model` case →
> `setPath(buildPath('model', {providerId, modelId}))`, and makes the `model` Stage case pick the entity by BOTH
> route params (`FIXTURE_MODELS.find(m => m.providerId===… && m.id===…)`, provider derived from the selection) — the
> honesty fix, matching inc-22's skill/agent one — instead of always rendering FIXTURE_MODEL_DETAIL (dropped the
> now-unused FIXTURE_MODEL_DETAIL_PROVIDER import). No dedicated model scope prefix exists, so models surface in
> UNSCOPED universal search grouped under 'Models' (honest — no fake scope invented). +5 tests (1384→1389; file
> count 120 unchanged). Palette engine reused UNMODIFIED; App.tsx/AuthGate + Electron main untouched.
> **AND EARLIER this session (R4-VERIFIED — tsc 0 · vitest 120 files/1384 tests 0 · build 0 ~41.05s):**
> §12.2 palette universal search extended to AGENTS + skill/agent detail routes made param-aware.
> `shell/paletteCommands.ts` gained `paletteAgentItems(profiles)` (pure: → 'agent' SearchItems — title = name,
> subtitle = `${modeChipLabel(defaultMode)} mode` [the §12.2 Agent Default-mode context line, surfaced via the
> `paletteContextLine` subtitle fallback], keywords = [mode, 'Built-in' when builtIn]) and a new `open-agent`
> PaletteIntent variant; `resolvePaletteResult` now routes type 'agent' → `{open-agent, profileId}` (removed from
> the {none} set). `Shell.tsx` adds `...paletteAgentItems(BUILTIN_PROFILES)` to the combined index, an `open-agent`
> case → `setPath(buildPath('agent', {profileId}))`, and — the honesty fix — the `skill` + `agent` Stage cases now
> pick the entity by route param (`FIXTURE_SKILLS.find(s => s.id === params.skillId)` / `BUILTIN_PROFILES.find(...)`,
> fixture fallback) instead of always rendering FIXTURE_SKILL_DETAIL / FIXTURE_AGENT_PROFILE, so activating a
> specific skill/agent shows THAT one (this fixes an inc-21 defect where every skill opened the same fixture).
> +3 tests (1381→1384; file count 120 unchanged). App.tsx/AuthGate + Electron main untouched.
> **AND EARLIER STILL this session (R4-VERIFIED — tsc 0 · vitest 120 files/1381 tests 0 · build 0 ~41.0s):**
> §12.2 palette universal search extended to SKILLS. `shell/paletteCommands.ts` gained `paletteSkillItems(skills)`
> (pure: → 'skill' SearchItems — title = name, subtitle = `CAPABILITY_CLASS_LABEL[className]` [the §12.2 Class
> context line, surfaced via the existing `paletteContextLine` subtitle fallback], keywords = [class label,
> slashCommand]) and a new `open-skill` PaletteIntent variant; `resolvePaletteResult` now routes type 'skill' →
> `{open-skill, skillId}` (removed from the {none} set). `Shell.tsx` adds `...paletteSkillItems(FIXTURE_SKILLS)`
> to the combined index and an `open-skill` case → `setPath(buildPath('skill', {skillId}))`. The palette engine's
> pre-existing `/` Skills scope + 'skill' ResultType/GROUP are reused UNMODIFIED (they had no items to find
> before). +3 tests (1378→1381; file count 120 unchanged). App.tsx/AuthGate + Electron main untouched.
> **AND BEFORE this session (R4-VERIFIED — tsc 0 · vitest 120 files/1378 tests 0 · build 0 ~40.9s):**
> §12.2 palette CONTEXT LINE wired through the `contextFor` seam. `shell/paletteCommands.ts` gained
> `paletteContextLine(result)` (pure/DOM-free: action → its `COMMAND_SECTION_LABEL[section]`, unknown action id →
> its subtitle; ask → the exported `ASK_CONTEXT_LINE` = "Ask mode: changes nothing"; task/file/any other →
> `result.subtitle`, so the inc-19 `workspace · state` + folder subtitles surface as the honest secondary line).
> `Shell.tsx` now passes `contextFor={paletteContextLine}` to `<Palette>` (right after `windowWidth`) — the
> KEY fix: Palette.tsx renders the §12.2 context line ONLY from the `contextFor` prop (line 107 `contextFor?.(r)`),
> never from `result.subtitle` directly, so action rows were rendering with no Section label until now. +5 tests
> (1373→1378; file count 120 unchanged — paletteCommands.test.ts already existed). Palette engine reused UNMODIFIED.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 120 files/1373 tests 0 · build 0 ~41.5s):**
> §12.2 palette universal search (tasks + files) + Ctrl+P/Ctrl+Shift+P scoped opens. `shell/paletteCommands.ts`
> gained three pure functions: `paletteTaskItems(tasks)` (→ 'task' SearchItems: title, `workspace · state`
> subtitle, state/workspace/model keywords — model omitted when absent, bare state when no workspace),
> `paletteFileItems(filesByFolder, folders)` (→ 'file' SearchItems: `name.ext` title [name only when no ext],
> folder-name subtitle, kind+ext keywords — empty folders skipped, a file whose folder isn't in scope gets no
> subtitle), and `resolvePaletteResult(id, type)` (task → `{open-task, taskId}`; file → navigate 'files';
> action **and** ask → delegate to `resolvePaletteCommand` [so the Ask SXCLAW row still routes to the composer];
> everything else → `{none}`). `Shell.tsx` now builds a COMBINED palette index (`paletteSearchItems()` +
> `paletteTaskItems(FIXTURE_TASKS)` + `paletteFileItems(FIXTURE_FILES_BY_FOLDER, FIXTURE_FOLDERS)`), and
> `activatePaletteCommand` is type-aware — it looks the activated id up in `paletteResults.flat`, routes it
> through `resolvePaletteResult`, and gained an `open-task` case → `setPath(buildPath('task', {taskId}))`; its
> Ctrl+P/Ctrl+Shift+P keydown opens the palette scoped 'go'/'action'. Honest: an empty 'go' palette shows nothing
> until you type (Recent/Suggested are action ids, filtered by `scopeAllows('go')`), and files route to the Files
> LIST (no per-file route in routerModel). +10 tests (1363→1373; file count 120 unchanged — paletteCommands.test.ts
> already existed). Palette engine under `palette/` reused UNMODIFIED.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 120 files/1363 tests 0 · build 0 ~41.6s):**
> §12.3 palette live-context boost. NEW pure/DOM-free `shell/paletteContextModel.ts`: `derivePaletteContext({
> screen, runningCount, custodyEngaged})` → the single `PaletteContext` searchPalette boosts by (its
> contextMultiplier takes exactly one), by urgency: custody engaged → `run-custody`, else a running run →
> `run-live`, else the Command screen → `composer-focused`, else a collection screen (tasks/files/context/
> automations/skills/agents/models/workspaces) → `list-focused`, else `null` (no boost → ranking untouched, an
> honest no-op). Wired into `Shell.tsx`'s paletteResults (`context: paletteContext`), derived via useMemo from
> the SAME FIXTURE_TASKS + FIXTURE_CUSTODY the chrome reads (`screen` the only reactive dep). +6 tests (1357→
> 1363, +1 file). Palette engine under `palette/` reused UNMODIFIED.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 119 files/1357 tests 0 · build 0 ~41.2s):**
> §12.7 global keyboard shortcuts (navigation the shell owns). NEW pure/DOM-free `shell/shellShortcutModel.ts`:
> `resolveShortcut(chord)` maps a normalized `KeyChord` (key + ctrl/shift/alt, caller folds macOS Cmd→ctrl) to a
> `ShortcutIntent` — Ctrl+1–9 → the nine Rail screens (Command…Models, Rail order), Ctrl+, → Settings, Ctrl+N →
> new task (Command Center), Ctrl+Shift+F → Focus mode, Ctrl+Shift+W → Workspaces — else `null` to fall through.
> Ctrl+K/B and Ctrl+Alt+I return null (owned by Shell's own handlers, no double-fire); unowned chords (run
> controls, zoom, Ctrl+Shift+1–8 workspace-switch) return null (never faked). Wired into `Shell.tsx`'s global
> keydown as a fallback after Ctrl+K/B, guarded by `!isTypingTarget`. +9 tests (1348→1357). (Native menu
> accelerators for Ctrl+N/Ctrl+Shift+W live in the main process — out of scope; renderer preventDefault only.)
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 118 files/1348 tests 0 · build 0 ~41.7s):**
> Palette usage store — real Recent + frecency (§12.3). NEW pure/DOM-free `shell/paletteUsageModel.ts`:
> `recordUsage(log,id,at,cap=200)` (newest-last, capped, drops empty-id/non-finite events), `recentIds(log,
> limit=8)` (most-recent-first, de-duped from the newest end), `usageStats(log)` → `Record<id,UsageStat>`
> (count + latest `at`) — the exact shape `searchPalette` decays with its 14-day half-life. `Shell.tsx` now
> keeps an in-session `paletteUsage` log: every activation that resolves to a REAL action (kind≠`none`) is
> recorded with `Date.now()`, and the log projects into the palette's `stats` (frecency ranking) + empty-state
> `recent` list; `paletteNow` is captured at open so decay is live yet stable while open. No-op (`{none}`)
> commands are NOT recorded (honest Recent). Local-only, never persisted (§12.5). +7 tests (1341→1348).
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 117 files/1341 tests 0 · build 0 ~41.3s):**
> Command palette OVERLAY wired into the shell (§12.1). `shell/Shell.tsx` now mounts the controlled `<Palette>`
> (from `palette/`, reused UNMODIFIED) inside `ap-shell-root`. Ctrl+K and the TopChrome search trigger call
> `openPalette()` (resets query/scope/selection, opens); `searchPalette` ranks the `paletteSearchItems()`
> projection; activation runs `resolvePaletteCommand(id)` → the shell's own handlers (navigate
> `setPath(buildPath(screen))` / `setRailCollapsed` / `setInspectorOpen` / `setFocusMode` toggles, else close on
> `{none}`). Selection pinned via `pinSelection` across re-ranks; `.ap-palette-input` focused on open by a
> DOM-query effect (engine left unmodified); Escape/onClose close it. `chordFor` shows each command's keychord
> via `commandChord`. Curated `PALETTE_SUGGESTED` fills the empty state. No new tests (Shell.tsx is
> tsc/build-verified, not node-tested); count unchanged 1341.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 117 files/1341 tests 0 · build 0 ~41.2s):**
> Palette→Shell bridge (§12.2). The full palette engine already exists under `palette/` (`COMMAND_REGISTRY`,
> `searchPalette`, `Palette.tsx`) but nothing mapped an ACTIVATED command onto a shell action. NEW pure/DOM-free
> `shell/paletteCommands.ts`: `paletteSearchItems()` projects `COMMAND_REGISTRY` 1:1 → `SearchItem[]` (type
> `'action'`, keywords+boostOn preserved, undefined never emitted), and `resolvePaletteCommand(id)` →
> `PaletteIntent` (10 `go.*` → navigate; `run.new`+`ask:sxclaw` → command; `workspace.switcher` → workspaces;
> `layout.rail/inspector/focusMode` → toggles; everything else → `{none}`, no faked action). +7 tests
> (1334→1341). Reused the engine, did NOT duplicate it. (Now consumed by the overlay wiring above.)
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 116 files/1334 tests 0 · build 0 ~41.1s):**
> Router fix — section-less Settings route round-trips (§4.5). A real `vite-node` probe found
> `buildPath('settings')` emitted `/settings/`, which `parseRoute` couldn't match → it bounced to the
> Command Center, so the Rail's **Settings** destination navigated NOWHERE. `shell/routerModel.ts` — added a
> param-free `{ screen:'settings', parts:['settings'] }` PATTERN, and `buildPath` now picks the most-specific
> pattern whose every `:param` is supplied (non-empty), else the first. So `buildPath('settings')` →
> `/settings` (round-trips) and `buildPath('settings', {section:'privacy'})` → `/settings/privacy` (deep-link
> preserved). Other screens unaffected. +1 regression test (1333→1334).
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 116 files/1333 tests 0 · build 0 ~41.2s):**
> Top-Chrome Core agent-status from the task ledger + custody (§4.3). `shell/shellChromeModel.ts` +
> `agentStatusFromTasks(tasks, custody)` → `AgentStatusInput`: needs-you wins → `{state:'waiting', detail}`
> (lone task title else count), else running → `{state:'executing', detail}`, else a live custody session →
> `{state:'ready'}`, else `{state:'idle'}` — reusing `taskRunCounts` + `isCustodyEngaged`. `Shell.tsx` feeds
> `<TopChrome>` `agent`/`custody` from it (same source as the Rail Computer badge + Spine custody word → all
> three agree) + `onAgentStatusClick`→tasks. Replaced the `AGENT_IDLE`/`false` stubs — the Core now reads
> "Needs you: Draft release notes". +5 tests (18→23 in file; suite 1328→1333).
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 116 files/1328 tests 0 · build 0 ~41.4s):**
> Command surface (Ctrl+K) + TopChrome search/workspace triggers (§4.3). `shell/Shell.tsx` — added a
> Ctrl/Cmd+K branch to the global keydown effect (guarded `!alt`/`!shift`/`!isTypingTarget`, like Ctrl+B) →
> `setPath(buildPath('command'))`, and passed `<TopChrome>` `onOpenSearch`→command +
> `onOpenWorkspaceSwitcher`→workspaces. The advertised Ctrl+K hint is now truthful; the centred search
> trigger + workspace chip are live. Routes to CommandCenter (honest MVP — a full inline palette overlay is
> future work). Window controls stay native-overlay. No new tests (.tsx keychord/handler wiring gated by
> tsc+build); count unchanged (1328).
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 116 files/1328 tests 0 · build 0 ~41.2s):**
> Spine notification bell from the live toast store (§4.4). `shell/Shell.tsx` — swapped the boolean
> `hasToasts` `useSyncExternalStore` for a numeric `toastCount` (`getToasts().length`; `hasToasts =
> toastCount > 0` derived) and fed `<Spine>` `notificationCount={toastCount}` — replaced the faked `3`.
> Honest: 0 when quiet. Remaining Spine demo consts are just latency/cpu/gpu/mem/egress (genuine live
> telemetry, no fixture source). No new tests (.tsx live-store wiring, gated by tsc+build); count unchanged (1328).
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 116 files/1328 tests 0 · build 0 ~41.4s):**
> Spine segment navigation (§4.4). `shell/Shell.tsx` — the `<Spine>` now wires
> `onOpenWorkspaceSwitcher`/`onOpenModelSelector`/`onOpenComputer`/`onOpenRuns` to
> `setPath(buildPath('workspaces'|'models'|'computer'|'tasks'))`, matching the Rail's `onSelect`.
> privacy/resources/notifications/update left unwired on purpose (documented) — no honest destination screen
> exists yet. No new tests (.tsx wiring gated by tsc+build); count unchanged (1328).
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 116 files/1328 tests 0 · build 0 ~40.9s):**
> Spine custody + residency segments from real fixtures (§4.4). `shell/shellChromeModel.ts` —
> `activeWorkspaceChrome` now also returns `residency` (`WorkspaceResidency` 'on-device'→'local' /
> 'hybrid'→'hybrid' via `WS_RESIDENCY_TO_SPINE`). `Shell.tsx` feeds `<Spine>` `custody={FIXTURE_CUSTODY}` (same
> source as the Rail Computer badge → they agree) + `residency={wsChrome.residency}`. `egressBytes` stays its
> 0 default (honest for a local workspace); latency/cpu/gpu/mem/notifications stay labelled live-only demo
> consts. Updated the 4 workspace-chrome tests to assert residency (still 18).
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 116 files/1328 tests 0 · build 0 ~41.1s):**
> Workspace name + tint from the active workspace (§11.4). `shell/shellChromeModel.ts` +
> `activeWorkspaceChrome(workspaces, activeId)` → {name, tintVar}: find by id → `workspaceTintVar(ws.tint)`;
> falls back to `workspaces[0]`, then a neutral 'Workspace'/volt for an empty pool. `Shell.tsx` defaults
> `workspaceName`/`workspaceTint` from it (→ 'Core Platform' · `var(--tint-volt)`); explicit props still
> override. Replaced the `'Workspace'`/`'var(--volt-400)'` magic strings. +4 tests (18).
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 116 files/1324 tests 0 · build 0 ~41.2s):**
> Spine active-model segment from the model catalogue (§4.4/§11.6). `shell/shellChromeModel.ts` +
> `spineModelSegment(models, providers, roles)` → {providerLabel, modelName, status}: resolves the
> Reasoning-role primary model → its provider → maps `ProviderConnection`→`ModelStatus`; idle empty fallback
> when unresolved. `Shell.tsx` feeds the Spine from it (→ Anthropic · Opus 4.8 · connected, matching the
> Models screen); `latencyMs` stays a labelled demo const the fixtures can't honestly source. +5 tests (14).
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 116 files/1319 tests 0 · build 0 ~40.7s):**
> Top-Chrome breadcrumb trail (§4.5). NEW `shell/breadcrumbModel.ts` (PURE: `breadcrumbTrail(screen,
> labels, entityLabel?)` → [parent, entity] for a detail screen else a single crumb, entity falling back
> to the screen label when blank; `isNavigableCrumb` → true only for a params-free parent hop; `PARENT_SCREEN`
> map) + NEW `breadcrumbModel.test.ts` (5 node tests). `Shell.tsx` derives the trail from the parsed route +
> an `entityLabel` read from the SAME fixture the Stage renders, so `model`/`task`/… show
> `[Tasks › "Audit auth flow"]`; parent crumbs navigate up (`buildPath` guarded by `isNavigableCrumb`), the
> current leaf is a no-op. Top-level routes stay a single crumb.
> **EARLIER this session (R4-VERIFIED — tsc 0 · vitest 115 files/1314 tests 0 · build 0 ~41.0s):**
> Shell chrome derived from the task ledger (§4.2/§4.11). NEW `shell/shellChromeModel.ts` (PURE:
> `taskRunCounts`; `isCustodyEngaged`; `railBadges` omitting zero counts; `railTasks` openedAt=updatedAt) +
> NEW `shellChromeModel.test.ts` (9 node tests). `Shell.tsx` dropped the magic-number stubs — Rail
> badges/Recent + Spine `runsRunning`/`runsNeedsYou` all project `FIXTURE_TASKS` (+`FIXTURE_CUSTODY`), so
> the chrome matches the Tasks screen (1 running, 1 needs-you). Live telemetry the fixtures can't source
> (cpu/gpu/mem, latency, notifications, model status) stays a labelled demo const — honest, not faked.
> **EARLIER this session (R4-VERIFIED):** Task Summary screen (§10.10) — closed the last placeholder route
> (`task`). NEW `tasks/taskSummaryModel.ts` (PURE `isLiveRun` + `taskSummaryHeader`) + `TaskSummaryScreen.tsx`
> (header → `<CompletionSummary>` → [`<StepTrack>` | HONEST §10.4 Replay foundation] → `<Scrubber>`) +
> `.ap-task-summary*` CSS + `Shell.tsx` `task` case branches on `isLiveRun` + 5 node tests.
> Before that: Inspector content (§4.7/§4.8) — `shell/inspectorContentModel.ts` (PURE) +
> `shell/InspectorContent.tsx` + `ap-inspect-*` CSS + `FIXTURE_INSPECTOR_DATA` + 20 node tests. GOTCHA:
> `ModelEntry`/`Skill` residency are their OWN unions (NOT runtime `Residency`) → `humanize()`;
> `RESIDENCY_LABEL` is ledger-only. And before that: `command`→CommandCenter + `run`→MissionControl;
> `FIXTURE_RUN_STORE` = deterministic completed 48-event demo run; four singular DETAIL routes mounted.
> ⟶ NEXT: keep de-stubbing shell chrome from real deterministic data (Spine notification count, workspace
> tint from the active workspace fixture), richer per-screen fixtures, or the next PRD §-section.
> **THEN:** Sign-in-with-Google via domain sidhuop.dpdns.org → deep link axiom://auth-callback — but
> VERIFY DNS/apex-TLS + SMTP + email template with a REAL probe FIRST; PUBLIC Supabase config only
> (ref hbaeavvobiqxrdfbclkz); secrets → OS vault; profile data local-only; flip DOMAIN_AUTH_FLOWS_ENABLED
> only after verification. Details in memory.txt handoff section (G).
> **PRD % (estimate):** node-buildable surface ~90–95% done; remaining ~5–10% is mostly non-node QA
> (visual-regression, axe, real-GPU fps, NVDA/VoiceOver, studies) + deferred integration + the new auth.
> ADDITIVE only — live App.tsx untouched. Deferred/do-not-touch still bind: App.tsx/AuthGate mounting,
> §10.4 streaming, Electron main/GPU, Tier-A WebGL2 shader, shipping toast/ShortcutSheet/CODE-IDE.
> SOLO — no subagents/Workflow. Never print/commit secrets. §17 human/GPU/Electron/visual-regression
> ACs stay honestly 'pending'/'foundation'.

## SESSION
- Date: 2026-09-27. Mode: SOLO (xhigh reasoning). STANDING ORDER: do ALL work
  yourself — no subagents, no Workflow tool, no agent orchestration/forks, even under
  ultracode. (User: "dont use any type of external agents ... do it alone.")
- Owner: Siddharth. He is asleep; asked for a long autonomous build session and
  frequent state persistence. Do the work, do not wait for answers.

## THE REQUEST (this session, all sub-tasks)
1. **Model-calling bug (P1, functional showstopper):** "my ai model or users added
   models cant give reply to workspace as my app dont able to call models properly."
   The app must actually call models and stream replies in the workspace/agent view.
2. **Test-Connection + Settings (P1, "the main part"):** a dedicated, organized,
   working "test connection" feature and a real "edit settings" surface.
3. **Auth flows (P2) — REVERSAL of the previous session's removal:** user now says
   "my supabase is working so add otp verification too and change password as per
   email verification and my google oauth is working properly its an order to open it."
   → Re-enable Google sign-in, restore password-reset-via-email, add OTP/email
   verification UI. (Earlier the user had asked to REMOVE these; that is now reversed.)
4. **Model-selection UI + kill the "white background ugly" (P2/P3).**
5. **Profile customization area (P3) — "very very beautiful."**
6. **Background cache refresh every 5s + app stability (P4).**
7. **Full professional UI/UX per the PRD (P-ongoing):** the "Aperture" design
   language. IMPLEMENTATION DIRECTIVE (non-negotiable): do not redesign/simplify/
   water down; preserve UX + visual + interaction + animation fidelity; use the PRD
   color/token system; production quality, not a prototype. STICK TO THE PRD.
8. Keep `memory.txt` and this file updated; keep `workflow.txt` as the PRD build plan.

## STANDING CONSTRAINTS (still binding — do NOT violate)
- Do NOT replace/modify the Supabase project, OAuth config, auth domain, API keys,
  or working auth implementation. Do NOT modify DNS/Supabase/OAuth/app config unless
  a real test proves something is broken.
- Never expose/commit secrets (service_role, Google client secret, SMTP password,
  private keys). Only the PUBLIC publishable key may reach the browser. Never print
  secret values (variable names are fine).
- Never claim a test/build passed unless the command actually ran and you saw it pass.
- Auth: production URL https://sidhuop.dpdns.org ; deep link axiom://auth-callback.

## VERIFIED FACTS (as of this session — do not trust stale docs)
- Active Supabase project ref = `hbaeavvobiqxrdfbclkz` (from `.env`
  MAIN_VITE_SUPABASE_URL, verified). NOTE: `EMERGENCY.txt` says `bmdprpuehhalabhtndmf`
  — that is STALE/wrong; trust `.env`.
- Live auth settings read 2026-09-27 ~03:33: `mailer_autoconfirm=false`,
  `disable_signup=false`, email enabled, google enabled. So email confirmation is
  REQUIRED server-side; OTP/email flows need working SMTP to actually deliver.
- `apps/renderer/src/feature-flags.ts`: `DOMAIN_AUTH_FLOWS_ENABLED = false` currently
  (this gates Google + domain reset flows). `EMERGENCY.txt`/`PROMPPTWA.txt` say the
  domain + TLS + SMTP + Google are configured — VERIFY domain reachability before
  flipping the flag, then flip to true to satisfy request #3.
- The prior session removed OTP/reset/forgot/back UI from `AuthGate.tsx` and added
  locale key `authSignupSuccess` (en+hi). Typecheck + full test suite (2364 tests) +
  `npm run package` were all green; EXE `release\SXCLAW Setup 0.1.0.exe` was rebuilt.
  Request #3 REVERSES that removal — restore the flows.

## ARCHITECTURE (quick map)
- Electron + electron-vite. Renderer: `apps/renderer/src`. Main: `apps/desktop/src/main`.
  Preload: `apps/desktop/src/preload`. Shared: `packages/*`.
- Model calls run in MAIN via a shared `createModelAdapter` factory (used by main
  chat, computer-use, and the code AI dock). Providers/keys in `packages/providers`
  + providers-repository (BYOK + vault). SQLite settings store + `shell-preferences.ts`.
- A large "CODE-IDE" feature set (phases 0-15) is COMPLETE and gate-verified — do NOT
  rebuild it. See `memory.txt` build-status section.
- Gates: `npm run typecheck` (all workspaces), `npm test` (vitest, ~2364 tests),
  `npm run build`, `node scripts/redaction-gate.mjs`. Package: `npm run package`.

## CURRENT STATUS (live)
- [DONE + verified 2026-09-27 ~11:30] **M2 PRIMITIVES (§13) — solo, additive, `apps/renderer/src/primitives/`.**
  New folder parallel to `aperture/`, own `index.ts` barrel + `primitives.css` (wired into
  `main.tsx` after `aperture.css`). NO Radix / NO framer-motion — all custom accessible
  React + CSS; `lucide-react` icons; every class `ap-`-namespaced (legacy styles.css clash).
  - Increment 1 [DONE+verified]: 13.1 `interaction.ts`, 13.33 `Kbd.tsx`+`kbdModel.ts`,
    13.2 `Button.tsx`, 13.3 `IconButton.tsx`, 13.4 `TextField.tsx`+`fieldModel.ts` (+tests).
  - Increment 2 [DONE+verified 2026-09-27 ~09:53]: 13.15 Context menu (`menuModel.ts`
    +`menuModel.test.ts`+`Menu.tsx`: flip-placed glass surface, roving focus, submenus,
    type-ahead) and 13.16 `Select.tsx` (single / searchable-auto>10 / multi; field +
    toolbar-chip triggers; listbox reusing `.ap-menu`; volt-400 check / checkbox glyph).
    GATE: `tsc -p apps/renderer/tsconfig.json` → exit 0; `vitest run apps/renderer/src/
    primitives` → 29 pass / 4 files; `npm run build` → EXIT 0 (41.67s). R4 holds.
  - Increment 3 [DONE+verified 2026-09-27 ~10:06]: 13.17 Tabs (`tabsModel.ts`
    +`tabsModel.test.ts`+`Tabs.tsx`). Underline (36px, sliding 2px volt-400 bar via
    SpringValue+rAF, counts, More overflow dropdown) + Pill (24px, sliding surface.selected
    fill). Arrow/Home/End/Ctrl+Tab nav; light-panel activate-on-focus vs heavy Enter;
    tablist/tab/tabpanel ARIA. GATE: tsc 0; vitest 34 pass / 5 files; build EXIT 0 (41.65s).
  - Increment 4 [DONE+verified 2026-09-27 ~10:15]: 13.20 Progress (`progressModel.ts`
    +`progressModel.test.ts` 11 cases +`Progress.tsx`). Hairline (1px scaleX / 30% CSS sweep),
    Tick bar (12/24/48 ticks; one-at-a-time 80ms/20ms-stagger fades, >8 jump=140ms; states
    running volt-500/complete seal-400→text.tertiary@1.2s/paused neutral-300/failed red-400
    tick; indeterminate 3-tick travelling segment via travellingSegment+rAF), Dial (16/20px,
    stroke-dashoffset from 12 o'clock, spin when indeterminate). role=progressbar + aria-
    value*/aria-valuetext. GATE: tsc 0; vitest 45 pass / 6 files; build EXIT 0 (42.19s).
  - Increment 5 [DONE+verified 2026-09-27 ~10:24]: 13.21 Toast (`toastModel.ts`+`.test.ts`
    7 cases + `toastStore.ts` observable queue + `Toast.tsx` <Toaster/>+ToastCard). Glass
    cards bottom-right (fixed, 16px right, 16px above Spine), 360px, ≤3 visible newest-bottom;
    kind glyph seal/volt/amber/red; label.m title + body.s 2-line body + ≤2 ghost-s actions +
    xs close + draining 24-tick timeout bar (reuses .ap-tick + filledTicks). Timing info/success
    5s /+action 8s /warning 10s /error sticky; hover|focus in ANY toast pauses ALL timers.
    `toast.{info,success,warning,error,undo}` API. role=status|alert. In/out keyframes
    (out collapses max-height/margin ≈T22 shift). GATE: tsc 0; vitest 52 pass / 7 files;
    build EXIT 0 (41.94s).
  - Increment 6 [DONE+verified 2026-09-27 ~10:37]: 13.26 Modal (`modalModel.ts`+`.test.ts`
    + `Modal.tsx`). Radix-FREE glass dialog: createPortal to <body>, `.ap-modal-scrim` >
    `.ap-modal` (blur.l/radius.xl/shadow.e4, z.modal, max-h 80vh, sticky 52px header + scrolling
    body + 60px footer); widths s400/m520/l600/xl880; focus trap (FOCUSABLE_SELECTOR Tab-wrap +
    document focusin guard), initial focus first input→primary→Cancel(destructive); Esc closes
    unless blocking; scrim click closes only if !dirty else inline "Discard changes?" in footer;
    body-scroll lock + focus restore to opener; role dialog|alertdialog + aria-labelledby/
    describedby. `ConfirmDialog` (size s, alertdialog, destructive, Cancel + Danger, optional
    type-to-confirm word via `confirmWordMatches`). data-modal-primary/-cancel/-close drive
    focus targeting. GATE: tsc 0; vitest 58 pass / 8 files; build EXIT 0 (41.73s).
  - primitives.css tail anchor now `/* @APPEND-13.27 */`. NEXT increment: 13.27 Tooltip,
    then 13.28 Chips, 13.31 Toggle/checkbox/radio/slider, 13.32 Table, 13.34 EmptyState,
    13.35 ErrorPanel. (13.19 StateDot + 13.30 CustodyPill already in M4.)
  - Increment 7 [DONE+verified 2026-09-27 ~10:43]: 13.27 Tooltip (`tooltipModel.ts`+`.test.ts`
    7 cases + `Tooltip.tsx`). Radix-FREE non-interactive glass label portalled to <body>:
    `positionTooltip` picks side (top default, flips to opposite when it doesn't fit, clamps into
    viewport, no arrow, 6px gap); surface.overlay + 1px line.strong + radius.m + 6×8 pad + body.s
    text.primary + max-w 280px + z.tooltip + pointer-events:none. cloneElement composes trigger's
    handlers; show on hover (400ms) / focus (immediate), hide 80ms after leave/blur, Escape hides
    at once; aria-describedby wires trigger→tip; optional shortcut via small `<Kbd>` (8px gap).
    GATE: tsc 0; vitest 65 pass / 9 files; build EXIT 0 (41.95s).
  - primitives.css tail anchor now `/* @APPEND-13.28 */`. NEXT increment: 13.28 Chips,
    then 13.31 Toggle/checkbox/radio/slider, 13.32 Table, 13.34 EmptyState, 13.35 ErrorPanel.
  - Increment 8 [DONE+verified 2026-09-27 ~10:49]: 13.28 Chips (`chipModel.ts`+`.test.ts` 9
    cases + `Chip.tsx`). One `.ap-chip` shell, 4 variants: context (24px, glyph OR workspace
    tint dot [never removable], ellipsised label max 180px, IconButton-xs remove on hover/focus,
    Backspace/Delete removes focused chip), filter (24px toggle button, dashed "＋ Status"
    inactive → surface.selected "Status: Running ✕" active, aria-pressed), capability (20px
    static), mention (18px inline volt-200 token). is-adding (scale .9→1 160ms) / is-removing
    (fade+scale 120ms). `chipModel`: removeChipLabel, splitChipOverflow (+N split), focusAfterRemove.
    `ChipGroup` flex-wrap wrapper. DEFERRED: sibling-gap FLIP + "+N" popover (shell/Menu).
    GATE: tsc 0; vitest 74 pass / 10 files; build EXIT 0 (41.89s).
  - primitives.css tail anchor now `/* @APPEND-13.32 */`. NEXT increment: 13.32 Table,
    then 13.34 EmptyState, 13.35 ErrorPanel. (M2 skips 13.29 Scrubber [M6] + 13.30 Custody
    [done M4].)
    (13.19 StateDot + 13.30 CustodyPill already built in M4.) Then M3 Shell per §16.4.
  - Increment 9 [DONE+verified 2026-09-27 ~11:02]: 13.31 Toggle/Checkbox/Radio/Slider
    (`sliderModel.ts`+`.test.ts` + `Toggle.tsx`+`Checkbox.tsx`+`Radio.tsx`+`Slider.tsx`).
    Toggle (28×16 role=switch, thumb slides ink-300→volt-600). Checkbox (14×14 role=checkbox,
    24px hit via ::before inset -5px, SVG check with dash-in, indeterminate 8px dash,
    aria-checked mixed). Radio + RadioGroup (14px, 6px dot spring-scale 0→1, roving tabindex +
    arrow-key WAI-ARIA radiogroup wrapping over enabled options). Slider (4px track, volt-500
    fill, 14px neutral-100 thumb + shadow-e1, hover/drag halo, role=slider on thumb with
    aria-valuemin/max/now/text, keys arrows/PageUp-Down/Home-End via sliderModel, pointer drag,
    stepped ticks, optional editable 48px mono value field). `sliderModel` pure: clamp/snap/
    normalize/percent/keyToValue/valueFromPointer/ticks. GATE: tsc 0; vitest 90 pass / 11 files;
    build EXIT 0 (41.80s).
  - Increment 10 [DONE+verified 2026-09-27 ~11:14]: 13.32 Table (`tableModel.ts`+`.test.ts`
    15 cases + `Table.tsx`). Generic `Table<T>`. `tableModel` pure: cycleSort (unsorted/other→
    asc→desc→null), ariaSort, compareCells (numeric else localeCompare, nullish last), sortRows
    (STABLE, non-mutating), selectionSummary none/some/all, toggleSelection, toggleAll, clampColumnWidth
    (min 64), resizeColumn, shouldVirtualize (>60), virtualWindow (start/end/offsetTop/totalHeight +
    overscan 6). Table.tsx: sticky 32px thead (surface-stage, aria-sort, sorted col text-primary +
    12px arrow, sortable header = button→cycleSort); 4px col-resize handles (pointer drag, min 64,
    widths in state, colgroup <col> carries width); optional 32px checkbox column (tri-state header
    Checkbox → toggleAll; row toggleSelection; select-all spans ALL rows); cells truncate + native
    title tooltip; virtualisation past 60 rows via top/bottom spacer <tr> (native <table> semantics
    preserved); sort + selection each controlled-or-uncontrolled. interactive ⇒ role=grid + roving
    tabindex rows (Arrow/Home/End move w/ movedRef focus effect that scrolls a virtualised-out row
    into view, Space=select, Enter=onRowActivate). GATE: tsc 0; vitest 105 pass / 12 files; build
    EXIT 0 (41.59s). DEFERRED: full 2D per-cell grid arrow nav (cells hold own focusables → row-level
    nav chosen); per-table width persistence is a consumer concern.
  - Increment 11 [DONE+verified 2026-09-27 ~11:30]: 13.34 Empty State (`EmptyState.tsx`, no pure
    model) + 13.35 Error Panel (`errorPanelModel.ts`+`.test.ts` 9 cases + `ErrorPanel.tsx`).
    EmptyState: left-aligned column max-w 480, 20px screen glyph (text-tertiary), headline <p> 600
    13/20 text-primary, one line <p> 400 12/18 text-secondary, ONE Button (primary|secondary, size m)
    + optional Kbd(small) shortcut, up to 3 REAL suggestion rows (slice(0,3)) each <button> icon+label
    +trailing Kbd|hint; role=group only w/ aria-label; enters T1 (220ms ease.enter, 60ms delay;
    reduced=120ms opacity). errorPanelModel pure: errorRole(user→alert/system→status), RETRY_BACKOFF
    =[1,2,5,10], backoffDelay/canAutoRetry, retryCountdownLabel(ceil,clamp≥0,'Retrying in {s} s'),
    formatErrorDetails(labelled present-only lines), AutoRetryState + initAutoRetry/tickAutoRetry/
    retryFailed state machine (counting→firing→advance|stopped). ErrorPanel.tsx: surface-error-subtle
    box, 1px red-400@35%, radius-m, 12px pad; 16px red XCircle; title label.m; body body.s; actions
    Retry(secondary s)/fixAction/actions[]/Show-Hide details(ghost aria-expanded → <pre> mono code+
    msg+time+correlation-id + Copy details w/ 1.5s Copied swap, navigator.clipboard guarded)/Report;
    role=errorRole + aria-atomic false, countdown + details aria-live=off; autoRetry 1s setInterval
    drives tick, fires onRetry at 'firing' then retryFailed (optimistic; success unmounts+clears),
    manual Retry resets. Variants inline(32px row)/panel/blocking(.is-blocking 24px pad radius-l
    max-w520 centered, title 15/22). GATE: tsc 0; vitest **114 pass / 13 files**; build EXIT 0 (41.87s).
  - primitives.css tail anchor now `/* @APPEND-M3 */`.
  - ✅ **M2 PRIMITIVES MILESTONE COMPLETE** — 13.1-4, 13.15-17, 13.19(M4), 13.20-21, 13.26-28,
    13.30(M4), 13.31-35 all built + R4-verified. 13.29 Scrubber deferred to M6 per §16.4.
    NEXT MILESTONE: **M3 SHELL** per §16.4 — first read the still-unread PRD shell sections (§4
    IA/nav 408-543, §8 shell 1297+, per-screen §9-§15) to scope Rail / Top Chrome / Spine / Stage /
    reading column / command palette / workspace switcher / Readiness, then build additively with the
    R4 gate per increment and persist after each. Then M5-M10.

- [IN PROGRESS] **M3 SHELL (§8) — solo, additive, `apps/renderer/src/shell/`** (new folder, own
  `index.ts` barrel + `shell.css` imported in `main.tsx` after primitives.css). NOT wired into the
  live App.tsx/AuthGate (would be destructive). §16.4 scope: Electron main[DEFERRED like Custody M7 —
  do NOT touch live apps/desktop/src/main], Top Chrome, Rail, Stage, Inspector, Spine, routes, F6
  regions, splitters, T2/T3/T19; done when Shell works at 1180x720 and 2560x1440.
  - Increment A [DONE + verified 2026-09-27 ~11:53]: 4 pure node-tested models —
    `routerModel.ts` (parseRoute/buildPath/activeDestination/normalizeTaskView + sxclaw:// deep links),
    `layoutModel.ts` (stageMetrics §8.2 breakpoints, availableStageWidth, inspectorMustOverlay,
    MIN_WINDOW 1180x720 / MIN_STAGE 560 / RAIL_AUTOCOLLAPSE_BELOW 1280), `regionModel.ts` (REGION_ORDER +
    visibleRegions + nextRegion F6 wrap/skip-hidden), `splitterModel.ts` (clampSplit/snapSplit 8px/
    splitterKey/applySplitterKey invert; STEP 8 / COARSE 32) + 4 test files. `shell.css` (CSS-grid
    5-region frame, .is-focus, .is-inspector-overlay, T2/T3 keyframes, Stage light/lattice/scroll/grid
    layers, T1 route anim, .ap-split + readout, reduced-motion). `ShellFrame.tsx` (5-region grid,
    width→metrics→CSS vars + is-focus/is-inspector-overlay classes; RAIL_WIDTH_EXPANDED 232 /
    COLLAPSED 56). `Stage.tsx` (Fragment: light/lattice mounts + single scroll region + route wrapper +
    optional 12-col grid). `shell/index.ts` barrel. GATE: tsc 0; vitest **31 pass / 4 files**;
    build EXIT 0 (41.46s). NOTE: repo has no `--motion-*` css vars — shell.css uses fallback literals
    (=PRD §6 durations) via `var(--motion-moderate,320ms)`.
  - Increment B [DONE + verified 2026-09-27 ~12:25]: RAIL (§4.2/§4.6/§13.23/T19).
    `railModel.ts` (RAIL_DESTINATIONS 10 incl. Settings, icon ids + Ctrl+N shortcuts, 3 groups
    primary/workspace/capabilities + bottom; railGroups; recentTasks RECENT_LIMIT 5 running-lead;
    pinnedTasks/canPin MAX_PINS 8; moveRailFocus wrap; hover-peek 350/200 + label-fade + tooltip
    consts) + `railModel.test.ts` (**5th shell test file, 7 tests**). `icons.tsx` §13.23
    (CommandGlyph aperture + AgentsGlyph nested brackets custom, LUCIDE_BY_ID rest, RailGlyph
    resolver, currentColor/no-emoji). `Rail.tsx` (~420 lines: measured sliding volt-400 bar via
    getBoundingClientRect+ResizeObserver, roving keyboard Up/Down/Left/Right/Home/End, hover-peek
    fixed-overlay, Recent drag→Pinned + unpin, collapsed <Tooltip disabled={expanded}> ref-safe,
    renderBadge per destination). `shell.css` Rail block appended (T19 collapsed fade→dot, active
    bar, 36px rows icon fixed 20px left, badges, scroll, subs/unpin/footer, reduced-motion).
    `shell/index.ts` barrel updated — **did NOT re-export RailDestinationId from railModel**
    (routerModel already exports the identical union → avoids double-export). FIX: icons.tsx
    TS2375 exactOptionalPropertyTypes on className forward → conditional spread. GATE: tsc 0;
    vitest **38 pass / 5 files**; build EXIT 0 (**42.07s**). Carried: Rail right-click context
    menu (§4.6) not yet (drag-to-pin + unpin instead); T19 exact fade ordering approximated.
  - Increment C [DONE + verified 2026-09-27 ~12:46]: TOP CHROME + SPINE (§4.3/§4.4).
    `chromeModel.ts` (Platform; platformInsetPx mac76/else12; windowControlsMode none/native-overlay/
    custom per §8.4; searchTriggerWidthPx ≥1440→360/280; collapseBreadcrumb first+last+ellipsis, lone
    hidden crumb stays inline; agentStatusView → {text,coreState,progress} for §4.3 phrasings) +
    `spineModel.ts` (SPINE_SEGMENT_ORDER 8 + FLEX_AFTER runs; workspaceSegmentVisible ≥1440;
    resourceTicks 12 fill amber>85; runsSummary coloured counts; modelStatusState; formatLatency
    ms→s) + **`chromeModel.test.ts` + `spineModel.test.ts` (6th+7th shell files → 7 files / 55 tests)**.
    `TopChrome.tsx` (8-zone drag bar: inset/workspace/breadcrumb/spring/centred search+Kbd/agent
    <Core size="m">+status/Inspector toggle/window ctrls) + `Spine.tsx` (reuses <EgressMeter>,
    <CustodyGlyph>+custodySpineVisual, <StateDot>+providerMonogram, internal ResourceBar 12-tick).
    `shell.css` Top Chrome + Spine blocks appended (app-region drag/nodrag, centred search, agent
    data-state tint, custom winctl + 138px overlay reserve; spine 1px dividers, mono provider/latency/
    version, runs volt/amber counts, res micro-bars, notif pill, update dot, reduced-motion).
    `shell/index.ts` barrel updated (chromeModel + TopChrome + spineModel + Spine). Verified aperture
    reuse: CoreSize has 'm'(28px), custodyColor→CSS var/hex, KbdPlatform mac|other. GATE: tsc 0;
    vitest **55 pass / 7 files**; build EXIT 0 (**41.72s**). Still additive — NOT wired into App.tsx.
  - Increment D [DONE + verified 2026-09-27 ~13:00]: INSPECTOR (§4.7) + SPLITTER.
    `inspectorModel.ts` (INSPECTOR_TABS verbatim per kind Nothing/task/live-run/step/file/skill/model;
    inspectorTabs/hasTab/resolveActiveTab = T24 keep-requested-tab-else-first; clamp 300-560 + snap
    320/360/440 via INSPECTOR_BOUNDS reusing splitterModel; DEFAULT 360; inspectorWidthKey + resolveInspectorWidth
    saved-per-screen; matchesInspectorToggle Ctrl/Cmd+Alt+I) + **`inspectorModel.test.ts` (8th shell file →
    8 files / 66 tests)**. `Splitter.tsx` (controlled divider, pointer-capture drag, invert for right-docked
    Inspector, snap+onCommit on release, applySplitterKey arrows, live .ap-split-readout). `Inspector.tsx`
    (<aside.ap-inspector> = optional left-edge <Splitter invert> + header title(KIND_TITLE fallback)+Close
    IconButton(icon+label props) + <Tabs variant=underline> from inspectorTabs mapped to TabItem, heavy
    screenshot/raw activateOnFocus:false; renderPanel wraps body in keyed .ap-inspector-panel so tab/selection
    change retriggers T24 fade; renderTab prop else .ap-inspector-empty placeholder). `shell.css` appended
    .ap-inspector/-head/-title/-tabs(+.ap-tabpanel scroll)/-panel(@keyframes ap-inspector-body)/-empty +
    reduced-motion (.ap-split*/T2-T3 already present). `shell/index.ts` barrel += inspectorModel + Inspector +
    Splitter. GATE: tsc 0; vitest **66 pass / 8 files**; build EXIT 0 (**41.87s**). Still additive — NOT wired into App.tsx.
  - Increment E = ASSEMBLE Shell.tsx **[DONE + R4-verified 2026-09-27 ~13:18]**. Created
    `apps/renderer/src/shell/Shell.tsx` — assembled stateful shell composing <ShellFrame>{chrome:<TopChrome>,
    rail:<Rail>, stage:<Stage> per-screen placeholder, inspector:<Inspector>+left-edge <Splitter>, spine:<Spine>}.
    ShellProps{platform?/initialRoute?/width?/workspaceName?/workspaceTint?/version?/className?} all optional.
    Owns: path→parseRoute→screen, measuredWidth(resize listener unless width prop), railCollapsed, focusMode(false),
    inspectorOpen(default TRUE), savedWidths, activeTab, pinnedIds, currentRegion. Derived: stageMetrics(winWidth),
    resolveInspectorWidth, railActive=activeDestination(screen)??'command'. selectionKind via screenToInspectorKind
    (task/run→live-run/files→file/skill/model, else nothing). Chords (window keydown): matchesInspectorToggle→
    toggle; F6/Shift+F6→nextRegion+focusRegion(query .ap-shell-<region> → first tabbable); Ctrl/Cmd+B→rail toggle
    (guards typing target). Root <div ref className=ap-shell-root>(css display:contents). Per-screen inspector width
    persists via onResizeCommit→localStorage(inspectorWidthKey) + hydrate effect; onResize live in-memory. exactOpt:
    activeTaskId/activeTab/className conditional-spread. Barrel += Shell. NEW `m3ShellGate.test.ts` = §16.4 sizes as
    pure assertions (1180x720 rail-collapse+overlay, no stage starve; 2560x1440 rail-expanded+inspector-push 400px,
    missionThirdColumn). GATE: tsc 0; shell vitest **9 files/71**; FULL vitest **199 files/2702**; build EXIT 0
    (**41.41s**). Visual: pixel render needs Shell in a live Electron window = DEFERRED (Shell additive, not wired
    into App.tsx); the two sizes verified by the pure layout model, NOT a screenshot — stated honestly.
  - **M3 CLOSE = DONE + verified 2026-09-27 ~13:22.** `npm run package` succeeded → signed NSIS installer
    `release/SXCLAW Setup 0.1.0.exe` = **222MB** (matches ~221.7MB baseline), electron 44.1.1, all binaries
    signtool-signed. **===> M3 MILESTONE COMPLETE.**
  - **CORRECTION 2026-09-27 (resume):** the "NEXT = M4" note was STALE — M4 was already DONE + gate-passed
    at ~09:24 (see the "M4 MILESTONE GATE PASSED" line above: 177 files/2517 tests, build 0, EXE rebuilt).
    Actual build order this build = M1 → M4 → M2 → M3. So M1+M2+M3+M4 are ALL complete + gated.
    **REAL NEXT = M5 Command Center** per §16.4. Deferred (unchanged): Electron main windows/title-bars/GPU
    + wiring Shell into live App.tsx/AuthGate (do NOT touch apps/desktop/src/main, do NOT change auth/Supabase/
    DNS/OAuth); Tier-A WebGL2 shader; Rail right-click menu; Custody overlay-window (M7).

- [DONE + verified 2026-09-27 ~15:40 — all increments A–E gated] **M5 COMMAND CENTER (§9 + §13.5–13.10) — solo, additive, `apps/renderer/src/command/`**
  (new folder, own `index.ts` barrel + `command.css` imported in `main.tsx` after shell.css) + dev-only
  `apps/renderer/src/dev/mock-runtime/` (§16.5). NOT wired into live App.tsx (would be destructive).
  §16.4 M5 scope: Composer (command variant §13.5/§9.3–9.5/9.14), Scope Meter (§13.6), Mode Switch (§13.7),
  Model Selector (§13.8), Workspace Selector (§13.9), Agent Status (§13.10), pickers (Context `@` / Skill `/`),
  sections (Needs You/Running Now/Recent/Quick Starts/Readiness §9.6), launch choreography (§6.9/T6) vs the
  mock runtime. Done when: 9.1–9.14 match; launch hits its timings. Full Mission-Control landing is M6 —
  M5's launch fires the composer-freeze + morph-begin + Ctrl+Enter background (toast) + onLaunch callback.
  - Increment plan: A = pure models (estimateModel §13.6 buckets/ticks, modeModel §13.7/§9.4, composerModel
    §9.14 draft/mention/recall/HOW, mock-runtime estimate stub) + node tests. B = ScopeMeter + ModeSwitch.
    C = ModelSelector + WorkspaceSelector + AgentStatus. D = Composer (IntentField/ContextRow/HowRow/
    LaunchButton/EstimatePreview). E = sections + assembled CommandCenter + launch choreography + mock runtime
    scenarios. R4 gate (tsc 0 + build 0) per increment; persist after each.
  - Increment A [DONE + verified 2026-09-27 ~13:45]: 3 pure node-tested models under
    `apps/renderer/src/command/` + a dev mock-runtime estimator.
    `estimateModel.ts` (§13.6 Scope Meter + §9.3/§9.13 Estimate: CapabilityClass/CAPABILITY_LABEL,
    Estimate iface, bucketForSteps ≤2/≤6/≤15/else, litTickCount 3/6/10/14, scopeMeterModel 16 ticks +
    computer-on-last-lit + askTick, bucketWord/minutesPhrase/minutesShort/listPhrase/scopeMeterLabel/
    estimateStepsPhrase/estimatePreviewCapabilities(≤5)/estimateAriaLabel/estimateSummaryText).
    `modeModel.ts` (§13.7/§9.4: Mode, MODE_ORDER, DEFAULT_MODE='act', MODE_DEFS verbatim [glyph names
    STILL TO VALIDATE vs lucide-react in Increment B], availableModes/modeFromAltKey/moveMode/
    modeShortcutNumber/modeCanStrike/needsAutopilotGuard/AUTOPILOT_GUARD_TEXT/modeIdleCoreState).
    `composerModel.ts` (§9.3–9.5/9.7/9.14/6.9: ComposerVariant/ComputerAccess/MentionRange/HowSettings,
    10-state ComposerVisualState machine + composerCoreState + launchEnabled, launchIntent Enter/Shift/
    Ctrl|Cmd, sectionsDimmed/shouldRecall, geometry consts + composerTopOffset/commandColumnWidth/
    commandTwoColumn/recentRowLimit/composerDraftKey/intentPlaceholder/launchKeyHint, inline pickers
    activePicker/insertMention/pruneMentions). `dev/mock-runtime/estimate.ts` (§16.5 deterministic
    keyword→capabilities+steps→Estimate; `dev/mock-runtime/index.ts` barrel). `command/index.ts` barrel
    (tail anchor `/* @APPEND-CMD-INDEX-1 */`) re-exports the 3 models. 4 test files (estimateModel/
    modeModel/composerModel + mock-runtime estimate). GATE: tsc 0; vitest **48 pass / 4 files** (scoped
    `command` + `dev/mock-runtime`); `npm run build` EXIT 0 (41.17s). NOTE: `command.css` NOT yet wired
    into main.tsx — deferred to Increment B where the first components need styles (no empty import).
    NEXT = Increment B: ScopeMeter + ModeSwitch components (+ validate MODE_DEFS glyphs vs lucide-react)
    + command.css imported in main.tsx after shell.css.
  - Increment B [DONE + verified 2026-09-27 ~13:57]: first components + `command.css` wired.
    Validated MODE_DEFS glyphs vs lucide-react (MessageSquare/ListChecks/Play/Zap all exist). Added pure
    helper `isCompactModeSwitch(width) = width < 1280` (MODE_SWITCH_COMPACT_BELOW) to modeModel + test.
    `ScopeMeter.tsx` (§13.6): 16-tick meter from scopeMeterModel — unlit line.default / lit text.secondary /
    last-lit computer volt-500 / one appended amber-400 ask tick; estimating shows the 3-tick travelling
    segment (travellingSegment + frames, 900ms) frozen under reduced-motion; newly-lit ticks stagger 20ms/
    80ms; role="img" aria-label=estimateAriaLabel; trailing scopeMeterLabel hidden when compact. Props
    {estimate, estimating?, compact?, className?}. `ModeSwitch.tsx` (§13.7): controlled radiogroup — full
    segmented form (SegmentedModeSwitch) with one measured sliding fill (useLayoutEffect + ResizeObserver,
    spring.snappy→240ms snappy-bezier, reduced-motion drops slide), glyph+label per segment, Autopilot amber
    dot when active, read-only disables all but Ask with a reason tooltip, roving tabindex, Left/Right =
    moveMode wrap, Alt+1..4 = modeFromAltKey; compact form (CompactModeSwitch) = chip + chevron opening a
    role=menu of the 4 modes with one-line §9.4 descriptions + Alt+N hints, outside-pointer/Escape close,
    focus-managed menuitemradio. Props {mode, onModeChange, readOnly?, compact?, height?24|28, disabledReason?,
    className?}. Autopilot GUARD popover (§9.4 item 7) DEFERRED to Composer (Increment D) — ModeSwitch stays
    pure; parent gates onModeChange. `command.css` (Scope Meter + Mode Switch blocks, reduced-motion) imported
    in main.tsx after shell.css. index.ts now also exports ScopeMeter/ModeSwitch. GATE: tsc 0; vitest **49
    pass / 4 files**; build EXIT 0 (41.50s). NOTE: live JS bundle bytes unchanged — components are additive,
    not yet mounted (tree-shaken until the assembled CommandCenter in Increment E), exactly like M3 shell.
    NEXT = Increment C: ModelSelector (§13.8) + WorkspaceSelector (§13.9) + AgentStatus (§13.10).
  - Increment C [DONE + verified 2026-09-27 ~14:26]: three Top-Chrome selectors + pure models.
    Pure models (node-env, `import type` from ../aperture only): `modelSelectorModel.ts` (Model/provider/
    placement/status types, MODEL_FILTERS, modelMatchesFilter/Search, modelSuitability, speedTickCount
    thresholds [8,20,40,70,110,160], contextWindowLabel, modelStatusDotState, modelOptionAriaLabel,
    recommendedModels, groupModels [Recommended→Workspace default→On-device→per cloud provider→Endpoints,
    dedup via used Set]); `agentStatusModel.ts` (AgentRun, AGENT_STATUS_PRIORITY waiting>error>executing>
    thinking>ready>idle, effectiveState demotes acknowledged errors, mostUrgentRun/CoreState, stateWord,
    detail "step N of M", summary "2 running, 1 needs you", ariaLabel, agentStatusDisplay); `workspaceSelector
    Model.ts` (WORKSPACE_TINTS[8], workspaceTriggerVisual loading>open>hover>default + offline warning,
    workspaceTintVar→var(--tint-*), MAX_WORKSPACE_NAME_PX=200, workspaceSpineNameVisible>=1440, label).
    Components: `ModelSelector.tsx` (§13.8) — chip (ProviderGlyph 14px [Cpu local / Server custom / tinted
    monogram cloud], name label.s, ResidencyGlyph 12px, 6px StateDot only when not connected, chevron, h24/28,
    aria-haspopup=listbox) opening a 400px popover (32px search role=combobox focused on open, 5 MODEL_FILTERS
    chips single-select, role=listbox of groupModels→ModelOption [role=option, 2px residency stripe, provider
    glyph, name, mono ctx, 6-tick SpeedBar, placement word, status dot, check; unsuitable dim 60% + reason],
    footer Manage models Ctrl+9 / Add endpoint; Arrow roving focus + Escape/outside-pointerdown close).
    `WorkspaceSelector.tsx` (§13.9) — chrome + spine variants, TintDot (solid disc / loading 3 rotating
    aperture arcs / amber offline warn dot), spine name hidden <1440px. `AgentStatus.tsx` (§13.10) — 220×28
    box, Core size m in most-urgent state, rolling text (word+detail or "N running, M needs you" summary,
    keyed roll T25), 400ms hover-intent Runs popover (role=menu of live runs), Escape closes. `command.css`
    got all `.ap-model-*`/`.ap-ws-*`/`.ap-agentstatus-*` blocks (chip, popover, search, filters, list,
    option+stripe by data-residency, speedticks, footer; ws trigger/dot/shutter spin keyframe/warn; agentstatus
    box/roll ap-roll-in keyframe/runs menu) + a reduced-motion block (drops menu/roll anims, slows shutter,
    kills speedtick transition). `index.ts` exports the 3 models + 3 components. GATE: tsc EXIT 0; vitest
    **85 pass / 7 files**; `npm run build` EXIT 0 (42.44s). Additive/not-yet-mounted (tree-shaken until the
    assembled CommandCenter in Increment E), consistent with prior increments.
  - Increment D [DONE + verified 2026-09-27 ~15:00]: COMPOSER command variant (§13.5/§9.3–9.5/§9.14).
    Extended `composerModel.ts` (+tests, mid-gate passed prior turn) then built 6 components + Autopilot
    guard, exported from `command/index.ts`, and wrote the full `.ap-composer-*` CSS at the
    `/* @APPEND-COMPOSER-CSS */` anchor in `command.css`. Sub-components:
    • `LaunchButton.tsx` — 40×40 primary (radius-m, action.primary.bg, text.on-accent), aperture up-arrow
      glyph (`.ap-launch-glyph`), §7 pointer-proximity `.ap-launch-halo` radial (--ap-hx/--ap-hy set on
      onPointerMove), disabled=surface.pressed when !enabled||launching, is-launching pulse, glow-volt on hover.
    • `EstimatePreview.tsx` — `.ap-estimate` 28px row 8px below shell, "Likely uses" lead + up to 5 capability
      glyphs (FolderOpen/Globe/Table2/Mail/SquareTerminal, tinted by data-capability) + "About N steps",
      fade-in `ap-estimate-in` 220ms y4→0; returns null with no estimate.
    • `IntentField.tsx` — Core.l 48px slot + 68px text well; painted `.ap-intent-overlay` (mention tokens
      `.ap-mention` data-mention-type volt/iris on surface.accent.subtle) under a transparent auto-grow
      `.ap-intent-textarea` (body.l 14/22, caret only, TEXTAREA_MAX 178, scroll-mirror); activePicker →
      onPickerChange seam; launchIntent/shouldRecall keyboard routing.
    • `ContextRow.tsx` — WITH row: workspace chip (tint dot styled by workspace.tint + name, never removable) +
      24px `.ap-with-chip` (ResidencyGlyph 12px, label, X remove hidden readOnly) + `.ap-with-overflow` +N +
      ghost `.ap-with-add`.
    • `HowRow.tsx` — HOW row: <ModeSwitch h24>, `.ap-how-agent` chip, <ModelSelector h24>, `.ap-how-computer`
      chip (CustodyGlyph + computerChipWord, data-access tints word ready=state.ready/off=tertiary/ask=amber)
      opening `.ap-how-access-menu` (upward popover, COMPUTER_ACCESS_OPTIONS), right-side <ScopeMeter> +
      `.ap-how-keyhint`.
    • `Composer.tsx` — assembles `.ap-composer-shell` (data-state=composerVisualState, data-focused, focus =
      line.strong + `.ap-composer-edge` volt-400→iris-400 gradient via color-mix + glow-volt; launch-failed
      2s border flash) → intent row (IntentField + LaunchButton + drag `.ap-composer-dropzone`) + WITH + divider +
      HOW; blocked/launch-failed `.ap-composer-status` lines; EstimatePreview when showEstimate; `.ap-composer-guard`
      role=dialog Autopilot popover (needsAutopilotGuard → pendingMode → Keep Act / Use Autopilot, Esc closes,
      focuses confirm). exactOptional handled via conditional-spread + always-defined forwarded closures.
    Real tokens only (--action-primary-bg/-pressed, --text-on-accent, --surface-accent-subtle, --glow-volt,
    --workspace-tint, --iris-400, --state-error/-ready/-waiting, --surface-error-subtle/-waiting-subtle,
    --focus-ring, --blur-m; ap-menu-in reused from primitives.css). GATE: tsc EXIT 0; vitest **91 pass / 7
    files** (scoped command + dev/mock-runtime); `npm run build` **EXIT 0 (52.12s)** ⇒ R4 holds. Additive/
    not-yet-mounted (tree-shaken until the assembled CommandCenter in Increment E), consistent with prior
    increments. DEFERRED within D: full Context (`@`) / Skill (`/`) Picker components (own §13 sections) — the
    detection seam is wired (activePicker→onPickerChange) for Increment E; draft persistence (§9.14) surfaces
    upward via onIntentChange/onContextChange/onHowChange rather than embedding localStorage.
    NEXT = Increment E: sections §9.6 (Needs You / Running Now / Recent / Quick Starts / Readiness) + assembled
    CommandCenter + launch choreography (§6.9/T6: composer-freeze + morph-begin, shared layout IDs
    composer-to-header/core-primary) + Ctrl+Enter background launch (toast) + mock-runtime scenarios + wire the
    Context/Skill Pickers to the Composer's onPickerChange seam.
  - Increment E [DONE + verified 2026-09-27 ~15:40]: sections §9.6 + assembled CommandCenter + §16.5 mock
    runtime scenarios — M5 COMPLETE. Built in prior windows then styled + seeded this window.
    • `sectionsModel.ts` (pure, node-tested): section types (NeedsYouItem/RunningItem/RecentItem/
      QuickStartItem/ReadinessItem/ReadoutInput) + ReadinessKind('model'|'computer'|'index'|'reauth') +
      QuickStartSource('pinned-skill'|'repeat'|'automation'); formatters visibleSections/visibleSectionColumns/
      limitRows/systemReadoutSegments/sectionStaggerDelay/commandLayout/recentRowLimit/sectionDimmed/
      commandKeyIntent/stepPhrase/formatElapsed/relativeTime/outputCountPhrase/percentPhrase; consts
      NEEDS_YOU_VISIBLE=3, SECTION_ORDER, LEFT_SECTIONS=['needs-you','running','recent'],
      RIGHT_SECTIONS=['quick-starts','readiness'].
    • Section/row components: CommandSection (§9.6 head/label/action/show-all), SystemReadout (§9.7 segments
      + running dot), NeedsYouRow (amber card §9.6/§9.7), RunningRow (Core two-line + 48-tick bar +
      hover actions), RecentRow (32px line + hover), QuickStartRow (full-width button + hint), ReadinessRow
      (glyph+label+optional 24-tick bar+percent+action); assembled CommandCenter.tsx (§9.7 dim, §9.8 stagger,
      §9.11 two-column grid, Ctrl+Enter background-launch toast).
    • `command.css` — appended all `.ap-command*`/`.ap-readout*`/`.ap-section*`/shared `.ap-row-btn`+`.ap-row-icon`/
      `.ap-nrow*` (amber via --surface-waiting-subtle/--state-waiting/--glow-amber, NO --state-permission token
      exists)/`.ap-rrow*` (48-tick, hover-reveal)/`.ap-crow*`/`.ap-qrow*`/`.ap-krow*` (24-tick)/`.ap-command-empty*`/
      `.ap-command-recent-error`/`.ap-command-toast` (+ ap-section-in/ap-toast-in keyframes) + a
      reduced-motion block. TS2308 fix: explicit `export { recentRowLimit } from './sectionsModel'` in barrel.
    • `dev/mock-runtime/scenarios.ts` (§16.5): 7 deterministic CommandSnapshots via buildScenario(id, nowMs)/
      buildAllScenarios(nowMs) — organise-downloads/expense-form/flaky-browser/long-run/stress/takeover/
      offline-model; SCENARIO_IDS + SCENARIO_META (titles + PRD "exercises" verbatim). nowMs threaded (NO
      Date.now → deterministic). `scenarios.test.ts` (node) + `dev/mock-runtime/index.ts` exports.
    GATE (this window): tsc EXIT 0; vitest **139 pass / 9 files** (scoped command + dev/mock-runtime);
    `npm run build` **EXIT 0 (42.75s)** ⇒ R4 holds. Additive/not-yet-mounted (tree-shaken; live App.tsx wiring
    stays deferred — mounting is destructive). §16.5 dev-panel toggle (Ctrl+Alt+Shift+D) + full timed-event
    replay belong to M6 (need §16.3 IPC event contract + runs store). NEXT = M6 Mission Control.

- [IN PROGRESS — Increments A–I DONE + gated] **M6 MISSION CONTROL (§10 + §13.29 + §16.3) — solo, additive, `apps/renderer/src/runtime/` + `apps/renderer/src/mission/`**
  §16.4 M6 scope: IPC/event contract, mock-runtime scenarios, runs store, Step Track, Action Row, Live
  Surface views, Scrubber, Steer Bar, Now/Approvals tabs, Approval Card, completion/Summary. Done when:
  "the 50-events-per-second scenario holds 55 fps on Tier A." Increment plan (mirrors M5):
  A=runtime foundation (event contract + pure normalized runs-store projection + node tests) — built FIRST
  because every M6 component projects from it. B=Step Track + Action Row (+ pure models, §10.3 aggregation).
  C=Live Surface + 5 views (§10.4). D=Timeline Scrubber (§10.5/§13.29). E=Steer Bar (§10.6). F=Now tab +
  Access Ledger (§10.7). G=Approvals tab + Approval Card (§10.8/§13.18). H=Completion Summary + failure/
  stopped/hand-back (§10.9). I=assembled MissionControl.tsx (§10.2 layout, responsive §10.12, keyboard
  §10.13, a11y §10.14) + mission.css. J=§16.5 timed-event mock scenarios (AgentEvent sequences replayed
  through applyEvent) + dev-panel toggle (Ctrl+Alt+Shift+D).
  - Increment A [DONE + verified 2026-09-27 ~16:30]: RUNTIME FOUNDATION.
    • `runtime/events.ts` — canonical §16.3 contract as a pure type module (PRD names it `src/ipc/events.ts`).
      Exports Id/Mode/Residency/ActionKind/CustodyState (structurally == aperture/custodyModel), ErrorInfo/
      Target/PlanStep/Output/Base; `AgentEvent` = Base & 21-member discriminated union (run.started …
      run.stopped) verbatim from PRD; `RuntimeCommand`; `AgentEventType`; `TERMINAL_EVENT_TYPES`;
      `isTerminalEvent(ev)`; `CATCH_UP_MS=2000`; `eventAnimates(atMs,nowMs)=nowMs-atMs<=2000` (rule 3:
      catch-up never animates).
    • `runtime/runsStore.ts` — pure DOM-free normalized projection (§10.15 rule 1). `applyEvent(store,ev)`:
      idempotent (seq<=lastSeq → same store ref), forward gap (seq>lastSeq+1) → sets `needsReplayFrom` and
      HOLDS the event, else shallow-clones 5 maps + advances baseline + `applyToRun` switch over all 21
      events. NO Date.now — event times via `Date.parse(ev.at)` (NaN→0) so a fixed event list is
      deterministic. Selectors: getRun/getStep/getAction, runSteps/stepActions, completedStepCount (done+
      skipped), runProgress, runCoreState→AgentState, actionMark (strike/dot/pending), isRunTerminal,
      elapsedMs (frozen at lastEventAtMs once terminal), formatRunDuration ("1h 2m"/"2m 14s"/"45s"),
      activeStepNumber, runStatusLine ("Step 2 of 3 · 2m 14s · Act · <model>"), scrubberTicks (timeline
      order: step→actions→checkpoint; final action of a COMPLETED run = 'seal' tone), accessLedger (files
      read/written, apps, sites, dataSentOffDevice — last ALWAYS present even when empty). Tail anchor
      `/* @APPEND-STORE-SELECTORS-5 */`.
    • `runtime/index.ts` — barrel (types + helpers from events + `export * from runsStore`).
    • `runtime/runsStore.test.ts` — node vitest, deterministic `feed`/`happyRun` builder (casts RawEvent as
      unknown as AgentEvent), 15 tests: normalized projection, step index/total, idempotent seq, forward-gap→
      needsReplayFrom, runCoreState mapping, progress 0.5, approval waiting↔running cycle, custody+egress
      accumulation, plan.updated replanned+revisedFrom, formatRunDuration + elapsed frozen, runStatusLine,
      scrubber seal tone + actionMark strike/dot, accessLedger grouping, eventAnimates window, isTerminalEvent.
    GATE (this window): tsc EXIT 0; vitest **154 pass / 10 files** (scoped command + dev/mock-runtime +
    runtime); `npm run build` **EXIT 0 (42.48s)** ⇒ R4 holds. Additive/not-yet-mounted (no component imports
    it yet; tree-shaken). NEXT = M6 Increment B (pure Step Track / Action Row models).
  - Increment B [DONE + verified 2026-09-27 ~16:39]: STEP TRACK + ACTION ROW **pure models** (mirrors M5's
    "models before components" rhythm; components are now Increment C).
    • `runtime/actionRowModel.ts` (§10.3 Action Row anatomy): ACTION_KIND_GLYPH (Record<ActionKind,string> of
      lucide names — MousePointerClick/Keyboard/FileText/FilePen/Compass/SquareTerminal/Camera/Hourglass/
      MessageCircleQuestion/Send; component maps name→LucideIcon like modeModel); actionVerb (present:
      Click/Type/Read/Write/Open/Run/Capture/Wait/Ask/Request) + aggregateVerb (past: Clicked/…/Wrote/Visited);
      hostOf(url) (regex, no `new URL`, undefined on malformed); actionLocation(target)="Chrome · host"/path/app;
      actionDescription(a)={verb,target,location} (target bold in row); showsResidency(a)=residency!=='local';
      residencyGlyphKind(local→local, lan→hybrid, cloud→cloud → aperture ResidencyGlyph set); formatActionDuration
      (>=1000→"1.2s" else "820ms").
    • `runtime/stepTrackModel.ts` (§10.3 track): stepNodeShape (pending ring/active volt-ring/waiting diamond/
      done seal/failed error/skipped dashed-ring/replanned iris-ring); stepRowDimmed (pending=56%);
      stepExpandedByDefault (active|waiting|failed); segmentTone(prev)=completed iff prev done|skipped else default;
      stepNumberLabel(i)="03"; actionCountPhrase(n); stepDurationMs(actions)=Σ durationMs; AGGREGATION —
      actionGroupKey (read/write→folder dirname, navigate→host, else app/label), AGG_THRESHOLD=4,
      aggregateActions(actions)→ActionRowItem[] (single|aggregate; collapses ≥4 consecutive same-(kind,groupKey)),
      aggregatePhrase (aggregate → "Read 36 files in /Reports" etc.); SCROLL_GRACE_MS=8000 + followsLive
      (§10.3 auto-scroll 8s grace); restoreConfirmPhrase(n); StepView interface {step,actions,rows}.
    • Tests: `actionRowModel.test.ts` (5) + `stepTrackModel.test.ts` (8). runtime/index.ts barrel now
      `export * from actionRowModel/stepTrackModel`.
    GATE (this window): tsc EXIT 0; vitest **28 pass / 3 files** (runtime); `npm run build` **EXIT 0 (42.40s)**
    ⇒ R4 holds. Additive/not-yet-mounted. NEXT = M6 Increment C: StepTrack.tsx + StepRow.tsx + ActionRow.tsx +
    CheckpointRow.tsx components + mission.css (§10.3; role=tree §10.14; lucide glyph map; Jump-to-live L key).
  - Increment C [DONE + verified 2026-09-27 ~17:00]: STEP TRACK **components + mission.css** under new
    `apps/renderer/src/mission/` folder (mirrors `command/` layout: components + `index.ts` barrel + `mission.css`
    imported in `main.tsx` AFTER `command.css`). Projects Increment A store + Increment B §10.3 models; NOT yet
    mounted (tree-shaken — no App.tsx wiring, per standing "mounting is destructive" constraint).
    • `mission/StepNode.tsx` — pure SVG node on 16px grid (node r=6 @8,8): ring/volt-ring(+2px dot, breathing
      class ap-node-breathe)/diamond(amber rotated rect)/seal(+check)/error(+x)/dashed-ring/iris-ring per
      `stepNodeShape`. Props {shape:StepNodeShape; className?}.
    • `mission/ActionRow.tsx` — 30px (--row-action) row; renders BOTH ActionRowItem variants. Mark: aperture
      `StrikeMark` (tone amber if destructive/off-device, count) for committed/aggregate-effect, `ap-arow-dot`
      (4px) for read-only, `ap-arow-pending` (hollow ring) for uncommitted effect (via `actionMark`). Kind glyph:
      GLYPH Record<string,LucideIcon> map ← ACTION_KIND_GLYPH (`?? FileText` fallback for noUncheckedIndexedAccess).
      Description: verb(text-secondary)+bold target(text-primary)+mono location(text-tertiary) via `actionDescription`;
      aggregate → `aggregatePhrase`. `ResidencyGlyph` (size12, residencyGlyphKind) only when `showsResidency`.
      Duration: mono `formatActionDuration`; running (status started) → hairline pulse via data-running. role=treeitem.
    • `mission/CheckpointRow.tsx` — left-bracket SVG + "Checkpoint" (seal) + hover/focus-reveal "Restore to here"
      button (RotateCcw) whose title/aria = `restoreConfirmPhrase(filesChanged)`. Props {checkpoint:CheckpointState;
      onRestore?; className?}. role=treeitem.
    • `mission/StepRow.tsx` — 52px (--row-2) two-line: Line1 chevron(rotates open)+num "03"(mono)+title+meta
      (dur `formatRunDuration(stepDurationMs)` when >0 + `actionCountPhrase`); Line2 "Why:" rationale +
      "Revised from …" (iris) when revisedFrom. Left rail draws node + 1.5px connecting line (::before incoming
      /::after outgoing, tone completed via data-segment, ::before hidden on data-first). Expandable→role=treeitem
      aria-expanded; expanded renders role=group of ActionRow(s) + CheckpointRow. Roving `tabIndex` prop from track.
    • `mission/StepTrack.tsx` — role=tree container. useMemo builds Row[] {view,checkpoint,segment=segmentTone(prev)}
      from getRun/runSteps/stepActions/aggregateActions. Expand state = overrides Record ?? stepExpandedByDefault.
      Keyboard: ↑/↓ move (roving tabindex via data-step-id + .focus()), Home/End, →/← expand/collapse, Enter/Space
      toggle, L jump-to-live. Auto-scroll: `following` bool; onWheel/onTouchMove → pauseFollow (setTimeout
      SCROLL_GRACE_MS→resume); effect scrollIntoView active step when following; "Jump to live" chip (ArrowDownToLine)
      shown when !following. CSS owns smoothness (scroll-behavior) → reduced-motion safe.
    • `mission/mission.css` — `.ap-track*/.ap-srow*/.ap-arow*/.ap-node*/.ap-checkpoint*`; ap-node-breathe (opacity
      .6→1 1.2s), ap-expand (children reveal 160ms), ap-dur-pulse (running hairline), ap-live-in (chip); rail
      connecting-line via rail ::before/::after + children ::before; trailing `@media (prefers-reduced-motion:reduce)`
      kills animations/transitions. Tokens: --row-2/--row-action, --line-strong/-default, --state-completed,
      --surface-hover/-stage/-glass, --seal-400, --volt-400, --iris-300, --red-400, --radius-*, --glow-volt, --shadow-e2.
    • `mission/index.ts` barrel (StepNode/ActionRow/CheckpointRow/StepRow/StepTrack + prop types); `main.tsx` imports
      `./mission/mission.css` after `./command/command.css`.
    GATE (this window): tsc EXIT 0; vitest **705 pass / 75 files** (full renderer — models unchanged; components not
    render-tested per node-env convention); `npm run build` **EXIT 0 (42.45s)** ⇒ R4 holds. Additive/not-mounted.
  - Increment D [DONE + verified 2026-09-27 ~17:15]: TIMELINE SCRUBBER (§10.5 / §13.29) — components over the
    existing `scrubberTicks(store,runId)` selector + a NEW pure model. Additive/not-mounted (tree-shaken).
    • `mission/scrubberModel.ts` — pure DOM-free layout/nav helpers (+16 node tests): `toneColor`/`toneOpacity`
      (§13.29 tick colours: default text-tertiary, committed volt-500 @70%, destructive amber-400, failed red-500,
      seal seal-400); `actionTicks`/`stepStartActionIndices` (playhead units + Shift+arrow step jumps); `clampIndex`,
      `prevStepIndex`/`nextStepIndex`, `scrubberValueText` ("Action 42 of 118, clicked Submit"); `dominantTone`
      (bin's most-noteworthy tone); `layoutScrubber(ticks, available, pitch=4)` → PlacedTick[] at fixed ACTION_PITCH
      by action index (step boundary at its first action, checkpoint just past its step's last), OR count-scaled bins
      (height 6→12px, BIN_MIN/MAX_H) when natural width > available; `playheadX`/`indexFromX` (binning-aware, inverse).
      Consts SCRUBBER_BOX_H=40, TRACK_INSET=16 (Stage−32), TICK_H {step12,action8,checkpoint6}.
    • `mission/Scrubber.tsx` — 40px `role="slider"` transport strip. ResizeObserver measures track width; SVG renders
      track line (--line-default @mid) + ticks (action/bin toned via toneColor/opacity, step 12px --line-strong,
      checkpoint 6px seal-400 rotated-45° diamond below track, each with <title>). Volt playhead (2px×24px line +
      8px handle + glow) glued to live edge with pulsing "LIVE" (t-caps-xs) until scrubbed; `data-live` when following.
      Click/drag (pointer capture) + keys (←/→ by action, Shift+←/→ by step via stepStart indices, Home/End, L=live)
      move playhead → `onScrub(actionIndex)` for Live-Surface replay. Ctrl+wheel zoom 1–20× (non-passive listener) →
      pitch grows, strip scrolls (auto-scroll effect keeps playhead in view). Hover → 160×100 preview popover
      (`thumbnailSrc?(tick)` img else framed Camera placeholder) + label + "Action i of n"; clamped inside the bar.
      aria-valuemin/max/now/valuetext + aria-disabled on empty run. Props {store,runId,className?,onScrub?,thumbnailSrc?}.
    • `mission/mission.css` — appended `.ap-scrub*` blocks (strip overflow-x scroll + thin scrollbar, playhead line
      /handle/LIVE pulse, 160×100 preview frame/caption) + keyframes ap-scrub-live-pulse, ap-scrub-in + a 2nd trailing
      `@media (prefers-reduced-motion:reduce)` killing playhead transition + scrubber animations.
    • `mission/index.ts` barrel: `export {Scrubber, type ScrubberProps}` + `export * from './scrubberModel'`.
    GATE (this window): tsc EXIT 0; vitest **721 pass / 76 files** (+16 scrubberModel tests, +1 file); `npm run build`
    **EXIT 0 (42.99s)** ⇒ R4 holds. Additive/not-mounted (no App.tsx wiring; screenshot/thumbnail source deferred).
  - Increment E [DONE + R4-verified 2026-09-27 ~18:00]: STEER BAR (§10.6 / §13.5 steer variant / §10.2 layout) —
    the Composer's compact one-line `steer` variant, floating above the Scrubber. Reuses IntentField + MentionPicker
    + composerModel wholesale (one Composer, four variants). Additive/not-mounted (tree-shaken).
    • `mission/steerBarModel.ts` — pure DOM-free derivations (+13 node tests): `ESC_DOUBLE_MS=400`;
      `sxclawHoldsCustody(custody)` (only 'agent'); `escTakeOver(gapMs,custody)` (2nd Esc within 400ms AND custody
      'agent', negative-gap guarded); `steerMode(hasQuestion,terminal)` → 'answer' only when a question is open AND
      the run is live; `answerChips(options)` (provided options, blanks dropped); `steerSendEnabled(text)` (non-blank);
      `steerControlsEnabled(terminal)` (Pause/Stop until terminal); `isSteerPaused(status)`; `pauseToggleLabel(paused)`;
      `answerAnnounce(text)` ("SXCLAW asks: …").
    • `mission/SteerBar.tsx` — `.ap-steer` shell. IntentField variant="steer" with a 28px Core (state/progress/custody);
      Enter → `onSteer(text, contextIds)` lands as a "You" note on the live run; `@` opens the inline context
      MentionPicker (context-only — no `/` skill picker). Answer mode (question open + live): amber-60% border, the
      question on one line above ("SXCLAW asks"), and suggested-answer chips (one-tap `onSteer(chip, [])`). Right side:
      Attach (opens `@` picker + `onAttach?`), Pause/Resume toggle, Stop — Pause/Stop disabled once terminal. autoFocus
      after launch; Esc blurs, a 2nd Esc within 400ms → `onTakeOver?` only while custody 'agent'. Props
      {store,runId,contextCandidates?,onSteer?,onPause?,onResume?,onStop?,onTakeOver?,onAttach?,autoFocus?,className?}.
    • `mission/mission.css` — appended `.ap-steer*` section (glass 48px bar, answer-mode question line + chips,
      compact IntentField overrides scoped to `.ap-steer` to hold one visual line at 48px, `.ap-steer .ap-picker*`
      popover styles — scoped so the M5 Composer picker is untouched) + keyframes ap-steer-answer-in + trailing
      `@media (prefers-reduced-motion:reduce)`.
    • `mission/index.ts` barrel: `export {SteerBar, type SteerBarProps}` + `export * from './steerBarModel'`.
    GATE (this window): tsc EXIT 0; vitest **734 pass / 77 files** (+13 steerBarModel tests, +1 file); `npm run build`
    **EXIT 0 (43.02s)** ⇒ R4 holds. Additive/not-mounted.
    NEXT = M6 Increment F: Now tab (Inspector) + Access Ledger (§10.7) — Current step title + rationale; Access Ledger
    grouped by kind (Files read/written, Apps controlled, Sites visited, Data sent off-device) with residency glyphs,
    counts, volt/iris left stripes for written/sent, always-present "Data sent off-device" group. Pure model + tests
    over the runtime store, additive, then G Approvals tab + Approval Card (§10.8/§13.18).

  - Increment F [DONE + R4-verified 2026-09-27 ~18:00]: NOW TAB / INSPECTOR + ACCESS LEDGER (§10.7) — the "why /
    what is it touching / what's next" inspector for the selected run. Four sections, all projected from the runtime
    store through the pure nowModel. Additive/not-mounted (tree-shaken). REUSES the pre-existing `accessLedger()` /
    `AccessLedger` / `LedgerItem` from runsStore (built in Increment A/B), `residencyGlyphKind` (actionRowModel),
    `ResidencyGlyph` (aperture), and `formatBytes` (components) — nothing rebuilt.
    • `mission/nowModel.ts` — pure DOM-free derivations (+13 node tests): `currentStep(store,run)` (activeStepId else
      first unsettled step; undefined on terminal — Completion Summary owns terminal); `nextStep(store,run)` (next
      after current; undefined terminal/last); `thenMoreCount`/`thenMoreText` ("Then N more step(s)" / null);
      `LEDGER_GROUP_SPECS` + `ledgerGroups(ledger)` (order filesRead, filesWritten[volt], appsControlled, sitesVisited,
      dataSentOffDevice[iris, alwaysShow, empty="Nothing has left this device"]; a group shows iff items OR alwaysShow);
      `residencyWord` (local→On-device / lan→Local network / cloud→Cloud); `modeWord`; `runFacts(run,modelLabel?,
      profileLabel?)` → mode word, model/profile label (fall back to id then em dash), startedAtMs, local flag, costText
      ("On-device, no cost" when egressBytes<=0 else "N.N KB sent off-device" — egress is the only honest cost signal;
      RunState has NO token field).
    • `mission/NowTab.tsx` — `.ap-now` region, no hooks (thin projection). No-run empty state; **Current step** (title
      t-title-m + full rationale) rendered only when current exists; **Access Ledger** groups → `.ap-now-group[data-kind]`
      with label + count pill, each row a `<ResidencyGlyph size=12 label={residencyWord}>` + ellipsised label (title=full)
      + "×N" when count>1, `data-stripe` volt/iris on written/sent rows, empty groups show the italic note; **Next**
      (title + why + "Then N more steps") when a next step exists; **Run facts** `<dl>` — Model (dd data-residency
      local|cloud), Mode, Agent profile, Started (local clockTime, kept in-component so the model stays deterministic),
      Cost. Props {store, runId, modelLabel?, profileLabel?, className?}. NOTE: §10.8 "Approval Card mirrored at top of
      Now tab" is deferred to Increment G (Approval Card not built yet).
    • `mission/mission.css` — appended `.ap-now*` section (scrolling column; per-section spacing + top-divider between
      sections; current/next title+why+more; ledger group header with count pill; rows on `--surface-raised` with 2px
      transparent left border → volt/iris via `[data-stripe]`; ellipsis row label; run-facts flex dl with hairline row
      dividers, cloud value tinted iris-300) + keyframes `ap-now-in` (mount/new-row fade+rise) + trailing
      `@media (prefers-reduced-motion:reduce)` killing the animations.
    • `mission/index.ts` barrel: `export {NowTab, type NowTabProps}` + `export * from './nowModel'`.
    GATE (this window): tsc EXIT 0; vitest **747 pass / 78 files** (+13 nowModel tests, +1 file); `npm run build`
    **EXIT 0 (48.69s)** ⇒ R4 holds. Additive/not-mounted.
  - Increment G [DONE + R4-verified 2026-09-27 ~18:23]: APPROVALS TAB + APPROVAL CARD (§10.8 / §13.18) — the
    safety-critical pending-approval surface. Additive/not-mounted (tree-shaken). REUSES the pre-existing
    `ApprovalState` / `approvals` map / `pendingApprovalId` + projection already in runsStore (approval.requested→
    waiting, approval.resolved→running); only run-scoped selectors + a presentation model + 3 components were added.
    • `runtime/runsStore.ts` — added at `/* @APPEND-STORE-SELECTORS-5 */`: `runApprovals(store,runId)` (a run's
      approvals oldest-first by seq), `pendingApprovals` (decision===undefined), `activeApproval` (pendingApprovalId
      if still unresolved, else first pending), `getApproval`. Exported via existing `export * from './runsStore'`.
    • `mission/approvalModel.ts` — pure DOM-free projection (+25 node tests): `approvalPreview(payload:unknown)` (never-
      throws parser switching on payload.kind → email/files/command/purchase/form/diff, else text fallback; recipients
      summarized ≤3 then "and N more"; files head "N files to delete/overwrite" + capped list, mono; purchase masks to
      "•••• 4242"); `approveLabel` (verb-first: Send email / Delete files / Run command / Confirm purchase / …);
      `consequence(ap)` (residency: cloud→Leaves this device, lan→local network, local→on device; reversible text +
      offDevice flag); `rememberOptions` ([] if !relaxable or purchase; task always, workspace only if reversible);
      `approvalCardState`/`resolvedLine`/`stepChipLabel`/`DENY_CHOICES` (Skip this step / Stop the run)/`approvalRegionLabel`/
      `APPROVAL_HEADER`/`APPROVE_LOCKOUT_MS=400`; `isEditable`+`editableFields`+`applyEditedFields` (email subject/body but
      NEVER recipients; command line; form values by name; text block — files/purchase/diff not editable).
    • `mission/ApprovalCard.tsx` — the §13.18 component (all hooks unconditional, then branch): resolved→one-line collapse
      (state dot + resolvedLine); queued→44px compact row; active→amber `.ap-approval--active` box (glow via `[data-active]::before`),
      header (16px waiting StateDot + "APPROVAL NEEDED" amber caps + step chip), title, reason, preview box (rows or, when
      editing, inputs/textareas), consequence line (ResidencyGlyph + RotateCcw/AlertTriangle, red when irreversible),
      actions Deny(secondary→2-choice menu)/Edit(ghost, only when isEditable)/Approve(primary, labelled, disabled first
      400ms via useEffect timer), remember checkbox(es), A/E/D + Ctrl/Cmd+Enter keydown (ignored inside INPUT/TEXTAREA/SELECT).
      `role=region` `aria-label=approvalRegionLabel` `tabIndex=-1` (never self-focuses). Props {store, approval, active?,
      onApprove?, onDeny?, className?} (callbacks conditionally spread for exactOptionalPropertyTypes).
    • `mission/ApprovalsTab.tsx` — `.ap-approvals` region: active card on top, other pending → queued rows, resolved →
      History (newest-first). Empty state "No approvals for this run." Props {store, runId, onApprove?, onDeny?, className?}.
    • `mission/NowTab.tsx` — §10.8 mirror DONE: `activeApproval(store,runId)` renders an `<ApprovalCard active>` in a
      leading `.ap-now-sec--approval` section; added onApprove?/onDeny? passthrough props (conditionally spread).
    • `mission/mission.css` — appended `.ap-approval*` (active box + amber border + glow pseudo, header/title/reason,
      preview box max-160px scroll, edit inputs, consequence line w/ danger red, Deny/Edit/Approve buttons, deny menu,
      remember checks, queued 44px row w/ amber left-stripe, resolved one-line) + `.ap-approvals*` + `@keyframes
      ap-approval-in` + trailing `@media (prefers-reduced-motion:reduce)`.
    • `mission/index.ts` barrel: `export {ApprovalCard/ApprovalsTab + types}` + `export * from './approvalModel'`.
    GATE (this window): tsc EXIT 0; vitest **772 pass / 79 files** (+25 approvalModel tests, +1 file); `npm run build`
    **EXIT 0 (42.50s)** ⇒ R4 holds. Additive/not-mounted.
  - Increment H [DONE + R4-verified 2026-09-27 ~13:17]: COMPLETION SUMMARY + failure/stopped/hand-back (§10.9) — the
    terminal-run surface shown when a run reaches completed / failed / stopped (replaces the Steer Bar area). Pure model +
    node tests over the runtime store; thin DOM-only component. Additive/not-mounted (tree-shaken).
    • `mission/completionModel.ts` — DOM-free projection: `summaryKind(run)` (completed/failed/stopped | null while live);
      `outcomeHead(store,run)` → {kind, core:'completed'|'error'|'stopped', headline} (completed→`Done in ${formatRunDuration
      (elapsedMs)}`; failed→`Stopped at step N of M` on the errored step; stopped→`Stopped by you|by policy at step N of M`;
      private `stoppedAtNumber` prefers errorStepId index+1 else min(total,max(1,completedStepCount+1))); `clampLines(text,
      cap=6)` → {lines,hiddenCount,truncated} (drops blank trailing lines; SUMMARY_LINE_CAP=6); `whatChanged(store,run)` →
      ChangeCount[] (counts actionMark==='strike' grouped by CHANGE_NOUN order write/command/navigate/request/click/type,
      singular/plural); `stepBreakdown(store,run)` → {completed,notCompleted} (DONE_STATUSES=done/skipped, plan order);
      `summaryActions(kind)` (completed:[rerun*,save-automation,share]; failed:[retry-step*,retry-checkpoint,edit-plan,
      open-log]; stopped:[resume*,rerun]); `outputActions(output)` (file:[open,reveal,copy-path]; link:[open,copy-link];
      text:[copy]); `HANDBACK_ANNOUNCEMENT='SXCLAW finished and returned control'`; `summaryRegionLabel(head)`.
    • `mission/completionModel.test.ts` — 16 node tests. `feed()` returns the RunStore (selectors re-read steps/actions out
      of the store) + `run(store)=getRun(store,'r1')!`; fixtures completed()/failed()/stopped(by)/live() feed real
      AgentEvents through applyEvents so RunState stays contract-accurate. Covers each summaryKind, all three outcomeHead
      headlines, clampLines (cap/hidden/blank-trim/custom-cap), whatChanged counts+order (read excluded), stepBreakdown
      split, summaryActions/outputActions ids + primary, HANDBACK_ANNOUNCEMENT + region label.
    • `mission/CompletionSummary.tsx` — thin §10.9 view (returns JSX | null). Hooks (showAll/showDetails) before the
      `if (!run||!kind) return null` early return. `<section class="ap-summary ap-summary--{kind}" role=region
      aria-label={summaryRegionLabel}>` → header (StateDot state={head.core} size22 + headline); completed answer block
      (clamped lines as <p>, empty→NBSP, "Show all (N more)"/"Show less"); failed/stopped what-happened (error.title +
      "Show details"→<pre> body+details); Outputs tray (glyph File/FileText/Link2 + label + per-action buttons →
      onOutputAction); What-changed chips (buttons → onFilter, double as timeline filters); breakdown 2 cols (Completed
      <Check> data-done=true / Not completed <Minus> data-done=false); actions row (data-primary → onAction); trailing
      `.visually-hidden role=status aria-live=polite` hand-back region.
    • `mission/index.ts` barrel: `export {CompletionSummary, type CompletionSummaryProps}` + `export * from './completionModel'`.
    • `mission/mission.css` — appended `.ap-summary*` (flex col, max-width 760px, surface-raised card, radius-l, rise-in
      keyframe; --failed/--stopped border tints; header; answer/answer-line pre-wrap; showall volt text-button; details
      pre; sec/sec-h; outputs rows + output-face/label ellipsis/actions/btn; changes radius-full pills; breakdown grid
      1fr 1fr + step data-done colour; actions btn data-primary amber; @media max-width 560px → 1-col; reduced-motion).
    GATE (this window): tsc EXIT 0; vitest **788 pass / 80 files** (+16 completionModel tests, +1 file); `npm run build`
    **EXIT 0 (57.50s)** ⇒ R4 holds. Additive/not-mounted.
  - Increment I [DONE + R4-verified 2026-09-27 ~19:16]: ASSEMBLE `mission/MissionControl.tsx` — the §10.2
    Mission Control shell composing the already-built surfaces over one runtime store (§10.2 layout / §10.12
    responsive / §10.13 keyboard / §10.14 a11y). Pure model + node tests + thin assembly view. Additive/not-mounted.
    • `mission/missionModel.ts` (DOM-free, 18 node tests in `missionModel.test.ts`) — `MISSION_TABS` (Now/Approvals/
      Context/Messages/Log); `bottomSurface(run)`=terminal?completion:steer; `scrubberVisible(run)`=mode!=='ask';
      `stageKind(run)`='ask'|'run'; responsive consts + `stepTrackWidthPx(stageW)`=round(clamp 320..440 of 0.38*stageW)
      + `missionLayout(w,h,live,stageW)` → {inspectorOpenByDefault:w>1439, stepTrackPx, detailColumn:w>=2560,
      railCollapsed:live&&w<1680, scrubberH:h<800?32:40, headerH:h<800?48:56}; `MissionHotkey` + `missionHotkey(input)`
      keyboard map (§10.13 — mod+.=stop / mod+shift+.=pause-resume / mod+/=focus-steer / mod+Enter=hand-back iff custody;
      Space pauses from Stage only; j/k/l/f + Shift variants; inputs suppress bare keys; caller normalises Period/Slash→
      './'/'/'); `stepChangeAnnouncement(store,run)`="Step N of M started: <title>" (polite) + `approvalNeededAnnouncement
      (has)`='SXCLAW needs your approval' (assertive).
    • `mission/MissionControl.tsx` — `MissionControl(props)` returns JSX | null (null when run absent). ALL hooks
      (rootRef/stageRef/steerWrapRef, size via ResizeObserver, tab, userInspector, nowMs 1s tick while live, layout useMemo,
      rail-collapse effect, keydown useCallback) run BEFORE the `if(!run) return null`. Run Header = `<Core state=
      runCoreState size=m progress custody={custody==='agent'}/>` + objective (t-title-m ellipsis, optional) + `runStatusLine`
      + custody glyph (when agent) + Pause/Play・Stop(red-on-hover)・overflow buttons. Body = Stage (`.ap-mission-panes`:
      StepTrack width=CSS var --ap-steptrack-w · Live Surface slot `p.liveSurface` else placeholder w/ 36px view header ·
      Detail column when 2560+ `p.detailPanel`) + bottom overlay floating 16px above scrubber swapping SteerBar ↔
      CompletionSummary via `bottomSurface` (Follow-up Composer slot `p.followUpComposer` under completion) + Scrubber
      (hidden in Ask) ; Inspector (360px, MISSION_TABS tablist w/ Arrow/Home/End roving + approvals dot when pending, Now/
      Approvals wired, Context/Messages/Log = slot props else `<EmptyPanel>`; hide→reopen affordance drives userInspector).
      exactOptional: every forwarded optional callback conditionally spread; boolean data-* as strings; CSS vars cast
      `as React.CSSProperties & Record<string,string>`. Global keydown→`missionHotkey`→pause/resume/stop/focus-steer(DOM
      query `.ap-steer textarea`)/hand-back; nav keys left to bubble to the focused surface. Polite step-change + assertive
      approval-needed live regions (`.visually-hidden`). `onRailCollapsedChange` signals the host-owned Rail.
    • `mission/index.ts` barrel: `export {MissionControl, type MissionControlProps}` + `export * from './missionModel'`.
    • `mission/mission.css` — appended `.ap-mission*` shell rules (flex-col shell over --surface-stage; sticky header w/
      --ap-header-h + btn variants secondary/stop(danger hover)/ghost; body flex Stage+Inspector; panes StepTrack(--ap-
      steptrack-w)+Live(surface-input, 36px viewhead)+Detail(--ap-detail-w); bottom overlay absolute left=steptrack+24 /
      bottom=scrubber+16 (ask→16) centering steer/summary(max 760, max-h 60vh)/followup; scrubber --ap-scrubber-h; Inspector
      --ap-inspector-w w/ tabs-row + tab data-selected + amber dot + panel scroll; vertical reopen tab; EmptyPanel; reduced-
      motion kills btn transition).
    GATE (this window): tsc EXIT 0; vitest **806 pass / 81 files** (+18 missionModel tests, +1 file); `npm run build`
    **EXIT 0 (42.20s)** ⇒ R4 holds. Additive/not-mounted (MissionControl is exported but not yet mounted in App.tsx).
    NEXT = M6 Increment J: §16.5 timed-event **mock scenarios** (scripted AgentEvent streams driving the runs store so
    Mission Control + Command Center can be exercised without a live backend) + a dev-panel toggle (Ctrl+Alt+Shift+D) to
    launch/step/reset them. Pure event-fixture module + tests + a small dev harness component; additive/not-mounted.
    Then M6 is content-complete (still deferred: full §10.4 Live Surface streaming views; mounting into live App.tsx).
  - Increment J [DONE + R4-verified 2026-09-27 ~19:55]: §16.5 TIMED-EVENT MOCK SCENARIOS + DEV PANEL — M6
    CONTENT-COMPLETE. All under dev-only `apps/renderer/src/dev/mock-runtime/` (barrel comment: "Never imported by
    production paths — only the dev harness and tests reach for it"). Additive/not-mounted (main.tsx never imports the
    panel → production build tree-shakes it out; verified — full build EXIT 0). Built across two windows:
    • `eventScenarios.ts` (prior window) — pure timed AgentEvent stream builders for the 7 §16.5 scenarios.
      `scenarioRunId(id)='run-'+id`, `SCENARIO_IDS`, `buildEventScenario(id,startMs)`, `buildAllEventScenarios(startMs)`,
      `EventBody`/`TimedDraft`. `materialize` stamps seq=array index + `at`=iso(startMs+cumulative gapMs) so every stream
      is seq-contiguous 0..n-1 (§16.3 rule 1) and startMs-anchored. Shapes: organise-downloads (5 steps/40 actions/
      checkpoint od-cp1 filesChanged 40/3 outputs/completed), expense-form (custody agent→ready, approval ef-ap1 approved,
      egress, completed), flaky-browser (fb-a1 fails attempt 3/3, step fb-s2 failed, run.failed NET_TIMEOUT, checkpoint
      fb-cp1), takeover (run.paused/resumed, custody user→agent→ready, completed), offline-model (modelId gpt-cloud-xl,
      egress, plan.updated, agentMessage "...on-device model...", completed), long-run (30 steps/1000 actions), stress
      (3027 events / 1500 action pairs).
    • `eventPlayer.ts` (prior window) — pure replay model. `REPLAY_SPEEDS=[0.25,0.5,1,2,4]`, `DEFAULT_SPEED=1`,
      `eventOffsets`, `makeSession` (precomputes offsets, runId=events[0]?.runId ?? ''), `PlayerCursor{applied,elapsedMs}`
      + `START_CURSOR`, `advanceTo(session,cursor,elapsedMs)` (clock=max, never backwards, releases only due events),
      `stepOne`, `isComplete`, `totalDurationMs`, `InjectionKind`, `buildInjection(kind,base)` (seq placeholder 0;
      approval→approval.requested inj-ap-N relaxable true; question→question.asked inj-q-N 2 options; error→run.failed
      INJECTED retryable, stepId conditionally spread).
    • `eventScenarios.test.ts` + `eventPlayer.test.ts` (this-window group) — node vitest: contract-shape (7 scenarios,
      seq-contiguous, single-run, monotonic `at`, opens run.started, no needsReplayFrom, deterministic, startMs-anchored)
      + per-scenario projected-RunState via `project()`/`actionCount()` helpers feeding real events through applyEvents;
      player schedule/advanceTo/stepOne/isComplete + buildInjection (incl. a re-stamp-splice integration test proving an
      injection at lastSeq+1 folds in with no needsReplayFrom, pendingApprovalId set, status waiting).
    • `mock-runtime.css` (this window) — `.ap-devpanel-*` overlay chrome on real Aperture tokens (--scrim, --blur-s,
      --surface-overlay, --line-strong, --shadow-e2/e3, --volt-*, --control-m, --radius-*, --action-primary-bg, --red-300,
      --state-completed/error/waiting, --font-sans/mono). Root fixed inset-0 z 2147483000 flex-col; bar/brand+dot/group/
      label/select/btn(+primary+danger)/spacer/readout(+data-state)/progress>i/close/stage(>.ap-mission 100%)/empty/kbd +
      reduced-motion.
    • `MockRuntimePanel.tsx` (this window) — DEV-only harness. Outer `MockRuntimePanel()` returns
      `import.meta.env.DEV ? <MockRuntimePanelImpl/> : null` (DEV guard split so no hooks run conditionally). Impl owns a
      PRIVATE RunStore (never the app's): state open/scenarioId/speed/playing/store/cursor + refs storeRef/cursorRef/
      seqRef/nonceRef. session=useMemo(makeSession(buildEventScenario(scenarioId,START))), START=1_700_000_000_000 fixed
      anchor. `applyDue` RE-STAMPS every due event to a running seqRef (contiguous — with no injections reproduces the
      scenario's own 0..n seqs; an injection shifts the tail) then applyEvents. Global keydown Ctrl+Alt+Shift+D toggle +
      Escape close. Play loop: requestAnimationFrame, target=cursor.elapsedMs + realΔ×speed, advanceTo→applyDue→setCur,
      stop on isComplete (performance.now cadence, no wall clock into state). Handlers step/reset/emit (approval.resolved,
      run.stopped)/inject (approval|question|error via buildInjection, base with conditional stepId). Renders the dev bar
      (Scenario select, Play/Pause·Step·Reset, Speed 0.25–4×, Inject Approval/Question/Error, applied/total readout +
      progress + status, kbd hint, close) + `<MissionControl>` in `.ap-devpanel-stage` wired to the private store
      (onPause/onResume/onStop/onApprove/onDeny → the harness emit/inject path).
    • `dev/mock-runtime/index.ts` barrel exports eventScenarios + eventPlayer symbols + MockRuntimePanel (alongside the
      pre-existing estimate + static scenarios exports).
    GATE (this window): `npx tsc --noEmit -p apps/renderer/tsconfig.json` EXIT 0; FULL `npx vitest run apps/renderer/src`
    → **833 pass / 83 files** (0 fail); `npm run build` **EXIT 0 (1m 7s)** ⇒ R4 holds. Additive/not-mounted — the panel
    is never imported by a production path, confirmed by the clean full build. **===> M6 MISSION CONTROL CONTENT-COMPLETE**
    (Increments A–J all done + gated). STILL DEFERRED (unchanged): full §10.4 Live Surface streaming views; wiring
    Shell/CommandCenter/MissionControl/MockRuntimePanel into live App.tsx/AuthGate (mounting is destructive); Tier-A WebGL2
    shader. NEXT MILESTONE = **M7** per §16.4 (Custody overlay §13.30 + Permission dialog §13.18 second half), then M8
    Other screens, M9 Palette/system, M10 Hardening.

  === M7 COMPUTER CONTROL (renderer-buildable, additive; do NOT touch apps/desktop/src/main) — STARTED ===
  - Increment A [DONE + R4-verified 2026-09-27 ~20:10]: **PERMISSION DIALOG (§13.18 second half)** — new
    `apps/renderer/src/computer/` folder (M7 home). Files:
    • `computer/permissionModel.ts` (pure/DOM-free): `PermissionCapability` = command/estimateModel `CapabilityClass`
      (files|browser|spreadsheet|email|terminal); `PermissionDecision` = 'dont-allow'|'allow-once'|'allow-workspace';
      `ESCAPE_DECISION='dont-allow'` (Esc/scrim/close = deny for this run); `isGrant`; `capabilityResidency` (browser+email
      → 'cloud', rest → 'local'); `permissionTitle(cap,ws)` → exact PRD string "Allow SXCLAW to use Browser in Research?";
      `allowWorkspaceLabel(ws)` → "Allow in Research"; `DONT_ALLOW_LABEL` / `ALLOW_ONCE_LABEL`; `CAPABILITY_PERMITS`
      (per-cap "what this permits" 3-line lists, each ending in the guardrail that destructive/outbound still raises a
      separate Approval Card).
    • `computer/PermissionDialog.tsx` presentational, over the §13.26 `Modal size="s" role="dialog"`. Body = 24 px capability
      glyph (Lucide FolderOpen/Globe/Table2/Mail/SquareTerminal, matching §9.3) on a 48 px backing with its `ResidencyGlyph`
      badge (lower-right), then the permits `<ul>`. Footer three buttons L→R: Don't allow (secondary, data-modal-cancel),
      Allow once (this run) (ghost), Allow in <ws> (primary, data-modal-primary). `onClose→onDecide('dont-allow')` so
      Esc/scrim/X all deny. Title lives in the Modal header (h2, a11y-correct); minor deviation: glyph renders below the
      header title rather than above, to reuse the §13.26 primitive unchanged.
    • `computer/computer.css` `.ap-permission-*` (hero, glyph backing w/ data-residency local/cloud color, residency badge,
      permits list) — real Aperture tokens only; imported only by the component.
    • `computer/permissionModel.test.ts` (9 tests, node env): verbatim title string, button labels, decision/Esc contract,
      per-cap residency, permits coverage. • `computer/index.ts` barrel.
    GATE: `npx tsc --noEmit -p apps/renderer/tsconfig.json` EXIT 0; FULL `npx vitest run apps/renderer/src` → **842 pass /
    84 files** (+9, +1 file vs 833/83); `npm run build` **✓ 58.45s** ⇒ R4 holds. Additive/not-mounted (barrel unreferenced
    by main.tsx → tree-shaken). NEXT = M7 Increment B: **Custody Pill dodging (§13.30)** — pure dodge-geometry model
    (pill half vs next-action target point → slide to the other top-edge half 150 ms before, spring.smooth, return after) +
    prop-driven slide on `aperture/CustodyPill.tsx`. Then the **Computer screen**. DEFERRED (Electron main): overlay windows,
    setContentProtection, touch-to-pause native hook, per-display BrowserWindow custody source-of-truth.
  - Increment B [DONE + R4-verified 2026-09-27 ~20:26]: **CUSTODY PILL DODGING (§13.30)** — the pill slides to the
    OTHER half of the display's top edge 150 ms before the agent's next action would fire under it, then returns.
    Layering kept clean: the GEOMETRY lives in the `computer/` feature layer; `aperture/CustodyPill` gained only a
    presentational numeric prop (aperture never imports computer). Files:
    • `computer/dodgeModel.ts` (pure/DOM-free, node-safe): `CUSTODY_DODGE_LEAD_MS=150`; `DODGE_MARGIN_PX=12`;
      `DODGE_EDGE_PAD_PX=12`; `CustodyHalf`='left'|'right'; `Point`/`DodgeRect`/`DodgeInput`/`DodgeResult`;
      `halfOf(centerX,dw)` (< dw/2 → left, ties right); `targetUnderPill(input)` (target within pill rect ± margin, both
      axes); `dodgeHalf(input)` (the half FARTHER from the target); `halfDockX(half,pillW,dw,edgePad)` (centre in the
      chosen half, clamp fully on-screen, Math.round); `computeDodge(input)` → null when the target isn't under the pill,
      else `{ half, x, offsetX: round(x - pill.x) }`.
    • `aperture/CustodyPill.tsx`: added `dodgeOffsetX?: number` prop; root `<div>` now injects `--custody-dodge-x`
      via the cast `rootStyle = { color, ...(dodgeOffsetX ? {'--custody-dodge-x':`${n}px`} : {}) } as CSSProperties &
      Record<string,string>`. Slide uses the independent CSS `translate` property (NOT `transform`) so it composes with
      the existing `custody-pill-drop` `transform` keyframe (fill:both) without either clobbering the other.
    • `aperture/aperture.css`: `.custody-pill` gained `translate: var(--custody-dodge-x,0px) 0` +
      `transition: translate 340ms cubic-bezier(0.22,1,0.36,1)` (spring.smooth ≈ ease-out approximation); reduced-motion
      block gained `.custody-pill { transition:none }`. Existing drop-in animation/keyframes UNCHANGED.
    • `computer/dodgeModel.test.ts` (11 tests, node env): lead=150; halfOf split+ties-right; targetUnderPill inside/
      below-band/left/margin-12-vs-0; dodgeHalf away-from-target; halfDockX (left→250,right→970, narrow-display clamps
      left→12,right→68); computeDodge (null when clear; under-pill → half 'right', x 970, offsetX 360).
    • `computer/index.ts` barrel: appended the dodgeModel exports at `@APPEND-COMPUTER-INDEX`.
    GATE: `npx tsc --noEmit -p apps/renderer/tsconfig.json` EXIT 0; FULL `npx vitest run apps/renderer/src` → **853 pass /
    85 files** (+11, +1 file vs 842/84); `npm run build` **✓ 1m 2s** ⇒ R4 holds. Additive/not-mounted. NEXT = M7
    Increment C: **the Computer screen** (§10.x live surface still under the do-not-mount deferral; build the
    renderer-buildable presentational pieces additively).
  - Increment C [DONE + R4-verified 2026-09-27 ~21:02]: **THE COMPUTER SCREEN (§11.2)** — full presentational
    assembly of the control room, additive/not-mounted. Built across C1–C4:
    • C1 Custody Header (§11.2 pt 1): `computer/custodyHeaderModel.ts`(+test, 12) + `CustodyHeader.tsx`.
    • C2 Displays (§11.2 pt 2+8): `computer/displayArrangementModel.ts`(+test, 6) + `DisplayArrangement.tsx`
      (OS-arrangement scaling to 200px / 160px compact; per-tile capture/badge, miniature Custody Frame, control
      checkbox, mono.xs name+res).
    • C3 pure models: `computer/safetyModel.ts`(+test) — AccessScope order/labels/default 'ask-first'; 6-item
      ALWAYS_ASK_ITEMS (password-fields+purchases locked on); 3 SAFETY_TOGGLES + help; MIN_ACTION_GAP 0–1000/step
      50/def 150; STOP_SHORTCUTS. `computer/appAccessModel.ts`(+test) — 3 AppAccessLevels; detectSensitiveApp
      (keychain→password-manager→banking incl. `includes('bank')`); defaultAppAccess sensitive→'not-allowed';
      isHiddenFromCaptures. `computer/osPermissionModel.ts`(+test) — PermissionStatus→glyph (seal-tick/amber-dot/
      red-cross); MAC(Accessibility, Screen Recording[relaunch], Input Monitoring)/WINDOWS(UI Automation+admin note)/
      LINUX X11 vs Wayland lists; permissionModalButton (Waiting→Continue/Relaunch SXCLAW); permissionRowAction.
      `computer/controlSessionModel.ts`(+test) — ControlSession type; CONTROL_SESSION_LIMIT=20; href
      `/tasks/:id/runs/:id?at=`; formatActionCount/formatDisplayList/recentControlSessions/controlSessionLabel.
    • C4 components: `AccessScopePanel.tsx` (13.7-style segmented control + always-ask checkboxes, locked entries
      forced on), `SafetyPanel.tsx` (Toggle rows + Slider gap + read-only stop-shortcut kbds), `AppAccessTable.tsx`
      (Table: icon+name+hidden-from-captures flag, level Select, last-used mono, ResidencyGlyph; compact drops
      last-used), `OsPermissionList.tsx` (52px rows, inline StatusGlyph, Open-settings Button), and
      `ComputerScreen.tsx` (960px column, sections 32px apart; header+displays+scope+appaccess+safety+osperms+
      control-sessions Table/empty; responsive `data-compact` under 1280px → arrangement 160px + app-access compact).
    • `computer/computer.css`: appended screen shell/section chrome, segmented control, always-ask, safety rows +
      stop-shortcuts card, app-access cells, OS-perm rows (52px, glyph colors), sessions/app tables, responsive.
    • `computer/index.ts` barrel: appended safetyModel/appAccessModel/osPermissionModel/controlSessionModel symbols
      + AccessScopePanel/SafetyPanel/AppAccessTable/OsPermissionList/ComputerScreen exports.
    GATE: `npx tsc --noEmit -p apps/renderer/tsconfig.json` EXIT 0; FULL `npx vitest run apps/renderer/src` → **900
    pass / 91 files** (+47 tests, +6 files vs 853/85); `npm run build` **✓ 44.46s** ⇒ R4 holds. Additive/not-mounted.
    M7 Increment C COMPLETE. NEXT = M8 (Other screens) per §16.4; ComputerScreen mounting into live App.tsx stays
    under the do-not-mount deferral.

  === M8 OTHER SCREENS (renderer-buildable, additive; do NOT mount into live App.tsx) — STARTED ===
  §16.4 M8 scope: "Tasks, Files, Context, Workspaces and T20, Skills, Models with placement, Agents, Automations,
  Settings | Each screen's 18 points verified." Build renderer-buildable presentational pieces additively; do NOT
  wire into live App.tsx (mounting is destructive). One folder per screen, pure `*Model.ts`+`*.test.ts` (node env)
  + `*.tsx` components + shared `*.css` (imported by the component, NOT main.tsx until mounted) + `index.ts` barrel.
  - Tasks screen (§11.1) [DONE + R4-verified 2026-09-27 ~21:50]: full presentational assembly under new
    `apps/renderer/src/tasks/` folder. Additive/not-mounted (tree-shaken — no App.tsx wiring).
    • `tasks/taskModel.ts`(+`.test.ts`, 20 tests) — pure §11.1 model: TaskState(9)/TaskView/TaskScope/TaskFilters/
      TaskSort/GroupBy/RowAction/BulkAction/BoardColumn + labels; taskInView, queryTasks (filter view+scope+filters
      then sort → readonly Task[]), groupTasks (state order needs-you-first / date buckets today/yesterday/this-week/
      earlier, drops empty), boardColumns(tasks,nowMs,compact) (compact drops Done-today → 3 cols), defaultGroupBy,
      hasActiveFilters, taskTimestamp, taskStateVisual/taskLineTwo/rowActionsFor/taskRowAccessibleName, taskEmptyCopy
      (view,hasFilters), bulkActionsForView (archived→re-run/export/'Delete permanently' danger; else archive/re-run/
      export/delete). NO Date.now (deterministic; `new Date(ms)` numeric-arg allowed in startOfDay).
    • `tasks/taskFormat.ts`(+`.test.ts`, 10 tests) — pure formatters: formatTaskDuration (''/45s/1m 20s/2h 5m),
      formatRelativeTime (scheduled/just now/Nm/Nh/Nd ago else short Intl date), formatRelativeTimeLong ("2 hours ago"
      pluralized, >7d long Intl date). Deterministic given nowMs.
    • `tasks/TaskRow.tsx` (§13.11): 52px two-line row, 24px state slot (live <Core> for in-flight, 16px glyph for
      finished), title + status line 2 (step/question/result/failure), right meta cluster (cap glyphs, workspace dot
      --ws-tint, model, 48-tick <Progress> running, duration, time), hover-reveal action IconButtons; needs-you 2px
      amber left stripe; role=row, aria-label=taskRowAccessibleName, Enter opens.
    • `tasks/TaskCard.tsx` (§13.12): 280–360px column card, surface.raised/radius.l/e1 shadow, Core + 2-line-clamp
      title + More-on-hover, 2-line-clamp mid line, running tick bar, bottom caps+outputs+time; needs-you inner-left
      amber stripe; button role, aria-pressed.
    • `tasks/TaskBoard.tsx` (§11.1 pt4): 3–4 columns (Queued/Running/Needs you/Done today), horizontal scroll, cards
      in role=list.
    • `tasks/TasksScreen.tsx` (§11.1 assembly): 56px header (title + New task/Ctrl+N Kbd), 40px toolbar (pill view
      <Tabs> w/ counts, Status/Model/Capability filter-chip menus via local MenuTrigger render-child [wraps trigger in
      ref'd span → getBoundingClientRect → <Menu anchorRect> since Chip/Button don't forward refs; models/caps derived
      unique+sorted from tasks], Has outputs/Had errors/Used cloud toggle chips, Clear, 240px search <TextField
      variant=search label="Filter tasks">, sort menu, group-by menu, List/Board toggle IconButtons), body (loading→6
      skeletons / <ErrorPanel> / <EmptyState ListChecks> / <TaskBoard> / grouped role=grid list of <TaskRow>), 44px
      bulk bar via bulkActionsForView when rows selected. Presentational: all data+callbacks via props, nowMs passed
      in. exactOptional handled by conditional spreads throughout (durationText, selectedId={selected[0]!} only when
      exactly one, aria-label only when group.label, ErrorPanel desc/onRetry, EmptyState action).
    • `tasks/tasks.css` — all `.ap-task-*` (row/card/board) + `.ap-tasks-*` (screen/header/toolbar/filters/search/
      body/list/group/skeleton shimmer/bulkbar/layout/menu-anchor) classes on REAL Aperture tokens only (--row-2,
      --radius-m/l/full, --shadow-e1, --surface-hover/selected/raised/elevated/stage/chrome, --line-subtle/default/
      strong, --focus-ring, --amber-300/400, --seal-400, --red-300/400, --volt-400, spacing/font vars) incl.
      visually-hidden `.ap-tasks-search .ap-field-label` (clip-rect) + `@media (prefers-reduced-motion:reduce)` blocks.
      Imported by TasksScreen.tsx + TaskBoard.tsx (mirrors computer/*.tsx `import './computer.css'` convention).
    • `tasks/index.ts` barrel: `export * from './taskModel'` + the 3 formatters + TaskRow/TaskCard/TaskBoard/
      TasksScreen (+ prop types + TasksScreenError).
    GATE (this window): `npx tsc --noEmit -p apps/renderer/tsconfig.json` EXIT 0; FULL `npx vitest run apps/renderer/
    src` → **925 pass / 93 files** (+10 taskFormat this window; taskModel's 20 already counted); `npm run build`
    **EXIT 0 (53.67s)** ⇒ R4 holds. Additive/not-mounted. NEXT = M8 Files screen (§11.x), then Context, Workspaces+
    T20, Skills, Models w/ placement, Agents, Automations, Settings. No `npm run package` until M8 milestone close.
  - Files & Context screen (§11.3) [DONE + R4-verified 2026-09-27 ~17:05]: full presentational assembly under
    `apps/renderer/src/files/` (ONE folder houses BOTH screens — same PRD §11.3 section, shared `files.css`).
    Additive/not-mounted (tree-shaken — no App.tsx wiring). Pure models `filesModel.ts`/`contextModel.ts` already
    existed; this window added their test suites + all components + CSS + barrel.
    • `files/filesModel.test.ts` (NEW, pure-logic node-env): accessStripe, formatFileSize (base-1024, '' for -1/NaN),
      groupThousands, formatModified (soon/just now/5m/3h/2d/YYYY-MM-DD), indexSummary/indexProgressLabel/indexFraction,
      stillIndexingNote, folderResidency, breadcrumbs (POSIX + `C:\Work\SXCLAW`), filterFiles, compareFiles/sortFiles
      (folders-first; name asc, size/modified/used-by desc), fileContextMenu (Reveal label per platform), folderError,
      empty copy, fileAccessibleName, DEFAULT_EXCLUSIONS.
    • `files/contextModel.test.ts` (NEW): contextScopeLabel, firstLine, tab filtering/counts, sortContext (proposed
      floats, updatedMs fallback), memoryKeyDecision (a→accept/d→dismiss), NEW_CONTEXT_KINDS, contextEmptyCopy
      ("Nothing is remembered silently" + memories action undefined), contextAccessibleName.
    • `files/FileItemRow.tsx` (§13.24): --row-1 row, 2px access stripe (signal=read/volt=read-write/none=excluded),
      16px kind glyph (KIND_ICON Record<FileKind,LucideIcon>), name + `.ext` + Excluded/Missing badge, mono size +
      modified (or <Progress type=ticks> when indexing), used-by count + volt writer dot (title=task). role=row,
      onClick=select, onDoubleClick/Enter=open, onContextMenu→{x,y}.
    • `files/FolderScopeList.tsx`: 240px rail; folder glyph, name, residency icon (HardDrive/Cloud), access label
      [data-access], indexSummary, indexing <Progress ticks value=indexFraction*100>, and folderError block with
      Button actions (FOLDER_ACTION_LABEL locate/remove/open-settings). Conditional-spread onSelect/onFolderAction.
    • `files/ContextItemRow.tsx`: two-line row, KIND_ICON (instruction=ScrollText/fact=CircleCheck/note=StickyNote/
      memory=Brain), title + "Proposed" chip + firstLine preview + scope; actions span (stopPropagation) w/ Accept/
      Dismiss Buttons (proposed) OR <Toggle checked=enabled aria-label="Used by SXCLAW">. Enter=select; a/d on proposed.
    • `files/FilesScreen.tsx` (§11.3 assembly): 56px header (title + Add folder), 40px toolbar (compact folder
      dropdown via MenuTrigger, breadcrumb crumbs, filter TextField, sort MenuTrigger, List/Columns IconButton toggle),
      body: EmptyState when no folders; else FolderScopeList rail (hidden when compact<1280px) + main (indexnote,
      skeletons/ErrorPanel/folderEmptyCopy EmptyState w/ Clear-filter variant='secondary', or list). List = role=grid
      w/ sticky listhead (List view only) + FileItemRow per file (columns view adds is-columns → CSS multi-column);
      + FileInspector (Preview/Details/Used-by pill Tabs) when a file selected; + context <Menu at={{x,y}}>. Helpers
      MenuTrigger/Check14/FileInspector/InspectorRow. menuItems map m.danger→{destructive:true}.
    • `files/ContextScreen.tsx` (§11.3 assembly): 56px header (title + New item MenuTrigger of NEW_CONTEXT_KINDS),
      toolbar (pill Tabs All/Instructions/Facts/Notes/Memories w/ counts + filter TextField), body: skeletons/
      ErrorPanel/EmptyState(contextEmptyCopy, action only when copy.action && onNewItem)/list of ContextItemRow +
      ContextInspector when selected (kind/title/scope; proposed Accept/Dismiss + "nothing is remembered silently"
      note OR enabled Toggle; markdown <textarea readOnly={!onEditContent}>). Helpers MenuTrigger/Sparkle20/Inspector.
    • `files/files.css` — all `.ap-file-row`/`.ap-folder-*`/`.ap-files-*`/`.ap-ctx-row`/`.ap-context-*` classes on
      REAL Aperture tokens only (--row-1/2/nav, stripe --signal-400/--volt-400, --residency-local/cloud, --iris-400,
      --amber-300/400, --red-300/400, --surface-input, --font-mono, shimmer `ap-files-shimmer` +
      prefers-reduced-motion). Three-pane flex body; is-columns column-width:340px; inspectors 300px/360px.
    • `files/index.ts` barrel: `export * from './filesModel'` + `'./contextModel'` + FileItemRow/FolderScopeList/
      FilesScreen(+FilesScreenError)/ContextItemRow/ContextScreen(+ContextScreenError) w/ prop types.
    Fixes this window: removed unused `FILE_KIND_LABEL as KINDS` alias (noUnusedLocals); MenuItem danger flag is
    `destructive?` not `danger`; context menu uses `at={{x,y}}` (FileItemRow passes {x:e.clientX,y:e.clientY});
    Check14 renders lucide <Check size=14>; EmptyStateAction.variant only 'primary'|'secondary' → Clear-filter uses
    'secondary' (was 'ghost'→TS2375).
    GATE (this window): `npx tsc --noEmit -p apps/renderer/tsconfig.json` EXIT 0; FULL `npx vitest run apps/renderer/
    src` → **958 pass / 95 files** (+33 tests, +2 files vs Tasks-window 925/93); `npm run build` **EXIT 0 (50.75s)**
    ⇒ R4 holds. Additive/not-mounted. NEXT = M8 Workspaces + T20 (§11.4), then Skills, Models w/ placement, Agents,
    Automations, Settings. No `npm run package` until M8 milestone close.
  - Workspaces + T20 (§11.4) [DONE + R4-verified 2026-09-27 ~22:30]: full presentational assembly under
    `apps/renderer/src/workspaces/` — the Workspace Switcher (§11.4 combobox), the /workspaces overview + six-tab
    Inspector, the New workspace modal, and the pure T20 switch-choreography model. Additive/not-mounted (tree-shaken —
    no App.tsx wiring). Pure `workspacesModel.ts` + `WorkspaceRow.tsx` + `WorkspaceSwitcher.tsx` + the 17-case
    `workspacesModel.test.ts` pre-existed; this window added the overview row, the full screen, the CSS + barrel, and one
    additive model field.
    • `workspacesModel.ts` — added optional `preset?: PermissionPreset` to the `Workspace` interface (non-breaking; the
      test factory omits it). Model surface unchanged otherwise: 8 tints (WORKSPACE_TINTS/TINT_LABEL/TINT_HEX/
      workspaceTintVar), RESIDENCY_LABEL, ComputerScope+COMPUTER_SCOPE_LABEL, 7 PERMISSION_CAPABILITIES+PERMISSION_LABEL,
      3 presets (PRESET_ORDER/PRESET_LABEL/DEFAULT_PRESET='balanced'/PRESET_MATRIX verbatim §11.4 cells/NEVER_ALLOW_NOTE/
      permissionTone allow|ask|always-ask), filterWorkspaces/sortWorkspaces, MAX_SWITCH_HINTS=8/switchShortcut
      (Ctrl+Shift+1..8), switcherSubtitle/folderCountLabel/offlineFoldersNote/formatLastActive (deterministic, nowMs in),
      OVERVIEW_COMPACT_BELOW=1280/WORKSPACE_SWITCHER_WIDTH=560, 6 WORKSPACE_INSPECTOR_TABS+labels, NewWorkspaceDraft/
      newWorkspaceDraft/canCreateWorkspace, full T20_TIMELINE + timing consts (switcher-exit 140 / stage-exit 160 /
      shutter 360 / state-light cross-fade 900 / complete 520 / tint-preview blend 0.3@220ms / loading 300+spin 1200),
      SWITCHER_EMPTY_HINT/switchAnnouncement/switcherRowAccessibleName/overviewRowAccessibleName.
    • `WorkspaceOverviewRow.tsx` (§11.4 /workspaces) — 52px grid row: tint dot (+amber offline sub-dot) + name +
      residency glyph (HardDrive/Cloud), folder count, default agent, default model (`!compact`), computer scope glyph+word
      (`!compact`), running(volt)/waiting(amber) `.ap-ws-count` badges else "—", last active. role=row, Enter=select,
      dblclick=switch, aria-label=overviewRowAccessibleName. Model+computer columns hide under 1280px (§11.4 pt13).
    • `WorkspacesScreen.tsx` — 56px header (h1 + New-workspace primary) + body: EmptyState (FolderPlus, SWITCHER_EMPTY_HINT)
      when empty, else overview grid (sticky head, `--wso-cols` 7-col / 5-col compact) + WorkspaceInspector (340px, six
      underline Tabs: General InfoRow dl / Folders count+offline / Apps scope / Permissions PresetPicker+PermissionMatrix
      [PRESET_MATRIX[preset][cap] toned] +NEVER_ALLOW_NOTE / Defaults agent+model Selects / Danger Archive+Delete w/ two
      ConfirmDialogs, delete uses confirmWord={ws.name}) + NewWorkspaceModal (size='l' 600px; 4 sections Name+TintPicker /
      Folders [path TextField + read/read-write Select + remove] / Permission preset / Defaults; Create enabled once name
      non-empty; dirty-guard). Sub-components InfoRow/Field/PresetPicker/PermissionMatrix/TintPicker. exactOptional handled
      via conditional-spread callbacks throughout; nowMs passed in.
    • `workspaces.css` — all `.ap-ws-*`/`.ap-wso-*` classes on REAL Aperture tokens only (dark-only). Two token fixes
      applied: count-badge text `--ink-900` (does not exist) → `--ink-75` + font-weight 600; matrix always-ask cell coral
      (uncertain) → `--red-300`/`--red-400` (confirmed present). Shared count badges, switcher panel+row, overview grid,
      screen shell, inspector + panes, preset cards, permission matrix, defaults, danger, modal sections, folders grid,
      8×24px tint picker. Imported by the screen component (not main.tsx until mounted).
    • `index.ts` barrel: `export * from './workspacesModel'` + WorkspaceRow/WorkspaceSwitcher/WorkspaceOverviewRow/
      WorkspacesScreen (+ prop types).
    GATE (this window): `npx tsc --noEmit -p apps/renderer/tsconfig.json` EXIT 0; FULL `npx vitest run apps/renderer/src`
    → **975 pass / 96 files** (+17 workspacesModel already counted; overview/screen not render-tested per node-env
    convention); `npm run build` **EXIT 0 (53.34s)** ⇒ R4 holds. Additive/not-mounted. NEXT = M8 Skills (§11.5), then
    Models w/ placement, Agents, Automations, Settings. No `npm run package` until M8 milestone close.
  - Skills (§11.5) [DONE + R4-verified 2026-09-27]: full presentational assembly under `apps/renderer/src/skills/` —
    the /skills overview (Class Index + grouped Capability List + detail Inspector + install-time Permission Review
    modal) AND the /skills/new + /skills/:id authoring page. Additive/not-mounted (tree-shaken — no App.tsx wiring).
    Pure `skillsModel.ts` + its 31-case `skillsModel.test.ts` pre-existed; this window added the authoring page + barrel
    on top of the already-built model/tests/CSS/5 components (CapabilityRow, ClassIndex, SkillInspector,
    PermissionReviewModal, SkillsScreen).
    • `skills/SkillAuthoring.tsx` (NEW, §11.5 two-column page): header (Back IconButton + Sparkles + "New skill"/"Edit
      skill" + Cancel ghost + primary "Create skill"/"Save version" disabled when !canSaveSkill). LEFT form
      `.ap-skills-author-form`: Name TextField; grid2 = Slash command TextField (helper `Runs as ${slashCommandLabel}`)
      + Class Select (CAPABILITY_CLASS_ORDER); Description `variant="multiline" rows={2}`; Instructions
      `variant="markdown" rows={8}`; Parameters row-builder (`.ap-skills-param-row` 5-col grid: Name / Type Select
      (PARAM_TYPES) / Required Checkbox / Default / Trash2 remove; empty note when none; "Add parameter" ghost);
      Permissions checkboxes (SKILL_PERMISSION_ORDER); Tools-allowed `multiline rows={3}` bound to a local `toolsText`
      via `editTools` (splits lines → trimmed non-empty `tools[]`). RIGHT 360px Test panel `.ap-skills-test`: head
      "Test · Sandbox/Ask mode" (defaultTestMode) + Run test primary (`disabled={!canSave||testing} loading={testing}`);
      body shows a `variant="path"` sandbox-folder field when `skillWritesFiles`, per-parameter value TextFields, then
      either the empty note (stepIndex<0) or an `<ol.ap-skills-steptrack>` of `.ap-skills-step is-{done|running|pending}`
      driven by a deterministic setTimeout step effect (TEST_STEP_MS=460; NO Date/random). Deterministic `nextParamId`
      (index-based `p{n}`, de-duped). exactOptional handled: Select single-select cast `(Array.isArray(v)?v[0]??'x':v)
      as Union`; `paramValues[p.id] ?? ''` for noUncheckedIndexedAccess; concrete inline onChange arrows throughout.
    • `skills/skills.css` — appended step-state colours (`.ap-skills-step.is-done`/`.is-running`/`.is-pending` +
      `.ap-skills-step-dot` + volt running dot). Authoring two-column layout CSS already present.
    • `skills/index.ts` barrel (NEW): `export * from './skillsModel'` + CapabilityRow/CLASS_ICON + ClassIndex +
      SkillInspector + PermissionReviewModal(+WorkspaceRef) + SkillsScreen + SkillAuthoring.
    Fix this window: one TS1005 (a chunked Edit had consumed SkillAuthoring's closing `}`) — re-appended the brace after
    the final `return (...)`; tsc then EXIT 0.
    GATE (this window): `npx tsc --noEmit -p apps/renderer/tsconfig.json` EXIT 0; FULL `npx vitest run apps/renderer/src`
    → **1006 pass / 97 files**; `npm run build` **EXIT 0 (43.58s)** ⇒ R4 holds. Additive/not-mounted. NEXT = M8 Models
    w/ placement (§11.6), then Agents, Automations, Settings. No `npm run package` until M8 milestone close.
  - Models w/ placement (§11.6) [DONE + R4-verified 2026-09-28]: full presentational assembly under
    `apps/renderer/src/models/` — the /models screen (role-default selector strip, local-compute instrument line,
    provider-grouped rows, placement popover, model inspector, Add-endpoint modal). Additive/not-mounted (tree-shaken,
    no App.tsx wiring). Pure `modelsModel.ts` + tests pre-existed and were gate-passed a prior window; this window
    finished the LAST pieces: ModelsScreen.tsx (assembly), index.ts (barrel), and models.css (the whole stylesheet).
    • `models/ModelsScreen.tsx` — controlled/presentational assembly. 56px header (Add-endpoint primary Button) + pill
      Tabs (All/On-device/Cloud/Endpoints, live counts) + search TextField (Ctrl+F focus, typing-guarded J/K nav + 'd'
      set-default via matchShortcut). RoleDefaults strip; LocalComputeLine when tab∈{all,on-device}; body = provider
      sections (ProviderSection→ModelRow) or EmptyState; right ModelInspector docked ≥1920 / drawer when compact +
      selected. Overlays: Menu (modelMenuItems), PlacementPopover (live draft: pMode/pLayers/pContext/pKeep seeded in
      openPlacement, each onChange* set+emitPlacement), AddEndpointModal. UI-side KV estimate
      `pKvPerK=max(0.03,(totalLayers/32)*0.125)` (no KV field on model). exactOptional handled via conditional spreads
      (defaultModelIds/onChangeRole/onClose/provider/estTps) + RoleCard.onChange widened to required union.
    • `models/index.ts` barrel — ModelsScreen(+Props), ModelRow(+Props), ProviderSection(+Props), LocalComputeLine,
      RoleDefaults, PlacementPopover(+Props), AddEndpointModal, ModelInspector, `export * from './modelsModel'`.
    • `models/models.css` — full dark-only Aperture stylesheet (all tokens, no literals): screen shell, role-defaults
      strip (`.ap-role-*`), compute line (`.ap-compute-*` incl .is-cpu/.is-generating), provider section (sticky
      header), model row (2-line, residency stripe, speed bar, placement badge, load states, price, compact wrap),
      placement popover (`.ap-placement-*` + pop-in keyframe), model inspector (`.ap-mi-*`), Add-endpoint modal
      (`.ap-add-endpoint-modal{width:560px!important}` over the 520px "m" preset, `.ap-endpoint-*`, `.ap-spin`
      keyframe for the test-loader icon, discovered-models list).
    Fix this window: one TS2345 in AddEndpointModal.tsx — the success branch passed `testCheckStates(...)`
    (`TestCheckState[]`) to `testRunSucceeded()` which wants raw `TestOutcome[]`; corrected to `testRunSucceeded(outcomes)`
    and dropped the now-unused `finalStates` local. tsc then EXIT 0.
    GATE (this window): `npx tsc --noEmit -p apps/renderer/tsconfig.json` EXIT 0; FULL `npx vitest run apps/renderer/src`
    → **1048 pass / 98 files**; `npm run build` **✓ built in 42.16s** ⇒ R4 holds. Additive/not-mounted. NEXT = M8 Agents
    (§11.7), then Automations (§11.8), Settings (§11.9). No `npm run package` until M8 milestone close.
  - Agents (§11.7) [DONE + R4-verified 2026-09-28]: full presentational assembly under
    `apps/renderer/src/agents/` — the /agents screen (56px header + New-agent; profile list of 52px two-line
    AgentRows built-ins-first-then-custom-alpha with J/K + Ctrl+D nav; seven-section editor Identity/Instructions/
    Defaults/Capabilities/Behaviour/Outputs beside a Test panel that docks as a 360px column ≥1440 and folds to an
    Edit/Test tab pair below; editable profiles auto-save 500ms after last change w/ Saved chip; built-ins read-only,
    Ctrl+D duplicates to edit). Additive/not-mounted (tree-shaken, no App.tsx wiring). Pure `agentsModel.ts` (451 lines)
    + `agentsModel.test.ts` (31 tests) pre-existed + gate-passed a prior window. Sub-components AgentRow.tsx,
    AgentCapabilityTree.tsx (tri-state class checkboxes → expand to per-skill), AgentTestPanel.tsx (deterministic
    5-step track Reading/Checking caps/Planning/Running/Writing @480ms, no clocks; Ctrl+Enter runSignal) done prior.
    This window finished the LAST pieces: AgentProfileEditor.tsx (six-section form + docked/tabbed Test), AgentsScreen.tsx
    (assembly: state, debounced-setTimeout autosave, duplicate/create/delete, J/K+Ctrl+D+Ctrl+Enter keyboard), index.ts
    (barrel), and agents.css (whole stylesheet).
    • `agents/agentsModel.ts` — added `export type { CapabilityClass } from '../skills/skillsModel'` re-export (editor +
      screen import the class type from './agentsModel'; was imported but not re-exported → would fail tsc).
    • `agents/AgentProfileEditor.tsx` — fully-controlled six-section form; model Select shows a disabled "Model not
      available" row + AlertTriangle warn when `modelMissing`; inline field errors via `profileFieldErrors`; TextField
      uses `variant="number"` (NOT `type`) + `helper` (NOT `hint`); danger action = `variant="danger-ghost"`; optional
      `onDelete` passed only for non-built-ins via conditional spread; docked (≥1440) = scroll form + 360px test aside,
      stacked = underline Tabs Edit/Test.
    • `agents/AgentsScreen.tsx` — owns `list`/`selectedId`/`width`/`saveState`/`runSignal`; `idSeq` ref → deterministic
      `agent-custom-N` ids (NO Date.now/Math.random); width tracked via resize listener when host omits `width`; autosave
      debounced `AGENT_AUTOSAVE_DELAY_MS`=500 then Saved→idle after 1600ms; keyboard run-test/duplicate fire before the
      typing gate, J/K after; EmptyState (Bot icon + AGENTS_EMPTY_HINT + Ctrl+D Duplicate action) when no custom profiles.
    • `agents/index.ts` barrel — AgentsScreen(+Props), AgentRow(+Props+AgentRowModelRef), AgentProfileEditor(+Props),
      AgentCapabilityTree(+Props), AgentTestPanel(+Props), `export * from './agentsModel'`.
    • `agents/agents.css` — full dark-only Aperture stylesheet (all tokens, no literals): screen shell/header/body,
      320px profile list, 52px row (`.ap-agent-row/.is-selected`, mark square, chips w/ `.is-unavailable` amber,
      cap glyphs, workspace tint dots), capability tree (`.ap-cap-*`, chevron rotate on `.is-open`, indented skills),
      editor head (mark/titles/actions, `.ap-agent-save.is-pending/.is-saved/.is-idle`), read-only amber note,
      docked 360px `.ap-agent-editor-test` + stacked Tabs, seven-section form (`.ap-agent-section`, `.ap-agent-grid-2`,
      identity/spend rows, model-warn), test panel (`.ap-agent-test-*`, step states), and its OWN `.ap-spin`/`@keyframes`
      (AgentTestPanel uses className="ap-spin") + prefers-reduced-motion guard. NO new App.tsx wiring.
    GATE (this window): `npx tsc --noEmit -p apps/renderer/tsconfig.json` EXIT 0 (clean, no fixes needed — primitive
    signatures verified by reading source before writing); FULL `npx vitest run apps/renderer/src` → **1079 pass /
    99 files**; `npm run build` **✓ built in 42.51s** ⇒ R4 holds. Additive/not-mounted. NEXT = M8 Automations (§11.8:
    Ctrl+6, triggers Schedule/Folder change/App event/At login/Manual, 52px two-line rows, WHEN/DO/THEN Automation
    Sentence, run history), then Settings (§11.9). No `npm run package` until M8 milestone close.
  - Automations (§11.8) [DONE + R4-verified 2026-09-28]: full presentational assembly under
    `apps/renderer/src/automations/` — the /automations screen (Ctrl+6): 56px header (title + failures-in-24h
    warning chip + New automation), a 360px list of 52px two-line AutomationRows (enabled-first then alphabetical,
    J/K nav, Space toggle, Ctrl+Enter run-now), beside the detail = the WHEN/DO/THEN Automation Sentence + run
    history (docks as a 360px right column ≥1280, folds below under that). Editing auto-saves 500ms after the last
    change with a Saved chip; Run now prepends a running entry that settles to success after a beat. Additive/not-
    mounted (tree-shaken — no App.tsx wiring). Pure `automationsModel.ts` + its 40-case `automationsModel.test.ts`
    pre-existed + gate-passed a prior window; components AutomationRow/AutomationRunHistory/AutomationSentence were
    built in the prior window. This window finished the LAST pieces: AutomationDetail.tsx, AutomationsScreen.tsx,
    automations.css, and index.ts (barrel).
    • `automations/AutomationDetail.tsx` — controlled detail composing AutomationSentence + AutomationRunHistory.
      Header = trigger mark `.ap-auto-detail-mark is-{kind}` (TRIGGER_ICON schedule=CalendarClock/folder=FolderSync/
      app-event=Webhook/at-login=LogIn/manual=MousePointerClick), inline name TextField (`{...nameErr}` conditional-
      spread for exactOptional), sub line `TRIGGER_LABEL[kind] · modeChipLabel(task.mode)`; actions = save chip
      `.ap-auto-save is-{saveState}`, enabled Toggle, Run now (primary, disabled=!canRunNow), Duplicate (ghost, gated),
      Delete (danger-ghost, gated). Docks (runHistoryDocksBeside(width) ≥1280) = `.ap-auto-detail-body` scroll+aside;
      else stacked scroll with `.ap-auto-detail-history-below`. Exports `type SaveState`/`saveStateLabel`.
    • `automations/AutomationSentence.tsx` — the three WHEN/DO/THEN blocks (node-dot connector; `.is-enabled` lights
      the rail per §11.8 pt 7). WHEN = trigger Select + schedule (cadence/at/weekday/day-of-month + "Next 3 runs") /
      folder+pattern / app-event / at-login/manual hints; DO = intent multiline + context Chips (raw `<input>` for
      Enter capture) + Mode/Agent/Model Selects; THEN = notify/save-to-folder/summary toggles + Autopilot (amber warn)
      + timeout (waitMinutes + onTimeout) + run-on-missed. (Built prior window; contents confirmed this window.)
    • `automations/AutomationsScreen.tsx` — list+detail assembly mirroring AgentsScreen. `RUN_SETTLE_MS=2600`; owns
      `list`/`selectedId`/`width`/`now`/`saveState`; `idSeq`/`runSeq` refs → deterministic `auto-custom-N`/`run-live-N`
      (Date.now used only for LIVE runtime seeds/interval/startedAt, allowed in .tsx; NO Math.random). commit() debounces
      AUTOMATION_AUTOSAVE_DELAY_MS=500 → onSaveAutomation + Saved→idle after 1600ms. duplicate/create/remove; runNow
      prepends running then settles to ok. Keyboard via matchAutomationShortcut (run-now before typing guard). EmptyState
      (CalendarClock, "Automate the routine", AUTOMATIONS_EMPTY_HINT) when the list empties. Null-safe selected.
    • `automations/automations.css` — full dark-only Aperture stylesheet (all tokens, no literals): screen shell
      `.ap-automations*`, 52px row `.ap-auto-row*` (glyph, autopilot chip, unavailable amber chip, last-run status
      glyph is-ok/failed/running/skipped), detail head/mark(per-kind tint)/save chip, sentence `.ap-auto-sentence`
      node-dot connector (::before base rail + ::after volt gradient scaleY 0→1 on .is-enabled, 320ms ease-out;
      `.ap-auto-node` 9px dot lighting to volt-400 with staggered 60ms/120ms delays on blocks 2/3), block frames,
      grid-2, chips/chip-input, guardrails/autopilot-warn, run history `.ap-auto-history/.ap-auto-run*`. Own `.ap-spin`
      + `@keyframes ap-spin` + responsive (≤900px narrows list, collapses grid) + `@media (prefers-reduced-motion:reduce)`
      guard. Success = `var(--state-completed, var(--seal-400))`, failed = `var(--state-error, var(--red-400))` (NO
      `--state-ok` token exists). Imported by AutomationsScreen.tsx (not main.tsx until mounted).
    • `automations/index.ts` barrel — AutomationsScreen(+Props), AutomationDetail+saveStateLabel(+Props,+SaveState),
      AutomationSentence(+Props,+Ref), AutomationRow(+Props), AutomationRunHistory(+Props), `export * from './automationsModel'`.
    GATE (this window): `npx tsc --noEmit -p apps/renderer/tsconfig.json` EXIT 0 (clean, no fixes — primitive/model
    signatures verified by reading source before writing); FULL `npx vitest run apps/renderer/src` → **1119 pass /
    100 files**; `npm run build` **✓ built in 42.84s** ⇒ R4 holds. Additive/not-mounted. NEXT = M8 Settings (§11.9) —
    the LAST M8 screen; then M8 milestone close (full gates + `npm run package`). No `npm run package` until then.

  === M8 SETTINGS (§11.9) — THE LAST M8 SCREEN — COMPLETE + R4 PASSED (2026-09-28 ~02:37) ===
  Schema-driven Settings surface, additive, NOT mounted into App.tsx. Files (all under
  `apps/renderer/src/settings/`):
    • `settingsModel.ts` (PRE-EXISTING, 558 lines) + `settingsModel.test.ts` (40 tests) — the pure model:
      SETTINGS_SCHEMA (12 sections; 'keyboard' is NOT schema-driven → KEYBOARD_GROUPS), SettingDef/kind,
      values override-only, search (filterSettings/matchesBySection/splitHighlight), disk/GPU samples,
      shortcut conflict detection, section order/labels/dropdown breakpoint 1280.
    • `Segmented.tsx` (PRE-EXISTING) — role=radiogroup, sliding volt indicator via --seg-count/--seg-index,
      roving tabindex, arrow/Home/End nav.
    • `ShortcutRecorder.tsx` (edited earlier: renders "Not set" for empty chord; aria-label falls back).
    • `SettingRow.tsx` — one row per SettingDef; control by kind (toggle+cue-preview, select, segmented,
      slider, shortcut, action, link, path, info); disk-usage 48-tick bars; copyable GPU report card;
      non-default volt dot + Reset; requiresRelaunch tag; splitHighlight search marks.
    • `KeyboardPanel.tsx` — the non-schema keyboard section: KEYBOARD_GROUPS, ShortcutRecorder per binding,
      live conflict detection → ConfirmDialog ("… is used by X. Replace it?") that unassigns displaced owner
      then rebinds; Reset all / Export / Import toolbar.
    • `SettingsScreen.tsx` — 200px section nav (Select dropdown <1280px via ResizeObserver), reading column,
      Ctrl+F live search across all sections, instant-apply + transient "Saved", relaunch banner
      (changedRelaunchSettings), danger/confirmWord actions via ConfirmDialog (Reset SXCLAW gated on "reset").
      Owns its own state; onRelaunch?() prop only.
    • `index.ts` barrel — SettingsScreen(+Props), SettingRow(+Props), KeyboardPanel(+Props), Segmented(+Props,
      +Option), ShortcutRecorder(+Props), `export * from './settingsModel'`.
    • `settings.css` — COMPLETED this window (dark-only Aperture tokens): header/search/saved-flash/relaunch
      banner, nav+dropdown (:has), reading column, group/row internals (dot/relaunch-tag/reset/hl), toggle-wrap,
      path (mono ellipsis), info, disk-usage 48-tick bars (.is-on → volt-500), GPU report card, Segmented
      (grid repeat(--seg-count,1fr) + indicator translateX(--seg-index*100%) 180ms), ShortcutRecorder chip
      (.is-recording volt glow), KeyboardPanel, and a `@media (prefers-reduced-motion:reduce)` guard.
    GATE (this window): `npx tsc --noEmit -p apps/renderer/tsconfig.json` **EXIT 0** (clean, no fixes —
    class names cross-checked against SettingRow/Segmented source); FULL `npx vitest run apps/renderer/src`
    → **1159 pass / 101 files** (EXIT 0); `npm run build` **✓ built in 42.17s** (EXIT 0) ⇒ R4 holds.
    ⇒ **ALL M8 "OTHER SCREENS" NOW COMPLETE** (Tasks, Files, Context, Workspaces+T20, Skills, Models w/
    placement, Agents, Automations, Settings). NEXT = **M8 MILESTONE CLOSE**: full gates
    (`npm run typecheck` all workspaces + full `npm test` + `npm run build`) then `npm run package`
    (EXE rebuild). Then M9 (Palette + system) / M10 (Hardening) per §16.4. Deferred (unchanged): mounting
    any screen into live App.tsx/AuthGate, full §10.4 Live Surface streaming, Electron main windows/GPU,
    Tier-A WebGL2 shader.

  === M8 MILESTONE CLOSE — FULL GATES + PACKAGE PASSED (2026-09-28 ~02:45) ===
  All M8 screens done → ran the full milestone gate (not just per-increment R4):
    • `npm run typecheck` (all 13 workspaces: node/renderer + sentinel/database/secure-storage/providers/
      agent-runtime/computer-use/tools/memory/browser/skills/gateway) → **EXIT 0**.
    • `npm test` (full `vitest run`) → **237 files / 3323 tests pass** (33.4s, EXIT 0).
    • `npm run build` (electron-vite, full app) → **✓ built in 42.05s** (EXIT 0).
    • `node scripts/redaction-gate.mjs` → **OK** — 101 shipped files scanned, no credential-shaped values,
      detector self-test passed (4 canaries).
    • `npm run package` (electron-builder 26.15.3, win32 x64, electron 44.1.1) → **EXIT 0** — signtool-signed
      EXE rebuilt at `release\SXCLAW Setup 0.1.0.exe` (**232,545,134 bytes**, 2026-09-28 02:45) + blockmap.
  ⇒ **M8 MILESTONE COMPLETE.** NEXT MILESTONE = **M9 (Palette + system)** then **M10 (Hardening)** per §16.4.
  Constraints unchanged: SOLO (no subagents/Workflow); additive/not-mounted into live App.tsx; no commit/push
  unless asked; no `npm run package` until the next milestone close.

  === M9 PALETTE + SYSTEM (§12 + §13.21/§13.22 + §14.5/§14.6) — STARTED (new folder apps/renderer/src/palette/) ===
  §16.4 M9 scope: "Search worker, command registry, palette, shortcuts, shortcut sheet, notifications, toasts,
  sound | Done when: Palette budgets met with 10,000 items." SOLO, additive, NOT mounted into App.tsx.
  Chose folder `palette/` (NOT `command/` = M5 Command Center; NOT `code/` = the finished CODE-IDE — leave alone).
  Increment plan: A = command+keyboard registry (ONE registry feeds palette AND §12.7 shortcut map); B = pure
  search/ranking engine (§12.3/§12.5); C = palette components + palette.css (§12.1/§12.6); D = shortcut sheet
  (§12.8); E = notifications (§13.22/§14.5) + toasts (§13.21) reconcile; F = sound cues model (§14.6).
  - Increment A [DONE + R4-verified 2026-09-28 ~02:59]: **COMMAND + KEYBOARD REGISTRY**.
    `palette/commandRegistry.ts` (pure, DOM-free) + `commandRegistry.test.ts` (**22 tests**). Exports: result
    groups (ResultType/PaletteGroup/RESULT_GROUP_ORDER top..ask/GROUP_LABEL/GROUP_PAGE_SIZE=5/ASK_MIN_CHARS=3);
    scopes (ScopeKind/SCOPE_PREFIXES `> # @ / : ?`/parseScope/scopeLabel/scopeAllows); chords (Platform/formatChord
    mac Ctrl→Cmd·Alt→Option/ShortcutCategory+ORDER+LABEL/ShortcutDef/displayChord); `SHORTCUT_MAP` = every §12.7
    row (explicit mac on global.summon=Option+Space & global.takeOver="Esc Esc"; run-control removable:false,
    remappable:true); helpers shortcutById/shortcutsByCategory/filterShortcuts/PaletteScreen+SCREEN_SHORTCUT_
    CATEGORIES/shortcutsForScreen (§12.8 "On this screen"); PaletteContext/CommandSection+ORDER+LABEL/CommandDef/
    `COMMAND_REGISTRY` (Action commands cross-ref'd to shortcut ids)/commandChord/commandById/commandsBySection/
    commandsBoostedBy. Gate: **tsc EXIT 0**, **vitest palette 22/22**, **npm run build EXIT 0 (41.37s)**. Additive/
    not-mounted. NEXT = M9 Increment B (below).
  - Increment B [DONE + R4-verified 2026-09-28 ~03:20]: **SEARCH + RANKING ENGINE** (§12.3/§12.5).
    `palette/paletteSearch.ts` (pure, DOM-free, deterministic — caller passes `now` epoch ms, NO Date.now) +
    `paletteSearch.test.ts` (folder now **38 tests**). Exports: MATCH_* tiers (prefix1.0/word0.8/fuzzy0.5/typo0.4);
    FRECENCY_HALF_LIFE_DAYS=14/FRECENCY_WEIGHT=0.6; CONTEXT_BOOST_DIRECT=0.4/TYPE=0.2/CONTEXT_TYPE_BOOST; TOP_HIT_
    RATIO=1.5; TYPO_1_MIN_LEN=4/TYPO_2_MIN_LEN=8. Types SearchItem/UsageStat/MatchRange/MatchResult/PaletteResult/
    PaletteResultGroup/PaletteResults. Fns levenshtein(bounded)/mergeRanges/matchText(prefix→word→fuzzy→typo +
    highlight ranges)/frecency(14d decay)/contextMultiplier/scoreItem/searchPalette(items,rawQuery,opts)/pinSelection.
    searchPalette: parseScope(opts.scope wins)→scopeAllows filter→score+stable sort(tiebreak title/id)→group in
    RESULT_GROUP_ORDER 5/grp+hasMore→TOP hit if best≥1.5×2nd (de-duped from own grp)→ask row if unscoped&term≥3;
    empty term→Recent+Suggested from ids. Gate: **tsc EXIT 0**, **vitest palette 38/38**, **npm run build EXIT 0
    (40.96s)**. Additive/not-mounted. NEXT = M9 Increment C: palette **components + `palette.css`** (§12.1 anatomy +
    §12.6 motion): paletteNav.ts (pure move/group-jump/scope-tab)+test, then Palette.tsx + subcomponents (52px input
    row, 28px section headers, 40px rows w/ highlight ranges+glyph+kbd, selection 2px volt-400 left bar, 280px preview
    col, 32px footer mono hints, max-h 560, glass, open-morph + reduced-motion guard), index.ts barrel. No `npm run
    package` until M9 close.
  - Increment C [DONE + R4-verified 2026-09-28 ~03:24]: **PALETTE COMPONENTS + `palette.css`** (§12.1/§12.6/§12.9).
    Presentational layer over commandRegistry+paletteSearch; additive, NOT mounted. `paletteNav.ts` (pure) +
    `paletteNav.test.ts` (7): moveSelection(wrap)/jumpGroup/scopeForType(ask→null)/shouldRemoveScope/alternateAction
    Label(§12.2 Ctrl+Enter labels)/footerHints. `palette.css` (tokens only; spring.snappy + ease.exit literals):
    scrim/glass panel 680·720(≥1920)·900+280 preview, 52px input, 28px headers, 40px rows w/ `mark` highlight,
    shared `.ap-palette-selbar` slide, 32px footer, open-morph/close keyframes + prefers-reduced-motion 120ms guard.
    `PaletteResultRow.tsx` (lucide TYPE_ICON; task=state dot, workspace=tint dot; Highlighted marks ranges; right=Kbd
    chord|subtitle), `PaletteInput.tsx` (aperture glyph is-ready on ask sel, combobox, scope chip+x, Esc Kbd),
    `PaletteFooter.tsx`, `PalettePreview.tsx` (data title/meta/body+empty). `Palette.tsx` (controlled dialog>combobox>
    listbox, aria-activedescendant; key routing via paletteNav; useLayoutEffect slides selbar via CSS.escape(optionDom
    Id)+scrollIntoView; Show all N→onShowAll). `index.ts` barrel. NOTE .tsx verified by tsc+build only (node/no-DOM
    tests). Gate: **tsc EXIT 0**, **vitest palette 45/45**, **npm run build EXIT 0 (41.09s)**. NEXT = M9 Increment D:
    **Shortcut sheet** (§12.8) — 880px modal (§13.26), search field + 2-col groups, "On this screen" FIRST
    (shortcutsForScreen), Kbd hints (§13.33), remapped shows user mapping + 4px volt dot. Then E notifications+toasts,
    F sound cues. No `npm run package` until M9 close.
  - Increment D [DONE + R4-verified 2026-09-28 ~03:36]: **SHORTCUT SHEET** (§12.8). Additive, NOT mounted,
    SEPARATE from the shipping `components/ShortcutSheet.tsx` (OFF-LIMITS). `shortcutSheet.css` (tokens only):
    `.ap-sheet-grid` column-count:2 + `.ap-sheet-group` break-inside:avoid (2-col, whole groups); `.is-screen`
    title tinted `--volt-300`; `.ap-sheet-row-text` (action + tertiary `when` note); `.ap-sheet-remap-dot`
    (4px `--volt-400`). `ShortcutSheet.tsx`: controlled, wraps `primitives/Modal` size="xl" (=880px per
    modalModel). Props {open;onClose;screen?:PaletteScreen|null;platform?:'mac'|'other';remaps?:Record<str,str>}.
    Search = `TextField variant="search"` (Modal auto-focuses first input). Body: `filterShortcuts(query)` →
    "On this screen" group FIRST (`shortcutsForScreen(screen)` ∩ matches, volt-tinted) then
    `shortcutsByCategory(matches)`, all in one `.ap-sheet-grid`. Row right = `<Kbd size="small">` where chord =
    remapped ? `formatChord(remap,regPlat)` : `displayChord(def,regPlat)` (regPlat = mac?'mac':'win'); remap →
    volt dot (role=img aria-label "Remapped"). `displayChord` KEEPS explicit `mac` overrides (Option+Space, Esc
    Esc) — must not bypass. `index.ts` barrel updated (+ShortcutSheet/ShortcutSheetProps). NOTE .tsx verified by
    tsc+build only (node/no-DOM). Gate: **tsc EXIT 0**, **vitest palette 45/45**, **npm run build EXIT 0
    (54.70s)**. NEXT = M9 Increment E: **notifications** (§13.22 Notification Center + §14.5 levels/batching) +
    **toasts** (§13.21), reconciling with existing toast primitives/components. Then F sound cues (§14.6).
    M9 done-when: "Palette budgets met with 10,000 items." No `npm run package` until M9 close.
  - Increment E [DONE + R4-verified 2026-09-28 ~03:52]: **NOTIFICATIONS** (§13.22 Notification Center + §14.5
    levels/batching). New folder `apps/renderer/src/notifications/`. Additive, NOT mounted, SEPARATE from the
    shipping `code/notification-*`/`CodeNotifications.tsx` (OFF-LIMITS). §13.21 Toast was already a complete
    primitive (`primitives/Toast.tsx`+`toastStore`+`toastModel`) → NOT rebuilt; this increment's deliverable is
    the Notification Center + the §14.5 model. FILES:
    • `notificationModel.ts` (pure, DOM-free, no Date.now — `new Date(now)` numeric-arg OK): `notificationLevels(event,ctx)`
      (Set seeded [1]; approval +3,(bg)+4; run-completed (bg)+4 else (onOtherScreen)+2; run/automation-failed (bg)+4 else +2;
      update [1]; sorted asc); `shouldEmitSystem(kind,lastAt,now,gap=10000)` (approval always true; null→true; now-last>=gap);
      `batchCompletions(items,win=10000)` ("N tasks completed" cluster by time-gap<=win, newest-first, id `batch-completed-${last.id}`);
      `groupByDay(items,now)` (Today/Earlier via startOfDay, each newest-first); `relativeTime(time,now)` (now/m/h/d/w);
      `unreadCount`. Types NotificationKind/Level/Event/Item/Context/Groups.
    • `notificationModel.test.ts` — 11 tests (levels fg/bg per event, rate-limit, batching, grouping, relativeTime, unread), NOW=1_700_000_000_000.
    • `notificationStore.ts` — module-level observable (parity w/ toastStore): counter ids `notif-N`, caller passes `time`;
      subscribeNotifications/getNotifications/pushNotification/markRead/markAllRead/dismissNotification/clearNotifications. NO test (matches toastStore).
    • `NotificationCenter.tsx` + `notifications.css` — self-contained Bell IconButton trigger w/ level-1 unread `badge`
      (conditional-spread for exactOptional); 400px/≤560px popover (`--surface-elevated`,`--radius-l`,`--shadow-e3`,`--z-popover`)
      mirroring ModelSelector (pointerdown-outside close, Escape→close+refocus `.ap-notif-trigger`, useLayoutEffect focus dialog,
      `openSignal` for Ctrl+Shift+N). Header "Notifications" + "Mark all read" (disabled when 0 unread) + optional Settings IconButton.
      Today/Earlier `<section>`s via `groupByDay`. Row (60px, role=button, Enter/Space): 6px volt unread dot, 16px lucide kind glyph
      (approval=ShieldQuestion volt / completed=CheckCircle2 seal / failed=XCircle red / automation=Workflow volt / update=ArrowUpCircle amber /
      system=Info tertiary), title+detail(2-line clamp), mono.xs `relativeTime`, approval Review btn (needsReview, stopProp → onReview??onOpenTarget),
      hover/focus-within dismiss IconButton (X, stopProp). Empty "You're all caught up." Controlled props {notifications;now;onOpenTarget;
      onDismiss;onMarkAllRead;onReview?;onOpenSettings?;openSignal?;className?}. .tsx verified by tsc+build only (node/no-DOM).
    • `index.ts` barrel (model + store + NotificationCenter).
    GATES: **tsc EXIT 0**; `npx vitest run apps/renderer/src` → **1215 pass / 105 files** (+11 tests / +? files, all green); `npm run build` **✓ 1m 7s BUILD_EXIT=0** ⇒ R4 holds.
    NEXT = M9 Increment F: **sound cues model (§14.6)** — off by default, master switch (all cues except Strike), Web Audio single
    context on first gesture + single gain=volume, cues Wake/Launch/Strike/Needs-you/Complete/Error, same cue ≤1/800ms & Strike ≤1/2s,
    respect OS mute/DND, never the only signal. Then M9 MILESTONE CLOSE (full gates + EXE). M9 done-when: "Palette budgets met with 10,000 items."
    No `npm run package` until M9 close.
  - Increment F [DONE + R4-verified 2026-09-28 ~04:00]: **SOUND CUES** (§14.6). New folder `apps/renderer/src/sound/`.
    Additive, NOT mounted. §14.6: sound OFF by default; master switch enables every cue EXCEPT Strike (off until chosen);
    one Web Audio context on first gesture + single gain node = volume; same cue ≤1/800ms, Strike ≤1/2s; respect OS mute+DND;
    never the only signal. FILES:
    • `soundModel.ts` (pure, no Date.now; caller passes now+lastPlayedAt): types SoundCueId(wake|launch|strike|needs-you|
      complete|error)/SoundEvent/SoundCue/SoundSettings{master;volume;cues}/SoundContext{muted;doNotDisturb}; `SOUND_CUES` 6-cue
      table (strike onByDefault:false); `getCue`; `cueForEvent` (summon→wake, action-committed→strike, run-failed→error,
      run-completed→complete, approval-requested→needs-you, task-launched→launch); `SOUND_MIN_GAP_MS`=800/`STRIKE_MIN_GAP_MS`=2000/
      `cueMinGapMs`; `defaultSoundSettings()` {master:false,volume:0.6,cues from onByDefault}; `cueEnabled`=master&&cues[id];
      `shouldPlayCue(id,settings,ctx,last:number|null,now)` (enabled→mute/DND→rate-limit); `clampVolume` 0..1 NaN→0.
    • `soundModel.test.ts` — 12 tests (defaults/off, cueForEvent, master+Strike-off, rate limits 800/2000, mute+DND, off-silent, clampVolume, table).
    • `soundEngine.ts` (Web Audio singleton; tsc+build only, node-guarded via globalThis AudioContext/webkitAudioContext):
      `setSoundSettings`(rescales live gain)/`setSoundOsState`/`ensureSoundContext`(creates ctx+gain once→destination); `TONES`
      Record<cue,Tone[]> synthesized §14.6 shapes (peaks≤0.44, no melodies); `scheduleTone` (osc→per-tone env attack≤12ms+exp decay→master);
      `playCue(id,now)` (settings-guard→shouldPlayCue→ensure→emit→record); `playSoundEvent(event,now)`; `previewCue(id)` (bypasses gate/rate-limit
      for Settings preview, still thru volume); `resetSoundEngine()`.
    • `index.ts` barrel (model + engine).
    GATES: **tsc EXIT 0**; `npx vitest run apps/renderer/src` → **1227 pass**; `npm run build` **✓ 51.29s BUILD_EXIT=0** ⇒ R4 holds.
    ⇒ **ALL M9 FUNCTIONAL INCREMENTS (A–F) DONE.** NEXT = M9 done-when check ("Palette budgets met with 10,000 items") then
    **M9 MILESTONE CLOSE**: `npm run typecheck` (all 13 workspaces) + full `npm test` + `node scripts/redaction-gate.mjs` +
    `npm run package` (signed NSIS EXE). Then M10 Hardening (§7.9 perf budgets, frame monitor, Tiers B/C, a11y, forced colours, §17 acceptance).

  === M9 DONE-WHEN VERIFIED + M9 MILESTONE CLOSE — FULL GATES + PACKAGE PASSED (2026-09-28 ~04:24) ===
  - **Done-when (§16.4): "Palette budgets met with 10,000 items"** → §7.9 budget = "results per keystroke with 10,000 items | Under 30 ms".
    VERIFIED, and it took a REAL optimization — the engine was measurably OVER budget (~54ms) before this.
  - NEW: `apps/renderer/src/palette/paletteScale.test.ts` — deterministic 10k-item dataset (no Math.random; titles from
    ADJ/NOUN/TAIL vocab keyed by index, 10 real ResultTypes cycled, 1/3 carry keywords). 4 tests: indexes 10k; results
    correct+bounded at scale (each group ≤ GROUP_PAGE_SIZE=5, hasMore when total>5, flat sorted non-increasing); scope
    filter (`#settings`→all task-typed); scale+budget. `performance.now()` is used ONLY as an elapsed-time INSTRUMENT — the
    `now` fed to searchPalette is still fixed NOW, so ranking stays deterministic (no-Date.now rule = logic determinism).
    GATE DESIGN: absolute wall-clock is FLAKY in the concurrent suite (107/243 workers saturate CPU: ~20ms isolated →
    ~40ms in-suite; an early hard `<30ms` assert FAILED in-suite at 42.83ms). So the PRIMARY suite gate is LOAD-INDEPENDENT:
    2,000 vs 10,000 items (5×) heavy-keystroke median RATIO must be < 12 (linear ≈5×, measured ~8×; O(n²) would be ~25×),
    plus a coarse 100ms smoke ceiling. True 30ms compliance confirmed in an ISOLATED run: worst median ~20–28ms per
    keystroke (typing "setting…" ≈13–18ms; only 1–2-char mega-result queries reach ~20–28ms).
  - OPTIMIZED `apps/renderer/src/palette/paletteSearch.ts` (Increment-B module — public API + all outputs UNCHANGED; all 48
    pre-existing palette tests still green; worst median ~54ms → ~20ms): (1) per-text normalization (`TextNorm`
    {lower,starts,typoWords}) computed once, memoized per item in a module `WeakMap<SearchItem,ItemNorm>` — the stable
    worker index normalizes once, every keystroke reuses it (was 10k `toLowerCase` + 10k regex-splits PER keystroke);
    (2) `levenshtein` uses two ref-swapped module scratch rows + `charCodeAt` (zero per-call allocation on the typo tier);
    (3) fuzzy = cheap boolean scan, ranges rebuilt only on a confirmed match.
  - MILESTONE-CLOSE GATES (ALL PASS): `tsc -p apps/renderer` EXIT 0 · `npm run typecheck` (all workspaces) EXIT 0 ·
    `npm test` (full monorepo) **243 files / 3395 tests PASSED** · `node scripts/redaction-gate.mjs` **OK** (101 shipped
    files, no credential-shaped values, 4 canaries) · `npm run build` ✓ 53.79s · `npm run package` **signed NSIS EXE**.
    Artifact: **`release\SXCLAW Setup 0.1.0.exe` = 232,545,134 bytes @ 2026-09-28 04:24** (signtool-signed, blockmap built).
  ⇒ **M9 (Palette and system) MILESTONE CLOSED — all increments A–F + done-when + all gates green + packaged.**
    **NEXT = M10 Hardening** (§16.4 final milestone): perf budgets §7.9 + frame monitor, Tiers B and C, accessibility
    pass, forced colours, full visual regression baselines; §17 acceptance criteria. Constraints unchanged: additive,
    NOT mounted into live App.tsx; SOLO (no subagents/Workflow); no commit/push; `npm run package` only at milestone close.


- [DONE + verified] **P1 model-calling fix (renderer-only, solo).** Root cause: a
  newly added provider had no `defaultModel`, so `toUsableProviders`
  (`enabled && configured && defaultModel && model.length>0`) filtered it out →
  composer showed "Model setup" and blocked sending. SECOND root cause: `useChat`
  loaded providers only once on mount, so a model added/fixed in Settings never
  reached the chat composer without an app restart. Fixes:
  1. `apps/renderer/src/components/ProviderSettings.tsx` — after creating a provider
     with no pinned model, auto-run Test-Connection and auto-select the first
     discovered model (`discoverModels(id, {autoSelectDefault:true})`). Manual
     "Test connection" is now a clearly-labeled button (icon + text) with tone-
     coloured success/error status; it also auto-selects a default when none is set;
     the default-model `<select>` always reflects the persisted default.
  2. `apps/renderer/src/useChat.ts` — added `refreshProviders` (signature-guarded,
     render-free when unchanged); runs on mount, on window `focus`, and on a **5s
     background interval (also satisfies P4)** so Settings edits reach the composer
     live.
  3. `styles.css` — restructured `.configured-providers` rows into a column card
     (`.provider-head`/`.provider-meta`/`.provider-test`/`.provider-model`), tone
     colours for status (`small[data-tone]`), wider full-width model select.
  4. Locale keys added (en+hi, parity enforced by `hi: Record<keyof typeof en,…>`):
     `provTestConnButton`, `provTesting`, `provReadyUsing`, `provNoModels`.
  VERIFIED: `tsc --noEmit -p apps/renderer/tsconfig.json` → exit 0; renderer vitest
  `apps/renderer/src` → 24 files / 209 tests pass. (Key resolution was already fine —
  createSecretReference is idempotent; the fire-and-forget `#runTurn` is by design.)
- [DONE + verified] **P1 "edit settings" — provider update path (end-to-end, solo).**
  There was no `providers:update` IPC route (only create/delete/discover/setDefaultModel),
  which is exactly the user's "cant have ... edit settings feature" complaint. Added:
  `packages/shared-contracts/src/index.ts` (`providersUpdate` channel + `update` on the
  `DesktopApi` providers interface), `apps/desktop/src/main/index.ts` (handler with vault
  key rotation — reuses the existing keyRef or `provider-<id>`, only touches the vault when
  a new apiKey is supplied, rolls back a freshly-created keyRef on failure), preload `update`
  method, and a full Edit dialog in `ProviderSettings.tsx` (edit eyebrow/title, enabled
  toggle, "leave blank to keep key" placeholder, label/baseUrl/model editing).
- [DONE + verified] **P1 polish — specific failure reason on a dead turn.**
  `apps/desktop/src/main/chat-service.ts` `#runTurn` catch now surfaces the caught error
  message (was the blank "The chat run failed."), scrubbed through
  `@openassist/sentinel` `SecretRedactor` and capped at 300 chars so no credential or
  runaway body reaches the renderer. (The categorized `result.status==='failed'` path
  already carried adapter messages; this only improves the unexpected-throw fallback.)
- [DONE + verified] **Full gates green after all P1 work.**
  `npm run typecheck` (all workspaces) → exit 0. Full `npm test` → **160 files / 2364
  tests pass** (41s). chat-service.test.ts → 7 pass. No `npm run build`/`package` yet —
  do that at the next EXE-rebuild milestone.
- [DONE + verified] **P2 auth — code-based OTP email confirmation + OTP password reset
  (solo, all 6 layers).** WHY code-based and not the link flow: `sidhuop.dpdns.org`
  serves a `*.netlify.app` cert whose SAN does NOT cover the apex, so any browser link
  (Google callback, web reset) fails TLS → `DOMAIN_AUTH_FLOWS_ENABLED` stays **false**.
  The OTP flows are REST-only (no browser, no site domain) so they work regardless.
  Wired end-to-end:
  1. `packages/shared-contracts/src/auth.ts` — `authOtpVerifySchema`,
     `authPasswordResetConfirmSchema` (email + `token /^\d{6,10}$/` + password 8–128),
     result types. `src/index.ts` — 3 IPC channels + 3 `DesktopApi.auth` methods.
  2. `apps/desktop/src/main/auth-service.ts` — `verifyEmailOtp` (POST `/verify`
     type=signup → session → sign in), `startPasswordReset` (POST `/recover`, NO
     redirect_to, needs no siteUrl), `confirmPasswordReset` (POST `/verify`
     type=recovery → `PUT /user {password}` with the returned Bearer token → sign in).
     FAILURE_MESSAGES + `#failureFrom` map `otp_expired`→`otp-expired`; note the
     401/403 catch-all → `session-expired` runs BEFORE the invalid-otp fallback.
  3. `apps/desktop/src/main/index.ts` + `preload/index.ts` — validated handlers/methods.
  4. `apps/renderer/src/auth-messages.ts` — `invalid-otp`/`otp-expired` error keys.
  5. `AuthGate.tsx` — 5-mode flow (sign-in/sign-up/verify-otp/reset-request/
     reset-confirm) with otp field (numeric, one-time-code), 60s resend cooldown,
     "Forgot password?" link, back links; en+hi locale keys at parity; `.auth-otp-input`
     + `.auth-form-actions` CSS. Google button present but still gated by the flag.
  VERIFIED: `npm run typecheck` (all workspaces) → exit 0; **`npm test` → 160 files /
  2372 tests pass** (32s) incl. 8 NEW auth-service tests (46 in that file) covering
  verifyEmailOtp / startPasswordReset / confirmPasswordReset success + failure paths.
- [DONE + verified] **P2/P3 model-selection UI — kill the "white background ugly"
  (renderer-only, solo, PRD-faithful).** The composer's model picker was a native
  `<select>`; its OS popup ignores the dark theme and flashes a white background on
  Windows. Replaced it with a custom dark-ink popover — NOT a restyled native control:
  1. NEW `apps/renderer/src/components/ModelMenu.tsx` — accessible combobox popover
     (trigger = composer chip w/ ready dot + model + ChevronsUpDown; panel role=listbox
     opens UPWARD anchored to the foot-of-stage composer; providers grouped by vendor,
     active row checked). Fully keyboard-driven: ↑/↓ rove a FLAT list across group
     boundaries, Home/End, Enter/Space commit, Esc closes + refocuses trigger, Tab
     closes; hover tracks active; click-outside dismisses; aria-activedescendant +
     scrollIntoView. Props: `groups` (same `[label, UsableProvider[]][]` ChatPane
     derives), `selectedId`, `onSelect`, `labels.select`.
  2. `ChatPane.tsx` — imported ModelMenu; replaced the `<label.composer-model><select>
     <optgroup>…` block with `<ModelMenu … />`. `modelSetup` warning-chip branch
     unchanged.
  3. `styles.css` — removed `.composer-model select` rules; added `.model-menu*` dark-ink
     styles on Aperture tokens (`--surface-3` panel, `--border-strong`, `--r-overlay`,
     `--shadow-overlay`, `--accent-soft` active, `--accent` check) + `@keyframes
     model-menu-in` (fade+translateY+scale) + prefers-reduced-motion guard.
  NO render test added: renderer vitest env is `node` w/ no jsdom/testing-library (all
  renderer tests are pure logic) — adding one would mean a new test framework, against
  convention. VERIFIED instead: `tsc -p apps/renderer` → 0; `npm run typecheck` (all) →
  0; renderer vitest → 24 files/209 pass; FULL `npx vitest run` → **160 files / 2372
  pass** (33s). No `build`/`package` yet (next EXE milestone).
  SCOPE NOTE: other native `<select>`s remain (ProviderSettings default-model,
  HomeSettingsPanels font/density/telegram, code-IDE panels, voice picker); `:root
  { color-scheme: dark }` already darkens their popups. The composer picker was the
  primary/called-out one; converting the rest is a later sweep, not scope for now.
- [DONE + verified] **P3 profile customization area — "very very beautiful" (renderer +
  1 schema field, solo, PRD-faithful).** Redesigned `ProfilePanel` + a NEW app-wide
  accent-theming feature:
  1. `shared-contracts/auth.ts` — `profileAccentSchema` (volt|iris|aurora|cyan|ember|
     rose|slate); `accent` added to `userProfileSchema` (`.default('volt')` → transparent
     migration of old rows) + `userProfilePatchSchema`; `ProfileAccent` type. Main store
     default + tests updated (`profile-service.ts` / `.test.ts`: 2 toEqual, bad-accent
     reject, new round-trip test).
  2. NEW `apps/renderer/src/accent.ts` — `ACCENT_OPTIONS` (id/labelKey/swatch),
     `DEFAULT_ACCENT`, `applyAccent()` (stamps `document.documentElement.dataset.accent`).
     Applied at startup in `Onboarding.tsx` (before Stage paints) + on panel hydrate.
  3. `ProfilePanel.tsx` — animated gradient hero banner + overlapping avatar w/ surface
     ring + monogram (`initialsOf`) fallback for local accounts (Google avatar kept);
     completion meter (derived %, never stored: name/headline/dob/≥1 interest); Appearance
     section = accent-picker radiogroup (role=radiogroup/radio, aria-checked, roving
     tabindex, Arrow/Home/End via `onAccentKeyDown`, live preview as it moves).
  4. `styles.css` — converted all ~41 hardcoded user-accent `rgba` literals + `--user-soft`
     / `--accent-glow` to `color-mix(var(--user) …)` (BYTE-IDENTICAL at volt, so the default
     look is UNCHANGED = "app stable"); only `--user`/`--user-2` overridden per palette
     (`:root[data-accent="X"]` + light-tuned variant) so one attribute re-skins the whole
     app; added hero/monogram/completion/meter/appearance/`.accent-swatch` CSS + banner-drift
     keyframes + prefers-reduced-motion guard.
  5. `en.ts` + `hi.ts` — 13 new keys (profAppearance, profAccentLabel, profAccentHint,
     profCompletion, profCompletionDone, profCompletionLabel, profAccentVolt..Slate), parity
     enforced both files.
  Profile stays local-only (SQLite), never synced to Supabase. VERIFIED: `npm run
  typecheck` (all) → 0; `npx vitest run` → **160 files / 2373 pass** (29.6s); `npm run
  build` → 0 (color-mix CSS compiles, renderer bundles, 41.7s); redaction-gate → OK. No
  `package` yet (next EXE milestone).
- [DONE + verified] **APERTURE PRD — M1 FOUNDATIONS (new v2 design language, solo).**
  Building the NEW `SXCLAW — Next-Generation Desktop UI UX PRD.md` (v2 "Aperture") in
  §16.4 milestone order, additive/non-destructive to the shipping app. DECISION (standing):
  NOT installing framer-motion — build Aperture motion with SVG + shared rAF scheduler +
  custom spring integrator + CSS, keeping motion.ts as the verbatim §6.12 token source.
  Created: `styles/tokens.css` (verbatim §5.13 + §5.1 workspace tints), `styles/
  typography.css` (§5.4 14 classes), `motion/motion.ts` (verbatim §6.12 + CSS adapters
  ms/cssEase/exitMs), `motion/spring.ts` (semi-implicit Euler, substepping, interruptible
  SpringValue), `motion/raf.ts` (shared FrameScheduler, idle-stop + hidden-pause + 64ms
  clamp, node-safe), `motion/useMotionMode.ts` (system|full|reduced, pure resolveMotionMode,
  data-motion), `motion/reduce.ts` (120ms opacity-only reducer), `perf/tier.ts` (Tier A/B/C
  per §7.3 incl. two-crash→C, battery, monitor downgrades; applyTier stamps data-tier),
  `a11y/announce.ts` (single announce() + two root live regions + PoliteCoalescer 1/sec).
  Wired tokens+typography imports into `main.tsx` before styles.css. Added 7 pure-logic
  test files (node env, per renderer convention). VERIFIED: `tsc -p apps/renderer` → 0;
  `npx vitest run <7 new files>` → **7 files / 67 tests pass**; `npm run build` (typecheck
  ALL workspaces + electron-vite build) → **EXIT 0** (44.6s) ⇒ R4 (typecheck 0 AND build 0)
  satisfied. Full suite + `package` deferred to a coherent visual milestone (after M4).
- [DONE + verified] **APERTURE PRD — M4 SIGNATURE ELEMENTS (solo, additive).** All under
  `apps/renderer/src/aperture/`. Same pure-model/React-render split as `coreState.ts`/
  `Core.tsx`. BUILT + VERIFIED this session:
  1. Pure models (all DOM-free, node-env tested): `stateDotShape.ts` (§13.19 shape/
     colour/loops per state), `stateLightModel.ts` (§3.4 6-layer opacity targets + Tier C
     + completed→neutral 4s decay), `strikeController.ts` (§3.3 tone: read-only→null,
     destructive→amber, else volt; `StrikeRateLimiter` 1/160ms/surface coalescing w/
     count + flush), `egress.ts` (§3.7 `EgressCounter` + `diffDigits` right-align/roll),
     `wakeRippleGate.ts` (§3.5 wake transitions + 10s gate).
     NOTE the case-collision rename: pure module basenames MUST differ from their
     PascalCase component (Windows case-insensitive FS, TS1149) — hence `stateDotShape`/
     `stateLightModel`/`wakeRippleGate`, not `stateDot`/`stateLight`/`wakeRipple`.
  2. Components: `StateDot.tsx` (+`StatusPill`), `StateLight.tsx` (opacity-only, no
     gradient repaint; 900ms cross-fade; 4s completed decay via 2-phase timeout),
     `StrikeMark.tsx` (timeline mark, 3 strokes 60°, pathLength draw + settle),
     `ResidencyGlyph.tsx` (local/cloud/hybrid/offline/permission), `EgressMeter.tsx`
     (formatBytes + digit roll + Egress Tick), `WakeRipple.tsx` (Tier B masked annulus
     via CSS `@property --wake-r`; Tier C/reduced = null; Tier A WebGL2 shader deferred
     to §7.3). CSS appended to `aperture.css`; `index.ts` barrel re-exports all.
  VERIFIED: renderer `tsc` → 0; `npx vitest run apps/renderer/src/aperture` → **8 files
  / 55 tests pass**; `npm run build` → **EXIT 0** (41.9s) ⇒ R4 holds for this increment.
  ALSO DONE (this increment): (a) Strike-on-Core kick — `coreStrike.ts` (pure: strikeArcOffset
  amp→{radial 2.5, rotation 9}, cubicBezier evaluator, headFlash 260ms ease.exit decay) +
  Core.tsx `strikeNonce` prop (spring.strike arc kick, 90ms target release, white head-tick
  flash; unified rAF loop that also runs for a mid-flight Strike on a non-looping state; no
  Core movement in reduced motion) + coreStrike.test.ts. (b) Strike Reticle overlay —
  `StrikeReticle.tsx` (3 arcs r22→9 collapse+rotate+fade 420ms via CSS scale 0.409; 3px dot
  600ms; typing = 2px line 200ms; Tier C / reduced = dot only; spark-list so rapid commits
  don't cut each other) + reticle CSS in aperture.css. index.ts re-exports both.
  ALSO DONE (this increment): **full Custody §3.6 system** — all under `aperture/`.
  `custodyModel.ts` (pure, node-tested): CustodyState union (off|permission|ready|agent|
  user|paused|approval|denied — "completed" is a transient, not in the union);
  custodyFrameVisual (agent volt-500 edge/volt-400 brackets/70% screen; user text-primary
  60%/white brackets/35% screen; paused dashed neutral; approval breathe amber; denied
  brackets-only transient red; off/permission/ready hidden); custodyCompletedVisual (seal-400
  hand-back transient); custodyPillVisual (label+actions+expands per state); custodySpineVisual;
  custodyColor; custodyRemoveMs (0.66×); timing consts (bracket 220 / edge 280 / seal-fade 600
  / denied 1200 / breathe 1400 / reduced 120) + halo consts. Components: `CustodyGlyph.tsx`
  (monitor outline + 8 cross-fading state marks), `CustodyFrame.tsx` (window + screen variants;
  brackets-scale-0.6→1-then-edges-draw appear, seal fade hand-back, denied 1.2s transient,
  reduced-motion 120ms fade never auto-removed, breathe-on-'hold'-phase for approval),
  `CursorHalo.tsx` (28px ring + 3 aperture arcs following cursor via SpringValue 'smooth' + rAF,
  imperative transform), `CustodyPill.tsx` (36px glass drop-in pill, state-dependent buttons,
  Esc Esc / Ctrl+Enter kbd hints, 400ms Approve arm delay, approval expansion card). ~230 lines
  Custody CSS appended to aperture.css; index.ts re-exports all + custodyModel block.
  VERIFIED: renderer `tsc` → 0; `npx vitest run apps/renderer/src/aperture` → **9 files / 67
  tests pass**; `npm run build` → **EXIT 0** (41.59s) ⇒ R4 holds. NOTE: Electron overlay-window
  plumbing (one BrowserWindow per display, setIgnoreMouseEvents, setContentProtection,
  main-process custody source-of-truth via IPC, native input hook per §7.7/§11) is DEFERRED to
  a later shell milestone — these are the reusable renderer components + model only.
  STILL PENDING in M4: — none. Egress Privacy popover (§3.7) DONE this session:
  `egressLog.ts` (pure, node-tested — basename ≠ PascalCase EgressPrivacy for TS1149):
  EgressCall{id,destination,model,bytes,at}; summarizeEgress → {totalBytes, totalCalls,
  destinations[] rolled-up by destination, bytes desc then name asc, each with share 0..1};
  sortCallsNewestFirst (non-mutating); formatEgressBytes (0/negatives → "0 B"); formatEgressClock
  (local 24h HH:MM); effectiveEgressSummary(summary, keepOnDevice) → zeroed when on (AC-07).
  `EgressPrivacy.tsx` popover (role=dialog, Esc + click-outside close, reduced-motion flat fade):
  header total + residency glyph + "N cloud calls this session"; "Bytes out by destination" list
  with share bars; "Cloud calls" feed (time/model/size, newest first, scroll, no silent cap);
  "Keep everything on-device" switch (role=switch, aria-checked, spring.snappy thumb, 140ms track
  cross-fade) — AC-07 defensively enforced (on ⇒ 0 B + empty feed regardless of raw calls);
  overridable i18n labels. ~150 lines CSS appended to aperture.css; index.ts re-exports component
  + egressLog model. VERIFIED: renderer tsc → 0; vitest apps/renderer/src/aperture → **10 files /
  77 tests pass**; npm run build → **EXIT 0** (41.82s) ⇒ R4 holds.
  ⇒ **M4 SIGNATURE ELEMENTS COMPLETE** (Core+state machine, State Light, Lattice/Wake Ripple,
  Strike [Core arcs + Strike Mark + on-screen Reticle], Residency glyph, Egress meter, full
  Custody §3.6 frame/pill/glyph/cursor-halo, Egress Privacy popover). NOW running the milestone
  gate: full `npx vitest run` + `npm run package` (EXE rebuild). DEFERRED to a later shell
  milestone: Electron overlay-window plumbing for Custody (per-display BrowserWindow,
  setIgnoreMouseEvents/setContentProtection, main-process custody IPC, native input hook §7.7/§11)
  and the Tier-A WebGL2 Wake-Ripple/lattice shader (§7.3). Then M2/M3/M5–M10 per §16.4.
  **M4 MILESTONE GATE PASSED (2026-09-27 ~09:24):** full `npx vitest run` → **177 files /
  2517 tests pass** (31.3s); `npm run build` → EXIT 0 (41.9s); `npm run package` → EXIT 0 —
  signed EXE rebuilt at `release\SXCLAW Setup 0.1.0.exe` (221.7 MB, 09:24:03). NEXT MILESTONE:
  **M2** then **M3** per §16.4 (M1 + M4 done). Read the still-unread PRD sections first
  (§4 IA/nav 408-543, §8 shell, §9-§15) to scope M2/M3.

## NEXT STEPS FOR A SUCCESSOR (if I am interrupted)
1. [DONE] P1 polish — specific failure reason in `chat-service.ts` `#runTurn` catch
   (redacted via SecretRedactor). Verified.
2. [DONE] P2 auth — code-based OTP email confirmation + OTP password reset (see
   CURRENT STATUS). PREREQUISITES for the numeric code to actually reach users, and
   for the link-based flows to ever be re-enabled (do NOT flip the flag until all hold):
   - **SMTP:** the Supabase project must have working custom SMTP; without it Supabase
     rate-limits/drops mail and no OTP arrives. (Server config — do not change it here;
     this is a dashboard prerequisite for the owner.)
   - **Email template:** the "Confirm signup" / "Reset password" templates must render
     `{{ .Token }}` (the 6-digit code), not only `{{ .ConfirmationURL }}`, or the user
     has no code to type. Owner edits these in the Supabase dashboard.
   - **TLS cert:** `sidhuop.dpdns.org` must serve a cert whose SAN covers the apex
     (currently it serves `*.netlify.app` → mismatch). Only after that is fixed should
     `apps/renderer/src/feature-flags.ts` `DOMAIN_AUTH_FLOWS_ENABLED` be flipped to
     `true` to light up Google + link-based reset. Verify reachability with a real TLS
     probe first. Do NOT touch Supabase/DNS/OAuth server config.
3. [DONE] P2/P3 model-selection UI composer piece + kill "white background ugly" on the
   primary picker (new `ModelMenu` dark-ink popover — see CURRENT STATUS). REMAINING in
   this theme (optional sweep): convert the other native `<select>`s to dark-ink popovers
   (ProviderSettings default-model, HomeSettingsPanels font/density/telegram, code-IDE
   panels, voice picker) — `color-scheme: dark` already darkens them, so low priority.
4. [DONE] **P3 — beautiful profile customization area.** Redesigned `ProfilePanel`
   (animated hero, monogram, completion meter) + NEW app-wide accent theming (7 palettes,
   local SQLite via profile.get/update — see CURRENT STATUS). Next real work is the
   remaining PRD Aperture surfaces (and, optionally, the native-`<select>` dark-ink sweep
   from item 3, still low priority since `color-scheme: dark` covers them).
5. After each stage: renderer `tsc` + relevant vitest; keep this file + memory.txt
   current. Run full gates (`npm run typecheck` + `npm test` + `npm run build`) and
   rebuild the EXE only at a coherent milestone.
6. **APERTURE PRD BUILD (active goal) — M4 Aperture IN PROGRESS** (M1 DONE; M4 signature
   elements mostly built this session — see CURRENT STATUS "M4 SIGNATURE ELEMENTS". REMAINING
   M4: Strike Reticle on-screen overlay + Strike-on-Core wiring via spring.strike; full
   Custody §3.6; Egress Privacy popover. Then M2/M3/M5–M10.) Original M4 scope for reference:
   Core geometry (48-tick ring + 3 aperture arcs + pupil + optional
   custody ring; 7 states Idle/Ready/Thinking/Executing/Waiting/Completed/Error + 3
   supporting Paused/Stopped/Offline; sizes xl 72 / l 48 / m 28 / s 16 px; <16px → state
   dot) + Core state machine (§6.8) → `Core.tsx`; State Light (6 stacked radial-gradient
   layers, only opacity animates, 900ms cross-fade); Lattice + Wake Ripple (Tier A WebGL2 /
   B clip-path / C off; ≤once/10s; ≤16% alpha); Strike (Core arcs via spring.strike +
   timeline Strike Mark + on-screen reticle; rate-limit 1/160ms/surface; amber for
   destructive; read-only NEVER strikes) + Residency glyph + Egress meter. Consume the M1
   modules (frames scheduler, SpringValue, reduce/useMotionMode, tier, announce). STILL
   UNREAD PRD to read first: §4 IA/nav (408-543), §8 shell (1297+), §9-§15 in full.
   Then remaining milestones M2/M3/M5-M10 per §16.4. Run full `npm test` + `npm run
   package` at the first coherent visual milestone.

---

=== M10 HARDENING PROGRESS (§16.4 final milestone) — updated 2026-09-28 ~04:47 ===

Scope (PRD §16.4): "Performance budgets (7.9), frame monitor, Tiers B and C,
accessibility pass, forced colours, full visual regression baselines" → done-when
"Section 17 acceptance criteria all pass."

BUILT + R4-GATED THIS SESSION (all additive; nothing mounted into live App.tsx):
- **Increment A — Frame monitor (§7.6).** `apps/renderer/src/perf/frameMonitor.ts`
  (+`.test.ts`). Pure + clock-injected. `frameStats`/`shouldDowngrade` (p95 > 1.25×
  refresh interval OR >10% dropped, over a 3 s window), `tierCaps`, `yieldedCaps`
  (yield-to-inference: Core ≤30 fps, ripple off, live stream ≤15 fps), and the
  `FrameMonitor` rolling-window class that produces the `monitorDowngrades` count
  `tier.ts.chooseTier` already consumes. Requires a fresh 3 s window after each trip
  (no thrash); never upgrades.
- **Increment B — Perf-budget registry (§7.9).** `apps/renderer/src/perf/budgets.ts`
  (+`.test.ts`). Typed single source of truth for all 12 §7.9 numbers + `withinBudget`/
  `checkBudget`. Test pins every constant verbatim (AC-11/12/16 numbers).
- **Increment C — Forced-colours + increased-contrast hardening (§15.1).**
  `apps/renderer/src/styles/hardening.css` (imported LAST in main.tsx so it wins the
  cascade) — TOKEN-LEVEL only: under `@media (forced-colors: active)` glass→Canvas,
  inputs→Field, hairlines→CanvasText, focus→Highlight, elevation shadows→1px CanvasText
  ring, glows→Highlight ring, blur→none, ambient decorative layers (`.ap-stage-light`,
  `.ap-stage-lattice`, `.ap-launch-halo`) hidden (Core state canvases LEFT intact so no
  labelled meaning is removed). Under `prefers-contrast: more` (OR `[data-contrast=more]`,
  with `[data-contrast=standard]` opt-out): line alphas +~60%, `--text-tertiary`→
  neutral-300, hover/selection overlays doubled. Plus `contrast/useContrastMode.ts`
  (+`.test.ts`) — pure `resolveContrastMode` + preference store reflecting
  `<html data-contrast>`, mirroring `motion/useMotionMode.ts` for the Settings hook.
  NOTE: reduced motion (§6.11) is ALREADY handled per-component in every namespaced
  sheet + `motion/reduce.ts`, so it is intentionally not re-blanketed here.
- **Increment D — "toasts when visible" in the F6 region cycle (§15.1/§2607).**
  `shell/regionModel.ts` (+test): 'toasts' added to RegionId/REGION_ORDER (last) +
  RegionVisibility, gated on visibility. `shell/Shell.tsx`: read-only `useSyncExternalStore`
  on the Aperture toast store → `hasToasts`; F6 selector `toasts`→`.ap-toast-viewport`;
  `<Toaster/>` (prop-less primitives one) rendered inside `.ap-shell-root`. Legacy shipping
  `components/Toaster.tsx` (in live App.tsx) untouched.

VERIFY (Increment C close, actually ran): renderer `tsc --noEmit` EXIT 0; renderer
vitest `apps/renderer/src` → 1260 passed; `npm run build` ✓ 55.15s. (A/B earlier: 45
perf tests pass.) Contrast+perf together: 48 tests pass.
VERIFY (Increment D close, actually ran): renderer `tsc --noEmit` EXIT 0; renderer
vitest → 110 files/1263 passed; `npm run build` ✓ 41.58s.

REMAINING M10 (SOLO, additive, honest about browser/hardware/human-QA items):
- [DONE — Increment E] Tiers B/C substitution + runtime tier controller.
  * tokens.css now nulls `--blur-s/m/l` on `[data-tier=B],[data-tier=C]` (§5.9 line 780
    "no backdrop filter") in addition to the 97%-opaque `--surface-glass`. This drops
    backdrop-filter on all SIX token-based glass surfaces at once (palette/modal/toast/
    custody pill/steer bar/overlapping popovers) and is safe for both the correct
    `var(--blur-m)` usage and the pre-existing buggy `blur(var(--blur-s))` double-wrap.
  * NEW `perf/tierController.ts` (+ .test.ts, 12 tests): the runtime host composing
    `chooseTier` + `FrameMonitor` + `applyTier` + `yieldedCaps`. Owns the live TierInput;
    setters (setMode/setPower/setGpuReport/setGpuCrashes/setRefreshHz/setAnimating/
    setLocalModelGenerating) re-resolve; `onFrame(durationMs, atMs)` feeds the monitor and
    a downgrade raises monitorDowngrades → re-resolve (NEVER upgrades). Clock-injected
    (atMs param, no hidden time source), DOM-guarded (stampCaps writes `--core-fps-cap`/
    `--live-stream-fps`/`data-wake-ripple`/`data-yielding` on <html> only when document
    exists), pub/sub via subscribe(). NOT mounted anywhere — live App.tsx untouched.
  * Remaining sweep note: hardcoded `blur(8px)` in mission.css:111 and models.css:169 are
    NOT in the six-glass set — left as-is (out of §5.9 scope).
- [DONE — Increment D] "toasts when visible" in the F6 region cycle (§15.1).
- [DONE — Increment F] §17 acceptance criteria (AC-01..AC-31): `qa/acceptanceMatrix.ts` +
  test encode the full ledger with honest verification/status per AC. Only AC-14 is
  'covered' (unit-backed tier→C); the browser/GPU/human/visual-regression ACs are labelled
  'pending'/'foundation' — NOT claimed passed from node.
- [DONE] M10 MILESTONE CLOSE ran and passed (2026-09-28 ~05:18): `npm run typecheck` (13
  workspaces, exit 0); full `npm test` (248 files / 3446 tests, exit 0); `node
  scripts/redaction-gate.mjs` (OK, 101 files, no credentials); `npm run package` (exit 0)
  → signed NSIS `release/SXCLAW Setup 0.1.0.exe` ≈ 0.22 GB (< AC-29 Standard 0.95 GB).
- [NOT DONE — needs browser/hardware/human, out of a node session] Storybook visual-
  regression baselines; axe on mounted screens; forced-tier fps on real GPU; NVDA/
  VoiceOver + moderated user studies. Recorded honestly in the acceptance matrix.

=== ALL §16.4 MILESTONES (M1–M10) COMPLETE. Further work requires a new instruction; the
    deferred / do-not-touch constraints (live App.tsx mounting, §10.4 streaming, Electron
    main/GPU, Tier-A WebGL2 shader, shipping toast/ShortcutSheet/CODE-IDE, Supabase/OAuth/
    DNS config) all still bind. No commit/push performed. ===

