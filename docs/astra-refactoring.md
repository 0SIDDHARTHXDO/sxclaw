# SXCLAW · Project refactoring

## In the editor

Open a trusted JavaScript or TypeScript project and save your edits. Use **Refactor** in the editor toolbar or right-click the selection. F2 continues to use the configured language server. These four actions use the bundled TypeScript compiler.

| Action | Selection | What changes |
|---|---|---|
| Extract named function | An expression or a block of statements | The compiler creates a function and a call with the required arguments. Enter a fresh name. |
| Extract named constant | An expression | The compiler introduces a named value in a suitable local scope. |
| Move declaration to file | A top-level declaration | Use Ctrl+Alt+M on Windows. Enter the path from the project root with forward slashes. Choose a module of the same language in an existing folder. Direct imports are updated and a forwarding export keeps existing public imports working when supported. |
| Fix imports | Open a file with missing names or a stale path | Review suggested local imports. A broken relative path needs a unique matching module basename and compatible exported names. Resolve ambiguities before retrying. |

Choose **Review changes**. Inspect each file in the list. The filter narrows the visible list only. **Apply changes** writes the entire reviewed set. Watch for a new file opening after a move. **Undo refactor** in the receipt reverses the most recent applied operation for up to ten minutes in the same workspace. Save a commit first for long-term history.

## Demonstration

1. Copy examples/warehouse-audit to a disposable directory. Open it in SXCLAW and review the trust prompt.
2. Open ledger.mjs. Select the Ledger declaration with Ctrl+A, press Ctrl+Alt+M and enter inventory.mjs.
3. Inspect the proposed inventory.mjs, the forwarding export in ledger.mjs and the import changes in build.mjs and ledger.test.mjs.
4. Apply, then run the project's test, build and audit tasks. The audit requires Python 3. Expect 98,304 movements and 654,208 units across 256 depots.
5. Open Preview and filter by Depot-144. Close the preview and use Undo refactor. Confirm inventory.mjs is removed and the original files are restored.

## Scope and safeguards

- This compiler runs in a worker. It sees the workspace sources, root tsconfig.json or jsconfig.json path mappings and bundled ES2022 declarations. It does not execute project plugins or resolve installed dependencies, extended configuration or project references. Run your actual build and tests after review.
- Analysis skips hidden folders, dependencies, symlinks and common output directories. It stops at 1,024 source files, 2 MiB per input, 32 MiB combined input, 100,000 directory entries, 32 directory levels or a 60-second analysis timeout. A new module must fit within the file count. Each file can receive up to 500 edits with up to 10,000 characters per inserted text.
- Preview expires in two minutes. A workspace change, trust revocation, dirty affected buffer, changed source hash or newly occupied destination can prevent applying the edit. Reopen or refresh the review after resolving the conflict. Never discard someone else's changes to force an undo.
- Staging and rollback protect against ordinary write failures. They do not guarantee recovery after power loss. Changes in dynamic imports, computed paths and runtime initialization order need manual review.

## Reproduce

Use a Windows development checkout with installed workspace dependencies. The package test makes disposable copies of computer-use and shared-contracts. It damages and repairs imports, extracts code, moves exports, type-checks each package, then runs each test suite.

~~~powershell
npm.cmd run build
node node_modules/vitest/vitest.mjs run apps/desktop/src/main/project-refactor.test.ts apps/desktop/src/main/rename-transaction.test.ts
$env:SXCLAW_TEST_FFMPEG='1'
node scripts/verify-project-refactor.mjs
$env:SXCLAW_SQL_AUDIT='1'
$env:SXCLAW_LARGE_REFACTOR='1'
node node_modules/playwright/cli.js test tests/e2e/project-refactor.spec.ts tests/e2e/refactor-menu.spec.ts --workers=1
~~~

Set the FFmpeg and SQL flags only with FFmpeg and Python available. The large move test uses 998 independent importing modules. The default uses 64. The [phase plan](astra-6.3.md) includes the separate real language server setup for F2.
