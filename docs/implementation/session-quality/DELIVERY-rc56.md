# Phase 1 host reliability and Extensions panel — rc56

2026-11-15. Engineering increment; the three-phase objective is not complete.

## Changes

- Wait for the extension utility process's existing ready handshake before sending activation. Process startup has a bounded 30-second deadline; actual extension activation retains its 6-second deadline. Startup and activation failures now have distinct messages. Repeated/late ready events cannot restart activation.
- Fixed a queue deadlock when starting a fifth host: eviction previously awaited the public serialized stop method from inside an active serialized start. It now performs the internal stop directly, preserving the four-host limit and oldest-host eviction.
- Extensions sidebar header actions wrap; long IDs/text cannot force horizontal scrolling. Permission labels and descriptions occupy separate rows, including Hindi at 180px. Extension versions no longer wrap character by character.

The rc55 6-second timeout does not establish whether that particular run stalled in process startup or extension code; the new handshake removes the conflated deadline and makes future failures distinguishable. No claim is made that all activation failures are solved.

## Verification

- Host lifecycle tests: 5 passed (slow startup, unready deadline, activation deadline, early exit, fifth-host eviction).
- Extension source regression: 73 passed, 11 files, exit 0; includes those lifecycle tests.
- Actual production Extensions panel browser tests: 3 passed at 180/272/520px, including Hindi, overflow checks, minimum description width and functional permission selection/approval. Screenshots visually inspected; the first visual pass exposed squeezed permission descriptions, corrected before final browser verification.
- Complete typechecks and production build pass. Final rebuild includes verified revised CSS.
- Installer packaging exit 0. Exact-candidate packaged extension regression: **5 passed, 0 failed/skipped**, exit 0, 1.6 minutes (`rc56-extensions.json`, `.log`, `.exit`), including multi-window host isolation.
- Installer SHA-256: `2079ABFD28AF1CA73ABBEA60C6764DA1CE0B6C43D62F6B167F69B8C898AB9D75`; 210987441 bytes. Path: `release/manual-engineering-rc56/SXCLAW-0.1.0-rc.manual.56-x64-unsigned.exe`.

## Remaining scope

Phase 1 remains active: live documents/unsaved buffers, edit application and undo, full runtime compatibility, feature inventory and complete language/preview/AI qualification remain open. Phases 2/3 are queued. See ../IDE-THREE-PHASES.md and PHASE1-ACCEPTANCE.md. No unrestricted extension writes or arbitrary Node imports were enabled.
