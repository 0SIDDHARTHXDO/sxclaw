# Windows x64 extension checks | 13 December 2026

Use Open VSX or a publisher-authorized local VSIX. The bundled host handles executable packages and contributions that require the full workspace API. A gallery install can succeed without adding a sidebar. The publisher determines which commands, panels, language tools or themes appear. Dependencies may need their own network access or compatible platform builds.

| Test | Result | Record |
|---|---|---|
| Cline, Kilo Code and a local webview | Opened in the current window and switched panels | dock84.json |
| Python and Code Runner | Selected an interpreter and executed the 300-module fixture | real90.json |
| Prettier | Verified formatter output and unchanged disk contents before save | real90.json |
| Four themes and two snippet packages | Applied editor colors and inserted JavaScript and Python snippets | real90.json |
| Local VSIX | Editor commands, undo, tree, webview and restart | real90.json |
| Extension SecretStorage | Restored a synthetic secret after restart and removed it on request | vault88.json |
| Gallery | Reviewed package, installed it and verified the version badge | market82.json |

The following additional checks fetched the published archives, compared registry SHA-256 values and read their manifests. They do not measure activation or account login. Versions are recorded in [the review results](session-quality/open-vsx-reviews-2026-12-13.json).

| Package | Version | Check |
|---|---|---|
| usernamehw.errorlens | 3.30.0 | Passed |
| dbaeumer.vscode-eslint | 3.0.34 | Passed |
| redhat.vscode-yaml | 2.1.2026121108 | Passed |
| vscode-icons-team.vscode-icons | 13.0.0 | Passed |
| vscodevim.vim | 1.33.1 | Passed |
| tamasfe.even-better-toml | 0.21.2 | Passed |
| yzhang.markdown-all-in-one | 3.6.2 | Passed |
| esbenp.prettier-vscode | 12.4.0 | Passed |
| formulahendry.code-runner | 0.12.2 | Passed |
| ritwickdey.liveserver | 5.7.10 | Passed |
| foxundermoon.shell-format | 7.2.8 | Passed |
| PKief.material-icon-theme | 5.41.0 | Passed |

A local trusted workspace can persist data from the standard SecretStorage API when OS encryption is available. Each SXCLAW account has its own storage. Publisher-specific sign-in methods can still require a new login. The previous supervised profiles were kept separate.

Microsoft restricts access to its Marketplace for alternative products. See the [VS Code FAQ](https://code.visualstudio.com/Docs/supporting/faq). Compatibility depends on API version, native modules, publisher entitlements and external services.

# Workspace sidebar panels | 13 December 2026

Install an extension in a trusted web or language workspace. When a package contributes a webview in its own sidebar container, its icon opens the panel in the existing right dock. The drop-down beside SXCLAW lists the declared panels. Switching to SXCLAW retains the active webview session. Close it with X to end the session before starting another extension operation. Opening a different panel replaces the previous session. A saved editor file supplies initial context. Changes to another file after opening are not guaranteed to synchronize into the extension editor.

This feature uses the workspace runtime. Themes, snippets, commands and explorer trees keep their existing surfaces. Installation does not force an extension to become the default assistant. Review the publisher before installing executable extensions. The runtime can access project files.

| Scope | Evidence |
|---|---|
| Cline 4.1.28 | Installed, displayed onboarding, switched to SXCLAW and back, opened provider configuration. Tested browser consent cancellation separately. A supervised browser login returned to the publisher account screen in SXCLAW and showed Log out. |
| Kilo Code 7.8.40 | Downloaded the Windows x64 artifact via Open VSX and verified SHA-256. Installed the same version via local VSIX, opened its sidebar, selected Review First, opened Profile and confirmed a supervised browser login via the Log Out action. Returned to the editor. |
| Invoice fixture | Custom icon, rendered webview, resize, real button click and workspace file write. |
| Prettier and command fixture | Formatting, save, editor commands, undo, restart, quick pick, trees, custom editor and in-window return. |

Publisher actions such as Profile and Settings appear when the active webview declares a matching navigation action with a visible title. Notifications now have a scrollable area below the extension, so onboarding controls remain clickable. A secondary editor webview from the same extension can open in this dock. Use **Back to extension** to return to the sidebar. Other kinds of editor tabs can still require the full extension workspace.

The supervised tests used temporary profiles. They checked the signed-in UI only. Account persistence, sign-out, paid inference and other publishers' authentication flows were outside this check. The host does not forward SXCLAW credentials to these extensions.

Evidence in `session-quality/` includes `interactive54.txt`, `kilo69.txt` `registry61.txt` and `dock75.json`. The final three desktop checks used fresh extension homes. See [Cline onboarding](session-quality/cline75.png) and [Kilo profile](session-quality/kilo-profile74.png) for examples before sign-in. Earlier tests are recorded in `dock50.json`, `dockreg51.json`, `dock52.json`, `sidebars50.json` and `sidebar40.txt`.

# Extension compatibility matrix — rc70 update (2026-11-25)

The Tier 1 runtime now loads relative CommonJS and JSON files from the installed extension
package. `require('./helper')`, explicit `.cjs`, directory `package.json` main / index fallback,
module singleton caches, circular partial exports, `__filename` and `__dirname` are supported.
All modules share that extension's API permissions and VM context; caches are separate per host.
No ambient Node resolver is called. Bare dependency names, Node builtins, native addons and ESM
are unsupported. This is a documented CommonJS subset, not Node module-system parity (package
exports/imports/type, require.resolve/cache and npm resolution are not implemented).

The reader confines paths to the installed package, rejects symlink/junction traversal, and bounds
individual sources to 2 MiB, the dependency graph to 16 MiB / 256 files, and directory-main
resolution to 16 levels. Package manifest reads count toward the graph budget. The existing main
entry has its own 2 MiB bound. No permission grant or Tier 1 opt-in is removed.

Implementation: `extension-package-modules.ts`, `extension-sandbox.ts`, `extension-host-entry.ts`.
Acceptance fixture `vsix-developer-tools` now has a small entry, directory-main `.cjs` implementation,
JSON configuration and cyclic helpers; its production VSIX UI journey checks those modules before
the existing tree/editor/output/prompt/auth-state flows. Exact receipts: `session-quality/DELIVERY-rc70.md`.

# Historical Session AB update (2026-11-06)

## Session AB — real packaged host and contribution acceptance

The actual ASAR ships the built extension-host entry/chunks; packaged VSIX journeys exercise activation,
commands/tree/output/prompts, secure webview resources/messages, permission refusal, host failure,
disable/uninstall and multi-window isolation. First full packaged run: 74/74 overall, with the
extension journeys included. Final frozen receipts control acceptance. Review-first installation
and the supported API subset are unchanged; no arbitrary VS Code compatibility or publisher signature
verification is implied. Process measurements show the two named extension hosts gone after Stop,
not a leak-free claim from RSS.

# Extension compatibility matrix — Session AA update (2026-11-06)

## Session AA — host lifecycle reactivation pinned

Compatibility subset, unsupported-API refusals and review-first installation are unchanged from
Session Z. A new regression pins the deactivate → reactivate path that update/rollback/uninstall
depend on: after a full activate → invoke → deactivate cycle, a fresh host activates, reports exactly
the contributed command set and serves a new invocation (`extension-sandbox.test.ts`). Extension
utility processes are confirmed to disappear after Stop (process-ownership evidence in
`session-aa-evidence/extension-runtime-perf.json`). All extension IPC likewise passes the global
bounded admission backstop (ADR-034).

# Extension compatibility matrix — Session Z update (2026-11-06)

## Session Z — discovery cannot bypass review

The Extensions-panel search no longer offers a direct Install action. A result opens the production
Marketplace detail/review workflow. At the service boundary, `installFromRegistry` now refuses every
direct registry installation with `E-EXT-REVIEW-REQUIRED`; only `reviewRegistryInstall` followed by the
sender-bound, single-use `installReviewed` token can write a package. This closes the remaining
renderer-side bypass around manifest/permission review. `extension-service.test.ts` proves the refusal
leaves no row, and the new Marketplace E2E proves the UI route and typed IPC refusal.

Marketplace details now separate trust facts instead of one badge: registry-supplied publisher identity,
Open VSX verification unavailable, archive checksum presence, compatibility review state, approved
permission ratio and runtime activation state. These are not combined into a generic verified mark.

## Session T regression boundary (2026-11-04)
## Session T regression boundary (2026-11-04)

No new VS Code extension API or debugger/LSP privilege is exposed by native toolchain work.
Existing views/webviews, permission checks, AI/provider integration and window ownership remain in
the full Electron regression. Optional clangd/native adapters run through main-owned IDE services,
not arbitrary extension-supplied executable paths. Final evidence: SESSION_T_FINAL_REPORT.md.

SXCLAW runs a **scoped subset** of the VS Code extension model. This document states exactly what
is implemented, what is partial, and what is deliberately unsupported. It is not a claim of VS
Code compatibility, and no extension is called "compatible" merely because a `.vsix` installed.

The product shows one of five honest statuses: **Verified compatible** (every declaration is
implemented and the host activates), **Partially compatible** (some declarations unsupported and
listed), **Installed, unsupported**, **Disabled**, **Activation failed** (host refused, timed out,
crashed or was stopped after a command budget). "Verified compatible" means verified against this
matrix, not against VS Code.

## Contribution support

| Contribution | Support | Notes |
|---|---|---|
| `viewsContainers.activitybar` | **Supported** | One icon per container, served from inside the package as a data URL. Panel/secondary-sidebar locations are audited as unsupported. |
| `views` (tree) | **Supported** | Must belong to a declared container. `when` uses the restricted evaluator below. |
| `views` (webview) | **Supported (sidebar only)** | `type: "webview"` with a real `WebviewViewProvider`; isolated loopback document + sandboxed iframe. Webview panels are not implemented. |
| `viewsWelcome`, view badges, drag/drop | **Unsupported** | Not rendered. |
| `commands` | **Supported** | Registered by the host; invoked from tree items, view/title menus, view/item/context menus and the command palette. |
| `menus.view/title` | **Supported (partial)** | Manifest order, not group sorting. `when` is the restricted subset. |
| `menus.view/item/context` | **Supported (partial)** | Rendered as a context menu; item arguments are a bounded JSON descriptor. |
| `menus.commandPalette` | **Supported** | A command with an explicit `when: "false"` is hidden; commands without an entry remain discoverable. |
| Other menu locations | **Unsupported** | Audited (e.g. `editor/context`, `explorer/context`). |
| `configuration` | **Supported** | `boolean`, `string`, `number`, `integer`, and string `enum`; `window`/`resource` scopes; defaults, user overrides and per-workspace overrides. Keys must live under the package's own name namespace. |
| `configuration` arrays/objects | **Unsupported** | Audited; no arbitrary JSON settings. |
| `keybindings` | **Supported (safe subset)** | Only commands the package contributes; exact modifier match; active only while the CODE section is mounted and not while typing in a field; IDE-reserved chords are ignored; no OS-global registration. |
| `activationEvents` | **Supported (partial)** | `onView:<view>` and `onCommand:<command>` only; derived automatically when absent (as modern VS Code does). `*`, `onStartupFinished`, `workspaceContains:` etc. are audited and never auto-run code. |
| `languages`, `snippets`, `themes`, `grammars` | **Supported** (Tier 2, pre-existing) | Sanitized declarative activation; see the main traceability. |

Tier 2 (declarative-only) packages cannot contribute executable views/commands/settings; those are
audited rather than showing a container that can never load. Code packages must opt in with
`sxclaw: { tier: 1 }` and run only after the user approves every declared permission.

## `vscode` API surface

A Tier 1 extension can `require('vscode')` and, from rc70, relative CommonJS/JSON files inside
its own package. See the current scope above. Ambient Node modules, ESM, native addons and
`process` remain unavailable; `__filename` / `__dirname` are package-local path strings.

| API | Status | Semantics / limits |
|---|---|---|
| `version` | Partial | `1.0.0-sxclaw`; feature detection against VS Code versions is not meaningful. |
| `commands.registerCommand(id, fn)` | Supported | Unique per host; returns a `Disposable`. |
| `commands.getCommands()` | Supported | Registered + declared command ids. |
| `commands.executeCommand(id, …args)` | Scoped | Only commands registered by the same extension; recursion capped at 10. |
| `window.registerTreeDataProvider(viewId, provider)` | Supported | View must be contributed; one provider per view; no `getParent` traversal. |
| `window.createTreeView(viewId, {treeDataProvider})` | Partial | Returns the event, `refresh` via provider events, and `dispose`. `reveal()` resolves without scrolling; `title`/`description`/`message` are settable but not synced to the container header. |
| `TreeItem` | Partial | `label`, `id`, `collapsibleState`, `description`, `tooltip`, `contextValue`, `command`, `iconPath` (asset or `ThemeIcon`). `resourceUri`, accessibility fields and highlights are ignored. |
| `TreeItemCollapsibleState` | Supported | `None` / `Collapsed` / `Expanded`. `Expanded` opens on load. |
| `EventEmitter` / `Disposable` | Supported | Listener exceptions are contained; teardown disposes subscriptions. |
| `ThemeIcon` | Partial | Known icon ids map to built-in vectors with `currentColor`; unknown ids get a neutral glyph. Colors are ignored. |
| `window.showInformationMessage` / `showWarningMessage` / `showErrorMessage` | Supported | Appear in the extension host message list; no modal/action buttons. |
| `window.createStatusBarItem` / `setStatusBarMessage` | Partial | `text`, `tooltip`, `show`, `hide`, `dispose`; alignment/priority/command are ignored. |
| `workspace.getConfiguration(section?)` | Partial | `get`, `has`, `inspect` (only key/default); no `update`, no `application`/`machine` scopes, no language-specific overrides. Keys not declared by the package are never returned. |
| `workspace.onDidChangeConfiguration` | Partial | Fires with `affectsConfiguration(section)`; no detailed change list. |
| `workspace.name`, `workspace.workspaceFolders` | Partial | One folder; URIs are real `Uri` instances with `scheme`, `path`, `fsPath`, `authority`, `query`, `fragment`. No multi-root. |
| `Uri.file`, `Uri.parse`, `Uri.joinPath`, `with`, `toString`, `toJSON` | Supported | Schemes limited to `file`, `http`, `https`, `untitled`; Windows drive paths and percent-encoded paths are handled. UNC/authority file URIs are refused by `workspace.fs`. |
| `workspace.fs.readFile` | Supported (read-only) | `workspace-read` + trusted workspace; `file:` only; absolute URI resolved with realpath confinement inside the open workspace; ≤1 MB; returns `Uint8Array`. |
| `workspace.fs.stat` | Supported (read-only) | File/directory/symlink type bits, ctime/mtime milliseconds, file size; realpath-confinement. |
| `workspace.fs.readDirectory` | Supported (read-only) | Up to 500 `[name, FileType]` entries; symlink entries are skipped; directory must be inside the workspace. |
| `workspace.fs.isWritableFileSystem` | Supported | Always `false` for this build. |
| `workspace.fs.writeFile` / `rename` / `delete` | Unsupported | Present only to return a named "read-only" error; nothing is written. |
| `workspace.readTextFile` (SXCLAW extension) | Supported | `workspace-read` permission **and** a trusted workspace; workspace-relative, realpath-confined, ≤1 MB. |
| `window.createOutputChannel(name)` | Supported | `append`, `appendLine`, `replace`, `clear`, `show`, `hide`, `dispose`; max 20 channels/host, 2,000 lines and 256 KB per channel in both main and renderer; `show` focuses the Output tab; host stop disposes channels. |
| `window.showQuickPick(items, options)` | Supported | Real modal; label/description/detail/picked, title, placeHolder, `canPickMany`, `ignoreFocusOut`, `matchOnDescription`, `matchOnDetail`; cancellation returns `undefined`; selection returns the original item(s). No `onDidSelectItem`/buttons. |
| `window.showInputBox(options)` | Supported | Real modal; title, prompt, placeHolder, initial value, password; `validateInput` runs the extension's real callback through typed IPC on a debounce and before submit; cancellation returns `undefined`. `ignoreFocusOut` is accepted but the dialog is modal. |
| `window.registerWebviewViewProvider(viewId, provider)` | Supported | Sidebar webview views only; provider receives a real `WebviewView` with `webview`, `visible`, `onDidChangeVisibility` and `onDidDispose`. |
| `webview.html`, `options.enableScripts` | Supported | HTML is served from a tokenised loopback server and framed by a sandboxed iframe; scripts disabled means CSP `script-src 'none'` and no bridge. `localResourceRoots` is accepted but resources always stay inside the package. |
| `webview.asWebviewUri(uri)` | Supported | Only file URIs inside the extension package; returns a tokenised resource URL. Outside paths are refused. |
| `webview.postMessage` / `webview.onDidReceiveMessage` | Supported | JSON-safe, ≤64 KB, max 200 messages per 10 seconds in either direction; `postMessage` resolves `false` when the view is closed or the payload is invalid. |
| `webview.cspSource` | Supported | The loopback origin; CSP restrictively limits scripts/styles/images/fonts to it and blocks connections, frames, objects, forms and base changes. |
| `webview.retainContextWhenHidden` | Unsupported | Switching away disposes the view; state is not retained. `acquireVsCodeApi().getState/setState` exists only for the page's lifetime. |
| `window.createWebviewPanel` | Unsupported | Not present; no panel host. |
| `window.createTerminal` | Unsupported | Not present. |
| `languages.*`, `debug.*`, `tasks.*`, `extensions.*`, `env.*` | Unsupported | Not exposed. (`secrets.*` and `authentication.*` are supported — see the Session M section below.) |
| `WorkspaceEdit`, `FileSystemWatcher`, `Position`, `Range`, `ThemeColor`, `CancellationToken` | Unsupported | Not exposed. |
| Cross-extension `executeCommand`, ESM, arbitrary modules | Unsupported | Deliberately withheld. |

Every installed package also carries a capability report (supported APIs, unsupported APIs and
limitations) in the Extensions card, computed from the build and its declared contributions. It is
not a Marketplace compatibility claim.

## Restricted `when` clauses

Supported: `==`, `!=`, `<`, `>`, `<=`, `>=`, `&&`, `||`, `!`, parentheses, quoted strings, bare
right-hand identifiers (`view == my.view`), booleans and numbers. Context keys: `view`,
`viewItem`, `workspaceFolderCount`, `resourceExtname`, `resourceLangId`, `editorFocus`,
`workspaceName`. Unknown keys are falsy; an unparseable clause evaluates to **false** (it hides UI
rather than exposing it). Regex operators, function calls and implicit host state are unsupported.

## Permissions

Declared, explicitly approved permissions are `commands`, `notifications`, `status`, `views`,
`configuration`, `workspace-read`, `output`, `ui`, and `webviews`. Only declared permissions can be
approved; revoking stops the host first. `workspace-read` additionally requires the workspace trust
verdict, checked at activation and on every read.

## Security model

- **Process isolation.** One disposable Electron utility process per extension (max 4 live, LRU
  eviction), no inherited environment or app secrets. A crash/hang is isolated to that host.
- **Workspace confinement.** Every `workspace.fs` path is resolved with `realpath` before use;
  traversal, absolute escapes, symlink/junction escapes and 1 MB+ files are refused. Directory
  listings skip symlinks. Writes do not exist.
- **Native webview boundary.** Each webview host owns a loopback HTTP server on an ephemeral port,
  a random path token and a random `Content-Security-Policy` origin. The document is framed by
  `<iframe sandbox="allow-scripts">` without `allow-same-origin`: it is an opaque origin with no
  Node, preload, Electron or IDE IPC. Renderer-to-iframe messages are accepted only from that exact
  `contentWindow`; extension messages are tagged and bounded. Navigation out of the loopback origin
  (including `data:` and public HTTP(S)) is blocked by the main window's `will-frame-navigate`.
  Resource URLs are allowlisted by extension and realpath-confined to the package on every request.
- **Sandbox limit, stated plainly.** Node does not treat `vm` as a hard security boundary against
  malicious code. The separate process, explicit grants, trusted workspace, bounded API,
  no-secret environment and the webview's separate opaque-origin frame are the compensating
  controls. No OS-level sandboxing is claimed.
- **Bounded host protocol.** 6 s activation; 10 s command with a real UI-prompt grace; 8 s tree
  request; 64 KB webview messages at max 200/10 s; 500 tree nodes/level; JSON-only command args
  ≤4 KB; 1 MB workspace reads; 20 host messages; 4 live hosts; 20 output channels; 2,000 lines /
  256 KB per channel.
- **Configuration confinement.** Only declared keys are writable; type/enum/range validated in the
  service and on every read; stored per extension id at user or workspace scope; removed on
  uninstall.
- **Keybindings.** Declared-command-only, exact-modifier match, IDE shortcuts reserved, CODE-only
  focus, never global.

## Acceptance fixtures (all real VSIX archives)

| Fixture | Exercises |
|---|---|
| `tests/fixtures/vsix-extension/` | Session F tree, icon, commands, menus, settings, keybinding and lifecycle. |
| `tests/fixtures/vsix-developer-tools/` | `Uri.file/joinPath`, `workspace.fs` read/stat/readDirectory, a real tree whose child is README content, output channel, Quick Pick, validated Input Box, bulk output bounds and settings. |
| `tests/fixtures/vsix-webview/` | Contributed `views` `type: "webview"`, provider-resolved HTML, local CSS/JS through `asWebviewUri`, two-way messages, visibility/dispose, invalid resource refusal, output, and an external link that is blocked. |
| `tests/fixtures/vsix-failure/` | Denied permission, unsupported API report, read-only write refusal, command throw and a real host kill after a synchronous hang. |

`tests/e2e/extension-runtime.spec.ts` (3 journeys) and `tests/e2e/extension-runtime-perf.spec.ts`
install these archives through the production extractor and permission review. The first journey
covers the workspace API, output, Quick Pick and validated Input Box; the second covers the
webview's local resources, two-way messaging, no-ambient-authority probe, blocked external links,
invalid resource refusal and post-dispose behaviour; the third covers two windows with independent
hosts/output, denied permissions, two simultaneous extension hosts, unsupported API reporting and
a killed host leaving the IDE and the other extension alive. The measurement journey records
activation, output bounds, webview startup and process cleanup in `.utim_tmp/perf/session-j.json`.

`tests/e2e/extension-ui.spec.ts` and `tests/e2e/tier1-host.spec.ts` remain the Session F/Fixture
regression journeys (tree/commands/config/keybinding/lifecycle and no-ambient-authority).

Screenshots: `.utim_tmp/shots/extension-session-j/01-workspace-fs-tree.png`,
`02-output-channel.png`, `03-quickpick-input-box.png`, `04-interactive-webview.png`,
`05-second-window-output.png`, `06-host-failure-isolation.png`.

## Missing for real-world VS Code extensions

Even a well-behaved VS Code extension usually needs APIs outside this set: webview panels,
terminals, language features, tasks/debuggers, workspace edits, file watchers, ESM loading,
multi-root workspaces, secrets/auth providers and cross-extension commands. Therefore most real
Marketplace extensions will be **Installed, unsupported** or refused, and the product says so.
Widening this surface needs a new ADR and a fixture per API.

## Multi-window behaviour

Each native project window owns its extension-host manager, output buffers, pending prompts,
webview servers and workspace configuration snapshot. A package installed in the shared profile
appears in every window, but `workspace.getConfiguration` resolves THAT window's project; prompts
and output events are sent only to the owning window; closing one window or switching its project
stops only that window's hosts and disposes its channels/webviews. Disabling or uninstalling a
package stops it in every window. No webview or IPC route can address another window.

`tests/e2e/extension-runtime.spec.ts` proves the same extension produces `alpha-output` in window A
and `beta-output` in window B without leakage; `tests/e2e/multi-window.spec.ts` proves the Session
F tree/config isolation.

## Marketplace catalog and staged install (Session K)

Open VSX–compatible discovery now has a real client path: `ext:search` accepts
`offset/limit/category/sortBy`, returns total/hasMore and deduplicated results, and
`ext:catalogDetail` returns registry metadata plus README/changelog/license fetched only from the
configured registry origin. The Marketplace workspace renders virtualized rows and an explicit
detail panel; publisher verification is stated as unavailable, and checksum presence is labelled
byte consistency rather than publisher authentication.

Installation is consent-gated before any package write: `ext:reviewRegistryInstall` downloads and
extracts into a single-use staging directory, audits the real manifest, and returns permissions,
tier, contributions, unsupported entries and compatibility. Confirming consumes a random,
sender-bound, 10-minute, three-token-capped review id and runs the existing atomic installer.
Unsupported manifests are refused during review; cancellation/expiry removes staging. This is a
protocol/UI/installer proof against a controlled Open VSX-compatible registry, **not** live
open-vsx.org verification or a signature/trust-chain claim.

**Staged update and rollback (Session L).** The old `extensions.update` one-click path now refuses
with `E-EXT-UPDATE-REVIEW`; it cannot bypass review. `extensions.reviewRegistryUpdate(id)` resolves
the newer registry version, stages the real archive with the install-review audit, compares declared
permissions against the installed manifest, and takes a recoverable copy of the installed package
(`.rollback/<id>-<random>/package` plus its persisted record). Confirm uses the existing
single-use/sender-bound review token and atomic installer; if the install throws, the previous
version is restored automatically. `extensions.rollbackUpdate(id)` restores the previous files,
database row, enabled state and approved permissions explicitly. The Extensions sidebar shows the
update delta and a rollback action. `tests/e2e/extensions.spec.ts` drives check → review → confirm;
`extension-service.test.ts` verifies staged state, the refused legacy path, update and rollback.

`tests/e2e/extension-marketplace.spec.ts` covers pagination/virtualization, real detail metadata,
README sanitization, trust/checksum disclosure, staged permission review, real install and an
unsupported-package refusal.

## Extension state, secrets and authentication (Session M)

**SecretStorage.** `ExtensionContext.secrets.get/store/delete/onDidChange` are implemented. Values are
bounded to 64 KB and live ONLY in the existing encrypted file secret store under deterministic
per-(extension,key) references; SQLite keeps just a reference index for uninstall cleanup. A second
extension cannot retrieve the first extension's value (unit test + per-extension reference).

**Mementos.** `globalState` and `workspaceState` implement `get/update/keys` with JSON values capped
at 64 KB and 500 keys per scope. State is stored in `extension_state` keyed by
`(extension, 'global'|'workspace', workspace_id, key)`, so workspace rows cannot be read as global.
A host restart reloads the snapshot; two real project windows see different `workspaceState` and a
shared `globalState`.

**Authentication.** A new `authentication` permission gates `vscode.authentication`. This build ships
one explicit local provider, `sxclaw.local`: `getSession`, `getAccounts`, `removeSession` and
`onDidChangeSessions` are implemented. A session is created only after a real per-extension consent
decision (native dialog in production; E2E decision seam documented as a harness), with requested
scopes restricted to `profile`/`email`, an 8-hour expiry, an opaque 256-bit token stored in the
encrypted store and returned only through the requesting extension's `getSession`. Metadata never
contains the token. `tests/e2e/extension-runtime.spec.ts` proves consent/session/sign-out; unit tests
cover deny, isolation, expiry, wrong-extension removal and unsupported providers/scopes.

**Not implemented:** OAuth/OIDC Authorization Code + PKCE, external provider registration,
`registerAuthenticationProvider`, cloud state sync, and any claim that external GitHub/Microsoft/
Google accounts work. No fake external provider exists. Session N adds only an implementation
specification and pure protocol validators (`EXTERNAL_AUTH_SPEC.md`,
`external-auth-pkce.test.ts`), not a live external sign-in.

`.vscode/tasks.json` process tasks, dependency graphs, background readiness, reviewed shell tasks
and problem matchers, plus Node launch/attach and Python launch, are implemented separately (see
`VSCODE_WORKSPACE_CONFIG.md`); arbitrary task APIs are not exposed to extensions.
