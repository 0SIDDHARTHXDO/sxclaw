# Final chain attempt 1 (Session AG) — retained, not accepted

Frozen `a841ca24…2cf0ea` (1,544 inputs — unchanged from AF). One source-Electron unexpected:
`extension-runtime.spec.ts :: two windows keep independent extension output; denied permissions and
a killed host stay isolated` — a page.screenshot() capture timed out after the actual product
assertions had already passed (extension host state 'running', app-shell visible). The screenshot
is harness evidence-capture, not a product assertion. Same class as the AD/AE transients.
Standalone rerun + clean full chain is the disposition.
