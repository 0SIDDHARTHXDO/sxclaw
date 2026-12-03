# Session AB — attempt history

All attempts are retained. A green final attempt does not erase an earlier failure.

| Attempt | Observation | Disposition |
|---|---|---|
| Directory package rc1 | electron-builder exit 0; executable generated | Investigative candidate, not final acceptance |
| Core rc1 | 2 passed / 1 failed | Real first-run Setup complete modal intercepted Code click. Harness now waits for the real setup job and clicks Continue; no forced click, hidden modal or assertion removal. |
| Directory rc2 | exit 0; maps/test folders/non-target native assets filtered; ONNX DLL unpacking added | Investigative candidate |
| Core rc2 | 3 core journeys passed; normal startup test timed out | Native-module test used dynamic import in Playwright's evaluation VM, which lacks an import callback. Trace preserved. Early cleanup then waited on an absent renderer close handshake. Test uses Node builtin-module lookup and owned-window cleanup on failure; no timeout inflation. |
| Normal rc2 attempt3 | native SQLite/ONNX/PTY loads succeeded; offline entry missing | Bundle inherited local Supabase build configuration. Candidate build now explicitly clears hosted sign-in configuration instead of using E2E flags as a production requirement. |
| Core rc3 | 4/4 passed, 46.194 s | Actual executable, no dev/E2E variables in normal-startup test, file save, tab/workspace restart, unchanged protocol registration. |
| Archive scan rc3 | test credential canaries found in internal workspace test files | Exclude test/spec files from package; do not suppress detector. Corrected Windows ASAR path normalization in inventory script. |
| Directory/scan rc4 | build exit 0; scan has 0 credential matches, 0 developer paths, 0 read errors | Candidate for broad acceptance. License-text gap for ONNX remains distinct. |
| NSIS rc4 | exit 0; actual installer and blockmap produced | Not executed. Installer/upgrade/uninstall/clean-machine acceptance remains BLOCKED. |

Raw outputs live in `session-ab-evidence/`. The source gate and final packaged results are recorded
separately in the final receipt; no projected counts belong in this attempt history.

The early Session AB exploratory dependency commands had syntax/path errors and did not produce a
valid inventory. Lockfile v3 stores package identities in its `packages` keys; actual shipped versions
now come from ASAR package manifests, with lockfile build inputs separately listed. The old npx
version output 11.19.0 was not electron-builder; direct installed CLI reports 26.15.3.
