# Post-audit polish — 2026-10-30

Two narrowly scoped fixes requested after the final audit, both verified in the running app.

## 1. Run Ledger text clipping — root cause and fix

**Symptom:** the row's second line rendered as a fragment (`osK · Completed`).

**Root cause (measured, not guessed).** The row is `display: flex; justify-content: space-between`.
`.run-ledger-row-main` had `min-width: 0` but no growth factor, so its flex base stayed at its
content width — **77 px inside a 347 px row** (probe: `.run-ledger-row-main` 77 px,
`.run-ledger-row-meta` 107 px, ~150 px of the row unused). The subtitle `mode · status` needs
~90 px at 10 px, so it wrapped/clipped inside 77 px and only a fragment survived. `strong` had an
ellipsis; `small` had none, which is why the tail looked arbitrary.

**Fix:** `.run-ledger-row-main { flex: 1 1 auto; }` so it takes the free space, plus
`overflow: hidden; text-overflow: ellipsis; white-space: nowrap` on the subtitle for panels that
are genuinely too narrow, and a `title` with the full label on the element itself. No panel width
changed and no information was hidden — at 360 px the line now reads **"ask · Completed"** in full
(`.utim_tmp/shots/polish-03-agent-response.png`).

**Regression test:** `agent-response.spec.ts` (first journey) opens the Runs tab and asserts the
subtitle is visible, contains `·`, matches `^[a-z]+ · ` (not a fragment) and that
`scrollWidth <= clientWidth` — a readability assertion, not a pixel snapshot.

## 2. Trust bar refinement

**What it carries (unchanged):** workspace identity, live turn/engine state with its count,
the workspace trust verdict as a clickable control (the security gate for tasks, linters,
formatters, language servers and debug adapters), Stop, and the Command entry.

**Change:** row height 40 → **34 px** via a new `--chrome-h` token, padding 12 → 10 px, gap 18 →
14 px, type 11 → 10.5 px, the workspace name demoted to `--text-secondary`, and the divider moved
to `--line-subtle` on `--surface-chrome`. It reads as chrome rather than a header and stops
competing with the workspace bar below it.

**Security visibility was strengthened, not reduced:** the trust pill now has explicit state
tones — **amber** (`--amber-300` on `--surface-waiting-subtle`) while the folder is read-only,
**calm green** (`--seal-300` on `--surface-completed-subtle`) once trusted. Evidence:
`polish-16-trust-readonly.png` (amber "Read-only workspace") and `polish-17-trust-trusted.png`
("Trusted for writes"). Every element, `role="status"`, `aria-live`, title and click handler is
untouched; the trust gates themselves were not modified.

## Evidence (unique artifact directory, previous sets preserved)

`.utim_tmp/shots/polish-*.png`, dimensions from `polish-meta.json`:

| State | File | Content size |
|---|---|---|
| Agent, empty | `polish-02-agent-empty.png` | 1424×821 |
| Agent, streamed response + ledger row | `polish-03-agent-response.png` | 1424×821 |
| Code workspace | `polish-04-code-editor.png` | 1424×821 |
| Code terminal / tasks | `polish-05`, `polish-06` | 1424×821 |
| Computer device / skills / cloud | `polish-07…09` | 1424×821 |
| Meetings | `polish-10-meetings.png` | 1424×821 |
| Settings | `polish-11-settings.png` | 1424×821 |
| Alternate theme | `polish-12-alt-theme.png` | 1424×821 |
| Trust: read-only / trusted | `polish-16`, `polish-17` | 1424×821 |
| Minimum window | `polish-13-min-window.png` | 1088×661 |
| Short window | `polish-14-short-window.png` | 1424×661 |
| Resized Code | `polish-15-resized-code.png` | 1424×861 |

Inspected: `polish-03` shows the full "ask · Completed" line and the reply ending above the
composer; `polish-17` shows the 34 px bar with the green trust chip. No new overlap or clipping
appeared in any captured state.
