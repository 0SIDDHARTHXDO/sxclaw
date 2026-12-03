# Session AH — Automation user guide (current supported scope)

Open the production **Computer** workspace for device/skills/schedules and **AI Agent** for interactive requests. These are not the fixture-shell `/automations` screens.

## Interactive tasks

State a bounded goal and review the selected model/context. Tool actions use the shared approval system. Only the originating managed window can answer its approval. Deny performs no authorized action; closing/navigating/switching the owner cancels pending approval. Desktop control additionally requires enabling Computer Use and task consent. Stop can cancel even while consent is pending.

Do not grant blanket access to passwords, payments, account settings, arbitrary deletion or unrelated applications. OS secure-desktop/UAC/CAPTCHA protections must not be bypassed. The current Windows host still requires deeper security/real-task acceptance; do not infer universal application support.

## Schedules

Choose interval, one-time or six-field minute-precision cron (seconds field `0`) and an explicit timezone. Validate the preview. Select an exact verified provider/model. Automatic or legacy model-only routing is allowed only when one configured provider matches; ambiguous choices fail rather than switch silently.

A run records status/history. Cancel covers active runs and retry backoff; drain cancels queued retries. A terminal cancelled record does not prove an arbitrary uncooperative third-party process stopped—inspect actual activity. Scheduled chat currently has no arbitrary tool definitions, so scheduled text generation is not full unattended computer automation.

## Results

A custom model claim is not proof. The verifier now rejects empty expected file contents and absent/unchanged screen evidence. A screen change is weak evidence, not proof every business goal completed. Review actual artifacts, outputs and failed/skipped steps.

Current test receipts and limitations: `SESSION_AH_AUTOMATION_AUDIT.md` and `SESSION_AH_MASTER_CAPABILITY_MATRIX.json`. No install, publish or consequential external action is implied by this guide.
