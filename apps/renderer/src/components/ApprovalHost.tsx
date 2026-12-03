import type { PermissionGrantScope, RiskLevel } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { useApprovalStore } from '../approvals/approvalStore'
import { ApprovalDialog } from './ApprovalDialog'
import { BatchApprovalDialog } from './BatchApprovalDialog'

type LocalizedText = Record<keyof typeof en, string>

/**
 * The always-mounted consent host (App shell). It renders exactly ONE dialog at a
 * time — the single request wins when both queues hold an item — so a prompt raised
 * from ANY surface (agent turn, CODE, an install from Settings) is always
 * answerable and two modal backdrops can never stack.
 */
export function ApprovalHost({ text }: { text: LocalizedText }): React.JSX.Element | null {
  const approvalRequest = useApprovalStore((state) => state.approvalQueue[0] ?? null)
  const batchApprovalRequest = useApprovalStore((state) => state.batchQueue[0] ?? null)
  const respondToApproval = useApprovalStore((state) => state.respondToApproval)
  const respondToBatch = useApprovalStore((state) => state.respondToBatch)

  const approvalLabels = {
    eyebrow: text.approvalEyebrow,
    approve: text.approvalApprove,
    deny: text.approvalDeny,
    paths: text.approvalPaths,
    scopes: text.approvalScopes,
    preview: text.approvalPreview,
    risk: text.approvalRisk,
    risks: {
      low: text.approvalRiskLow,
      medium: text.approvalRiskMedium,
      high: text.approvalRiskHigh,
      destructive: text.approvalRiskDestructive
    } satisfies Record<RiskLevel, string>,
    reach: text.approvalReach,
    expires: text.approvalExpires,
    remember: text.approvalRemember,
    rememberHint: text.approvalRememberHint,
    scopeOnce: text.approvalScopeOnce,
    scopeTask: text.approvalScopeTask,
    scopeWorkspace: text.approvalScopeWorkspace,
    scopeGlobal: text.approvalScopeGlobal
  }

  // §30.2 grouped approval: the same labels plus the batch-only wording.
  const batchApprovalLabels = {
    ...approvalLabels,
    eyebrow: text.approvalBatchEyebrow,
    approve: text.approvalBatchApprove,
    deny: text.approvalBatchDeny,
    batchIntro: text.approvalBatchIntro,
    batchItems: text.approvalBatchItems,
    batchChecked: text.approvalBatchChecked
  }

  if (approvalRequest !== null) {
    return (
      <ApprovalDialog
        request={approvalRequest}
        labels={approvalLabels}
        onApprove={(grantScope: PermissionGrantScope | null) => void respondToApproval(true, grantScope)}
        onDeny={() => void respondToApproval(false)}
      />
    )
  }
  if (batchApprovalRequest !== null) {
    return (
      <BatchApprovalDialog
        request={batchApprovalRequest}
        labels={batchApprovalLabels}
        onApprove={(approvedItemIds, grantScope) => void respondToBatch(approvedItemIds, grantScope)}
        onDeny={() => void respondToBatch([])}
      />
    )
  }
  return null
}
