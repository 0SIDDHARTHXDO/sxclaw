// Automations screen (PRD §11.8): the assembly. A header ("Automations" + New automation + a
// failures-in-24h warning chip), a list of 52 px AutomationRows (enabled first, then alphabetical)
// with J/K navigation, Space to toggle, and Ctrl+Enter to run the selected one now, beside the
// detail (Automation Sentence + run history). Editing auto-saves 500 ms after the last change and
// shows a Saved confirmation. Run now prepends a running entry that settles to a success after a
// beat. Owns its view state and a working automation list (the host may seed + observe callbacks).
// Not yet mounted into App.tsx — additive.
import { useEffect, useRef, useState } from 'react'
import { Plus, CalendarClock, AlertTriangle } from 'lucide-react'
import { Button } from '../primitives/Button'
import { EmptyState } from '../primitives/EmptyState'
import { AutomationRow } from './AutomationRow'
import { AutomationDetail, type SaveState } from './AutomationDetail'
import { type AutomationSentenceRef } from './AutomationSentence'
import {
  type Automation, type AutomationRun,
  AUTOMATIONS_EMPTY_HINT, AUTOMATION_AUTOSAVE_DELAY_MS,
  sampleAutomations, sortAutomations, newAutomation, duplicateAutomation,
  toggleEnabled, canRunNow, failuresLast24h, matchAutomationShortcut, moveAutomationSelection,
} from './automationsModel'
import './automations.css'

const RUN_SETTLE_MS = 2600

export interface AutomationsScreenProps {
  automations?: readonly Automation[]
  agents?: readonly AutomationSentenceRef[]
  models?: readonly AutomationSentenceRef[]
  width?: number
  now?: number
  onCreateAutomation?: (automation: Automation) => void
  onSaveAutomation?: (automation: Automation) => void
  onDeleteAutomation?: (id: string) => void
  onRunNow?: (id: string) => void
  onToggleEnabled?: (id: string, enabled: boolean) => void
}
export function AutomationsScreen(props: AutomationsScreenProps): React.JSX.Element {
  const { agents = [], models = [] } = props
  const { onCreateAutomation, onSaveAutomation, onDeleteAutomation, onRunNow, onToggleEnabled } = props

  const [list, setList] = useState<Automation[]>(
    () => [...(props.automations ?? sampleAutomations(props.now ?? Date.now()))],
  )
  const [selectedId, setSelectedId] = useState<string>(() => {
    const seed = props.automations ?? sampleAutomations(props.now ?? Date.now())
    return sortAutomations([...seed])[0]?.id ?? ''
  })
  const [width, setWidth] = useState<number>(props.width ?? 1440)
  const [now, setNow] = useState<number>(props.now ?? Date.now())
  const [saveState, setSaveState] = useState<SaveState>('idle')

  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const runTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const idSeq = useRef(0)
  const runSeq = useRef(0)
  const nextId = (): string => { idSeq.current += 1; return `auto-custom-${idSeq.current}` }
  const nextRunId = (): string => { runSeq.current += 1; return `run-live-${runSeq.current}` }
  // Track viewport width when the host doesn't drive it, so the run history can dock/undock.
  useEffect(() => {
    if (props.width !== undefined) { setWidth(props.width); return }
    const onResize = (): void => setWidth(window.innerWidth)
    onResize()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [props.width])

  // Advance "now" so relative times and next-run counts stay fresh, unless the host drives it.
  useEffect(() => {
    if (props.now !== undefined) { setNow(props.now); return }
    const id = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(id)
  }, [props.now])

  // Clear pending timers on unmount.
  useEffect(() => () => {
    if (saveTimer.current) clearTimeout(saveTimer.current)
    if (settleTimer.current) clearTimeout(settleTimer.current)
    if (runTimer.current) clearTimeout(runTimer.current)
  }, [])

  const sorted = sortAutomations(list)
  const order = sorted.map((a) => a.id)
  const selected = list.find((a) => a.id === selectedId) ?? sorted[0] ?? null
  const fails = failuresLast24h(list, now)
  // Replace an automation in the list and debounce a Saved confirmation.
  const commit = (next: Automation): void => {
    setList((cur) => cur.map((a) => (a.id === next.id ? next : a)))
    setSaveState('pending')
    if (saveTimer.current) clearTimeout(saveTimer.current)
    if (settleTimer.current) clearTimeout(settleTimer.current)
    saveTimer.current = setTimeout(() => {
      onSaveAutomation?.(next)
      setSaveState('saved')
      settleTimer.current = setTimeout(() => setSaveState('idle'), 1600)
    }, AUTOMATION_AUTOSAVE_DELAY_MS)
  }

  const patchSelected = (patch: Partial<Automation>): void => {
    if (!selected) return
    commit({ ...selected, ...patch })
  }
  const selectAutomation = (id: string): void => { setSelectedId(id); setSaveState('idle') }

  const toggleSelectedEnabled = (): void => {
    if (!selected) return
    const next = toggleEnabled(selected)
    commit(next)
    onToggleEnabled?.(next.id, next.enabled)
  }
  const toggleRowEnabled = (a: Automation): void => {
    const next = toggleEnabled(a)
    commit(next)
    onToggleEnabled?.(next.id, next.enabled)
  }
  const duplicate = (source: Automation | null = selected): void => {
    if (!source) return
    const copy = duplicateAutomation(source, nextId(), list.map((a) => a.name))
    setList((cur) => [...cur, copy])
    selectAutomation(copy.id)
    onCreateAutomation?.(copy)
  }
  const createNew = (): void => {
    const fresh = newAutomation(nextId())
    setList((cur) => [...cur, fresh])
    selectAutomation(fresh.id)
    onCreateAutomation?.(fresh)
  }
  const remove = (): void => {
    if (!selected) return
    const id = selected.id
    const rest = sortAutomations(list.filter((a) => a.id !== id))
    setList((cur) => cur.filter((a) => a.id !== id))
    selectAutomation(rest[0]?.id ?? '')
    onDeleteAutomation?.(id)
  }

  // Run now: prepend a running entry, then settle it to a success after a beat (demo behaviour).
  const runNow = (): void => {
    if (!selected || !canRunNow(selected)) return
    const targetId = selected.id
    const runId = nextRunId()
    const startedAt = props.now ?? Date.now()
    const running: AutomationRun = { id: runId, startedAt, result: 'running', durationMs: 0, outputs: [] }
    setList((cur) => cur.map((a) => (a.id === targetId ? { ...a, runs: [running, ...a.runs] } : a)))
    onRunNow?.(targetId)
    if (runTimer.current) clearTimeout(runTimer.current)
    runTimer.current = setTimeout(() => {
      setList((cur) => cur.map((a) => (a.id === targetId
        ? { ...a, runs: a.runs.map((r) => (r.id === runId ? { ...r, result: 'ok', durationMs: RUN_SETTLE_MS } : r)) }
        : a)))
    }, RUN_SETTLE_MS)
  }
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const t = e.target as HTMLElement
    const typing = t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable
    const s = matchAutomationShortcut(e.key, e.ctrlKey || e.metaKey)
    if (!s) return
    if (s === 'run-now') { e.preventDefault(); runNow(); return }
    if (typing) return
    if (s === 'toggle') { e.preventDefault(); toggleSelectedEnabled(); return }
    if (s === 'down' || s === 'up') {
      e.preventDefault()
      const next = moveAutomationSelection(order, selectedId, s === 'down' ? 1 : -1)
      if (next) selectAutomation(next)
    }
  }
  return (
    <div className="ap-automations" onKeyDown={onKeyDown}>
      <header className="ap-automations-header">
        <h2 className="ap-automations-title t-title-s">Automations</h2>
        {fails > 0 ? (
          <span className="ap-automations-fails t-mono-xs" title={`${fails} failed in the last 24 hours`}>
            <AlertTriangle size={12} aria-hidden />{fails} failed · 24h
          </span>
        ) : null}
        <span className="ap-automations-header-spacer" />
        <Button variant="primary" size="s" leadingIcon={<Plus size={14} aria-hidden />} onClick={createNew}>
          New automation
        </Button>
      </header>
      {selected ? (
        <div className="ap-automations-body">
          <div className="ap-automations-list" role="list" aria-label="Automations">
            {sorted.map((a) => (
              <AutomationRow
                key={a.id}
                automation={a}
                now={now}
                selected={a.id === selectedId}
                onSelect={() => selectAutomation(a.id)}
                onOpen={() => selectAutomation(a.id)}
                onToggleEnabled={() => toggleRowEnabled(a)}
              />
            ))}
          </div>
          <div className="ap-automations-detail-pane">
            <AutomationDetail
              automation={selected}
              now={now}
              width={width}
              saveState={saveState}
              agents={agents}
              models={models}
              onChange={patchSelected}
              onToggleEnabled={toggleSelectedEnabled}
              onRunNow={runNow}
              onDuplicate={() => duplicate()}
              onDelete={remove}
            />
          </div>
        </div>
      ) : (
        <div className="ap-automations-body is-empty">
          <EmptyState
            icon={<CalendarClock size={20} />}
            title="Automate the routine"
            description={AUTOMATIONS_EMPTY_HINT}
            action={{ label: 'New automation', variant: 'primary', onClick: createNew }}
            aria-label="No automations yet"
            className="ap-automations-empty"
          />
        </div>
      )}
    </div>
  )
}