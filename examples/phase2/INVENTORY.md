# SXCLAW · Inspect a running program

## Windows inventory lab

The C++ example launches 16 workers that consolidate 6,291,456 inventory records. Each worker allocates temporary buffers, calculates a partial total and publishes its result under a shared mutex. A successful run prints the checksum 320863086. The profiling target also measures 120 offscreen transfers using a Direct3D 11 hardware device.

Use Node 24 or later, Windows x64, CMake, a C++20 compiler and the Windows SDK. From the repository root, choose a new output folder whose parent exists.

```powershell
node examples/phase2/create-lab.mjs D:\InventoryLab
```

1. Open the output folder in SXCLAW and review the project before trusting it.
2. Open **Tasks**, search for **Profile native scopes**, and run the task. The project writes its own local measurements.
3. In Explorer, open the new `alloc-*.allocations.json` and select **Allocations**. Drag the start and end controls in **Compare memory**. The peak is measured inside the selected interval. Expand the summary to see the largest new blocks still live at the end. Filter the block list below by release status.
4. Open `native-*.counters.json` and select **Runtime counters**. In **GPU pass timing**, set a budget in milliseconds. Click a pass to see the original measurements. **Worker and lock timing** sorts workers by cumulative wait. Search for `Inventory` or a worker ID. Each worker takes the lock 48 times.

To use the recorder in another project, open a new C++ CMake template and review its README. Share a single `sxclaw::ThreadProfile` across workers. Put a named `Scope` around the operation you want to measure. Use the `Lock` wrapper only where an ordinary, non-recursive `std::mutex` guard has the intended semantics. Call `flush` from the owner after joining the workers. The trace is opt-in through the profile target.

## Paused threads

In the generated folder, open `workers.py` and use a Python interpreter with debugpy installed. Set a breakpoint on the line marked `# pause here`. Under **Run and Debug**, select **Thread lab** and run the configuration. The process starts 12 workers and one main thread.

- Choose **Pin locals**, then **Inspect threads**. Filter for **Depot-07** and select that thread.
- Select the **consolidate** frame. Its `depot_id` should be 7. Compare it to the pinned locals. The stop reason still belongs to the original breakpoint.
- Select the main thread again to step there. **Refresh stacks** replaces the previous snapshot. Resuming invalidates paused thread selections. **Clear baseline** discards your pinned values.

The first 100 reported threads can be listed. A snapshot samples up to 32 stacks with up to 12 frames per stack. Adapters may return empty stacks for threads they have not suspended. Mixed-mode sessions retain the original thread. Baselines are in-memory comparisons of displayed names and values.

## Reading the numbers

- Allocation lifetimes use a half-open interval. A release at the end time counts as released. An allocation still live at the end can be an intentional cache. The report covers instrumented allocations only.
- A GPU pass can be only part of a frame. P95 and P99 use nearest ranks. A value equal to the budget is within budget. Measurements depend on the driver, device and system load.
- Lock wait and hold times include scheduling delays. Overlapping worker totals can exceed wall time. These measurements help locate contention. They cannot prove deadlock or a data race.
- A recording can hold up to 10,000 native counter events and 30,000 tracked allocations. A partial recording is flagged in the viewer.

## Lock order and buffer retention

Create two independent projects from the repository root.

```powershell
node examples/phase2/create-lab.mjs D:\InventoryAudit audit
node examples/phase2/create-lab.mjs D:\InventoryRepaired repaired
```

In each project run **Profile native scopes**. Open the generated `native-*.counters.json` file and choose **Runtime counters**. In the audit example, Catalog then Documents and Documents then Catalog form a cycle. Select a pair to inspect its samples. This example runs the two orders in sequence so there is no actual hang. The repaired version takes both locks in the same order each time.

Open the `alloc-*.allocations.json` file and choose **Allocations**. The audit example keeps sixteen 16 KiB buffers live through the snapshot and releases them before exit. The repaired version frees the buffers before the snapshot. **Repeated retention** flags groups of at least four same-sized new live allocations spread over at least three of four equal time slices. A cache can also match. Select a different time range or compare another recording after idle.

Use one shared `ThreadProfile` and a single final flush after the workers finish. Only nested `ThreadProfile::Lock` guards can record ordering. Guard objects should have lexical lifetimes on one thread. Lock addresses can be reused during a session, so inspect the actual code behind a reported ordering. Each recording has local identifiers. SXCLAW does not write raw lock addresses to the file.

## Go

Open a trusted module with a `go.mod` file. Under **Tasks**, choose **Go: inspect code (vet)** for static checks or **Go: test for data races** for a fresh instrumented run across the module. On Windows the latter needs cgo and a compatible C compiler such as a recent MinGW-w64 GCC in the environment. The task sets CGO_ENABLED for that child. Run only trusted tests. A failure with the Go race detector marker opens a warning at the top of the output. Expand **First race report** for the conflicting stacks. A passing test covers only executed paths.
