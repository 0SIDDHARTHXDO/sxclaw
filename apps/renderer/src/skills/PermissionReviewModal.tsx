// Permission Review modal (PRD §11.5 install flow, §13.26 at 520 px). Shows the skill's identity
// (name / publisher / verification), a plain-language "This skill can" list with a residency glyph,
// network destinations by domain, and "Enable in" workspace checkboxes; Install is primary. An
// invalid-signature state replaces the body with the refusal copy + Show details. During install a
// three-phase tick bar runs (Downloading / Verifying signature / Unpacking) before seating.
import { ShieldCheck, ShieldAlert, Check } from 'lucide-react'
import { Modal } from '../primitives/Modal'
import { Button } from '../primitives/Button'
import { Checkbox } from '../primitives/Checkbox'
import { ResidencyGlyph } from '../aperture/ResidencyGlyph'
import { CLASS_ICON } from './CapabilityRow'
import {
  type Skill, permissionReviewItems, skillResidencyGlyph, SKILL_RESIDENCY_LABEL,
  INSTALL_PHASES, INSTALL_PHASE_LABEL, SKILL_ERROR_INVALID_SIGNATURE, SKILL_SOURCE_LABEL,
} from './skillsModel'

export interface WorkspaceRef { id: string; name: string }
export interface PermissionReviewModalProps {
  open: boolean
  skill: Skill | null
  workspaces: WorkspaceRef[]
  enabledWorkspaceIds: readonly string[]
  signatureError?: boolean
  installing?: boolean
  installPhaseIndex?: number
  onToggleWorkspace?: (id: string, next: boolean) => void
  onShowDetails?: () => void
  onClose: () => void
  onInstall?: () => void
}

// @APPEND-REVIEW-BODY
export function PermissionReviewModal(props: PermissionReviewModalProps): React.JSX.Element | null {
  const { open, skill, workspaces, enabledWorkspaceIds, signatureError = false } = props
  const { installing = false, installPhaseIndex = 0, onToggleWorkspace, onShowDetails, onClose, onInstall } = props
  if (!skill) return null
  const ClassGlyph = CLASS_ICON[skill.className]
  const items = permissionReviewItems(skill)
  const domains = skill.networkDomains ?? []

  const footer = signatureError ? (
    <Button data-modal-cancel variant="secondary" onClick={onClose}>Close</Button>
  ) : (
    <>
      <Button data-modal-cancel variant="secondary" onClick={onClose}>Cancel</Button>
      <Button data-modal-primary variant="primary" onClick={onInstall} loading={installing}>Install</Button>
    </>
  )

  return (
    <Modal open={open} onClose={onClose} title="Review permissions" size="m" role="dialog" footer={footer}>
      {signatureError ? (
        <div className="ap-skills-review-error">
          <ShieldAlert size={16} aria-hidden />
          <div>
            <p style={{ margin: 0 }}>{SKILL_ERROR_INVALID_SIGNATURE}</p>
            <Button variant="ghost" size="s" onClick={onShowDetails}>Show details</Button>
          </div>
        </div>
      ) : (
        <div className="ap-skills-review">
          {/* @APPEND-REVIEW-CONTENT */}
          <div className="ap-skills-review-identity">
            <span className="ap-skills-review-socket"><ClassGlyph size={20} aria-hidden /></span>
            <div className="ap-skills-review-idtext">
              <span className="ap-skills-review-name">{skill.name}</span>
              <span className="ap-skills-review-pub">
                {skill.publisher} · {SKILL_SOURCE_LABEL[skill.source]}
                {skill.verified ? <span className="ap-skills-review-verified"><ShieldCheck size={12} aria-hidden /> Verified</span> : null}
              </span>
            </div>
          </div>

          <section>
            <p className="ap-skills-review-section-title">This skill can</p>
            <ul className="ap-skills-permlist">
              {items.map((it) => {
                const Glyph = CLASS_ICON.custom
                return (
                  <li key={it.permission} className="ap-skills-permrow">
                    <span className="ap-skills-permrow-glyph"><Glyph size={14} aria-hidden /></span>
                    <div>
                      <div className="ap-skills-permrow-label">{it.label}</div>
                      <div className="ap-skills-permrow-note">{it.tooltip}</div>
                    </div>
                  </li>
                )
              })}
            </ul>
            <p className="ap-skills-review-pub" style={{ marginTop: 8 }}>
              <ResidencyGlyph residency={skillResidencyGlyph(skill.residency)} size={12} label={SKILL_RESIDENCY_LABEL[skill.residency]} />
              {SKILL_RESIDENCY_LABEL[skill.residency]}
            </p>
          </section>

          {domains.length > 0 ? (
            <section>
              <p className="ap-skills-review-section-title">Network destinations</p>
              <ul className="ap-skills-review-domains">
                {domains.map((d) => <li key={d} className="ap-skills-review-domain">{d}</li>)}
              </ul>
            </section>
          ) : null}

          <section>
            <p className="ap-skills-review-section-title">Enable in</p>
            <div className="ap-skills-review-workspaces">
              {workspaces.map((w) => (
                <Checkbox
                  key={w.id}
                  checked={enabledWorkspaceIds.includes(w.id)}
                  label={w.name}
                  onChange={(next) => onToggleWorkspace?.(w.id, next)}
                />
              ))}
            </div>
          </section>

          {installing ? (
            <div className="ap-skills-install">
              <div className="ap-skills-install-phases">
                {INSTALL_PHASES.map((ph, i) => (
                  <span key={ph} className={`ap-skills-install-phase${i < installPhaseIndex ? ' is-done' : i === installPhaseIndex ? ' is-active' : ''}`}>
                    {i < installPhaseIndex ? <Check size={12} aria-hidden /> : null}{INSTALL_PHASE_LABEL[ph]}
                  </span>
                ))}
              </div>
            </div>
          ) : null}

        </div>
      )}
    </Modal>
  )
}

