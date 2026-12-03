# SXCLAW — Field Pilot Test Plan

**AH correction, 2026-11-07: pilot entry criteria are NOT satisfied.** The old rc5 package predates current safety fixes. Full-product Voice/Automation, account separation and approval ownership require further acceptance. This plan grants no permission to distribute, install or collect diagnostics.

## Entry criteria

- [ ] Close reproduced safety defects and unresolved critical boundary findings.
- [ ] Define the exact verified subset and excluded capabilities.
- [ ] Build/test a new artifact containing fixes, with reproducible identity receipts.
- [ ] Test installation separately in an authorized disposable environment, if an installer is proposed.
- [ ] Confirm publisher trust and required notices; never bypass security warnings.
- [ ] Obtain explicit approval for recipients, channel and optional diagnostics.

## Controlled acceptance plan

Use disposable profiles/projects, fake test tokens and loopback provider fixtures first. Test source save/reject/approve, cancellation, persistence, supported compiler/debugger paths and compatible extension activation. Voice tests must distinguish synthetic input, physical microphone, recognition, TTS and actual end-to-end conversation. No physical audio or private files should be uploaded without informed authorization.

A recipient may configure a personal provider only by their own explicit choice after understanding what context/audio is transmitted. Keys must never be requested in a ticket or log. Shared OS profiles are not proven to isolate multiple application accounts.

## Feedback

Use `SXCLAW_RELEASE_FEEDBACK_TEMPLATE.md`. Collect only the minimum personally reviewed excerpt, with separate consent. Do not promise perfect redaction or absence of telemetry without a complete audit. Uninstall, upgrade and rollback are separate permissions and unverified operations, not mandatory closing steps for a pilot.
