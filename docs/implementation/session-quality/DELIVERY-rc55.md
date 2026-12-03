# Phase 1 engineering checkpoint — rc55

Date: 2026-11-15. NOT phase completion or production qualification.

## Change

Added Position, Range, Selection, TextEdit and EndOfLine to the opt-in extension sandbox and its supported-capability report. Includes coordinate validation, overloads, comparison/translation, normalized ranges, intersection/union, selection direction and edit descriptions. TextEdit does not write files. Live editor documents, workspace.applyEdit and arbitrary VS Code runtime compatibility remain unimplemented.

## Verification

- Coordinate + sandbox source suite: 25 passed (3 files).
- Extension source regression: 68 passed (10 files); overlaps above, do not sum as distinct coverage.
- Actual Java/JDI, TypeScript and HTML/CSS language-service and Python project-tool tests: 8 passed (4 files).
- Complete typecheck, production build and packaging: exit 0.
- Packaged Phase 1 sample workflows: **25 passed, 1 failed, 0 skipped**, 7.3 minutes, exit 1 (`rc55-phase1.*`). AI context/streaming/patch review/conflicts, new extension primitives, webviews, TypeScript navigation/diagnostics, Python breakpoint, static preview and JavaScript run-file pass.
- Failure: multi-window isolation fixture activation exceeded the production 6-second activation budget before the isolation assertions. Separate same-binary recheck passed 1/1, exit 0, 24.9 seconds (`rc55-isolation-recheck.*`). The timeout did not reproduce on this run, but its cause is not established and the first 26-test batch remains failed. Do not erase or relabel the original failed receipt.

## Artifact

Installer: `D:/NEWAP/release/manual-engineering-rc55/SXCLAW-0.1.0-rc.manual.55-x64-unsigned.exe`
Bytes: 210984571
SHA-256: `9EBEE307231366E9B3FEC6DEE3219997C68340F266DDBEFE97EE9B6A7DDB6639`

This is an unsigned development checkpoint with an unresolved activation reliability observation. The last reported rc54 project/layout regression was 12/12; no claim is made that the current phase is complete.

## Next work

Continue phase 1: extension live-document/unsaved-buffer bridge, versioned edits/undo/save, host compatibility architecture, option-level feature inventory, broader language/preview qualification and Extensions-panel narrow-width layout (horizontal scrolling observed in the failure screenshot). Phases 2 and 3 remain queued. See ../IDE-THREE-PHASES.md and PHASE1-ACCEPTANCE.md.
