# RC2 final-gate failure — unresolved native build file ownership

The sequential rc2 chain stopped at source Electron: **185 passed, 1 failed, 9 skipped, 0 flaky**. Unit5888/6skip and redaction had passed; package/visual-after-source/calibration/PRD/artifact/freeze stages in that chain did not execute.

Failing test: `professional-projects.spec.ts`, initial Debug build SNative. Run ID `417a3941-828c-4f5d-8a7c-e6a33ef7d569`.

The retained screenshot shows the actual final linker output:

`LINK : fatal error LNK1168: cannot open answer.exe for writing`

`ninja: build stopped: subcommand failed.`

The fixture had not yet run its answer executable; this is the first build. The screenshot also shows PDB identity information populated by passive readiness. `nativeReadiness` inspects executable/symbol data before checking `latestBuild` state, so concurrent readiness inspection is a plausible contributor. `native-debug-validation.readBinary` closes descriptors in finally, and no captured handle/process-owner trace establishes who held the executable. Antivirus, linker overlap, or other readers have not been ruled out. **Root cause remains unknown.** A later passing rerun would not establish causality.

No retry, skip, timeout increase or assertion weakening has been used for this failure. No product fix is claimed. Rc1 had previously passed its full source/package suites, but that does not make this rc2 chain green.

Next engineering: instrument bounded executable-read/open/close and linker process events in disposable fixtures, identify actual competing handle ownership, then fix and rerun affected/full gates. Do not disable antivirus or system protections. The new rc2 scheduler UI can be tested independently, but full rc2 release verification remains failed/incomplete.
