# SXCLAW IDE · Faster proposals and local review

These changes extend [project intelligence and workflows](ide-engineering-phases-1-3.md) and [the local review tools](ide-engineering-phases-4-6.md).

## Phase 7 · Focused edits and timing

In a trusted project, start a new Code conversation. Choose **Project map** and **Propose**. Under **Conversation tools → Attach context → @file**, attach a single saved file and ask for a specific edit. The agent checks the saved text and binds the proposal to its hash. If a file changed, save it and attach it again. Read the diff before accepting.

Eligible initial requests use five tools and a short instruction set. The attached file must be at most 16,000 characters. The request must be at most 1,500 characters and match an edit intent. Broader tasks, including commands and project-wide requests, retain normal tools. A completed proposal in this workflow stops for review. Standard remains the default.

Expand **Timing** or **Focused edit** in the usage meter for the current turn. The initial map and first proposal are measured from local work. Model time covers the coordinator adapter and transport, including provider waits. First output measures time from dispatch to the first text or tool fragment. The detailed breakdown stays with the live turn. Reopened history retains the existing aggregate meter.

### External model measurement

The live test used the configured custom endpoint with the selected `gpt-6.3-astra` model ID. Only a temporary synthetic cart project was used. The task required a proposal correcting the calculation in `price.ts`. The test checked the result, review state, audit and original file on disk.

| Run | End to end | First proposal | Map | Model input tokens |
| --- | ---: | ---: | ---: | ---: |
| Earlier recorded run | 139.216 s | Unmeasured | Unmeasured | Unmeasured |
| Fresh baseline | 53.550 s | 53.241 s | 145 ms | 11,104 |
| Instrumented run before intent fix | 67.192 s | 66.405 s | 215 ms | 11,104 |
| Focused edit | 42.171 s | 41.428 s | 92 ms | 7,699 |

The instrumented run exposed a routing error. The phrase “Do not run commands” triggered the same route as requesting execution. The corrected run made one model request and used 30.7% fewer reported input tokens. The first model output took 39.844 s. These are individual observations. Network and inference time vary. The original 139-second run had no per-stage timing, so its exact cause is unknown.

## Phase 8 · Search and affected tests

Search now uses bounded postings, direct file lookups and an exact declaration path for single identifiers. The index falls back to a scan when it reaches its auxiliary memory limit. The map follows only import edges to suggest nearby tests. It checks up to five levels and 3,000 edges per match, returning up to five matches. The UI prioritizes three test links per file. These are hints. Dynamic loaders, aliases and tests using external services can be missed.

The generated TypeScript benchmark used 50,000 files and one million lines. In the first targeted run, indexing took 12.41 s, one indexed exact-name lookup took 0.22 ms, and a one-file refresh took 1.79 s. The prior recorded observations were 16.84 s, 225.47 ms and 8.57 s. The benchmark includes assertions in the timings. Disk cache and concurrent builds affect these results. The final run alongside build and desktop testing took 22.72 s for the cold index, 0.30 ms for the lookup and 4.58 s for the refresh. In these runs 49,999 records were reused. Only the edited file was parsed again. Cold indexing can still take substantial time. These measurements cover local project indexing and exclude model latency.

## Phase 9 · Check types before applying

Click **Check types** in a proposal or in **Changes**. An isolated worker compares the original and proposed JavaScript and TypeScript snapshots. It groups diagnostics by file, code and message so moving an existing issue to a different line does not make it a new issue. The report shows new diagnostics by path and line, including broken imports and mismatched arguments in available callers.

The checker takes up to 24 changed script files. With a warm map it adds available direct imports and callers for the first eight changes. The combined limit is 32 files and 2 MiB of source snapshots. It uses built-in ES2022 and browser definitions without loading installed dependencies, project plugins or custom compiler options. Unresolved imports are counted separately. The report is advisory. Run the project build and tests for full validation. A conflict or failed compiler check cannot produce a clean result.

## Phase 10 · Exact replacements

For one literal change, attach a saved file in **Code → Project map → Propose** and enter the command below.

```text
/replace "price + count" "price * count"
```

The command accepts two JSON strings and requires one unique match. It uses the current provider configuration but issues zero model requests for the replacement. It skips indexing and sends the proposal through normal permission checks, project rules and diff review. Ambiguous matches, stale content and invalid commands stop locally. Conversation history still contains the attachment and command. Future model turns can include that history. Use a new conversation to avoid sending prior turns.

A local service test measured 20 ms from turn start to proposal and 103 ms in the larger concurrent run. This uses a fully specified replacement. It is a different task from understanding a request in natural language.

## Validation

- The production desktop build passed, including the TypeScript checks.
- 200 tests passed across 17 suites. The tests include the large generated project, protected paths, cancellation, attachments, permissions, browser verification, patch review, workflows, local compiler checks, and conversation state.
- The live request checked one model ID on a synthetic task. The other model-driven desktop scenarios use controlled responses. No direct Cursor or Devin benchmark was run.
- All six Electron scenarios passed. They covered conversation recovery, streamed edits, website preview, project intelligence, local type checking, exact replacements, approval before running tests, dev server shutdown and safe failure handoff. Electron verified a deliberately broken return type in `delivery.ts` and a broken import in `shipping.ts`. Both appeared before approval. The local command ran via the attachment picker and left the original file unchanged.

Local evidence is under `.local/ide2qa/`. The corresponding logs are `build-performance-final.log`, `performance-final.log`, `perf-ui-final.log`, `live-schema.log`, `perf-baseline.log`, `perf-focused.log` and `perf-scoped.log`. These are local QA artifacts. No installer or remote release was published as part of these changes.
