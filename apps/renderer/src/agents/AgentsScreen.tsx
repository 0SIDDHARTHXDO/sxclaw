// Agents screen (PRD §11.7): the assembly. A 56 px header with the New-agent action, a profile
// list (built-ins first, then custom alphabetically) of 52 px AgentRows with J/K navigation and
// Ctrl+D duplicate, and the seven-section editor beside a Test panel that docks at ≥1440 and folds
// into tabs below. Editing a custom profile auto-saves 500 ms after the last change and shows a
// Saved confirmation. Built-ins are read-only; Ctrl+D duplicates the selected profile to edit it.
// Owns its view state and a working profile list (host may seed profiles + observe via callbacks).
// Not yet mounted into App.tsx — additive.
import { useEffect, useRef, useState } from 'react'
import { Plus, Bot } from 'lucide-react'
import { Button } from '../primitives/Button'
import { EmptyState } from '../primitives/EmptyState'
import { AgentRow, type AgentRowModelRef } from './AgentRow'
import { AgentProfileEditor } from './AgentProfileEditor'
import {
  type AgentProfile, type SaveState, type CapabilityClass,
  BUILTIN_PROFILES, DEFAULT_PROFILE_ID, AGENTS_EMPTY_HINT, AGENT_AUTOSAVE_DELAY_MS,
  sortProfiles, isCustomEmpty, duplicateProfile, newAgentProfile,
  toggleClass, toggleSkill, matchAgentShortcut, moveAgentSelection, testPanelDocks,
} from './agentsModel'
import './agents.css'

export interface AgentsScreenProps {
  models: readonly AgentRowModelRef[]
  /** Seed profiles; defaults to the four read-only built-ins. */
  profiles?: readonly AgentProfile[]
  width?: number
  /** Small workspace tint dots per row; the host supplies them. */
  workspaceTints?: readonly string[]
  onCreateProfile?: (profile: AgentProfile) => void
  onSaveProfile?: (profile: AgentProfile) => void
  onDeleteProfile?: (id: string) => void
}

// @APPEND-AGENTSSCREEN
export function AgentsScreen(props: AgentsScreenProps): React.JSX.Element {
  const { models, workspaceTints = [] } = props
  const { onCreateProfile, onSaveProfile, onDeleteProfile } = props

  const [list, setList] = useState<AgentProfile[]>(() => [...(props.profiles ?? BUILTIN_PROFILES)])
  const [selectedId, setSelectedId] = useState<string>(DEFAULT_PROFILE_ID)
  const [width, setWidth] = useState<number>(props.width ?? 1440)
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [runSignal, setRunSignal] = useState(0)

  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const idSeq = useRef(0)
  const nextId = (): string => { idSeq.current += 1; return `agent-custom-${idSeq.current}` }

  // Track viewport width when the host doesn't drive it, so the Test panel can dock/undock.
  useEffect(() => {
    if (props.width !== undefined) { setWidth(props.width); return }
    const onResize = (): void => setWidth(window.innerWidth)
    onResize()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [props.width])

  // Clear pending timers on unmount.
  useEffect(() => () => {
    if (saveTimer.current) clearTimeout(saveTimer.current)
    if (settleTimer.current) clearTimeout(settleTimer.current)
  }, [])

  const sorted = sortProfiles(list)
  const order = sorted.map((p) => p.id)
  const selected = list.find((p) => p.id === selectedId) ?? sorted[0] ?? BUILTIN_PROFILES[0]!
  const docked = testPanelDocks(width)
  // @APPEND-AGENTSSCREEN-2
  // Replace a profile in the list; for editable profiles, debounce a Saved confirmation.
  const commit = (next: AgentProfile): void => {
    setList((cur) => cur.map((p) => (p.id === next.id ? next : p)))
    if (next.builtIn) return
    setSaveState('pending')
    if (saveTimer.current) clearTimeout(saveTimer.current)
    if (settleTimer.current) clearTimeout(settleTimer.current)
    saveTimer.current = setTimeout(() => {
      onSaveProfile?.(next)
      setSaveState('saved')
      settleTimer.current = setTimeout(() => setSaveState('idle'), 1600)
    }, AGENT_AUTOSAVE_DELAY_MS)
  }

  const patchSelected = (patch: Partial<AgentProfile>): void => {
    if (selected.builtIn) return
    commit({ ...selected, ...patch })
  }
  const handleToggleClass = (className: CapabilityClass): void => {
    if (!selected.builtIn) commit(toggleClass(selected, className))
  }
  const handleToggleSkill = (skillId: string): void => {
    if (!selected.builtIn) commit(toggleSkill(selected, skillId))
  }

  const selectProfile = (id: string): void => { setSelectedId(id); setSaveState('idle') }
  // @APPEND-AGENTSSCREEN-3
  const duplicate = (source: AgentProfile = selected): void => {
    const copy = duplicateProfile(source, nextId(), list.map((p) => p.name))
    setList((cur) => [...cur, copy])
    selectProfile(copy.id)
    onCreateProfile?.(copy)
  }
  const createNew = (): void => {
    const fresh = newAgentProfile(nextId())
    setList((cur) => [...cur, fresh])
    selectProfile(fresh.id)
    onCreateProfile?.(fresh)
  }
  const remove = (): void => {
    if (selected.builtIn) return
    const id = selected.id
    setList((cur) => cur.filter((p) => p.id !== id))
    selectProfile(DEFAULT_PROFILE_ID)
    onDeleteProfile?.(id)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const t = e.target as HTMLElement
    const typing = t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable
    const s = matchAgentShortcut(e.key, e.ctrlKey || e.metaKey)
    if (!s) return
    if (s === 'run-test') { e.preventDefault(); setRunSignal((n) => n + 1); return }
    if (s === 'duplicate') { e.preventDefault(); duplicate(); return }
    if (typing) return
    if (s === 'down' || s === 'up') {
      e.preventDefault()
      const next = moveAgentSelection(order, selectedId, s === 'down' ? 1 : -1)
      if (next) selectProfile(next)
    }
  }

  const emptyCustom = isCustomEmpty(list)
  // @APPEND-AGENTSSCREEN-RETURN
  return (
    <div className={`ap-agents${docked ? ' is-docked' : ''}`} onKeyDown={onKeyDown}>
      <header className="ap-agents-header">
        <h2 className="ap-agents-title t-title-s">Agents</h2>
        <Button variant="primary" size="s" leadingIcon={<Plus size={14} />} onClick={createNew}>
          New agent
        </Button>
      </header>
      <div className="ap-agents-body">
        <div className="ap-agents-list" role="list" aria-label="Agent profiles">
          {sorted.map((p) => (
            <AgentRow
              key={p.id}
              profile={p}
              models={models}
              selected={p.id === selectedId}
              workspaceTints={workspaceTints}
              onSelect={() => selectProfile(p.id)}
              onOpen={() => selectProfile(p.id)}
            />
          ))}
          {emptyCustom ? (
            <EmptyState
              icon={<Bot size={20} />}
              title="Make an agent your own"
              description={AGENTS_EMPTY_HINT}
              action={{ label: 'Duplicate a profile', variant: 'secondary', shortcut: 'Ctrl+D', onClick: () => duplicate() }}
              aria-label="No custom agents yet"
              className="ap-agents-empty"
            />
          ) : null}
        </div>
        {/* @APPEND-AGENTSSCREEN-EDITORPANE */}
        <div className="ap-agents-editor-pane">
          <AgentProfileEditor
            profile={selected}
            models={models}
            saveState={saveState}
            width={width}
            runSignal={runSignal}
            onChange={patchSelected}
            onToggleClass={handleToggleClass}
            onToggleSkill={handleToggleSkill}
            onDuplicate={() => duplicate()}
            {...(selected.builtIn ? {} : { onDelete: remove })}
          />
        </div>
      </div>
    </div>
  )


}

