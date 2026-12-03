# Git baseline and recovery protection — Session X correction

**Current guidance:** [SESSION_X_GIT_RECOVERY.md](SESSION_X_GIT_RECOVERY.md), backed by
[accepted audit observations](session-x-evidence/git-disk-audit.json). Session X completed with no Git
maintenance, backup, staging, commit, cleanup or deletion. Those actions remain separately unauthorized;
the audit observations predate final Session X documentation/source growth and must be remeasured.

## Session X corrections (2026-11-05)

- W's `fsck` execution claims below are **historical and unverified**: no independent execution
  evidence was found in the bounded audit. Session X did not run `fsck`. Verified warnings came from
  `git count-objects -v`, which reported 179 garbage entries, all named `tmp_obj_*`.
- Temporary files, Git's garbage classification, and valid unreachable objects are **not synonymous**
  and are not automatically disposable. No content/integrity/recovery assessment was performed.
  The complete pack and its `.mtimes` metadata must also be preserved. Generic GC/prune is not a
  guaranteed way to remove only the reported temp files.
- Final accepted observation (08:59:24–26 UTC): unborn `master`, no refs, 0 tracked/staged entries,
  32-byte index and no reflogs. **1,846 non-ignored untracked physical files** and **21,901 ignored
  physical files**. Git's ignored-file listing has **23,266 paths**, including **1,365 aliases** through
  15 workspace links. The historical 41/105 entries below are collapsed status rows, not file counts.
- Logical storage: worktree excluding Git **5,416,197,024 bytes**; complete `.git`
  **12,293,099,531 bytes**; full workspace including Git **17,709,296,555 bytes**. The 179 temp files
  total **11,843,875,685 bytes**. These are timestamped observations, not current totals: files grew
  during and after the audit, and inventory was not rerun for the documentation update.
- **Independent backup must include source AND the entire `.git`, including temp files and pack
  metadata.** Prefer a full workspace copy to independently approved storage with **at least 21 GiB
  free** (16.49 GiB payload; 20.69 GiB planning allowance for 4 KiB rounding and 25% headroom;
  no compression assumed). Remeasure before any authorized copy and reserve extra restore space.
- Node `fs.statfsSync` observed **36,715,974,656 bytes / 34.19 GiB available** on the source volume.
  This is **not permission to copy or install**. A same-volume copy is not protection against disk
  failure. No independent source-plus-Git backup was verified within the bounded search scope.
- Verify an approved backup's completeness, hashes and restore-readability before separately
  considering recovery analysis or cleanup. Baseline staging/commit and cleanup each require separate
  authorization. Do not delete `nul`, `{})`, ignored paths or Git objects based on names alone.
- No current baseline does not prove that all historical recovery is impossible. Filename/ignore
  checks do not certify `.env.example` or other files as secret-free. Sensitive inventory is names and
  counts only; ignored does not mean disposable. Public-PEM exceptions do not override an ignored
  `outputs/` parent.

## Session W historical record — preserved, corrected/superseded above

The original W text below is retained for provenance, **not as verified current evidence or an
executable maintenance plan**. In particular, its `fsck` claims, source-only backup scope, selective
GC/prune claim, collapsed counts and absolute recovery/secret assertions must not be relied upon.
Its “audit only” label must also be read alongside its documented `.gitignore` edits; it does not
mean that W changed no file.

### Original title: Git baseline and recovery audit (Session W)

**Status: audit only. Nothing was staged, committed, pruned, reset, cleaned or deleted.**
The user's unborn `master` and all working-tree files are preserved.

## Actual repository facts (2026-11-05)

| Fact | Observed |
|---|---|
| Repository root | `C:/Users/SIDHU/Documents/NEWAP` |
| Branch | `master` |
| `HEAD` | `ref: refs/heads/master`; **no commit exists** (`git rev-parse --verify HEAD` fails) |
| Tracked files | **0** |
| Staged files | **0** |
| Top-level untracked entries | **41** after adding two scratch-file ignore rules (previously 43) |
| Ignored entries | **105** before the two new rules; see below |
| Working tree size | about **17 GB** total |
| `.git` size | about **12 GB** |
| In-pack objects | 1,335; **428.34 MiB** |
| Garbage objects | **179 temp objects / 11.03 GiB** reported by `git count-objects -vH` and `git fsck` |
| Source-ish files under `apps/packages/tests/docs/...` | 1,844 |

`git fsck` currently reports `garbage found` for `.git/objects/**/tmp_obj_*`. These are not reachable
objects. They are a material disk/recovery risk but **must not be pruned without a separate backup and
explicit authorization** because the user's only history is the working tree plus this object store.

## Sensitive / generated inventory

- `.env` exists, is ignored by `.gitignore`, and contains only local auth configuration key names
  (`MAIN_VITE_SUPABASE_URL`, `MAIN_VITE_SUPABASE_PUBLISHABLE_KEY`, `MAIN_VITE_AUTH_SITE_URL`). Values
  were not copied into documentation. Do not commit `.env`.
- `.env.example` is present and is intended to be tracked; it contains no secret values.
- `outputs/catalog/sxclaw-private.pem` and `outputs/catalog-multi/sxclaw-private.pem` exist and are
  ignored by both the explicit private-key rule and `outputs/`. The public counterparts are also under
  ignored `outputs/`.
- Generated/ignored: `node_modules/`, `out/`, `build/bundled/`, `release/`, `release-ship*/`,
  `release-verify*/`, `test-results/`, Playwright reports, logs, `.utim_tmp/`, `__agent__/`, `.agents/`,
  `.zed/`, and existing `verify-*.txt`/`tc-*.txt` scratch files. None of these belong in the baseline.
- Visual baselines under `docs/visual-baseline/` are source evidence and should be reviewed/tracked
  deliberately, not generated at commit time.
- Test fixtures under `tests/e2e/fixtures/` are source; generated test-results are not.
- `nul` (0 bytes) and `{})` (61-byte shell redirection output) were found at the repository root. They
  are scratch artifacts, not source. They are now ignored; deletion still requires user approval.

## Recommended baseline sequence (NOT executed)

1. **Stop Electron/task/debug processes** and close the SXCLAW windows.
2. **Back up the source tree independently** (at minimum `apps/`, `packages/`, `tests/`, `docs/`,
   `scripts/`, `supabase/`, `services/`, root config/docs, excluding `node_modules`, `out`, `release*`
   and generated caches). Verify the backup can be read before touching Git.
3. **Optional, explicitly approved Git maintenance:** run `git fsck` once more, then a GC/prune that
   removes only the reported garbage temp objects. This is destructive to unreachable objects; do it
   only after the independent backup. Do not run `git clean`.
4. **Secret audit:** confirm `.env`, private PEMs and any credential files are still ignored; inspect
   the proposed file list before staging. Do not use an unreviewed `git add -A`.
5. **First baseline commit:** stage a reviewed allowlist (source, tests, documentation, lockfile,
   configuration templates), commit on `master` or a baseline branch, then verify
   `git ls-files | wc -l` and a clean status. This needs explicit authorization.
6. **Keep generated evidence** out of the baseline unless the user chooses to archive selected reports;
   visual baselines and test evidence that are intentionally source should be named explicitly.

## `.gitignore` additions made in this session

The existing file already ignored `.env*` (with `.env.example` re-included), private PEMs, release and
build outputs, Playwright artifacts, logs and many scratch dirs. Two artifact-only root names were
added:

```text
nul
{})
```

No other ignore rule was removed. This changed no tracked file (there are none) and did not delete
anything.

## Recovery risk statement

The working tree contains the only copy of uncommitted source. A disk failure or careless `git clean`
would be unrecoverable through Git because there is no baseline commit. An independent backup and a
reviewed first baseline are the highest-value repository actions; they are not part of the feature
code and were not performed without authorization.
