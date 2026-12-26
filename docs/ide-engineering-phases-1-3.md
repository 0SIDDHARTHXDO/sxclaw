# SXCLAW IDE · Engineering workflows

See the [completion, rules and local review guide](ide-engineering-phases-4-6.md) for the next three phases and the updated test results.

## Using the new modes

Open a trusted repository in the IDE, select a model that supports tools, and switch to **Code**. The **Coding workflow** menu is next to Run. Standard remains the default. Engineering and Team require **Full project access · edit and run**. Permission to run a command or merge a patch still comes from the review flow.

| Workflow | What to expect |
| --- | --- |
| Standard | The usual coding conversation, with the existing optional Verify edits checkbox. |
| Project map | Matching paths, symbols, imports, likely consumers, routes, and tables. Expand the map below the answer to open files in the editor. |
| Engineering | Project map plus a saved plan, current patch status, approved project checks, repair budget and a report at the end of the turn. |
| Team | Engineering plus an optional batch of two to four parallel edits. Choose the same model or another enabled worker model. |

For a first run on this repository, try **Find CodeAgentService and show which entry point uses it.** For Team, choose two existing independent files and describe one specific change per file. The coordinator decides whether to delegate. Review the file list and worker model before accepting any additional provider requests.

## What the three phases cover

1. **Project intelligence.** A separate Electron worker indexes saved source files in memory. JavaScript and TypeScript use Babel syntax trees. Other supported source formats use a lexical outline. Import links, shared routes, table names and possible symbol uses guide retrieval. A path query can include the last five Git commit identifiers and dates. Relationships are hints for inspection. Dynamic imports, aliases, generated code, conditional routing and business rules can require manual inspection.
2. **Engineering runs.** The agent gets instructions to plan, verify and repair. Its plan is model-reported. The app records patch review state and actual test outcomes separately. It checks up to four changed projects sequentially, asks for each command and stops the sequence on errors. A saved checkpoint keeps a redacted plan, tool names, patch IDs, check outcomes and repair count. To resume after interruption, reopen that conversation with the same account and project, choose Engineering or Team and click **Continue task**. Confirm the state of any interrupted operation before retrying. A new turn has a 30-minute limit including user review, the existing model-step limit and the configured repair limit.
3. **Parallel development.** Git must be on PATH. Open the repository root with an existing commit. Each worker gets a separate temporary detached worktree containing only its assigned file. The selected worker provider receives the saved file text and assignment after approval. Each job may edit one tracked file or create a new source file in an existing directory. The limit is 48,000 characters. New files must be untracked, absent and allowed by Git ignore rules. Dependent edits use the normal patch path. Temporary workers cannot run project scripts. The app checks edit spans and parses JavaScript, TypeScript and JSON candidates. Compilation and integration checks run on reviewed edits in the main workspace. A failed or stale batch returns no combined proposal. The ordinary Changes panel handles review and undo.

## Data and limits

The project map skips hidden directories, nested .gitignore exclusions, common generated directories, links and known sensitive filenames. Its bounds are 50,000 candidate files, 1 MiB per file and 256 MiB of source in a scan. It rechecks file metadata and reuses unchanged outlines. A change can still require rebuilding the link graph. The in-memory index expires after five idle minutes. Compact map information is saved with the local conversation audit. Matching metadata can reach the coordinator model. Existing read tools may also provide file content. Secret detection is heuristic. Keep sensitive data outside the workspace and review requests before consenting.

Each approved batch adds up to four model requests. The usage meter sums provider-reported tokens. A missing provider tally can make the number incomplete. There is no fixed monetary estimate.

## Local validation

The Windows x64 run passed 114 targeted automated tests across eight files and two Electron end-to-end tests. The production build completed. These timings are single observations on this machine while other build work was running.

| Workload | Result |
| --- | --- |
| SXCLAW source, 2,162 eligible files | 7.67 s to index, then 2.09 s for two lookups and a refresh with all entries reused |
| Generated project, 50,000 files and 1,000,000 lines | 19.50 s to index, 195 ms for the targeted symbol lookup |
| One file edited in the generated project | 4.74 s including the edit, refresh and follow-up lookup. One outline parsed and 49,999 reused |
| Two-worker Git integration | Two detached worktrees, one combined patch, one passing Node.js integration test and both files restored on undo |
| Multi-package change | Client and server checks both passed after two approvals. The unrelated package was untouched |
| Four concurrent jobs | All four requests reached the synchronization point. No original files were edited during worker execution |
| Failure handling | A stale file, a changed Git commit, invalid syntax, overlapping edits, a blocked file, declined approval and cancellation all prevented an unsafe merge |

An initial scan missed the large desktop entry point and linked unrelated local names. The final scan found the entry point and its service tests. Path coverage remains limited by the exclusions and size bounds above.

The test suite uses temporary Git repositories, real Node.js scripts, SQLite, the desktop patch service, a local fixture provider and Electron. It exercises combined patch review and undo, conditional approval, stale file detection, concurrent edits, cancellation, privacy exclusions, checkpoint recovery, and navigation from the project map. Provider replies are scripted. These tests measure implementation behavior and do not rank model quality.

The opt-in scale fixture creates 50,000 TypeScript files with 20 lines each. The real-repository fixture locates the SXCLAW desktop entry point and its agent tests. Both can be rerun from the repository root in PowerShell.

```powershell
$env:SXCLAW_LARGE_REPO = '1'
$env:SXCLAW_TEST_REAL_BROWSER = '1'
node node_modules/vitest/vitest.mjs run apps/desktop/src/main/code-project-lens.test.ts apps/desktop/src/main/code-team.test.ts apps/desktop/src/main/code-agent-service.test.ts apps/desktop/src/main/code-inline-completion-service.test.ts apps/desktop/src/main/code-context-service.test.ts apps/desktop/src/main/code-patch-service.test.ts packages/computer-use/src/coding-agent-gate.test.ts packages/agent-runtime/src/index.test.ts --maxWorkers=2
npm run build
node node_modules/playwright/cli.js test tests/e2e/agent-response.spec.ts -g "Project intelligence in Electron|Verify edits waits" --workers=1
```
