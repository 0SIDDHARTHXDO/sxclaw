// Agent capability tree (PRD §11.7 Capabilities): tri-state class checkboxes that expand to the
// individual skills in each class. A class is on/off/mixed over its skills (mixed renders
// aria-checked="mixed"); toggling a class fills or clears it, toggling a skill flips one. Purely
// controlled — the profile + handlers come from the editor; expand/collapse is local view state.
import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { CLASS_ICON } from '../skills/CapabilityRow'
import { Checkbox } from '../primitives/Checkbox'
import { CAPABILITY_CLASS_LABEL, type CapabilityClass } from '../skills/skillsModel'
import {
  type AgentProfile, populatedClasses, skillsInClass, classTriState,
} from './agentsModel'

export interface AgentCapabilityTreeProps {
  profile: AgentProfile
  disabled?: boolean
  onToggleClass: (className: CapabilityClass) => void
  onToggleSkill: (skillId: string) => void
}

export function AgentCapabilityTree(props: AgentCapabilityTreeProps): React.JSX.Element {
  const { profile, disabled = false, onToggleClass, onToggleSkill } = props
  const [expanded, setExpanded] = useState<ReadonlySet<CapabilityClass>>(new Set())
  const classes = populatedClasses()

  const toggleExpand = (c: CapabilityClass): void =>
    setExpanded((s) => { const n = new Set(s); if (n.has(c)) n.delete(c); else n.add(c); return n })

  return (
    <ul className="ap-cap-tree" role="list">
      {/* @APPEND-CAPTREE */}
      {classes.map((c) => {
        const Glyph = CLASS_ICON[c]
        const tri = classTriState(profile, c)
        const skills = skillsInClass(c)
        const on = skills.filter((s) => profile.allowedSkillIds.includes(s.id)).length
        const isOpen = expanded.has(c)
        return (
          <li key={c} className="ap-cap-node">
            <div className="ap-cap-class">
              <button
                type="button"
                className={`ap-cap-expand${isOpen ? ' is-open' : ''}`}
                aria-expanded={isOpen}
                aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${CAPABILITY_CLASS_LABEL[c]}`}
                onClick={() => toggleExpand(c)}
              >
                <ChevronRight size={14} aria-hidden />
              </button>
              <Checkbox
                checked={tri === 'on'}
                indeterminate={tri === 'mixed'}
                disabled={disabled}
                aria-label={CAPABILITY_CLASS_LABEL[c]}
                onChange={() => onToggleClass(c)}
              />
              <span className="ap-cap-class-glyph" aria-hidden><Glyph size={15} /></span>
              <span className="ap-cap-class-label t-body-s">{CAPABILITY_CLASS_LABEL[c]}</span>
              <span className="ap-cap-class-count t-mono-xs">{on} of {skills.length}</span>
            </div>
            {isOpen ? (
              <ul className="ap-cap-skills" role="list">
                {skills.map((s) => (
                  <li key={s.id} className="ap-cap-skill">
                    <Checkbox
                      checked={profile.allowedSkillIds.includes(s.id)}
                      disabled={disabled}
                      label={s.name}
                      onChange={() => onToggleSkill(s.id)}
                    />
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}
