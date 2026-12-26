# SXCLAW IDE · Completion, project rules and code review

These upgrades extend [Project map, Engineering and Team](ide-engineering-phases-1-3.md). They work in the desktop IDE. Standard remains the default workflow.

## Phase 4 · Cross-file suggestions

In the IDE's AI settings, select a model, turn on inline suggestions and enable **Use related symbols**. Open both sides of a relative JavaScript or TypeScript import. Try completing a function after importing a helper from another open tab.

- The model receives up to 8,000 characters before the cursor and 2,000 after it. Related symbols add up to 24 exported names from up to eight directly imported open tabs. They do not add the contents of those files.
- The extra context requires workspace trust. Guarded files are excluded. Review names before opting in to an external provider. Secret detection and import recognition are heuristic.
- Multiline answers are bounded to 1,000 characters. The editor discards stale answers when the document version or chosen model changes and trims repeated surrounding code. No suggestion appears if the provider misses the deadline.
- Relative imports are detected in the prefix window. Dynamic imports, package aliases and closed tabs are outside this feature.

## Phase 5 · Repository rules

Create `.sxclaw/rules.json` yourself inside the project root. All fields are optional. This example protects releases, disables deletion, limits proposals to six paths and asks for tests with edits to the billing directory.

```json
{
  "protectedPaths": ["releases", "src/generated", "package-lock.json"],
  "allowDelete": false,
  "maxFilesPerPatch": 6,
  "requireTestsFor": ["src/billing"]
}
```

Use literal relative file or directory names with forward slashes. Matching ignores case. A rename or move counts both paths. Keep the UTF-8 file at or below 16 KiB. Unknown keys, traversal, links and invalid JSON are rejected. An agent cannot edit the rules file through a structured patch.

The app validates Team assignments before worker calls and agent patches at proposal and acceptance, including hunk review. Test pairing looks for paths such as `tests/billing.ts`, `billing.test.ts` or `test_billing.py`. Accept both files together or apply the test first. This check only recognizes filenames. Run the tests to establish whether they cover the change.

These controls apply to structured agent edits. They do not restrict the user's manual edits, block file reads or sandbox programs launched through approved terminal commands. Review commands separately.

## Phase 6 · Local review

Look below the proposed files in the coding conversation or open **Changes**. Expand a finding to see its file, line and suggested action. Errors expand by default. The review compares old and new text locally, without executing project code.

- JavaScript and TypeScript checks cover syntax, debugger statements, empty catch blocks, async callbacks passed to forEach and focused or skipped tests.
- Other checks cover invalid JSON, merge markers, empty replacements and removed test files. Up to 12 findings appear per file. Files over 96,000 characters show a reminder to inspect manually. Binary content is excluded.
- Findings are advisory. Merge conflicts, stale file hashes and protected paths have separate enforcement. Engineering reports include the number of review findings across proposals. Verify edits still requires approval to apply changes and run commands.

## Team file creation

Ask Team to change a tracked module and create an independent test in an existing directory. Review both assignments and the selected worker model. New-file assignments use `create: true`. A tracked, ignored or newly occupied path stops the batch. Workers use temporary worktrees. A combined proposal still requires review before it changes the project.

## Project map review timing

In Code mode with Project map and Propose permission, the agent is asked to combine the intended edits into one patch. When a successful tool batch ends in a clean patch proposal, the IDE returns the review summary immediately. This removes an extra provider request that could time out while a valid change was already waiting. Approval and execution remain separate. Engineering and Team keep their post-approval checks.

## Verification on this Windows machine

The production desktop build passed type checking and bundling. The targeted suite passed 142 checks across 11 test files. It exercised real temporary Git repositories, SQLite, browser checks, tool permissions, undo, inline cancellation, new and tracked Team files, and changes to repository rules between proposal and approval.

| Workload | Observation |
| --- | --- |
| SXCLAW working tree | 2,169 source files indexed in 10.08 s. All 2,169 outlines were reused on refresh. |
| Generated TypeScript workspace | 50,000 files and 1,000,000 lines. Cold map took 16.84 s. The symbol lookup took 225 ms. |
| One changed file in the generated workspace | Refresh and query took 8.57 s. One file was parsed again and 49,999 were reused. |
| Parallel editing | Two temporary Git worktrees edited a module and created another. After approval, the real integration script produced 42. Undo restored the first file and removed the new one. |

These timings are from the last targeted run under concurrent load. In the preceding run, the generated project took 19.22 s to index, 168 ms to query and 4.06 s to refresh and query. The timings vary with other activity on the PC. The large test measures indexing and navigation. It does not measure full builds, autocomplete latency or a head-to-head comparison with Cursor or Devin.

## Desktop checks

Six Electron tests used a local model fixture. They checked reattachment after reload, streamed edits and HTML preview, project map navigation and a line-specific local review warning, approval before running a project test, a live local development server and the **Fix with AI** action. These tests use the production desktop bundle and temporary profiles. They do not qualify a packaged installer.

## Live provider check

The opt-in provider fixture is an isolated TypeScript shopping cart. The pass criteria require a refreshed project map, a completed turn, a conflict-free single-file proposal with exactly the expected arithmetic correction, no local review findings and unchanged source on disk. No generated code is executed. The only project data in the requests belongs to the synthetic fixture.

Numes DeepSeek returned a rate limit. An early run on the selected custom endpoint returned a correct proposal and then stopped while waiting for the next provider response. A later run showed that the provider had not been offered the REPLACE_FILE operation even though the app supported it. The tool schema now derives its operation list from the patch engine contract. The model also receives the 64-operation limit and one-based position fields.

The final selected-file run with the configured custom model `gpt-6.3-astra` passed. It took 139.22 seconds from starting the agent through inspecting the proposal. The agent mapped the project and proposed the expected change from `price + count` to `price * count`. The original file retained the addition. This verifies a single proposal workflow. Provider availability, response time and complex repairs still need to be measured separately.

An earlier run timed out during Electron shutdown. Automatic approval review blocked recursive cleanup of that run's temporary folders. The encrypted provider credential copy was removed separately. The final test exited normally.

## Repeat the local checks

From the repository root in PowerShell, run the following with the development dependencies installed. The Electron checks use local responses and temporary profiles. The live provider test is opt-in and separate.

```powershell
npm run build
$env:SXCLAW_TEST_REAL_BROWSER='1'
$env:SXCLAW_LARGE_REPO='1'
node node_modules/vitest/vitest.mjs run apps/renderer/src/code/inline-completion.test.ts packages/shared-contracts/src/code-settings.test.ts apps/desktop/src/main/code-review.test.ts apps/desktop/src/main/code-team.test.ts apps/desktop/src/main/code-project-lens.test.ts apps/desktop/src/main/code-agent-service.test.ts apps/desktop/src/main/code-inline-completion-service.test.ts apps/desktop/src/main/code-context-service.test.ts apps/desktop/src/main/code-patch-service.test.ts packages/computer-use/src/coding-agent-gate.test.ts packages/agent-runtime/src/index.test.ts --maxWorkers=2 --reporter=verbose
node node_modules/playwright/cli.js test --config=playwright.ide.config.ts tests/e2e/agent-response.spec.ts -g "Project intelligence in Electron|Verify edits waits|Code chat streams a tool edit|Code agent checks a live dev server|Fix with AI prepares|IDE Code chat reattaches" --workers=1
```
