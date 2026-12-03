// Re-export of the shared quiet-hours predicate (§33.3). The maths moved to
// @openassist/shared-contracts so MAIN (the schedule notifier) and the renderer
// (shell ladder, StatusStrip, CODE notifier) share ONE copy and can never drift.
// This thin re-export keeps every existing renderer import (`from './quiet-hours'`
// / `from '../quiet-hours'`) pointing at that single source without churn.
export { inQuietHours } from '@openassist/shared-contracts'
