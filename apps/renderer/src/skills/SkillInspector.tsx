// Skill detail Inspector (PRD §11.5): the right-hand panel for a selected skill, with four tabs —
// About (what it is), Permissions (plain-language list), Settings (parameters from the manifest
// schema), and Usage (run stats). Presentational; the enable Toggle reports up to the screen.
import { useState } from 'react'
import { Tabs } from '../primitives/Tabs'
import { Toggle } from '../primitives/Toggle'
import { ResidencyGlyph } from '../aperture/ResidencyGlyph'
import { CLASS_ICON } from './CapabilityRow'
import {
  type Skill, type SkillInspectorTab, SKILL_INSPECTOR_TABS, SKILL_INSPECTOR_TAB_LABEL,
  CAPABILITY_CLASS_LABEL, SKILL_SOURCE_LABEL, SKILL_RESIDENCY_LABEL, skillResidencyGlyph,
  skillVersionLabel, slashCommandLabel, usageLabel, permissionReviewItems, toggleAccessibleName,
} from './skillsModel'

export interface SkillInspectorProps {
  skill: Skill
  nowMs: number
  workspaceName: string
  onToggle?: (next: boolean) => void
}

function relativeDays(lastUsedMs: number | undefined, nowMs: number): string {
  if (typeof lastUsedMs !== 'number') return 'Never'
  const days = Math.floor((nowMs - lastUsedMs) / 86_400_000)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  return `${days} days ago`
}

// @APPEND-INSPECTOR-BODY
export function SkillInspector(props: SkillInspectorProps): React.JSX.Element {
  const { skill, nowMs, workspaceName, onToggle } = props
  const [tab, setTab] = useState<SkillInspectorTab>('about')
  const ClassGlyph = CLASS_ICON[skill.className]
  const items = permissionReviewItems(skill)

  return (
    <aside className="ap-skills-inspector" aria-label={`${skill.name} details`}>
      <div className="ap-skills-inspector-head">
        <span className="ap-skills-inspector-socket"><ClassGlyph size={20} aria-hidden /></span>
        <div className="ap-skills-inspector-heading">
          <span className="ap-skills-inspector-name">{skill.name}</span>
          <span className="ap-skills-inspector-sub">
            {skillVersionLabel(skill.version)} · {SKILL_SOURCE_LABEL[skill.source]}
          </span>
        </div>
        {skill.installed ? (
          <Toggle checked={skill.enabledHere} aria-label={toggleAccessibleName(skill, workspaceName)} onChange={(next) => onToggle?.(next)} />
        ) : null}
      </div>
      <div className="ap-skills-inspector-tabs">
        <Tabs
          variant="underline"
          value={tab}
          tabs={SKILL_INSPECTOR_TABS.map((t) => ({ id: t, label: SKILL_INSPECTOR_TAB_LABEL[t] }))}
          onChange={(id) => setTab(id as SkillInspectorTab)}
          label={`${skill.name} inspector`}
        />
      </div>
      <div className="ap-skills-inspector-body">
        {/* @APPEND-INSPECTOR-PANES */}
        {tab === 'about' ? (
          <div className="ap-skills-pane">
            <p className="ap-skills-pane-lead">{skill.description}</p>
            <dl className="ap-skills-deflist">
              <div className="ap-skills-defrow"><dt className="ap-skills-defkey">Class</dt><dd className="ap-skills-defval">{CAPABILITY_CLASS_LABEL[skill.className]}</dd></div>
              <div className="ap-skills-defrow"><dt className="ap-skills-defkey">Command</dt><dd className="ap-skills-defval">{slashCommandLabel(skill.slashCommand)}</dd></div>
              <div className="ap-skills-defrow"><dt className="ap-skills-defkey">Version</dt><dd className="ap-skills-defval">{skillVersionLabel(skill.version)}</dd></div>
              <div className="ap-skills-defrow"><dt className="ap-skills-defkey">Publisher</dt><dd className="ap-skills-defval">{skill.publisher}</dd></div>
              <div className="ap-skills-defrow"><dt className="ap-skills-defkey">Source</dt><dd className="ap-skills-defval">{SKILL_SOURCE_LABEL[skill.source]}</dd></div>
              <div className="ap-skills-defrow">
                <dt className="ap-skills-defkey">Residency</dt>
                <dd className="ap-skills-defval">
                  <ResidencyGlyph residency={skillResidencyGlyph(skill.residency)} size={12} label={SKILL_RESIDENCY_LABEL[skill.residency]} />
                  {SKILL_RESIDENCY_LABEL[skill.residency]}
                </dd>
              </div>
            </dl>
          </div>
        ) : tab === 'permissions' ? (
          <div className="ap-skills-pane">
            <p className="ap-skills-pane-lead">What this skill is allowed to do.</p>
            <ul className="ap-skills-permlist">
              {items.length === 0 ? <li className="ap-skills-permrow-note">Requests no permissions.</li> : items.map((it) => (
                <li key={it.permission} className="ap-skills-permrow">
                  <span className="ap-skills-permrow-glyph"><ClassGlyph size={14} aria-hidden /></span>
                  <div>
                    <div className="ap-skills-permrow-label">{it.label}</div>
                    <div className="ap-skills-permrow-note">{it.tooltip}</div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : tab === 'settings' ? (
          <div className="ap-skills-pane">
            <p className="ap-skills-pane-lead">Parameters come from the skill's manifest schema. This skill exposes no adjustable settings.</p>
          </div>
        ) : (
          <div className="ap-skills-pane">
            <div className="ap-skills-usage-stats">
              <div className="ap-skills-stat"><span className="ap-skills-stat-val">{skill.runsLast30Days}</span><span className="ap-skills-stat-key">{usageLabel(skill.runsLast30Days).replace(/^\d+\s/, '')}</span></div>
              <div className="ap-skills-stat"><span className="ap-skills-stat-val">{relativeDays(skill.lastUsedMs, nowMs)}</span><span className="ap-skills-stat-key">Last used</span></div>
              {typeof skill.medianDurationMs === 'number' ? <div className="ap-skills-stat"><span className="ap-skills-stat-val">{(skill.medianDurationMs / 1000).toFixed(1)}s</span><span className="ap-skills-stat-key">Median run</span></div> : null}
              {typeof skill.failureRatePct === 'number' ? <div className="ap-skills-stat"><span className="ap-skills-stat-val">{skill.failureRatePct}%</span><span className="ap-skills-stat-key">Failure rate</span></div> : null}
            </div>
          </div>
        )}

      </div>
    </aside>
  )
}

