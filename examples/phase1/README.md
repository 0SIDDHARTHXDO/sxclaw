# Phase 1 · Order pricing lab

This sample builds and runs a small order processor with 406 source files. It demonstrates explicit interoperability between a C# executable, two native libraries and a Python verifier. Each toolchain still owns its own compilation and incremental outputs.

## Run it in SXCLAW

1. Use Windows x64 with Python 3, Cargo with an MSVC target, CMake, the MSVC C++ workload and Windows SDK, and a .NET SDK with the .NET 10 target and runtime. The sample expects the Visual Studio CMake generator's Debug output layout. No paid control libraries or API keys are needed.
2. From the repository root, run `python examples/phase1/quote_lab.py D:\Labs\OrderLab`. Pick a new destination. The generator refuses to overwrite an existing directory.
3. Open the generated folder in the IDE, review its contents, then trust the folder. Open **Tasks**, search for **Build workspace**, and click Run. Review the six commands, including CMake configuration and .NET restore, then approve. Stop or fix the first failing step before retrying.
4. From a terminal in the generated folder, run `python audit/main.py`. The expected output is `Verified 200 orders across 100 regions 2011613`. This step executes the C# application, which calls both DLLs. The Python build stage checks syntax separately.
5. In **Tasks**, filter for **Hot Reload**. Run the entry for Orders. Open `orders/Pricing.cs`, change the return value from 0 to 37 and save. The first number in the output is the PID. For this edit it should stay the same and the total should change to 2011650. Use the square Stop button, revert the change and rebuild to restore the initial sample.

## How it works

The Rust library provides 100 region-specific discount rules. The C++ library exports a freight calculation across 100 zones. The managed application links the two libraries through explicit C ABI declarations and sums 200 orders. The verifier calculates the same result independently using integer arithmetic.

The manifest in the root of the generated workspace is named `sxclaw.build.json`.

```json
{
  "version": 1,
  "steps": [
    { "tool": "rust", "folder": "discount" },
    { "tool": "cpp", "folder": "freight" },
    { "tool": "dotnet", "folder": "orders" },
    { "tool": "python", "folder": "audit" }
  ]
}
```

- Choose 2–12 distinct detected tasks. Use `.` for the root. Paths use forward slashes. The regular JSON file must fit in 16 KiB. The task list has a 512-entry limit. If detection is incomplete, open a narrower folder.
- `rust` uses Cargo, `cpp` uses CMake, `dotnet` runs the detected build, `go` uses Go build, and `python` checks the detected main.py with py_compile. The sample exercises the first three plus Python.
- The manifest only selects existing tasks. It cannot supply shell commands. Build scripts in trusted projects can still execute code and download packages. Check the command list and source before approving.
- Tasks run in the declared order. A failed or stopped prerequisite blocks later steps. Compiler outputs use the toolchains' ordinary build directories. Changing the selected commands changes the plan ID.
- Hot Reload uses dotnet watch for supported SDK-style C# executable and web projects. The SDK can restart after unsupported edits. Stop and rebuild after native DLL changes. Watch sessions have a four-hour default limit. A watch task runs the project, so use a trusted workspace.

## Semantic navigation

Open a file with its project language server running. Put the caret on a function and use the editor context menu or F1 to select **Show callers** or **Show outgoing calls**. Search by symbol or file, then select a result. The panel shows up to 40 rows at a time. Editing the document cancels an outstanding query.

Declaration, implementation, type definition and call hierarchy depend on the server's advertised capabilities. Call results stay inside the workspace. A query accepts up to 8 prepared overloads and 8,192 distinct targets. TypeScript receives a bounded startup window for cold projects. After initialization, standard interactive queries have the usual eight-second timeout.
