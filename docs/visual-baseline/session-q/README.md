# Session Q visual baseline — 23 critical IDE views

## Layout

- `baseline/` — approved PNGs, manifest and `approval.json`.
- `current/` — written by the capture specs on every run; normal runs never touch `baseline/`.
- `diff/` — `*.diff.png` and `report.json` from `scripts/visual-compare.mjs`.

The comparator scans the PNGs in both directories, so additional views do not require a manifest
entry. The ten core views are described by `manifest.json`; the additional captures write a
`<name>.json` sidecar next to the PNG (view, theme, fixture, expected states, SHA-256, bytes,
dimensions).

## Views

| File | View | Fixture / evidence |
|---|---|---|
| 01–10 | Smart Entry, Node IDE dark at 1366/1600/1920, task execution, readiness, AI activity, Node debugger, light theme, multi-language readiness | Session P protected baseline |
| 11 | Marketplace browse | loopback Open VSX-compatible registry, 55 records, virtualized rows |
| 12 | Marketplace details | real metadata, sanitized README, checksum wording |
| 13 | Marketplace permission review | 8 permissions, checksum, confirm action |
| 14 | Marketplace installed | installed state, verified install action |
| 15 | Marketplace unsupported | E-EXT-VSCODE-API refusal, no install |
| 16 | Contributed extension webview | real sandboxed iframe, host messaging, output |
| 17 | Contributed extension tree | real VSIX activity icon + tree |
| 18 | Extension configuration | real declared settings |
| 19 | Python debugger stopped | real debugpy breakpoint/variables |
| 20–21 | Two real Electron project windows | project B (Focus) and project A (Review), distinct files/titles |
| 22 | Inline AI red/green | central Monaco preview, no Changes overlay |
| 23 | Inline AI hunk decisions | per-hunk controls and counts |

## Commands

```bash
npm run visual:capture     # regenerate current for the ten core views
npm run visual:compare     # compare all current PNGs against baseline
npm run check:runtime      # full gates + Playwright + visual compare
```

Additional views are captured by their production E2E specs (marketplace, extension UI/runtime,
multi-window, Python debug, AI inline) as part of the full Playwright run.

## Approval

```bash
node scripts/visual-compare.mjs --approve --reason "why the baseline changed"
```

`--approve` requires a reason, copies only current PNGs, and writes `approval.json` with the
pre-approval comparison. Session Q approved the 13 new views after inspecting them; the existing ten
remained green. A normal regression run cannot overwrite an approved baseline.

## Limits

- Checksums/diffs are comparable only on the same host OS/DPI/font environment.
- No perceptual-diff CI job or screenshots for every theme×viewport combination.
- A screenshot is visual evidence only; each view also has functional assertions in its spec.
