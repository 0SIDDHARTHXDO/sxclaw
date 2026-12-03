# Final attempt 1 — failures retained

Frozen source identity `f890e6c862729ad82dc9e7b4c602f40e71891fe87f48ff5f28b2f42f4c9ae5d9`,
1,538 files. Source tree remained identical throughout; all 114 generated bundle files matched
those inside the rc4 ASAR. 324 artifact files were hashed, total 911,466,619 bytes.

- Typecheck/build/redaction/calibration/PRD command exits 0.
- Unit: 5,810 passed + 6 skipped; 459 files passed + 4 skipped; Vitest 184.60 s.
- Source Electron: 173 passed + 9 skipped / 182, 0 failed/flaky; 1,344,892.575 ms.
- Visual: **22/23**, one failure `11-marketplace-browse.png`, ratio 0.012124. Diff bounds are
  x64/y686/724×20, exactly the partially visible Sample Extension 5 row. Baseline is hovered;
  failed capture is not. Renderer bundle unchanged. Baseline and tolerance are preserved.
- Packaged: **73 passed / 1 failed / 0 skipped / 0 flaky**, 1,369,928.852 ms. New explicit
  worker-handshake probe sent editor RPC initialization as the language worker's createData
  message; JSON worker threw on missing languageSettings.schemas. Installed Monaco code shows
  language workers need boot → createData → RPC initialize, unlike the editor-only worker.

Repairs: capture helper accepts an explicit before-capture interaction callback; Marketplace
browse pins the real row hover present in the approved baseline and asserts computed hover color.
The worker probe supplies the documented installed worker createData before shared RPC initialization.
No product UI, threshold, baseline, test assertion or worker implementation was weakened.

Focused repair run and a complete new frozen final chain are required. This attempt is not accepted
as clean. All raw logs, JSON, traces and the failed visual images remain in this directory.
