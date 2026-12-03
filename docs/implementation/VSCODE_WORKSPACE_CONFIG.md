# Bounded `.vscode` workspace configuration (Sessions L/M/N/S/T)

## Session T native protocol corrections

Native launch profiles retain the supported S subset below. LLDB-DAP uses default stdio, not assumed
`--connection`/`--no-lldbinit` CLI flags. Its environment is serialized as legacy-compatible `KEY=value`
strings. GDB14+ uses `--interpreter=dap -nx -nh --quiet`, validated by initialize rather than version
alone; UI stopOnEntry maps to `stopAtBeginningOfMainSubprogram`. Supplied env overrides are merged with
the sanitized composed environment before the replacing GDB env field is sent.

Launch is dispatched, initialized is awaited (including an early remembered event), breakpoints and
configurationDone complete, then launch success is required. Timeout/rejection is a failure with owned
cleanup, not a reason to report ready. Debugpy uses the same deferred-response ordering; Node launch
and attach remain separately regression-tested. Native symbols are statically validated, not runtime
verified. Arbitrary init/setup commands, native attach and remote endpoints remain refused.

## Session S native launch profiles

`type: "lldb-dap"` or `type: "gdb"`, `request: "launch"` now maps to the existing native DAP service.
Supported: program, args, cwd, env, stopOnEntry and managed preLaunchTask. The debugger executable
comes from Environment selection/validated discovery, not arbitrary launch metadata. Failed prebuild,
missing adapter, invalid architecture/executable/PDB or stale target refuse before native launch.
RSDS/PDB GUID+age identity is checked; real debugging still requires actual breakpoint/locals evidence.
Native attach, MI setupCommands, arbitrary debuggerPath/runtimeExecutable, source mapping and debugger
command arrays are refused. `cppdbg`/`cppvsdbg` are not aliases for this implementation.

No native DAP is installed in the current bounded inventory, so profile refusal/prebuild tests pass
but native breakpoint acceptance remains blocked. Node/Python mappings are preserved.


SXCLAW reads workspace configuration; it does not claim a VS Code runtime or complete
compatibility. Unknown or unverified semantics are refused and reported.

## `.vscode/settings.json` (Session L)

JSONC with comments and trailing commas. Supported keys are applied to real Monaco models:

| Key | Accepted value |
|---|---|
| `editor.tabSize` | integer 1–16 |
| `editor.insertSpaces` | boolean |
| `editor.wordWrap` | `"on"` / `"off"` |
| `editor.fontSize` | number 8–40 |
| `editor.fontFamily` | non-empty string ≤240 |
| `editor.minimap.enabled` | boolean |
| `editor.lineNumbers` | `"on"` / `"off"` |
| `files.autoSave` | `"off"` / `"afterDelay"` / `"onFocusChange"` |

Invalid values and unknown keys are ignored and never rewritten. No project code is executed.
Precedence: app editor settings → workspace `.vscode/settings.json` → `.editorconfig` for indentation
where the workspace setting is absent. E2E: `tests/e2e/vscode-config.spec.ts`.

## `.vscode/tasks.json` (Session N)

- Version `2.0.0` only; maximum 64 tasks.
- `type: "process"`: `command` plus a static `args` string array (max 32). No shell string is built.
- `type: "shell"`: a single reviewed command line. It is listed with a shield marker and **never**
  runs until the user approves that exact command in the dialog. `args` on a shell task are refused;
  put the complete command in `command`. Windows uses `cmd.exe /d /s /c` with verbatim arguments;
  POSIX uses `/bin/sh -c`.
- `options.cwd` must resolve inside the workspace; `options.env` is validated, bounded and sanitized
  by the task runner (provider credential keys are stripped). Env is kept in MAIN and never sent to
  renderer task rows.
- Variables allowlisted to `${workspaceFolder}` and `${workspaceFolderBasename}`; any other variable
  refuses that task with a reason.
- `dependsOn` accepts a label or array (max 16). `dependsOrder: "sequence"` runs prerequisites in
  declared order; omitted/`"parallel"` runs them concurrently within the existing task budget.
  Each dependency launches once, cycles/missing labels are refused before any process starts, and a
  failed/stopped prerequisite prevents the dependent task from starting.
- `isBackground: true` requires a literal readiness marker. Supported sources are `$tsc-watch`
  (marker `Watching for file changes.`) and `problemMatcher.background.endsPattern` when it contains
  no regex metacharacters (anchors and escaped slashes are tolerated). A watch task without a marker
  may be run directly, but it can never satisfy a dependency or `preLaunchTask`; dependent work is
  refused with `E-TASK-BACKGROUND-READINESS` / `E-TASK-BACKGROUND-NOT-READY`. Background processes
  started for a graph are stopped when the graph settles.
- `problemMatcher`: `$tsc`, `$tsc-watch`, `$gcc`, `$eslint-stylish` (string or first supported entry
  of an array). Parsed diagnostics appear in the shared Problems panel with task origin, 1-based
  positions converted to the editor's 0-based model, path confinement and stale cleanup on the next
  run. Arbitrary matcher regular expressions are **not** executed.
- Execution uses the existing managed task runner: workspace trust, composed environment, bounded
  output, cancellation, real exit state and history. Tasks appear with source `vscode`; skipped
  entries are listed as notes.
- **Not implemented:** platform-specific task overrides, task `presentation`, arbitrary custom
  matcher regexes, task `group` semantics, shell-task `args`, `dependsOn` across included files.
  Those entries are refused, not silently downgraded.

## `.vscode/launch.json` (Session N)

- Version accepted as a JSONC object with `configurations` (max 50).
- **Node/pwa-node launch:** `program`, `args`, `cwd`, `env`, `stopOnEntry`, `preLaunchTask`, with
  `${workspaceFolder}` / `${workspaceFolderBasename}`. Executes through the first-party
  `node-inspector` adapter and real breakpoints.
- **Node attach:** `request: "attach"` with exactly one validated loopback `port` or `ws://` URL
  (127.0.0.1/localhost/::1, explicit port, target path). Attach never kills the external process;
  proven by `tests/e2e/node-attach.spec.ts` with a real inspector process.
- **Python attach:** `type: "python"`/`"debugpy"`, `request: "attach"` with an explicit loopback
  `port` (or `connect: { host, port }`, host restricted to loopback). SXCLAW connects its DAP client
  directly to the debugpy listener; it owns only that connection. Detach sends
  `terminateDebuggee:false` and leaves the external process running. Proven by
  `tests/e2e/python-attach.spec.ts` (real breakpoint, `answer=42`, heartbeat after detach, duplicate
  and missing-listener refusals).
- **Python launch:** `type: "python"` or `"debugpy"`, `program` ending in `.py`, `args`, `cwd`,
  `env`, `pythonPath`/`python`, `stopOnEntry`, `justMyCode`, `preLaunchTask`. It starts a real
  debugpy session; proven by `tests/e2e/python-debug.spec.ts` (real breakpoint, `answer=42`).
  Python attach is refused because the adapter's attach path is not verified here.
- `preLaunchTask` must match a detected task label. The managed runner must finish `passed`; a
  failed/missing/shell task produces a typed error and no debugger starts.
- The Debug panel lists configs, attach targets, Python interpreter detail, `preLaunchTask`, and
  refused entries.
- **Not implemented:** .NET/C++/Flutter launch mappings from launch.json (they keep their dedicated
  panels/services), attach for other adapters, source maps, `runtimeExecutable`/`runtimeArgs`,
  `console` values other than `internalConsole`/`integratedTerminal`, `compounds`, platform
  overrides. Those entries are listed as skipped with an exact reason.

## Security

Workspace configuration is untrusted. It is parsed with bounded sizes, confined paths and an
explicit variable allowlist. A process task cannot become a shell string; a shell task requires
workspace trust **and** explicit per-run approval of the command shown. The task runner's trust gate
remains the execution boundary. Environment values never include the application's provider
credentials, and task/shell output is bounded and rendered as text.
