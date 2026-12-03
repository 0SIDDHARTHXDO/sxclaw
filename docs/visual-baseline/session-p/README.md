# Session P visual baseline and perceptual gate

## Layout

- `baseline/` — approved images + `manifest.json` (SHA-256, bytes, dimensions, view, theme, host/DPI).
- `current/` — written by `tests/e2e/visual-baseline.spec.ts` on every run.
- `diff/` — generated `*.diff.png` images and `report.json` from `scripts/visual-compare.mjs`.
- `baseline/approval.json` — the explicit approval record (timestamp, reason, compared results).

## Command

```bash
npx playwright test tests/e2e/visual-baseline.spec.ts
npm run visual:compare
```

The comparator decodes 8-bit RGB/RGBA PNGs with `node:zlib` only (no new dependency), checks exact
dimensions, counts pixels whose maximum channel delta exceeds 12, and fails above 1% changed pixels by
default. It writes inspectable before/current/diff evidence.

## Approval rule

Never regenerate or copy a baseline to make a run green.

```bash
node scripts/visual-compare.mjs --approve --reason "why the baseline legitimately changed"
```

`--approve` requires a non-empty reason and records the comparison result. The Session P approval
covered the deliberate muted-text contrast tokens and stabilized capture state; all 10 views had
already passed (max changed ratio 0.82%).

## Capture conditions

Fixed 1366×768 / 1600×900 / 1920×1080 window bounds, isolated profile, reduced motion, injected
no-animation CSS, mouse parked away from hover targets, toasts dismissed, deterministic local AI
provider. Checksums/diffs are comparable only on the same host OS/DPI/font environment.

## Coverage

10 views: Smart Entry, Node IDE dark at three sizes, task execution, language readiness, AI activity,
Node debugger stopped at a breakpoint, light theme, multi-language readiness.

**Not yet captured:** Marketplace dark/light, contributed extension tree/webview, two-window state,
Python debugger, inline AI/hunk states. These remain named gaps; no screenshot is used as functional
proof.
