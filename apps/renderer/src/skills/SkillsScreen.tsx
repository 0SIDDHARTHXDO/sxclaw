// Skills screen (PRD §11.5): the /skills overview — a header, a toolbar (Installed / Available /
// Updates tabs + search + filter chips), a 200 px Class Index, a grouped Capability List with sticky
// class headers and a "Recently used" group, the detail Inspector, and the install-time Permission
// Review modal. Additive and not yet mounted into the live shell. State that must be deterministic
// lives in skillsModel; this component owns only view state (tab, query, filters, selection).
import { useEffect, useMemo, useRef, useState } from 'react'
import { FolderPlus, Plus, Search, MoreHorizontal, Upload, Sparkles } from 'lucide-react'
import { Tabs } from '../primitives/Tabs'
import { TextField } from '../primitives/TextField'
import { Button } from '../primitives/Button'
import { IconButton } from '../primitives/IconButton'
import { EmptyState } from '../primitives/EmptyState'
import { Chip } from '../primitives/Chip'
import { Menu } from '../primitives/Menu'
import { CapabilityRow, CLASS_ICON } from './CapabilityRow'
import { ClassIndex } from './ClassIndex'
import { SkillInspector } from './SkillInspector'
import { PermissionReviewModal, type WorkspaceRef } from './PermissionReviewModal'
import {
  type Skill, type SkillTab, type SkillFilters, type CapabilityClass, type SkillPermission,
  type SkillSource, type SkillResidency,
  SKILL_TABS, SKILL_TAB_LABEL, SKILL_PERMISSION_ORDER, SKILL_PERMISSION_LABEL, SKILL_SOURCE_ORDER,
  SKILL_SOURCE_LABEL, SKILL_RESIDENCY_LABEL, EMPTY_SKILL_FILTERS, hasActiveFilters, filterSkills,
  groupSkillsByClass, classIndexEntries, updatesCount, skillsEmptyCopy, SKILLS_COMPACT_BELOW,
  SKILLS_USAGE_HIDE_BELOW, CAPABILITY_CLASS_LABEL, INSTALL_PHASES,
  matchSkillsShortcut, flatSkillOrder, moveSkillSelection, jumpToClass,
} from './skillsModel'
import './skills.css'

export interface SkillsScreenProps {
  skills: Skill[]
  workspaceName: string
  workspaces: WorkspaceRef[]
  nowMs: number
  viewportWidth?: number
  onToggleSkill?: (id: string, next: boolean) => void
  onInstallSkill?: (id: string, enabledWorkspaceIds: string[]) => void
  onUpdateSkill?: (id: string) => void
  onInsertCommand?: (skill: Skill) => void
  onNewSkill?: () => void
  onInstallFromFile?: () => void
}

const INSTALL_PHASE_MS = 520

// @APPEND-SCREEN-BODY
export function SkillsScreen(props: SkillsScreenProps): React.JSX.Element {
  const { skills, workspaceName, workspaces, nowMs, viewportWidth = 1600 } = props
  const { onToggleSkill, onInstallSkill, onUpdateSkill, onInsertCommand, onNewSkill, onInstallFromFile } = props
  const sectionRef = useRef<HTMLDivElement | null>(null)

  const [tab, setTab] = useState<SkillTab>('installed')
  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState<SkillFilters>(EMPTY_SKILL_FILTERS)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const [activeClass, setActiveClass] = useState<CapabilityClass | null>(null)
  const [overflowOpen, setOverflowOpen] = useState(false)
  const [reviewId, setReviewId] = useState<string | null>(null)
  const [reviewWorkspaceIds, setReviewWorkspaceIds] = useState<string[]>([])
  const [installPhase, setInstallPhase] = useState(-1) // -1 idle, 0..2 running

  const overflowRef = useRef<HTMLSpanElement | null>(null)
  const groupRefs = useRef<Record<string, HTMLElement | null>>({})

  const compact = viewportWidth < SKILLS_COMPACT_BELOW
  const usageHidden = viewportWidth < SKILLS_USAGE_HIDE_BELOW

  const filtered = useMemo(() => filterSkills(skills, tab, query, filters), [skills, tab, query, filters])
  const includeRecent = tab === 'installed' && query.trim() === '' && !hasActiveFilters(filters)
  const groups = useMemo(() => groupSkillsByClass(filtered, { includeRecent }), [filtered, includeRecent])
  const indexEntries = useMemo(() => classIndexEntries(skills), [skills])
  const updates = useMemo(() => updatesCount(skills), [skills])
  const selected = selectedId ? skills.find((s) => s.id === selectedId) ?? null : null
  const order = useMemo(() => flatSkillOrder(filtered), [filtered])
  const rovingId = focusedId && order.includes(focusedId) ? focusedId : (order[0] ?? null)
  const skillById = (id: string | null): Skill | undefined => id ? filtered.find((s) => s.id === id) : undefined
  const focusRow = (id: string | null): void => {
    setFocusedId(id)
    setSelectedId(id)
    if (!id) return
    // Recently used repeats installed rows; focus the canonical class-list row so the
    // one-tab-stop invariant is preserved across duplicate visual entries.
    const el = sectionRef.current?.querySelector(`.ap-skills-group:not([data-skill-group="recent"]) [data-skill-id="${id}"]`)
    if (el instanceof HTMLElement) el.focus()
  }
  const reviewSkill = reviewId ? skills.find((s) => s.id === reviewId) ?? null : null
  const empty = skillsEmptyCopy(tab, hasActiveFilters(filters) || query.trim() !== '')

  // Install flow: step the three-phase tick bar, then commit + close.
  useEffect(() => {
    if (installPhase < 0) return
    if (installPhase >= INSTALL_PHASES.length) {
      if (reviewId) onInstallSkill?.(reviewId, reviewWorkspaceIds)
      setReviewId(null); setInstallPhase(-1); setReviewWorkspaceIds([])
      return
    }
    const t = setTimeout(() => setInstallPhase((p) => p + 1), INSTALL_PHASE_MS)
    return () => clearTimeout(t)
  }, [installPhase, reviewId, reviewWorkspaceIds, onInstallSkill])

  const openReview = (skill: Skill): void => {
    setReviewId(skill.id)
    setReviewWorkspaceIds(workspaces.length > 0 && workspaces[0] ? [workspaces[0].id] : [])
    setInstallPhase(-1)
  }
  const scrollToClass = (c: CapabilityClass): void => {
    setActiveClass(c)
    groupRefs.current[c]?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }
  // @APPEND-SCREEN-HELPERS
  const togglePermission = (p: SkillPermission): void =>
    setFilters((f) => ({ ...f, permissions: f.permissions.includes(p) ? f.permissions.filter((x) => x !== p) : [...f.permissions, p] }))
  const toggleSource = (s: SkillSource): void =>
    setFilters((f) => ({ ...f, sources: f.sources.includes(s) ? f.sources.filter((x) => x !== s) : [...f.sources, s] }))
  const toggleResidency = (r: SkillResidency): void =>
    setFilters((f) => ({ ...f, residency: f.residency === r ? null : r }))
  const clearFilters = (): void => setFilters(EMPTY_SKILL_FILTERS)

  // §11.5 keyboard map. The model owns intent/order; this component owns focus and optional
  // host callbacks. Unavailable actions intentionally remain no-ops rather than faking effects.
  const onKeyDown = (e: React.KeyboardEvent): void => {
    const target = e.target as HTMLElement | null
    const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
    if (typing && !(e.ctrlKey || e.metaKey)) return
    // Toolbar buttons and row controls own their keyboard activation; do not reinterpret
    // Space/Enter pressed on a nested Toggle or install/update button as list navigation.
    if (target?.closest('button,a,input,textarea,select,[contenteditable="true"]')) return
    const shortcut = matchSkillsShortcut(e.key, e.ctrlKey || e.metaKey, e.altKey)
    if (!shortcut) return
    const activeId = focusedId ?? rovingId
    const active = skillById(activeId)
    switch (shortcut) {
      case 'down': e.preventDefault(); focusRow(moveSkillSelection(order, activeId, 1)); break
      case 'up': e.preventDefault(); focusRow(moveSkillSelection(order, activeId, -1)); break
      case 'jump-class-down': e.preventDefault(); focusRow(jumpToClass(filtered, activeId, 1)); break
      case 'jump-class-up': e.preventDefault(); focusRow(jumpToClass(filtered, activeId, -1)); break
      case 'open-detail': if (active) { e.preventDefault(); setSelectedId(active.id) } break
      case 'toggle': if (active?.installed) { e.preventDefault(); onToggleSkill?.(active.id, !active.enabledHere) } break
      case 'insert-command': if (active && onInsertCommand) { e.preventDefault(); onInsertCommand(active) } break
      case 'filter': { e.preventDefault(); const input = sectionRef.current?.querySelector('.ap-skills-search input'); if (input instanceof HTMLElement) input.focus(); break }
      case 'open': break // Ctrl+7 is the global Skills route chord; the shell owns navigation.
    }
  }

  const overflowRect = overflowOpen && overflowRef.current
    ? (() => { const r = overflowRef.current.getBoundingClientRect(); return { left: r.left, bottom: r.bottom, width: r.width } })()
    : null

  const tabItems = SKILL_TABS.map((t) => (t === 'updates' && updates > 0 ? { id: t, label: SKILL_TAB_LABEL[t], count: updates } : { id: t, label: SKILL_TAB_LABEL[t] }))
  const residencies: SkillResidency[] = ['on-device', 'cloud']

  return (
    <div ref={sectionRef} className={`ap-skills${compact ? ' is-compact' : ''}${usageHidden ? ' is-usage-hidden' : ''}`} onKeyDown={onKeyDown}>
      <header className="ap-skills-header">
        <h1 className="ap-skills-title t-title-m">Skills</h1>
        <div className="ap-skills-header-actions">
          <Button variant="primary" size="s" leadingIcon={<Plus size={14} />} onClick={onNewSkill}>New skill</Button>
          <span ref={overflowRef} style={{ display: 'inline-flex' }}>
            <IconButton label="More actions" icon={<MoreHorizontal size={16} />} size="m" onClick={() => setOverflowOpen((o) => !o)} />
          </span>
          <Menu
            open={overflowOpen}
            anchorRect={overflowRect}
            onClose={() => setOverflowOpen(false)}
            items={[{ id: 'install-file', label: 'Install from file', icon: <Upload size={14} />, onSelect: () => { setOverflowOpen(false); onInstallFromFile?.() } }]}
          />
        </div>
      </header>
      {/* @APPEND-SCREEN-TOOLBAR */}
      <div className="ap-skills-toolbar">
        <div className="ap-skills-toolbar-top">
          <Tabs variant="pill" value={tab} tabs={tabItems} onChange={(id) => { setTab(id as SkillTab); setSelectedId(null) }} label="Skill lists" />
          <span className="ap-skills-search">
            <TextField variant="search" placeholder="Search skills" value={query} label="Search skills" leadingIcon={<Search size={14} />} onChange={setQuery} />
          </span>
        </div>
        <div className="ap-skills-filters">
          <div className="ap-skills-filter-group">
            <span className="ap-skills-filter-label">Permission</span>
            {SKILL_PERMISSION_ORDER.map((p) => (
              <Chip key={p} variant="filter" label={SKILL_PERMISSION_LABEL[p]} active={filters.permissions.includes(p)} onClick={() => togglePermission(p)} />
            ))}
          </div>
          <div className="ap-skills-filter-group">
            <span className="ap-skills-filter-label">Source</span>
            {SKILL_SOURCE_ORDER.map((s) => (
              <Chip key={s} variant="filter" label={SKILL_SOURCE_LABEL[s]} active={filters.sources.includes(s)} onClick={() => toggleSource(s)} />
            ))}
          </div>
          <div className="ap-skills-filter-group">
            <span className="ap-skills-filter-label">Residency</span>
            {residencies.map((r) => (
              <Chip key={r} variant="filter" label={SKILL_RESIDENCY_LABEL[r]} active={filters.residency === r} onClick={() => toggleResidency(r)} />
            ))}
          </div>
          <Chip variant="filter" label="Enabled here" active={filters.enabledOnly} onClick={() => setFilters((f) => ({ ...f, enabledOnly: !f.enabledOnly }))} />
          {hasActiveFilters(filters) ? <Button className="ap-skills-filter-clear" variant="ghost" size="s" onClick={clearFilters}>Clear filters</Button> : null}
        </div>
      </div>
      {/* @APPEND-SCREEN-BODY2 */}
      <div className="ap-skills-body">
        {!compact ? <ClassIndex entries={indexEntries} activeClass={activeClass} onSelectClass={scrollToClass} /> : null}
        {groups.length === 0 ? (
          <div className="ap-skills-empty-wrap">
            <EmptyState
              icon={<Sparkles size={20} />}
              title={empty.title}
              description={empty.description}
              {...(empty.showNewSkill && onNewSkill ? { action: { label: 'New skill', variant: 'primary' as const, leadingIcon: <Plus size={14} />, onClick: onNewSkill } } : {})}
            />
          </div>
        ) : (
          <div className="ap-skills-list" role="list">
            {groups.map((g) => {
              const GroupGlyph = g.className ? CLASS_ICON[g.className] : null
              return (
                <section
                  key={g.key}
                  className="ap-skills-group"
                  data-skill-group={g.className ?? g.key}
                  ref={g.className ? (el) => { groupRefs.current[g.className as CapabilityClass] = el } : undefined}
                >
                  <div className="ap-skills-group-head">
                    {GroupGlyph ? <span className="ap-skills-group-head-glyph"><GroupGlyph size={14} aria-hidden /></span> : null}
                    <span>{g.className ? CAPABILITY_CLASS_LABEL[g.className] : g.label}</span>
                    <span className="ap-skills-group-count">{g.skills.length}</span>
                  </div>
                  {g.skills.map((s) => (
                    <CapabilityRow
                      key={s.id} skill={s} tab={tab} workspaceName={workspaceName}
                      selected={selectedId === s.id} tabIndex={g.className !== null && s.id === rovingId ? 0 : -1} usageHidden={usageHidden} sourceHidden={compact}
                      onSelect={() => { setSelectedId(s.id); setFocusedId(s.id) }}
                      onFocus={() => { setSelectedId(s.id); setFocusedId(s.id) }}
                      onToggle={(next) => onToggleSkill?.(s.id, next)}
                      onInstall={() => openReview(s)}
                      onUpdate={() => onUpdateSkill?.(s.id)}
                    />
                  ))}
                </section>
              )
            })}
          </div>
        )}
        {selected ? <SkillInspector skill={selected} nowMs={nowMs} workspaceName={workspaceName} onToggle={(next) => onToggleSkill?.(selected.id, next)} /> : null}
      </div>
      <PermissionReviewModal
        open={reviewSkill !== null} skill={reviewSkill} workspaces={workspaces}
        enabledWorkspaceIds={reviewWorkspaceIds} installing={installPhase >= 0} installPhaseIndex={Math.max(0, installPhase)}
        onToggleWorkspace={(id, next) => setReviewWorkspaceIds((ids) => (next ? [...ids, id] : ids.filter((x) => x !== id)))}
        onClose={() => { if (installPhase < 0) setReviewId(null) }}
        onInstall={() => setInstallPhase(0)}
      />


    </div>
  )
}


