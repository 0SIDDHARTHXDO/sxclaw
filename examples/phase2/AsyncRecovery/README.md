# AsyncRecovery

A .NET 10 console app and a separate ledger library. It processes 128 invoices. Every eighth input throws a controlled timeout, enters a filtered catch and resumes after a delay. Each invoice yields in a finally block, then asynchronously disposes its lease.

Build from this folder with `dotnet build -c Debug` and `dotnet build -c Release`. Both builds use portable PDBs.

## Follow a single invoice

1. Open the folder in SXCLAW and choose AsyncRecovery.csproj in Run and Debug.
2. Select mixed debugging and **.NET JIT + C++ · LLDB** on Windows x64. Use the matching configuration.
3. Set a breakpoint in Program.cs on the line printing 'Approval cancelled'. Set a conditional breakpoint on the delay in Ledger/Invoice.cs, line 20, with `batch == 56`.
4. Step Over to the yield inside finally and then to the return statement. Debug symbols include additional brace positions on lines 21 and 23.
5. Step Out. Verify that the test returns to Reconcile.RunAsync in Program.cs, line 8, with the same batch number.
6. Continue. The output should be `Posted 99072, recovered 16, released 128`.
7. At the breakpoint in Program.cs, check that released is 129. The cancellation token interrupted a pending approval and the final lease was released before control returned to Main. Resume to exit with code 0.

The Playwright case is tests/e2e/jit-recovery.spec.ts. Set SXCLAW_RECOVERY_PROJECT to this folder's absolute path when running it on a Windows host that has lldb-dap. It exercises both configurations with build disabled so the matching binaries must already exist.
