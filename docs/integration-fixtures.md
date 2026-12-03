# Integration fixtures — provisioning, pinning and skip behaviour

Three real integrations need a third-party binary that is **not** part of this
repository (and must not be: no `node_modules`, no vendored SDKs). Each is
installed once, outside the tree, into a disposable location. When it is absent the
test **skips visibly with the exact command** — a skip is never counted as a pass,
and no test substitutes a mock for the real binary.

| Integration | Location | Provision (once) | Override |
|---|---|---|---|
| ESLint 9 (real lint) | `%TEMP%\sxclaw-eslint-real` | `npm install --prefix %TEMP%\sxclaw-eslint-real eslint@9 --no-save --no-audit --no-fund` | `SXCLAW_E2E_ESLINT_FIXTURE` |
| TypeScript language server (`typescript-language-server@5.3.0` + `typescript@5.9.3`) | `%TEMP%\sxclaw-lsp-real` | `npm install --prefix %TEMP%\sxclaw-lsp-real typescript-language-server@5 typescript@5.9.3 --no-save --no-audit --no-fund` | `SXCLAW_E2E_LSP_FIXTURE` |
| `debugpy` 1.8.x (real DAP adapter) | the user's Python site-packages | `py -m pip install --user debugpy` | — (resolved by `python -m debugpy`) |

The ESLint fixture additionally needs its config file (tests copy it verbatim):

```js
// %TEMP%\sxclaw-eslint-real\eslint.config.mjs
export default [
  { files: ['**/*.js'], rules: { 'no-unused-vars': 'error', semi: ['warn', 'always'] } }
]
```

## What each fixture proves

| Fixture | Evidence |
|---|---|
| ESLint | `tests/e2e/lint.spec.ts` (UI lint → real diagnostic in Problems → navigate → fix → re-lint clears), `apps/desktop/src/main/lint-service.test.ts` (service, injected runner) |
| TypeScript server | `apps/desktop/src/main/ide-service.real-lsp.test.ts` (handshake, real tsserver diagnostic, didChange retraction, didClose, disposal), `tests/e2e/lsp.spec.ts` (same through the UI) |
| `debugpy` | `apps/desktop/src/main/ide-service.real-dap.test.ts` (breakpoint verified, stop, frame, variables, continue, disconnect), `tests/e2e/debug.spec.ts` (same through the UI) |
| Both JS tools at once | `tests/e2e/diagnostics-ownership.spec.ts` (ESLint and LSP rows coexist and clear independently) |

## Rules these fixtures follow

- **Byte-integrity of the app is unaffected:** the fixtures live outside the repo and
  are copied into a throwaway workspace per test; nothing is written into the source tree.
- **No silent skips:** every dependent test calls `test.skip(!ready, '<command>')`, which
  Playwright/the Vitest reporter prints. A CI run without fixtures reports skips, not greens.
- **Version pins are explicit** (`eslint@9`, `typescript-language-server@5`, `typescript@5.9.3`);
  the resolved version is asserted where it matters (the LSP test checks the server id, and the
  diagnostics carry `source: "typescript"`).
- **Offline default:** ordinary unit tests need no network and no fixture; only these
  integration tests do.
- **Cleanup:** each test removes its temporary workspace in `finally`, including on failure.
  Adapter/server processes are disposed through the service (`shutdown`,
  `disposeForWorkspaceChange`) and the OS tree-kill path.
- **Not shipped:** none of these tools is bundled with the app. The app resolves a
  language server / linter / formatter from the workspace or PATH at runtime and reports an
  honest `needs-server` / install-hint state when it is missing.

## macOS / Linux

The same commands work with `npm install --prefix "$TMPDIR/sxclaw-lsp-real" …` and
`python3 -m pip install --user debugpy`; the tests read `os.tmpdir()` and resolve the
POSIX shim names. Only Windows has been exercised on this machine.

## Milestones 27–31 additions

| Integration | Where it comes from | Provisioning |
|---|---|---|
| Node.js debugging | **Built in.** `packages/computer-use/src/node-inspector-adapter.ts` speaks the CDP inspector protocol to a real `node --inspect-brk` debuggee; no third-party adapter is required. | None. Node is already the app's runtime. |
| C# (framework compiler) | **Already on Windows.** `%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe` (or `Framework`). Detected, never installed. | None. When it is absent, no `csc` task is offered at all (not a task that fails). |
| Static preview | **First-party**, `apps/desktop/src/main/preview-service.ts`. | None. Binds an OS-chosen loopback port. |
| LSP editor features | Same `%TEMP%\sxclaw-lsp-real` fixture as diagnostics. | As above. |

### Why the maintained Node adapter is not used

`js-debug` is MIT and published by Microsoft, but it has **no npm package**
(`@vscode/js-debug` returns 404) and the Marketplace VSIX is an extension-host plugin
that `require('vscode')` at load and ships no standalone `dapDebugServer`; running it
outside VS Code would mean stubbing the extension API, which is a mock rather than an
integration. The inspector protocol ships with Node itself, so the adapter is
first-party and the debuggee is still a real process. The Node adapter therefore has
**no provisioning step and no skip path** — it either works against the local Node or
reports a failed session with the runtime's own error.

### Skips, restated for the new tests

- `tests/e2e/lsp-features.spec.ts` and `apps/desktop/src/main/ide-service.real-lsp.test.ts`
  skip with the `npm install typescript-language-server@5 typescript@5.9.3` command when
  the fixture is missing.
- `tests/e2e/debug.spec.ts` (Python case) and `ide-service.real-dap.test.ts` skip with
  `py -m pip install --user debugpy`.
- `tests/e2e/csharp-framework.spec.ts` skips when `csc.exe` is not present, naming the
  exact framework path it looked for.
- The Node debug case, the preview cases and every unit test need no fixture.
