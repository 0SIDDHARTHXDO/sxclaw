# rc84 — bounded editor output and explicit truncation handling

Work dated 2026-11-28. Installed and qualified for the bounded workflows below.

Includes rc82's concurrent edit protection and rc83's streaming liveness repairs; their reproduction and intermediate results are recorded in the corresponding delivery reports.

One-shot editor requests now specify an 8192-token output budget instead of relying on an unknown gateway default. The budget is clamped to the available declared model context. Explicit reasoning-token budgets receive at least 1024 additional answer tokens when context permits. Provider finish reasons are preserved; a length-limited response is rejected before patch preview, even if partial text parses as valid JSON. The app explains the output limit instead of reporting an unexplained empty proposal.

121 focused checks passed across AI actions, patch service, Code chat, OpenAI-compatible adapters and runtime protocol/liveness (`.local/rc84-ai-unit.log`). Full production package command passed, including all repository type checks.

Live diagnostic metadata now includes provider finish reason, completion/reasoning token counts and answer character count, without storing prompt text, credentials or model reasoning in transport diagnostics. The actual fixture context and proposed patch remain separate review attachments.

Installer: `release/manual-engineering-rc84-final/SXCLAW-0.1.0-rc.manual.84-x64-unsigned.exe`, 211217050 bytes.

SHA-256: `F1A7D8EDDD4571D1DD2FBD7F9C05A2974FA45551092C833EE77EB64A03EF3C2A`.

Packaged main/extension-host and all renderer files match built output (`rc84-artifact.json`).

The concurrent-edit packaged test passed. Checkout initially failed during disposable-folder cleanup with Windows `EPERM`; cleanup now validates the absolute fixture parent and retries transient locks. The complete checkout workflow passed on rerun (`rc84-checkout-recheck.json`, 1/1): baseline failed tests, reviewed multi-file apply, passing project tests, dirty-buffer undo refusal, complete undo, baseline failures restored. The original cleanup failure is retained in `rc84-ai-acceptance.json`.

Installed version/profile, saved Full motion, selected Numes model and composer layout passed (`rc84-installed.json`, `rc84-installed-geometry.json`, `rc84-installed.png`). The verified runtime replacement preserves `SXCLAW-before-rc84` for rollback and leaves the user profile intact. The app was reopened normally after verification.

Live Numes coding passed with the endpoint-supported Reasoning Off setting: the real model proposed a repair, Changes reviewed/applied it, and all eight project tests passed. The fixture tests were unchanged. See `rc84-live-reasoning-off.json` (1/1, 51.7 seconds) and `rc84-live-project/` for preserved project files. The successful stream returned 1564 answer characters / 501 completion tokens, zero reasoning tokens, and finish reason `stop`; it completed in 15.84 seconds after one rate-limit retry. This qualifies this sample, not arbitrary AI coding quality.

Default reasoning was separately tested and failed: two HTTP 429 responses followed by an active 352.8-second stream consumed all 8192 tokens as reasoning, ending with `length`. The app correctly returned `E-AI-OUTPUT-LIMIT` without applying a patch. The live endpoint metadata declares default effort `high`, optional reasoning, and support for `none`, `low`, `medium`, `high`, `max`; see `rc84-numes-capabilities.json`. Numes documents these controls at https://numes.ai/docs/features/reasoning.

The verified Numes capability override and Reasoning Off were saved in the actual installed app. Both the main composer and IDE dock retained the selected model and reasoning setting across restart (`rc84-numes-configured.json`, `rc84-ide-configured.json`). No API key was exposed or changed. The temporary qualification workspace was closed afterward.

Universal VSIX/Node host compatibility, full native designers/workload parity and stable real Android/Flutter preview remain open. No zero-pending or universal replacement claim is made.
