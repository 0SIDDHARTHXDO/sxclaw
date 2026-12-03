# Baseline inventory (Milestone 33, Phase 1)

Status: **proposal only. Nothing has been committed, staged or removed.** A baseline commit
remains pending explicit authorization of the exact operation in §5.

## 1. Repository state at the time of writing

- Branch `master`, **zero commits** — every file is untracked. No stashes, no tags, no remotes
  configured, no prior history to compare against.
- After hardening `.gitignore` (§4), `git status --short` lists **40 top-level candidates**.
- `node_modules/` (1.2 GB) and `out/` are present and ignored.

## 2. Security findings (fixed before any commit could happen)

| Finding | Detail |
|---|---|
| **A private signing key was not ignored.** | `outputs/catalog-multi/sxclaw-private.pem` existed outside the three explicitly listed paths. A `git add -A` would have staged it. The rules now ignore `**/sxclaw-private.pem` and `*.pem` (with `sxclaw-public.pem` re-included). |
| **The 1.2 GB installer directory was not ignored.** | `release-ship-2/` was missing from the ignore list while `release/`, `release-ship/` and `release-verify/` were listed. Now ignored. |
| **Playwright artifacts were not ignored.** | `test-results/` (traces, screenshots) would have been committed. Now ignored. |
| `.env` | Already ignored; a real `.env` (1091 B) is present and stays local. `.env.example` is intentionally tracked. |
| Secret-shaped strings in source | Two test files contain synthetic keys (`sk-abcdefghijklmnopqrstuvwxyz123456`, `sk-ant-abcdefghij…`) as **redaction-test fixtures**. They are alphabet strings, not credentials; the redaction gate's canaries are the same idea. Included deliberately. |

Verified with `git check-ignore`: `outputs/catalog-multi/sxclaw-private.pem`, `release-ship-2/`,
`test-results/`, `.env` and `build/bundled/` are all ignored.

## 3. Proposed contents of the baseline commit

### Include (source, tests, docs, config)

| Path | Why |
|---|---|
| `apps/`, `packages/`, `services/` | Application and workspace source |
| `tests/` | Unit + Playwright suites |
| `scripts/` | Build, packaging, redaction and measurement harnesses |
| `supabase/`, `auth-site/` | Auth backend source and site |
| `docs/` | Architecture, capability matrix, performance findings |
| `build/icon.ico`, `build/icon.png` | Packaging icons (the 37 MB `build/bundled/` payload is ignored) |
| `electron-builder.yml`, `electron.vite.config.ts`, `package.json`, `package-lock.json`, `playwright.config.ts`, `vitest.config.ts`, `tsconfig.base.json`, `tsconfig.node.json`, `.editorconfig`, `.gitignore`, `.env.example`, `.github/` | Build and CI configuration |
| `memory.txt`, `RESUME_HERE.md`, `workflow.txt`, `docs/**` | Handoff/continuity records the project treats as deliverables |
| `PRD.txt`, `PRD_DETAILED.txt`, `PRDIDE.TXT`, `PRD_AUTONOMOUS_ENGINE_ULTRA.txt`, `PRD_COMPUTER_USE_ULTRA.txt`, `all.txt`, `arreui.txt`, `CIDE.txt`, `EMERGENCY.txt`, `FINALUIUXPRD.txt`, `PROMPPTWA.txt`, `SXCLAW — Next-Generation Desktop UI UX PRD.md` | Requirement sources the code and docs cite |
| `AUTH_SETUP_GUIDE.md`, `handoff-auth-readiness.md` | Operator documentation |

### Exclude (generated, local, or superseded)

| Path | Why |
|---|---|
| `node_modules/`, `out/`, `.env` | Installed/built/local secret |
| `release/`, `release-ship/`, `release-ship-2/`, `release-verify/` | Generated installers (≈4 GB) |
| `build/bundled/` | 37 MB runtime payload fetched by `scripts/prepare-bundled-runtime.mjs` |
| `outputs/` | Generated audit/catalog evidence, including private keys |
| `test-results/`, `*.log` | Test artifacts and session logs |
| `.utim_tmp/`, `.agents/`, `.zed/`, `.claude/`, `.kombai/`, `__agent__/` | Local tooling configuration |
| `verify-*.txt`, `tc-*.txt`, `dump-fixtures.mjs`, `trace-dump.mjs`, `{}` | Ad-hoc session scratch (the literal file `{})` is 61 B of a malformed earlier command) |
| `FINAL_REPORT.txt` (57 KB) | A past generated report, superseded by `RESUME_HERE.md`/`docs/` — excluded by default, trivially includable on request |

## 4. `.gitignore` changes made (non-destructive, no commit)

Added: `**/sxclaw-private.pem`, `*.pem` with `!**/sxclaw-public.pem`, `release-ship-2/`,
`test-results/`, `playwright-report/`, `.utim_tmp/`, `.agents/`, `.zed/`, `.claude/`,
`.kombai/`, `__agent__/`, `outputs/`, `verify-*.txt`, `tc-*.txt`, `dump-fixtures.mjs`,
`trace-dump.mjs`. No existing rule was removed and no file was deleted or moved.

## 5. The exact commit operation awaiting authorization

```
git add --all
git commit -m "SXCLAW baseline: Electron IDE at milestone 33"
```

(or a branch other than `master` if preferred). This is the only remaining blocker to a
reproducible baseline: until it exists, every future measurement still has to be compared
against a derived variant rather than the real earlier build — which is exactly the limitation
Milestone 32 had to report.

## 6. Verdict

The tree is safe to baseline as soon as the key and artifact exclusions above are accepted; the
inventory found no other credential-shaped content in the intended source set. **No commit has
been made.**
