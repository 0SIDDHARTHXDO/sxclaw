// Role defaults (PRD §11.6): the "Model Selector" strip — one card per role (Reasoning, Vision,
// Embeddings) naming the model that role resolves to. Reasoning additionally carries a fallback
// chain (up to MAX_FALLBACKS): primary → then A → then B, each link reorderable and removable, with
// an "Add fallback" control while under the cap. Interactive but stateless: it never mutates a
// RoleDefault itself — every edit is computed with the model helpers and handed back via onChange.
import { ArrowRight, ChevronUp, ChevronDown, X, Brain, Eye, Boxes } from 'lucide-react'
import { Select } from '../primitives/Select'
import { IconButton } from '../primitives/IconButton'
import {
  type RoleDefault, type RoleKind, type ModelEntry,
  ROLE_ORDER, ROLE_LABEL, ROLE_HINT,
  canAddFallback, addFallback, removeFallback, reorderFallback, fallbackChainLabel,
} from './modelsModel'

const ROLE_ICON: Record<RoleKind, React.ComponentType<{ size?: number }>> = {
  reasoning: Brain, vision: Eye, embeddings: Boxes,
}

export interface RoleDefaultsProps {
  roles: readonly RoleDefault[]
  models: readonly ModelEntry[]
  onChange?: (updated: RoleDefault) => void
}

function RoleCard(props: {
  rd: RoleDefault
  models: readonly ModelEntry[]
  nameOf: (id: string) => string
  onChange: ((updated: RoleDefault) => void) | undefined
}): React.JSX.Element {
  const { rd, models, nameOf, onChange } = props
  const Icon = ROLE_ICON[rd.role]
  const isReasoning = rd.role === 'reasoning'
  const primaryOptions = models.map((m) => ({ value: m.id, label: m.name }))
  const addOptions = models
    .filter((m) => m.id !== rd.primaryModelId && !rd.fallbackModelIds.includes(m.id))
    .map((m) => ({ value: m.id, label: m.name }))
  const pick = (v: string | string[]): string => (Array.isArray(v) ? v[0] ?? '' : v)

  return (
    <div className="ap-role-card" aria-label={fallbackChainLabel(rd, nameOf)}>
      <div className="ap-role-head">
        <Icon size={13} aria-hidden />
        <span className="ap-role-label t-label-m">{ROLE_LABEL[rd.role]}</span>
        <span className="ap-role-hint t-mono-xs">{ROLE_HINT[rd.role]}</span>
      </div>
      <div className="ap-role-body">
        <Select
          variant="toolbar"
          toolbarLabel={`${ROLE_LABEL[rd.role]} model`}
          placeholder="Choose model"
          options={primaryOptions}
          value={rd.primaryModelId ?? ''}
          onChange={(v) => onChange?.({ ...rd, primaryModelId: pick(v) || null })}
          className="ap-role-primary"
        />
        {isReasoning && rd.fallbackModelIds.map((id, i) => (
          <span key={id} className="ap-role-fallback">
            <ArrowRight size={11} aria-hidden className="ap-role-arrow" />
            <span className="ap-role-fallback-name t-body-s">{nameOf(id)}</span>
            <span className="ap-role-fallback-ctl">
              <IconButton label={`Move ${nameOf(id)} earlier`} icon={<ChevronUp size={12} />} size="xs"
                variant="ghost" disabled={i === 0}
                onClick={() => onChange?.(reorderFallback(rd, i, -1))} />
              <IconButton label={`Move ${nameOf(id)} later`} icon={<ChevronDown size={12} />} size="xs"
                variant="ghost" disabled={i === rd.fallbackModelIds.length - 1}
                onClick={() => onChange?.(reorderFallback(rd, i, 1))} />
              <IconButton label={`Remove ${nameOf(id)} from fallbacks`} icon={<X size={12} />} size="xs"
                variant="ghost" onClick={() => onChange?.(removeFallback(rd, id))} />
            </span>
          </span>
        ))}
        {isReasoning && canAddFallback(rd) && addOptions.length > 0 ? (
          <Select
            variant="toolbar"
            toolbarLabel="Add fallback model"
            placeholder="＋ Fallback"
            options={addOptions}
            value=""
            onChange={(v) => { const id = pick(v); if (id) onChange?.(addFallback(rd, id)) }}
            className="ap-role-add-fallback"
          />
        ) : null}
      </div>
    </div>
  )
}

export function RoleDefaults(props: RoleDefaultsProps): React.JSX.Element {
  const { roles, models, onChange } = props
  const nameOf = (id: string): string => models.find((m) => m.id === id)?.name ?? id
  const byRole = (role: RoleKind): RoleDefault =>
    roles.find((r) => r.role === role) ?? { role, primaryModelId: null, fallbackModelIds: [] }
  return (
    <div className="ap-role-defaults" role="group" aria-label="Model selector — role defaults">
      {ROLE_ORDER.map((role) => (
        <RoleCard key={role} rd={byRole(role)} models={models} nameOf={nameOf} onChange={onChange} />
      ))}
    </div>
  )
}
