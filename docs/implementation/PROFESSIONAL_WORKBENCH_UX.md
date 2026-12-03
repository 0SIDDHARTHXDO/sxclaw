# Professional workbench transformation — Session K

This document records the Session K UX/architecture slice separately from backend capability
claims. It is a partial completion: P0 and P1 were implemented and verified in Session K; Session L
later added inline Monaco previews, staged update/rollback and a bounded `.vscode/settings.json`
reader. Extension authentication/secrets/state, `.vscode` tasks/launch and full P5 certification
remain open — see `SESSION_L_FINAL_REPORT.md`.

## 1. Audit findings (before changes)

| Finding | Concrete evidence | Resolution in this session |
|---|---|---|
| The workbench looked navy/purple, not neutral | `.app-shell` hardcoded `#080B12/#0D1220/...`, purple `--user`, navy gradients in `premium.css`, Aperture tokens were dark-only | Neutral graphite tokens across shell, Aperture, Monaco, terminal, trust bar, icon rail; light/system support |
| Light mode was inconsistent | Light screenshot showed a dark trust bar/icon rail and a dark `.chat-pane` while Code was white | Light overrides for Aperture tokens, `.chat-pane`, `.chat-header`, `.composer`, starter cards, right panel, rail and trust bar |
| AI force-opened the diff | `ai-action-store.ts` called `usePatchStore.openPanel()` immediately after a proposal | Removed; refresh pending badge instead; compact floating disclosure/result; explicit Review Changes only |
| Marketplace was a thin search field | `ExtensionService.search` returned at most 24 hits, no total/paging; panel showed cards only | Paged catalog, sort/category, windowed rows, detail panel, real registry metadata |
| Install reviewed permissions after writing the package | Existing `installFromRegistry` downloaded and installed, then the UI showed permission review | Staged archive → real manifest audit → explicit Confirm install → existing atomic installer |
| Project actions were generic | Top bar only had Run current file/Preview; Build/Test/Debug were buried in bottom/side panels | Contextual Project menu backed by the real adaptive profile and services |
| OAuth/login, extension secrets/state, `.vscode` settings/tasks/launch | No implementation existed | **Not implemented**; no fake login/configuration UI was added |

## 2. Design system and layout

Central tokens now use these neutral surfaces (dark):

| Role | Value |
|---|---|
| Main background | `#181818` |
| Editor | `#1E1E1E` |
| Sidebar / panel | `#202020` |
| Activity/icon rail | `#171717` |
| Elevated surface | `#262626` |
| Hover | `#303030` (alpha tokens in components) |
| Primary text | `#E6E6E6` |
| Secondary text | `#A5A5A5` |
| Borders | white alpha (`.09` / `.16`) |

Light uses white/near-white surfaces, `#242424` primary text and `#666666` secondary text.
Semantic colours remain for error (`#E5646B` / `#D14343`), warning (`#E0A94A` / `#B5791A`) and
success (`#47B67D` / `#1F8A56`); the default accent is neutral Graphite, not volt blue. User-selected
accent palettes remain available but are muted.

Syntax highlighting keeps semantic hues on the neutral surfaces rather than collapsing to
monochrome: dark keywords `#5B9BF0` and strings `#4FB3A8`, light keywords `#2F5D8C` and strings
`#3E6B58`. The TextMate acceptance journey asserts the exact rendered dark colours, so a theme
change cannot silently erase tokenization.

Theme preference is `dark | light | system`, persisted through the existing shell preferences.
`system` follows the media query live without reload. Monaco dark/light themes, terminal ANSI
themes, trust bar, icon rail, sidebars, panels, dialogs and extension iframe containers all read the
same tokens. Decorative gradients/animations were removed from the workbench shell.

Rendered acceptance screenshots:

- `.utim_tmp/shots/session-k/04-workbench-dark-1366.png`
- `.utim_tmp/shots/session-k/05-workbench-light-1366.png`
- `.utim_tmp/shots/session-k/04b-agent-shell-dark-1366.png`
- `.utim_tmp/shots/session-k/05b-agent-shell-light-1366.png`
- `.utim_tmp/shots/session-k/08-project-actions.png`

## 3. AI editor interaction controller

The UI now separates four facts that were previously coupled:

1. **Proposal existence** — a patch row/badge exists.
2. **Proposal readiness** — the provider returned a structured proposal.
3. **Review visibility** — the user explicitly opened Changes.
4. **Approval** — per-file/Accept actions still perform the real base-hash/dirty validation.

When an editor action produces a proposal:

- the active tab, cursor, selection, scroll positions and editor-group count stay unchanged;
- no diff/editor group/Changes overlay is opened;
- the AI dock is **not** force-opened; when collapsed, a compact non-modal floating card shows the
  context disclosure, progress, answer or proposal summary and Review Changes/Reject controls;
- the top bar's existing Changes badge refreshes and remains the persistent indicator;
- Review Changes is the only door to `CodeChangesView`.

`tests/e2e/ai-coding.spec.ts` → *P0: an AI proposal never hijacks the editor* asserts active tab,
`.code-editor-body` count, status-bar Ln/Col, Monaco scroll tops, rendered selection text, absence of
the Changes overlay/AI sidebar, and restoration after opening/closing the review.

The multi-file restart journey found a real renderer crash (React #185 / “result of getSnapshot
should be cached”): `CodeMarketplace` selected `state.state?.installed ?? []`, which returns a new
array while the extension state is still null and gives `useSyncExternalStore` a changed snapshot on
every render. Both marketplace selectors now use a module-level stable empty array, and the same
pattern in `SavedRunConfigDialog` was corrected. This is a product fix, not a test workaround.

## 4. Extension catalog, trust and installation

- **Search:** `ext:search` accepts `query`, `offset`, `limit`, `category` and
  `relevance|downloads|updated`; it returns real results, `total`, `hasMore`, `offset`, `limit` and
  `source`. Requests are bounded (60/page, 120 rendered), deduplicated by id and time-limited.
- **UI:** dedicated Extensions Marketplace workspace with search, sort, category chips, project
  language shortcut, result count, virtualized rows, Load more, actual registry icons, installed
  badges, and a detail side panel.
- **Details:** registry name/version, real display name/description, downloads, rating only when
  supplied, last update, categories, version selector, icon, source registry and repository/
  homepage links. README/changelog/license are fetched only from the configured registry origin,
  size-capped and stripped of raw HTML/scripts before Markdown rendering. Publisher verification is
  shown as **“Not provided by Open VSX”**; it is never fabricated.
- **Install review:** Review install downloads/extracts to a single-use staging directory, audits
  the real manifest and returns declared permissions, tier, contributions, unsupported entries and
  compatibility. No package is installed yet. Confirm install consumes the token and runs the
  existing atomic installer. Review tokens are random, single-use, 10-minute, capped at three and
  bound to the requesting window. Unsupported packages are refused before any write.
- **Lifecycle:** enable/disable/uninstall and permission review remain the Session F/J services. A
  marketplace-installed package appears in Extensions with permission review; code runs only after
  explicit grants. Session L replaced the old one-click update with staged review, a permission
  delta and a persisted rollback copy; package signing/update channels/pinning remain open.

Live `open-vsx.org` behavior is **not verified** in this offline build. The E2E uses a real
Open VSX-compatible loopback registry and a real VSIX; that proves the protocol, UI and installer
path, not the public service.

## 5. Language-specific workspaces and execution

The adaptive profile remains the source of truth for tools. Session K adds a compact **Project**
menu in the command strip, derived from the detected profile:

| Detected capability | Action | Real service |
|---|---|---|
| Node/Web/Python/.NET/native build task | Build | `build.start` → BuildScheduler → managed task |
| Test task + test files | Tests | `codetests.suites()` → `tests.start(all runnable suite ids)` |
| Any project | Run and Debug | Opens the real Debug panel; launches remain explicit |
| Android/Flutter | Android | Opens the real Android/SDK/device panel |
| Web | Designer | Opens the HTML/CSS designer |
| Any project | Run current file | Existing managed run-file lifecycle |

If a project has no build/test capability, the row is absent. If Tests has no runnable suite, the
menu reports that instead of starting a fake run. `professional-workbench.spec.ts` verifies a real
Node `npm run build` artifact and Debug routing.

### Real compiler/debugger status (unchanged)

| Surface | State |
|---|---|
| Node/TypeScript debugger | **Verified real** (launch/attach/conditions/logpoints/restart/evaluate/detach) |
| Python debugger | **Verified real** via debugpy |
| .NET managed debugger | Implemented; **real acceptance blocked** (no .NET SDK/NetCoreDbg) |
| C/C++ native debugger | Implemented; **real acceptance blocked** (no compiler/CMake/LLDB-DAP/GDB 14+) |
| Android build/device | Infrastructure implemented; **blocked** (no JDK/SDK/Gradle/device/emulator) |
| Flutter run/debug | Implemented; **blocked** (no Flutter SDK/emulator) |

No missing toolchain was marked installed.

## 6. Security findings

- Marketplace metadata is untrusted: URLs are scheme/credential checked; documentation fetch is
  confined to the configured registry origin; Markdown removes raw HTML/scripts; images are loaded
  with `no-referrer`; no registry HTML is injected.
- Checksums are byte-consistency evidence only, not publisher authentication. The UI says so and
  never claims a verified publisher.
- Staged installs write only under the managed extensions root, are bounded, single-use and removed
  on expiry/install; manifest/archive validation remains the existing atomic path.
- AI proposals still require explicit approval; no auto-apply, no auto-commit, no new model
  privilege.
- Extension authentication/secrets are **not implemented**; no privileged login surface was added.

## 7. Performance and gaps

Measured in this slice:

- Marketplace E2E served 55 entries; the windowed list kept the DOM below 20 rows while Load more
  retained the real total.
- The P0/P1/P3 focused journeys run in ~20 s total on this host; the final complete suite ran
  **122 passed + 6 skipped in 15.1m** (see `TEST_EVIDENCE.md`).
- Node build through the project menu produced the real `dist/marker.txt` artifact.

Not measured/certified:

- Live public Open VSX latency/availability, 100k catalog pagination, image bandwidth.
- Editor typing latency during streaming/AI search (PERF-02).
- Formal accessibility/WCAG audit and visual-regression baselines.
- Package signatures, extension update channels and version pinning (staged review/rollback landed
  in Session L).
- OAuth/login; extension globalState/workspaceState; `.vscode/tasks.json`/`launch.json`
  compatibility. `.vscode/settings.json` has a bounded reader in Session L. These are explicit
  continuation items, not claimed features.
