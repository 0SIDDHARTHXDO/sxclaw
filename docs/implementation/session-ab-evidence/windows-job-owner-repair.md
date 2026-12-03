# Windows cancellation race — Session AB

## Reproduction and cause

The expanded packaged suite failed its 100-cycle soak: Stop acknowledged the correct run ID, but
both service and UI stayed running for 30 seconds. Three simple reruns and ten instrumented runs
passed; these were not considered a fix. A 0–400 ms cancellation timing sweep reproduced the
failure on its first run. `stop-process-failure.json` records:

1. npm launched through cmd.exe (PID5500 in the retained reproduction).
2. Stop handler returned ok for the exact run.
3. taskkill /T /F exited0 and cmd.exe emitted exit1.
4. cmd.exe never emitted close while an inherited output pipe stayed open.

A snapshot tree kill can miss a descendant created during termination. Treating taskkill success
or parent exit as complete would falsely report cleanup while children remained. No fake terminal
state or timeout increase is acceptable.

## Repair

`build/windows/task-job.cs` is a project-owned minimal launcher compiled with the already installed
.NET Framework csc.exe. It creates a kill-on-close Windows Job Object, starts the requested process
suspended, assigns it to the job, then resumes it. Descendant membership is inherited automatically;
there is no snapshot race. Task stdin remains NUL; the separate launcher stdin is a control pipe.
Parent EOF requests TerminateJobObject. Root exit also terminates residual job members. The service
still publishes completion only after the launcher's real close event and output pipes close.

- No new package/SDK/compiler installation; build receipts record source/compiler/artifact hashes.
- No global service, elevated helper, PATH change, registry change or persistent background service.
- Existing sanitized task environment and reviewed shell authorization remain.
- Arguments use Windows command-line quoting; explicit verbatim mode preserves the existing reviewed
  cmd shell path. Literal spaces/quotes/metacharacters are tested without shell interpretation.
- Missing containment helper refuses task launch instead of falling back silently.
- POSIX ownership/termination is unchanged.

## Verification

Task-service + helper regression suite: **83/83 passed**, including real child exit, queued cancellation,
readiness, timeouts, process-tree shutdown and argument preservation. Dedicated tests exercise a
parent exiting while a child inherits stdout. Packaged timing sweep/repeated soak and final full
gates are required before accepting the regenerated candidate; use the final receipts for outcomes.

Initial helper mistakes (NUL FileStream and cmd argument quoting) failed safely and were corrected;
failed/stopped unit attempts remain archived. The old rc4 candidate remains evidence, not release-ready.

## Review limits

This launcher introduces a .NET Framework runtime dependency on Windows; tested host has it. It must
be included in clean-machine acceptance. Job nesting/OS policy failure is a real launch refusal,
not grounds to drop containment. The helper is not a general sandbox: it owns process lifetime, not
filesystem/network permissions. Extension/debugger/PTY services retain their existing separate ownership.
