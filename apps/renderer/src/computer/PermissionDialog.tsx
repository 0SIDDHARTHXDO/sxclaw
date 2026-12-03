// Permission dialog (PRD §13.18, second half — "first use of a capability in a workspace"). A
// size-s Modal (§13.26): a 24 px capability glyph carrying its residency glyph, the question title
// ("Allow SXCLAW to use Browser in Research?"), a short list of what the grant permits, and three
// buttons — Don't allow, Allow once (this run), Allow in <workspace> (primary). Esc / the scrim /
// the close button all mean "Don't allow for this run" (routed through the Modal's onClose). Purely
// presentational: the caller owns the capability-grant store; here we render the decision surface.
import { Check, FolderOpen, Globe, Mail, SquareTerminal, Table2, type LucideIcon } from 'lucide-react'
import { Button, Modal } from '../primitives'
import { ResidencyGlyph, type Residency } from '../aperture'
import {
  ALLOW_ONCE_LABEL,
  CAPABILITY_PERMITS,
  DONT_ALLOW_LABEL,
  allowWorkspaceLabel,
  capabilityResidency,
  permissionTitle,
  type PermissionCapability,
  type PermissionDecision,
} from './permissionModel'
import './computer.css'

/** One Lucide mark per capability class, matching the §9.3 estimate glyphs (no brand logos). */
const CAPABILITY_GLYPH: Record<PermissionCapability, LucideIcon> = {
  files: FolderOpen,
  browser: Globe,
  spreadsheet: Table2,
  email: Mail,
  terminal: SquareTerminal,
}

export interface PermissionDialogProps {
  open: boolean
  /** The capability being requested for the first time in this workspace. */
  capability: PermissionCapability
  /** Workspace name, woven into the title and the primary button. */
  workspaceName: string
  /** Overrides the default residency glyph (defaults to capabilityResidency). */
  residency?: Residency
  /** Overrides the default "what this permits" list. */
  permits?: readonly string[]
  /** Fired with the chosen decision; 'dont-allow' also fires on Esc / scrim / close. */
  onDecide: (decision: PermissionDecision) => void
  className?: string
}

export function PermissionDialog(props: PermissionDialogProps): React.JSX.Element | null {
  const { open, capability, workspaceName, residency, permits, onDecide, className } = props
  const Icon = CAPABILITY_GLYPH[capability]
  const res = residency ?? capabilityResidency(capability)
  const lines = permits ?? CAPABILITY_PERMITS[capability]
  const dontAllow = (): void => onDecide('dont-allow')

  const footer = (
    <>
      <Button variant="secondary" size="l" data-modal-cancel onClick={dontAllow}>
        {DONT_ALLOW_LABEL}
      </Button>
      <Button variant="ghost" size="l" onClick={() => onDecide('allow-once')}>
        {ALLOW_ONCE_LABEL}
      </Button>
      <Button variant="primary" size="l" data-modal-primary onClick={() => onDecide('allow-workspace')}>
        {allowWorkspaceLabel(workspaceName)}
      </Button>
    </>
  )

  return (
    <Modal
      open={open}
      onClose={dontAllow}
      title={permissionTitle(capability, workspaceName)}
      size="s"
      role="dialog"
      footer={footer}
      className={`ap-permission${className ? ` ${className}` : ''}`}
    >
      <div className="ap-permission-hero">
        <span className="ap-permission-glyph" data-residency={res}>
          <Icon size={24} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
          <ResidencyGlyph residency={res} size={12} className="ap-permission-residency" />
        </span>
      </div>
      <ul className="ap-permission-permits">
        {lines.map((line) => (
          <li key={line} className="ap-permission-permit">
            <Check size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
            <span>{line}</span>
          </li>
        ))}
      </ul>
    </Modal>
  )
}

