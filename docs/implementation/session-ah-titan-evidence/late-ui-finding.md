# AH late scheduler UI finding — rc1 superseded for final UI acceptance

After rc1 full source185/9skip and packaged104/104 passed, an additional real UI journey opened Add task. It exposed a genuine missing production stylesheet: `.schedule-modal-backdrop`, `.schedule-dialog` and history/form classes had no styles and rendered as raw in-flow controls. The new select's implicit label also did not resolve as the exact accessible name `Model`.

Before evidence: `ui-acceptance.log`, `ui-acceptance.json`, `ui-acceptance-results/.../test-failed-1.png` and trace.

Repair: production `styles.css` adds a bounded viewport modal, graphite form hierarchy, keyboard focus rings, responsive columns, buttons and history styling; `PanelContent.tsx` gives the model select an explicit localized accessible name. Existing cron validation and save behavior remain unchanged.

This source change invalidates rc1 as the final candidate. Its passing receipts remain valid for that snapshot, not the new UI. Build-06 and UI attempt02 are in progress; a new source freeze/package and current gates are required. No baseline was approved or failed assertion removed.
