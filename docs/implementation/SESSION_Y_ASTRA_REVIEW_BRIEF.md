# Session Y — critical architecture review brief

**2026-11-05 · Final source-level review; Flutter/Dart runtime acceptance remains BLOCKED.** This brief
contains only high-risk Flutter/Dart metadata, dependency, process, debugger and repository decisions. It
is not the final report or mobile runtime acceptance. No provider/model change is authorized.

## P0 — repository recovery material remains protected

Read-only Session Y recheck (`session-y-evidence/git-source-baseline.json`) confirmed unborn HEAD, zero
refs, zero tracked/staged entries, 32-byte index, no index lock, all 1,466 Session X source hashes
unchanged before implementation, and **26.47 GiB** free on the source volume. No backup, cleanup, gc,
prune, clean, reset, reflog expiry, staging, commit, push, signing or deployment occurred. The ≥21 GiB
independent backup requirement and separate cleanup authorization remain intact.

## P1 — passive metadata must not become Pub or Flutter execution

Reviewed implementation: `apps/desktop/src/main/flutter-project.ts`, `flutter-selection.ts`,
`development-workspace.ts`, `code-task-service.ts`, `CodeAndroidPanel.tsx`, `CodeDebugPanel.tsx`.

The model parses untrusted YAML with no alias expansion, bounds files/entries/files and canonicalizes
every path without following links or junctions. It distinguishes Flutter application/package/plugin and
standalone Dart package/console project; malformed metadata is `invalid`, bounded scans are `partial`.
Package-config `rootUri` values may begin `../` by design, so workspace containment—not a naive relative
path rejection—is the security boundary. Unsafe/outside roots are counted unavailable and not resolved.
Discovery runs no Pub, Flutter, Dart, analyzer or device command.

**Closure evidence:** focused parser/selection tests, malformed/escaping/symlink fixtures and the
Y-DART/Y-PROJECT Electron journeys. Real dependency resolution is still absent and is not a pass.

## P1 — network package resolution is explicit, not ambient

`pub get` and standalone `dart pub get` are now `network: true` tasks. The managed runner refuses them
without an explicit `allowNetwork` option, and the Tasks UI shows the exact argv before approval. No
automatic restore occurs on project open, selection change, restart or workspace switch. A lockfile and
package config are displayed as separate, non-authoritative facts. The consent surface does not expose
credentials, and no package was downloaded in Session Y.

## P1 — run/debug remains owned, device-exact and protocol-honest

The plain managed `flutter run --machine` service and the official Flutter DAP adapter remain separate and
mutually exclusive. Launch gates now revalidate:

1. bounded Flutter application identity;
2. a declared entry candidate (arbitrary target refusal);
3. package config present, no missing declared package and no unavailable root;
4. exact device identity from Flutter's live list;
5. for Android targets, the same serial online in ADB (no substitution/auto-start);
6. trusted owning workspace/window; and
7. no active competing plain run/debug session.

VM-service data is validated to loopback, stripped of credentials and port-bounded before UI exposure;
events remain owner-scoped. Hot reload/restart still require a real `app.started` session and documented
adapter/daemon result. No runtime acceptance exists on this host.

## P1 — Dart LSP registration is filesystem fact, not semantic acceptance

The new `dart-language-server` registry entry uses Dart's documented `dart language-server --protocol=lsp`.
Its availability means only that `dart` resolved from the composed environment. It inherits the existing
trust/ownership/PATH boundaries and does not execute project code during discovery. No Dart LSP
initialize/completion/diagnostic/navigation acceptance exists because no Dart/Flutter SDK is installed.

## Review evidence and exit condition

Focused tests cover the parser/selection/task/protocol/UI boundaries; three new Electron journeys cover
Flutter metadata/navigation/restart, poisoned-free missing-runtime state and two-window isolation. The
full final chain and frozen source hashes provide the final source-level receipt. No skipped environment
journey is a pass, and Flutter M12/M10/VAVD-M5 remain incomplete until genuine SDK/device/runtime
acceptance is separately authorized and observed.
