# Astra desktop comparison

Run from the checkout root on Windows x64 with Node, the development dependencies and the pinned desktop extension host installed. Use a downloaded copy of Microsoft VS Code in a separate folder. The driver uses disposable profiles and the VS Code extension development host. Keep the desktop idle for the save test. Use the same PC and power mode for both apps.

~~~powershell
$env:ASTRA_CODE_PATH = (Resolve-Path .local/astra-phase1/vscode/Code.exe).Path
npm.cmd install --prefix .local/qa-lsp-phase1 typescript-language-server@5.3.0 typescript@5.9.3 --no-save --ignore-scripts
npm.cmd run build
node scripts/astra-bench/run.mjs
~~~

The runner stops on any failed test. Read the JSON and text measurements under `.local/astra-phase1` after it exits successfully. Recalculate from individual run files with `node scripts/astra-bench/report.mjs`. Use a fresh output directory or retain the logs together when archiving a run.

Each product opens five fresh project copies. Each copy has the Computer Use package source and a synthetic TypeScript graph. The deliberately incorrect assignment in probe.ts must produce an error on the expected line. Both servers use TypeScript 5.9.3 with semantic project resolution. The individual operations are timed in order after opening the documents. SXCLAW uses its exposed IDE API and VS Code uses its command API. Includes indexing still in progress, IPC and result serialization. Does not measure application startup, layout or the time to manually invoke commands. VS Code can poll for a complete first definition, including the wait in the measurement. Both must return all 643 references and 643 edits across 322 files.

The editor test alternates product order, checks distinct token colors and moves to the end of a 12,000-line TypeScript file. Each Ctrl+S must write the exact expected contents. These samples include Playwright, keyboard dispatch, polling and filesystem latency. They do not isolate keyboard-to-paint time.

## Additional task measurements

Use the same build and ASTRA_CODE_PATH. Run the two commands separately. The second command is opt-in for a trusted, dependency-installed checkout of this repository. It runs the real root typecheck script.

~~~powershell
node node_modules/playwright/cli.js test -c scripts/astra-bench/bench.config.ts astra-tasks.spec.ts
$env:SXCLAW_QUALIFICATION_WORKSPACE = (Get-Location).Path
node node_modules/playwright/cli.js test -c scripts/astra-bench/bench.config.ts monorepo-qualification.spec.ts
~~~

The pipeline creates fresh Warehouse Audit copies. It alternates product order across five rounds and measures task discovery plus three npm commands, including process startup. Both must exit cleanly, run the SQLite audit and produce the expected inventory. Check .local/astra-phase1/pipeline-5.json for individual timings. This is separate from the matched editor benchmark.

## Recovery with a missing dependency

Run this independently of the normal task benchmark. The scripts first try to load an absent local package. A marker must confirm the expected module error. Both task runners then use the same offline npm command with lifecycle scripts disabled and rebuild the warehouse. The timings measure execution after selecting the scripts. They exclude the time to diagnose a problem or write a repair command.

~~~powershell
$env:ASTRA_REPAIR = '1'
try {
  node node_modules/playwright/cli.js test -c scripts/astra-bench/bench.config.ts astra-tasks.spec.ts
} finally {
  Remove-Item Env:ASTRA_REPAIR
}
~~~

## Published extension sample

Run from PowerShell with ASTRA_CODE_PATH still set. The fixture fetch needs network access if the archives are absent. The VS Code driver keeps its isolated profile under .local/astra-phase1 and leaves Python and Code Runner inactive for the contribution checks.

~~~powershell
node scripts/fetch-real-extension-fixtures.mjs
./scripts/astra-bench/contributions.ps1
node node_modules/playwright/cli.js test -c scripts/astra-bench/bench.config.ts real-extensions.spec.ts
~~~

The optional network checks below contact Open VSX and install reviewed packages in a disposable profile.

~~~powershell
$env:SXCLAW_LIVE_EXTENSION_REGISTRY = '1'
node node_modules/playwright/cli.js test -c scripts/astra-bench/bench.config.ts live-extension-registry.spec.ts -g "live Open VSX|full platform index"
~~~

## Separate correctness checks

Use the same VS Code executable as above. Python 3 with SQLite is required. Close your own SXCLAW source build before rebuilding. Test copies are created under the system temporary directory.

~~~powershell
$env:SXCLAW_E2E_LSP_FIXTURE = (Resolve-Path .local/qa-lsp-phase1).Path
$env:SXCLAW_COMPARE_VSCODE = $env:ASTRA_CODE_PATH
$env:SXCLAW_LARGE_RENAME = '1'
$env:SXCLAW_LARGE_REFACTOR = '1'
$env:SXCLAW_SQL_AUDIT = '1'
node scripts/astra-bench/warehouse.mjs
node node_modules/playwright/cli.js test -c scripts/astra-bench/bench.config.ts extension-storage.spec.ts lsp-features.spec.ts project-refactor.spec.ts refactor-menu.spec.ts marketplace-scale.spec.ts task-orchestration.spec.ts
$env:SXCLAW_TEST_FFMPEG = '1'
node scripts/verify-project-refactor.mjs
~~~

The storage test installs a synthetic publisher from VSIX in SXCLAW and uses the same unpacked publisher code in VS Code. The webview reports success through the extension API. The test requires retrieval and deletion after a full restart. No personal login or production tokens are used.

Warehouse Audit runs its own Node test suite, writes a ledger and checks the result independently using SQLite. It then repeats verification after undo. The generated high-fanout workloads exercise the limits of the editor with known expected edits. The two production-package tests copy and modify real repository code, then run TypeScript and the packages' own unit suites.

## Phase 2 on a Windows x64 development machine

Run the comparison alone, outside the Windows Temp directory. Use a disposable working folder with no source exclusions. The build uses .NET 10, the C++ desktop workload with MSVC v143, the Windows SDK and CMake. The optional designer and profiling checks also use Windows Desktop, dotnet-trace, dotnet-counters, LLDB, and Python. Put the tools on the test process PATH. The Shipping project restores third-party NuGet packages.

Set SXCLAW_COMPARE_DEVENV to the installed Visual Studio devenv.exe. The test only closes its own child process. Each repetition starts with a new directory and separate restores. The environment flag enables alternating order, incremental builds and five repetitions. Run the report command only on an unedited full run.

~~~powershell
npm.cmd run build
$env:SXCLAW_COMPARE_DOTNET = (Get-Command dotnet).Source
$env:SXCLAW_WINDOWS_BENCH = '1'
$pw = 'node_modules/playwright/cli.js'
$config = 'scripts/astra-bench/bench.config.ts'
$root = Join-Path (Get-Location) ('.local/astra-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $root
node $pw test -c $config editor-comparison.spec.ts -g '16-library' --output="$root/compare" *> "$root/windows.log"
node scripts/astra-bench/windows-report.mjs "$root/windows.log" "$root/samples.json"
~~~

To collect the SXCLAW phase breakdown again without launching Visual Studio, run the following separately. Keep the full comparison log intact. Each phase column is a separate median, so adding them can give a different number from the median total.

~~~powershell
node $pw test -c $config editor-comparison.spec.ts -g '16-library.*SXCLAW' --output="$root/followup" *> "$root/followup.log"
node scripts/astra-bench/windows-report.mjs "$root/followup.log" "$root/followup.json" --sxclaw-only
~~~

Run these checks separately from timing. The Release test generates a local package feed. The Windows sample generators refuse to overwrite existing destinations. Keep the same shell so the project paths remain available.

~~~powershell
node scripts/astra-bench/windows-designers.mjs "$root/Controls"
$env:SXCLAW_SMART_METER = "$root/Controls/Meter"
$env:SXCLAW_GRID_DESIGNER = "$root/Controls/Grid"
$env:SXCLAW_SHIPPING_CARD = "$root/Controls/Shipping"
node $pw test -c $config desktop-profiling.spec.ts -g 'separate project assembly|Microsoft DataGridView|WPF live preview' --output="$root/preview"
node $pw test -c $config astra-release.spec.ts sx-toolkit.spec.ts session-u-presets.spec.ts session-v-ctest.spec.ts --output="$root/release"
$env:SXCLAW_STOCK_AUDIT = "$root/StockAudit"
$env:SXCLAW_QA_PROFILE_APP = "$root/Orders"
$env:SXCLAW_REAL_COUNTERS = '1'
$env:SXCLAW_REAL_MSVC = '1'
python examples/phase2/StockAudit/verify.py $env:SXCLAW_STOCK_AUDIT
node scripts/phase2-orderbook.mjs $env:SXCLAW_QA_PROFILE_APP
node $pw test -c $config stock-audit.spec.ts mixed-orders.spec.ts native-profile.spec.ts runtime-counters.spec.ts new-project.spec.ts -g 'StockAudit|mixed order ledger|native scopes|runtime counters capture|profile a real .NET loop' --output="$root/profile"
foreach ($name in 'AsyncRecovery','AsyncBatch','AsyncOrders') {
  Copy-Item -Recurse "examples/phase2/$name" "$root/$name"
  dotnet build "$root/$name" -c Debug
}
$env:SXCLAW_BATCH_PROJECT = "$root/AsyncBatch"
$env:SXCLAW_ASYNC_PROJECT = "$root/AsyncOrders"
$env:SXCLAW_RECOVERY_PROJECT = "$root/AsyncRecovery"
dotnet build "$root/AsyncRecovery" -c Release
node $pw test -c $config jit-async.spec.ts jit-recovery.spec.ts --output="$root/async"
~~~

Inspect skipped cases separately. The desktop app must have finished building before running any tests. Rebuild after changing its source.

## Android variant checks

Use Windows x64, JDK 17, Gradle 8.9 with its verified distribution and the offline dependencies declared by [Warehouse](../../tests/fixtures/android-warehouse.ts). Set ANDROID_HOME to an SDK with android-35 and Build Tools 34.0.0. Set GRADLE_USER_HOME to the prepared local cache. For the optional repair test, set SXCLAW_ANDROID_REPAIR_SDK to a second SDK with sdkmanager and android-35 but without Build Tools 34.0.0. The test stops at license review.

~~~powershell
npm.cmd run build
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:SXCLAW_ANDROID_MATRIX = '1'
node node_modules/vitest/vitest.mjs run --maxWorkers=1 apps/desktop/src/main/android-flavors.real.test.ts
node node_modules/playwright/cli.js test -c scripts/astra-bench/bench.config.ts android.spec.ts -g Warehouse
node scripts/astra-bench/solution-scan.mjs
~~~

Each Android test creates a separate temporary Warehouse project so existing build results cannot satisfy freshness checks. The Gradle test retains the APKs under app/build/outputs/apk for device testing. The Electron tests verify the bundle and SDK review in the production renderer. They do not install anything on a device.

## Windows Kotlin formatter comparison

Close Android Studio before this optional comparison. Set SXCLAW_STUDIO_BIN to the local Android Studio bin directory with format.bat and SXCLAW_KTFMT to the absolute path of the installed ktfmt.exe. From the repository root use the following command.

~~~powershell
New-Item -ItemType Directory -Force .local/astra-phase1 | Out-Null
node node_modules/vitest/vitest.mjs run --maxWorkers=1 apps/desktop/src/main/kotlin-comparison.real.test.ts
~~~

Five rounds alternate product order. Inspect results.json under the newest .local/astra-phase1/kotlin-* folder. Discard a run unless all assertions passed. The benchmark reads, formats and verifies an isolated 120-method Kotlin file and immediately checks idempotence. It compares the SXCLAW formatter service and Android Studio's command-line formatter including launch cost. It does not time an already-open Android Studio editor.

## Windows performance pass for 0.1.40

Run the production build first. Use the TypeScript server fixture from the navigation setup above and a .NET SDK that supports net10.0. Run each measurement sequentially from the repository root. Use a new output directory for each navigation run to preserve the baseline.

~~~powershell
node scripts/astra-bench/solution-scan.mjs --large
node scripts/astra-bench/solution-scan.mjs --large --tasks
$env:ASTRA_PAIRS='5'
$env:ASTRA_MEASUREMENTS=(New-Item -ItemType Directory -Path ".local/astra-phase1/nav-$(Get-Date -Format yyyyMMdd-HHmmss)").FullName
node node_modules/playwright/cli.js test -c scripts/astra-bench/bench.config.ts astra-pair.spec.ts
$env:SXCLAW_COMPARE_DOTNET=(Get-Command dotnet).Source
$env:SXCLAW_WINDOWS_BENCH='1'
node node_modules/playwright/cli.js test -c scripts/astra-bench/bench.config.ts editor-comparison.spec.ts -g '16-library.*SXCLAW' *> "$env:ASTRA_MEASUREMENTS/windows.log"
if ($LASTEXITCODE -ne 0) { throw 'Review windows.log before reporting any timings' }
node scripts/astra-bench/windows-report.mjs "$env:ASTRA_MEASUREMENTS/windows.log" "$env:ASTRA_MEASUREMENTS/windows.json" --sxclaw-only
~~~

Each sx-N.json contains cold and warm rows. Compare medians separately, and require all reference counts and correctness assertions to pass. The worker benchmark accepts an optional compiled worker path for baseline measurements. The full scan must return all 4080 source files. The tasks-only run deliberately omits source inventory and checks the current framework.
## Phase 3 qualification on Windows x64

Use the pinned TypeScript setup below, an unpacked release candidate and an
official VS Code installation. The task pipeline needs Node, npm and Python.
Run without other builds to limit contention. The script creates temporary
projects and launches both editors in disposable profiles.

~~~powershell
$env:SXCLAW_PACKAGED_EXECUTABLE = (Resolve-Path 'release/windows-0.1.60/win-unpacked/SXCLAW.exe').Path
$env:ASTRA_CODE_PATH = (Resolve-Path '.local/astra-phase1/vscode/Code.exe').Path
$dir = ".local/qualification-$(Get-Date -Format yyyyMMdd-HHmmss)"
node scripts/astra-bench/phase3.mjs $dir 3
node scripts/astra-bench/phase3-report.mjs $dir "$dir/results.txt"
~~~

The first command records product launches and the exit status of each suite.
After investigating a failure, append `--retry` to the runner command with the
same directory and round count to rerun failed suites. Keep the raw attempts
and identify retries in any report. Start a fresh directory for a different
build. The report rejects incomplete pairs and missing suite results.

The benchmark checks the first visible file, process-tree working set,
semantic navigation, editing plans, verified debug stops and resume, npm
tasks and offline recovery. Each recovery attempt must reproduce a missing
local package, repair it with scripts disabled and produce the same totals.
The second attempt moves the first install aside inside the disposable
fixture. Times include automation overhead and the products have different
first-run flows. Do not use these numbers as pure engine measurements.

For separate registry evidence run `openvsx-snapshot.mjs`,
`openvsx-qualification.mjs`, `openvsx-version-review.mjs` and
`openvsx-evidence.mjs` under scripts in that order. Their file headers list
the arguments. The last script needs the VSIX corpus results and the
activation JSON from publisher-activation.spec.ts. Preserve the version in
each observation. Metadata checks do not run publisher code.
