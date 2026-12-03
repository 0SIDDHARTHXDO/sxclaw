# rc81 — workspace separation, extension installation and composer layout

Work dated 2026-11-28. This release fixes the named defects below; it does not establish universal VS Code extension compatibility or complete IDE replacement parity.

## Changes

- General coding workspaces retain VSIX tools. Android/Flutter and C/C++/.NET primary projects exclude the marketplace, extension containers, contributed commands/keybindings and declarative activation. Saved visibility overrides cannot reintroduce those tools. Mobile management requires a detected mobile project. In mixed repositories the primary project determines the extension workspace family.
- Chat composer participates in normal layout instead of overlaying messages. Long drafts have bounded height and their own scroll area; notices have a separate bounded scroll area. Conversation history and transcript retain independent scrolling. Recent prompts open as a popover. Colors remain unchanged; workbench tabs, headings, spacing and installed-extension cards are refined.
- Installed extensions display their packaged logos with contain sizing. Sidebar containers still follow the extension's real declarations: a theme/snippet package does not gain an invented GUI, login or sidebar button.
- Repaired generated invalid `NaNs` animation durations across the Motion Atelier. Regeneration preserves later authored keyframes and component bindings, and is idempotent. All 406 catalog base animations have validated durations/easing; 3,654 base/variant classes are regenerated.
- Theme-only archives now pass both local and registry install checks. Missing theme files remain rejected. Theme includes can reference sibling files within the package. Installing multiple theme packs no longer silently drops all themes after the first ten globally. Color parsing retains editor colors appearing after the first hundred entries.
- Registry install selects the native or universal artifact rather than accepting an arbitrary platform. The live Python unqualified endpoint returned Alpine ARM64; Windows x64 was selected instead. Checksum-file URLs are read and validated, in addition to inline SHA-256 values.
- Unsupported runtime packages name the extension and explain the missing full VS Code host. Python's message points to the separate built-in language/run/debug tools. This is an explanation of the remaining limitation, not Python extension execution support.

## Evidence collected

- Focused unit regression: 38/38 passed (`.local/rc81-unit-final.log`). Covers theme-only install/review, missing files, sibling includes, multiple packs, native platform selection, checksum mismatch, package logos, family overrides and generated motion validity.
- Ten development-app journeys passed for adaptive workspaces, layout persistence/resizing, project switching, extension trees/commands/configuration, output channels, prompts, webview messaging/isolation and multi-window host isolation. The accompanying first real-package journey exposed the theme-only installer defect; its failed report is retained in `rc81-extension-regression.json`.
- After repair, six published archives installed unchanged: Dracula 2.25.1, GitHub Theme 6.3.5, One Dark 2.3.0, Night Owl 2.1.1, Python Snippets 3.3.18 and JavaScript Snippets 1.8.0. All six logos decoded; all four themes changed the real Monaco background; Python and JavaScript snippets expanded into editable, saved files. Flutter workspace excluded extensions afterward. See `rc81-real-extensions-development.json`, `rc81-extension-results-development.json` and `rc81-extension-packages.json` for sources, versions and hashes.
- Live Open VSX UI journey passed: search, real README, review, registry-provided SHA-256 and actual download/install. Microsoft Python's live registry review returned the honest runtime incompatibility result. See `rc81-live-registry.json` and its screenshot directory.
- Streaming/rendering, Stop and persisted Full/Reduced motion passed in the development app. The expanded long-history/draft test passed after correcting its zoomed caret-position assertion; final packaged qualification additionally verifies actual native window dimensions.

## Still unsupported or unqualified

Microsoft Python 2026.10.0 and Code Runner 0.12.2 remain uninstalled because they need a full VS Code/Node extension host. Their failure is not a network or corrupted-download problem. The current restricted host lacks the broader languages/debug/tasks APIs and ambient Node modules these extensions need. Themes and snippets passing does not qualify runtime extension compatibility. The official host model is documented at https://code.visualstudio.com/api/advanced-topics/extension-host and the Python source at https://github.com/microsoft/vscode-python.

Six third-party sidebar GUIs/login flows have **not** passed: the six compatible published packages do not declare such GUIs. Sidebar and webview execution is qualified separately with the existing real Tier 1 test packages, not misrepresented as universal third-party compatibility.

The earlier Android startup/preview instability, native visual-designer/workload gaps and live Numes AI coding timeouts described in `DELIVERY-rc80.md` have not been resolved by these changes. No “zero pending” claim is justified.

## Final package and installed verification

- Full workspace typecheck, production compilation, checksum-verified Electron preparation and unsigned NSIS packaging succeeded (`.local/rc81-package.log`).
- Final packaged acceptance: **3/3 passed**, zero skips/retries, **174.40 seconds** (`rc81-acceptance.json`). The window-size check verifies actual native dimensions of 1440×900 and 1104×700, with zoom applied; drafts scroll by real mouse wheel and remain separate from conversation content. The other journeys verify persisted live motion and the six official extension packages, including the mobile transition.
- Installer: `release/manual-engineering-rc81-final/SXCLAW-0.1.0-rc.manual.81-x64-unsigned.exe`, **211,216,025 bytes**, SHA-256 **5042C080A82635B208ACF0A39053B8BA0F59BCEE060FD65A874E72B4619B8827**. `rc81-artifact.json` verifies packaged main/extension-host and renderer bytes against the tested build.
- Installed runtime was updated through a verified, reversible directory replacement after a graceful app close. Backup: `C:/Users/SIDHU/AppData/Local/Programs/SXCLAW-before-rc81`. This is not a claim that the previously stalled silent NSIS upgrade was repaired.
- Actual user-profile verification passed: packaged version `0.1.0-rc.manual.81`, Full motion, configured Numes `deepseek/deepseek-v4.1-flash:free` selected, composer above footer. See `rc81-installed.json`, `rc81-installed-geometry.json` and `rc81-runtime-update.json`. Existing profile/conversations/provider secrets were preserved. The app was reopened normally after verification.

To reproduce the network qualification, first run `node scripts/fetch-real-extension-fixtures.mjs`. `real-extensions.spec.ts` skips if the downloaded archive inventory is absent; it did not skip in this qualification. `live-extension-registry.spec.ts` requires `SXCLAW_LIVE_EXTENSION_REGISTRY=1` to prevent unrequested external network calls in ordinary test runs.
