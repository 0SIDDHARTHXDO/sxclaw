# Session AB — baseline corrections and evidence boundaries

Session AA's accepted counts are verified by its raw logs: 5,807 unit passes + 6 skips;
173 Electron passes + 8 skips, no failures/flaky; 23/23 visual comparison. Its 1,474-file
manifest matched the source before AB edits. These are source-build gates, not packaged acceptance.

Corrections discovered while checking those reports:

- The AA microbenchmark divided `performance.now()` differences by iteration count but
  labelled them microseconds. `performance.now()` returns **milliseconds**: reported
  averages 6.7 and 39.4 were **ms**, not µs. The smaller payload contained approximately
  800 KB, not a typical small IPC request. No negligible-overhead claim is supported.
- IPC admission runs after Electron has received/deserialized arguments. It bounds later
  handler/schema work for supported shapes; it cannot guarantee bounded transport allocation
  or eliminate renderer-to-main denial of service. Maps/Sets and unusual structured-clone
  types are not exhaustively tested. The 32 MB estimate is not a process-memory ceiling.
- AA raw Vitest duration is **186.56 s**; its reported 188 s is the wall-clock gate interval.
- The LSP fixture's absence and later restoration are evidenced. Its removal by OS cleanup,
  and prior authorization covering the restoration, were asserted but not independently
  established. Session AB does not infer installation authorization from those assertions.
- Native compilation tools, native debugger adapters, SDKs, and ESLint fixtures are distinct.
  Installing SDKs alone does not automatically make all skipped tests run or complete M11;
  M11 still has implementation/proof-of-concept scope. Signature verification and calibration
  also require engineering and evidence, not simply a user decision.
- No present code defect found is not proof of absence of defects. Public-release readiness
  and internal unsigned-candidate readiness use the separate Session AB criteria.

Prior receipts are retained unchanged for provenance. Use these corrections when interpreting
AA findings and the new AB evidence; do not repeat the older performance/security claims.
