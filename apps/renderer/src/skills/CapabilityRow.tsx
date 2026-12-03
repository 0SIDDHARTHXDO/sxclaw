// Capability Row (PRD §13.25): a 52 px two-line skill module — a 32×32 socket with the class
// glyph and a right-edge Power Rail, name + version, description (or the Updates-tab new-permission
// note / a load-failure line), permission marks, residency, source, usage, and a control (a
// per-workspace Toggle, or an Install / Update button). Presentational; state is owned by the screen.
import type { LucideIcon } from 'lucide-react'
import {
  Folder, FileText, Sheet, Globe, Mail, Calendar, Terminal, AppWindow, Image, BarChart3, Plug,
  Sparkles, FileSearch, FilePen, Wifi, MousePointerClick, Send, CircleAlert,
} from 'lucide-react'
import { Toggle } from '../primitives/Toggle'
import { Button } from '../primitives/Button'
import { ResidencyGlyph } from '../aperture/ResidencyGlyph'
import {
  type Skill, type SkillTab, type SkillPermission, type CapabilityClass,
  skillControlKind, powerRailTicks, permissionMarks, skillVersionLabel, usageLabel,
  skillRowAccessibleName, toggleAccessibleName, updatePermissionNote, skillResidencyGlyph,
  SKILL_SOURCE_LABEL, SKILL_PERMISSION_LABEL, SKILL_ERROR_FAILED_TO_LOAD, SKILL_RESIDENCY_LABEL,
} from './skillsModel'

/** Capability-class glyphs (§13.23); one per class, mapped to Lucide icons. */
export const CLASS_ICON: Record<CapabilityClass, LucideIcon> = {
  files: Folder, documents: FileText, spreadsheets: Sheet, browser: Globe, email: Mail,
  calendar: Calendar, code: Terminal, system: AppWindow, media: Image, data: BarChart3,
  integrations: Plug, custom: Sparkles,
}
const PERMISSION_ICON: Record<SkillPermission, LucideIcon> = {
  'read-files': FileSearch, 'write-files': FilePen, 'network': Wifi,
  'computer-control': MousePointerClick, 'sends-messages': Send,
}

export interface CapabilityRowProps {
  skill: Skill
  tab: SkillTab
  workspaceName: string
  selected?: boolean
  /** One roving tab stop supplied by SkillsScreen; standalone callers keep tab access. */
  tabIndex?: number
  seating?: boolean
  usageHidden?: boolean
  sourceHidden?: boolean
  onSelect?: () => void
  onFocus?: () => void
  onToggle?: (next: boolean) => void
  onInstall?: () => void
  onUpdate?: () => void
}

/** The Power Rail: three ticks, bottom→top fill order (§13.25). aria-hidden — the row name carries state. */
function PowerRail({ skill }: { skill: Skill }): React.JSX.Element {
  const ticks = powerRailTicks(skill)
  return (
    <span className="ap-skills-rail" aria-hidden="true">
      {ticks.map((t, i) => (
        <span key={i} className={`ap-skills-rail-tick${t === 'ready' ? ' is-ready' : t === 'dim' ? ' is-dim' : t === 'failed' ? ' is-failed' : ''}`} />
      ))}
    </span>
  )
}

export function CapabilityRow(props: CapabilityRowProps): React.JSX.Element {
  const { skill, tab, workspaceName, selected = false, tabIndex, seating = false, usageHidden = false, sourceHidden = false } = props
  const { onSelect, onFocus, onToggle, onInstall, onUpdate } = props
  const ClassGlyph = CLASS_ICON[skill.className]
  const control = skillControlKind(skill, tab)
  const marks = permissionMarks(skill)
  const permWant = tab === 'updates' ? updatePermissionNote(skill) : null

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    // The screen owns list navigation and Ctrl+Enter. Keep this row's standalone
    // Enter/Space affordances from bubbling and double-firing screen actions.
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); onSelect?.() }
    else if (e.key === ' ' && control === 'toggle' && skill.installed) { e.preventDefault(); e.stopPropagation(); onToggle?.(!skill.enabledHere) }
  }

  return (
    <div
      role="row"
      tabIndex={tabIndex ?? 0}
      data-skill-id={skill.id}
      className={`ap-skills-row${selected ? ' is-selected' : ''}${skill.enabledHere ? ' is-enabled' : ''}`}
      aria-label={skillRowAccessibleName(skill)}
      onClick={onSelect}
      onFocus={onFocus}
      onKeyDown={onKeyDown}
    >
      <span className="ap-skills-socket-cluster">
        <span className={`ap-skills-socket${seating ? ' is-seating' : ''}`}>
          <span className="ap-skills-socket-glyph"><ClassGlyph size={16} aria-hidden /></span>
        </span>
        <PowerRail skill={skill} />
      </span>
      {/* @APPEND-ROW-LINES */}
      <span className="ap-skills-lines">
        <span className="ap-skills-name-line">
          <span className="ap-skills-name">{skill.name}</span>
          <span className="ap-skills-version">{skillVersionLabel(skill.version)}</span>
        </span>
        {skill.failedToLoad ? (
          <span className="ap-skills-loadfail"><CircleAlert size={12} aria-hidden />{SKILL_ERROR_FAILED_TO_LOAD}</span>
        ) : permWant ? (
          <span className="ap-skills-permwant">{permWant}</span>
        ) : (
          <span className="ap-skills-desc">{skill.description}</span>
        )}
      </span>

      <span className="ap-skills-marks">
        {marks.map((p) => {
          const MarkGlyph = PERMISSION_ICON[p]
          return <span key={p} className="ap-skills-mark" title={SKILL_PERMISSION_LABEL[p]}><MarkGlyph size={12} aria-hidden /></span>
        })}
      </span>

      <span className="ap-skills-residency">
        <ResidencyGlyph residency={skillResidencyGlyph(skill.residency)} size={12} label={SKILL_RESIDENCY_LABEL[skill.residency]} />
      </span>

      <span className="ap-skills-source">{sourceHidden ? '' : SKILL_SOURCE_LABEL[skill.source]}</span>

      <span className="ap-skills-usage">{usageHidden ? '' : usageLabel(skill.runsLast30Days)}</span>

      <span className="ap-skills-control" onClick={(e) => e.stopPropagation()}>
        {control === 'install' ? (
          <Button variant="primary" size="s" onClick={onInstall}>Install</Button>
        ) : control === 'update' ? (
          <Button variant="primary" size="s" onClick={onUpdate}>Update</Button>
        ) : (
          <Toggle
            checked={skill.enabledHere}
            aria-label={toggleAccessibleName(skill, workspaceName)}
            onChange={(next) => onToggle?.(next)}
          />
        )}
      </span>

    </div>
  )
}

