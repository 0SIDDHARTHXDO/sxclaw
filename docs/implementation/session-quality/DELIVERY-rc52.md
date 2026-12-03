# Delivery — IDE entry and recovery polish, rc52

Date: 2026-11-15

## Download

Installer: `D:/NEWAP/release/manual-engineering-rc52/SXCLAW-0.1.0-rc.manual.52-x64-unsigned.exe`
Direct executable: `D:/NEWAP/release/manual-engineering-rc52/win-unpacked/SXCLAW.exe`
Bytes: 210,980,490
SHA-256: `A2BA4B4226782618969D2D29F6981F1D7095CFE38E35EF500A2597C4FFFDFA3F`

## Changes

- Refined the IDE entry surface with larger readable workflow cards, consistent spacing, neutral graphite selection/focus states, and plain English/Hindi copy.
- Fixed inherited grid centering on the flex entry surface. The header, workflow choices, project library and footer now share an aligned full-width layout.
- Recent projects use stacked names, paths and dates, with truncation for long names and room for pin/new-window/remove controls.
- Responsive layout follows the available container width; narrow windows retain scroll access and larger action targets.
- Interrupted-creation service failures are visible even when the pending list is empty. Refresh clears resolved errors; resume/forget reject safely, disable controls while pending and prevent duplicate mutation requests.
- Corrected the landing privacy copy to distinguish local project storage from requests to the configured AI provider.

## Verification

- Complete repository typechecks and production build: exit 0 (`rc52-build.log`).
- Browser verification: 7 passed (`rc52-ui-final.log`), including 1440/800/480px layouts, Hindi, workflow selection, recovery errors/retry, serialized mutations and project chooser filtering.
- Entry-goal and project-library unit tests: 6 passed (`rc52-unit.log`).
- Desktop and Hindi screenshots visually inspected (`rc52-entry-desktop.png`, `rc52-entry-hindi.png`).
- Installer packaging: exit 0 (`rc52-package.log`).
- Exact-candidate packaged regression: **11 passed, 0 failed, 0 skipped**, exit 0, 2.5 minutes (`rc52-acceptance.json`, `.log`, `.exit`). Covers Python/C++/C#/Android/Flutter/static-site creation, adaptive tools, saved layouts, recent-project switching and AI navigation. The full 120-test suite was not rerun for this scoped entry-surface change.

## Existing qualification

The preceding rc51 baseline passed all 120 packaged acceptance journeys and 6,338 source tests (7 environment-gated skips). That is baseline evidence, not a full-suite rerun on rc52.

External native/.NET debugger, emulator, Flutter-runtime and network JDK-install qualification remains environment-gated. Signing and clean-machine release qualification remain outstanding. This candidate does not claim complete feature parity with VS Code, Visual Studio or Android Studio. Toolchains and applicable SDK licences remain explicit user choices.
