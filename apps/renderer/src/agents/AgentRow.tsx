// Agent list row (PRD §11.7): a 52 px two-line profile row — a 24 px mark square (up to two
// letters), the name with a built-in tag, the description, then a meta line carrying the default
// mode chip, the model chip (amber when the model was removed), the allowed capability-class
// glyphs (≤6), and workspace tint dots. Presentational; the screen owns selection + open state.
import { CLASS_ICON } from '../skills/CapabilityRow'
import {
  type AgentProfile, modeChipLabel, modelChipState, capabilityClassGlyphs,
  agentRowAccessibleLabel, markFromName,
} from './agentsModel'

export interface AgentRowModelRef { id: string; name: string }

export interface AgentRowProps {
  profile: AgentProfile
  models: readonly AgentRowModelRef[]
  selected?: boolean
  /** Small workspace tint dots (colour tokens/values); the screen supplies them. */
  workspaceTints?: readonly string[]
  onSelect?: () => void
  onOpen?: () => void
}

export function AgentRow(props: AgentRowProps): React.JSX.Element {
  const { profile, models, selected = false, workspaceTints = [], onSelect, onOpen } = props
  const model = modelChipState(profile.modelId, models)
  const glyphs = capabilityClassGlyphs(profile)
  const mark = (profile.mark || markFromName(profile.name)).slice(0, 2)

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Enter') { e.preventDefault(); onOpen?.() }
  }

  return (
    <div
      role="listitem"
      tabIndex={0}
      className={`ap-agent-row${selected ? ' is-selected' : ''}`}
      aria-label={agentRowAccessibleLabel(profile, models)}
      onClick={onSelect}
      onDoubleClick={onOpen}
      onKeyDown={onKeyDown}
    >
      <span className="ap-agent-mark" aria-hidden>{mark}</span>
      {/* @APPEND-AGENTROW */}
      <span className="ap-agent-main">
        <span className="ap-agent-row-line1">
          <span className="ap-agent-name t-label-m">{profile.name || 'Untitled agent'}</span>
          {profile.builtIn ? <span className="ap-agent-tag t-mono-xs">Built-in</span> : null}
          <span className="ap-agent-desc t-body-s">{profile.description}</span>
        </span>
        <span className="ap-agent-row-line2">
          <span className="ap-agent-chip t-mono-xs">{modeChipLabel(profile.defaultMode)}</span>
          <span className={`ap-agent-chip t-mono-xs${model.available ? '' : ' is-unavailable'}`}>
            {model.label}
          </span>
          {glyphs.length > 0 ? (
            <span className="ap-agent-caps" aria-hidden>
              {glyphs.map((c) => {
                const Glyph = CLASS_ICON[c]
                return <span key={c} className="ap-agent-cap-glyph"><Glyph size={13} /></span>
              })}
            </span>
          ) : null}
          {workspaceTints.length > 0 ? (
            <span className="ap-agent-tints" aria-hidden>
              {workspaceTints.slice(0, 4).map((t, i) => (
                <span key={i} className="ap-agent-tint-dot" style={{ background: t }} />
              ))}
            </span>
          ) : null}
        </span>
      </span>
    </div>
  )
}
