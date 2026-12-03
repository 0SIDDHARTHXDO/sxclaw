# CTest Explorer — real discovery and execution (Session V)

The C++ Test Explorer is a main-process service plus a compact Tests-panel surface. It does not
reimplement CMake or CTest: metadata comes from the installed CTest CLI and execution is delegated to
the same managed task runner used by builds.

## Commands

Discovery, with a selected verified test preset:

```text
ctest --preset <testPreset> --show-only=json-v1
```

Discovery without a test preset (the resolved build directory is absolute and workspace-confined):

```text
ctest --test-dir <buildDir> -C <Debug|Release> --show-only=json-v1
```

Execution adds an exact test-number selection and machine-readable results:

```text
ctest [--preset <name> | --test-dir <dir> -C <config>]
      -I <first>,<first>,1,<rest...>
      --output-on-failure
      --output-junit <temp-file>
      --no-tests=error
```

`-I` uses CTest's real test numbers. No test-name regex, shell command or renderer-supplied argument
is involved. `--output-junit` is written to a per-run temporary directory outside the workspace and is
deleted after parsing.

## Identity and result semantics

- A test id is `ctest:<number>` for one discovery snapshot. The number is the real CTest number;
  duplicate display names remain distinguishable.
- Before every run the service re-discovers tests and compares project, configure preset, test
  preset, build directory, configuration, count, ids and names. Any change refuses with
  `E-CTEST-STALE`; a stale number never runs.
- `disabled` comes from CTest's `DISABLED` property. Disabled tests are shown as `skipped` and are
  never launched. A selected-only run that contains no enabled test refuses with
  `E-CTEST-NO-RUNNABLE`.
- JUnit `status` and failure elements map to `passed`, `failed`, `timed-out`, `skipped` and
  `not-run`. A selected test CTest did not report is `not-run`, never `passed`.
- Cancellation marks an active/pending selected test `cancelled`; it does not invent a pass.
- Per-test output comes from JUnit `system-out`/`system-err`; the CTest console report is a bounded
  fallback. Outputs are redacted with the same build-profile secret values as managed test runs.
- CTest stdout is block-buffered when piped. The UI's managed run state is the reliable “process is
  alive” signal; per-test `Start N:` lines appear only when CTest flushes them. This limitation is
  documented rather than hidden.

## UI

The Tests panel shows, for each CMake project:

- project, configure preset, test preset, generator, configuration and build directory;
- label counts and a label/text filter;
- all discovered tests with status, labels, source file/line, timeout and duration;
- navigation to the test's recorded source location in Monaco;
- Run All, Run Selected, Rerun Failed, Stop, Refresh and per-test Run;
- per-test failure text and expandable captured output;
- progress (`finished/total`), current CTest line when available, last-run time and total duration.

The old suite-level CTest row is hidden only when the real explorer is ready. If CTest tooling or JSON
metadata is unavailable, the generic managed suite row remains visible.

## Security and ownership

- Discovery and execution require an explicitly trusted workspace.
- CTest must resolve from an explicitly selected toolchain or the composed PATH. A project-local
  `node_modules/.bin/ctest` is not preferred by discovery.
- The renderer supplies only a project and previously discovered test ids. It cannot set argv, the
  executable, build directory, environment, regex or timeout.
- Each window owns one `CtestService`; only one CTest run is active per window. Closing a window or
  switching workspace cancels and detaches the old process before a late result can arrive.
- Execution uses the managed task runner's workspace confinement, sanitised environment, output caps,
  timeout and process-tree termination. No unbounded output is accepted.

## Bounds

| Bound | Value |
|---|---|
| Tests per project | 1,000 |
| Discovery JSON | 512 KiB, 45 s |
| JUnit file | 16 MiB |
| Output per test | 20,000 characters |
| Total captured CTest output | 400,000 characters |
| Labels per test | 20 |
| Projects per discovery call | 20 |

## Verified with the installed toolchain

`tests/e2e/session-v-ctest.spec.ts` configures/builds a real MSVC 19.44/Ninja CMake 3.31 project and
proves:

- 3 real tests discovered from CTest JSON, with labels and disabled metadata;
- run-all executes the enabled pass/fail tests and shows CTest's real failure;
- per-test output identifies the failing test;
- rerun-failed runs only the failed test;
- Run Selected runs exactly one numbered test and leaves unselected tests `not-run`;
- source navigation opens the recorded CMake source;
- a real 30-second test is cancelled through the managed runner, leaving no running task;
- a second window has independent empty CTest state;
- an untrusted workspace returns `E-CTEST-TRUST` and starts no task.

Unit coverage (`apps/desktop/src/main/ctest-service.test.ts`, 15 tests) covers JSON/JUnit/console
parsing, duplicate names, out-of-workspace source refusal, exact include selection, stale snapshots,
disabled-only refusal, missing CTest, managed cancellation and workspace-switch result isolation.
