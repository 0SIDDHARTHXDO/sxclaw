// Estimate preview (PRD §9.3, §13.5 sub-component). A 28 px row 8 px below the Composer
// shell that appears 600 ms after a typing pause once the runtime returns an estimate:
// the "Likely uses" lead-in, up to five capability glyphs with their names, and an
// "About N steps" phrase. Fades in 220 ms (y4→0); renders nothing without an estimate.
// The parent owns the debounce/visibility; this is the presentation only. Copy comes from
// estimateModel (estimatePreviewCapabilities / CAPABILITY_LABEL / estimateStepsPhrase) and
// composerModel (ESTIMATE_PREVIEW_LEAD); the whole row carries the full estimateAriaLabel.
import { FolderOpen, Globe, Table2, Mail, SquareTerminal, type LucideIcon } from 'lucide-react'
import {
  estimatePreviewCapabilities,
  estimateStepsPhrase,
  estimateAriaLabel,
  CAPABILITY_LABEL,
  type CapabilityClass,
  type Estimate,
} from './estimateModel'
import { ESTIMATE_PREVIEW_LEAD } from './composerModel'

export interface EstimatePreviewProps {
  /** The estimate to show; null (or absent) renders nothing. */
  estimate: Estimate | null
  className?: string
}

// One lucide mark per capability class (no brand logos; §9.3 capability glyphs).
const CAPABILITY_GLYPH: Record<CapabilityClass, LucideIcon> = {
  files: FolderOpen,
  browser: Globe,
  spreadsheet: Table2,
  email: Mail,
  terminal: SquareTerminal,
}

export function EstimatePreview({ estimate, className }: EstimatePreviewProps): React.JSX.Element | null {
  if (!estimate) return null
  const caps = estimatePreviewCapabilities(estimate)
  return (
    <div className={`ap-estimate${className ? ` ${className}` : ''}`} role="note" aria-label={estimateAriaLabel(estimate)}>
      <span className="ap-estimate-lead" aria-hidden="true">
        {ESTIMATE_PREVIEW_LEAD}
      </span>
      <span className="ap-estimate-caps" aria-hidden="true">
        {caps.map((c) => {
          const Icon = CAPABILITY_GLYPH[c]
          return (
            <span key={c} className="ap-estimate-cap" data-capability={c}>
              <Icon size={13} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
              <span className="ap-estimate-cap-name">{CAPABILITY_LABEL[c]}</span>
            </span>
          )
        })}
      </span>
      <span className="ap-estimate-steps" aria-hidden="true">
        {estimateStepsPhrase(estimate)}
      </span>
    </div>
  )
}
