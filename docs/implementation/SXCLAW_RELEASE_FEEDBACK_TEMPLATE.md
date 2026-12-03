# SXCLAW — Feedback Template (for pilot recipients)

**Use only for an authorized pilot. Do not include API keys, passwords, private audio, screenshots of private content, or proprietary source. Review and minimize every attachment yourself: application redaction is not a guarantee. Sending diagnostics to a recipient/service requires explicit consent.**

```
Product version: (from Settings → About, or app.getVersion() — e.g. 0.1.0-rc.ab.5)
Windows version: (e.g. Windows 11 Pro 23H2, build 22631)
Architecture: x64

Workflow: (e.g. "AI inline edit on a CMake C++ project")

Expected behavior:
(what you thought would happen)

Actual behavior:
(what actually happened)

Reproduction steps:
1. ...
2. ...
3. ...

Frequency: (always / sometimes / once)

Sanitized log excerpt: (optional, smallest relevant section, personally reviewed;
use the actual verified profile path, not an assumed AppData directory)

Screenshots: (optional, redact private content before sharing)

Severity: (Blocker / Major / Minor / Cosmetic)

Consent to share diagnostics: (yes / no)
```

## What the team does with feedback

- Reproduces on the certified build.
- Classifies P0 (security/data loss) / P1 (workflow) / P2 (gap) / P3 (polish).
- Fixes and adds regression tests; re-runs the full certification chain.
- Publishes updated candidates only with new hashes and release notes.
