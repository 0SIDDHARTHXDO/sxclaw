import { NativeSelect } from "../../primitives/Select"
// Mock runtime dev panel (PRD §16.5). DEV-ONLY harness: Ctrl+Alt+Shift+D overlays it on the running
// app, you pick one of the seven §16.5 scenarios, and its scripted AgentEvent stream is driven through
// the real runs store into Mission Control — play / pause, 0.25×–4× speed, single-step, reset, and
// inject an approval / question / error "at any moment". It owns a private RunStore (never the app's),
// advances a virtual clock via the pure eventPlayer, and re-stamps `seq` so injected events splice into
// the live stream contiguously. Guarded by import.meta.env.DEV and imported by no production path, so it
// tree-shakes out of a production build. No product state is touched.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pause, Play, RotateCcw, SkipForward, X } from 'lucide-react'
import { MissionControl } from '../../mission'
import {
  applyEvent, applyEvents, emptyRunStore, getRun, runProgress,
  type AgentEvent, type Id, type RunStore,
} from '../../runtime'
import {
  DEFAULT_SPEED, REPLAY_SPEEDS, START_CURSOR, advanceTo, buildInjection, isComplete,
  makeSession, stepOne, type InjectionKind, type PlayerCursor,
} from './eventPlayer'
import { SCENARIO_IDS, buildEventScenario, type ScenarioId } from './eventScenarios'
import { SCENARIO_META } from './scenarios'
import './mock-runtime.css'

// A fixed virtual anchor: scenario schedules are relative to it, so its value is arbitrary but must
// stay constant across a session (offsets are startMs-relative). This is not a wall clock.
const START = 1_700_000_000_000

/** Public entry: renders nothing in production; the dev overlay exists only in a dev build. */
export function MockRuntimePanel(): React.JSX.Element | null {
  return import.meta.env.DEV ? <MockRuntimePanelImpl /> : null
}
function MockRuntimePanelImpl(): React.JSX.Element | null {
  const [open, setOpen] = useState(false)
  const [scenarioId, setScenarioId] = useState<ScenarioId>('organise-downloads')
  const [speed, setSpeed] = useState<number>(DEFAULT_SPEED)
  const [playing, setPlaying] = useState(false)
  const [store, setStore] = useState<RunStore>(() => emptyRunStore())
  const [cursor, setCursor] = useState<PlayerCursor>(START_CURSOR)

  const storeRef = useRef(store)
  const cursorRef = useRef(cursor)
  const seqRef = useRef(0)
  const nonceRef = useRef(0)

  const session = useMemo(() => makeSession(buildEventScenario(scenarioId, START)), [scenarioId])
  const runId = session.runId

  const commit = useCallback((next: RunStore) => { storeRef.current = next; setStore(next) }, [])
  const setCur = useCallback((next: PlayerCursor) => { cursorRef.current = next; setCursor(next) }, [])

  // Re-stamp each due scripted event to the store's next contiguous seq, then fold the batch in. With
  // no injections this reproduces the scenario's own 0..n seqs; an injection shifts the tail forward.
  const applyDue = useCallback((events: readonly AgentEvent[]) => {
    if (events.length === 0) return
    let seq = seqRef.current
    const stamped = events.map((e) => ({ ...e, seq: seq++ }))
    seqRef.current = seq
    commit(applyEvents(storeRef.current, stamped))
  }, [commit])

  const reset = useCallback(() => {
    setPlaying(false)
    seqRef.current = 0
    nonceRef.current = 0
    setCur(START_CURSOR)
    commit(emptyRunStore())
  }, [commit, setCur])

  // A fresh scenario (or first mount) starts from zero.
  useEffect(() => { reset() }, [scenarioId, reset])

  // Global toggle (§16.5): Ctrl+Alt+Shift+D opens/closes; Escape closes while open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.altKey && e.shiftKey && (e.code === 'KeyD' || e.key.toLowerCase() === 'd')) {
        e.preventDefault()
        setOpen((o) => !o)
      } else if (e.key === 'Escape') setOpen((o) => (o ? false : o))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  // The play loop: advance the virtual clock by realΔ × speed each frame and fold what came due, then
  // reschedule until the stream is exhausted. performance.now keeps the cadence smooth without a wall
  // clock leaking into state; the pure player decides which events are due.
  useEffect(() => {
    if (!open || !playing) return
    let raf = 0
    let last = performance.now()
    const tick = (ts: number): void => {
      const dReal = ts - last
      last = ts
      const target = cursorRef.current.elapsedMs + dReal * speed
      const due = advanceTo(session, cursorRef.current, target)
      applyDue(due.events)
      setCur(due.cursor)
      if (isComplete(session, due.cursor)) { setPlaying(false); return }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [open, playing, speed, session, applyDue, setCur])

  const play = useCallback(() => {
    if (isComplete(session, cursorRef.current)) reset()
    setPlaying(true)
  }, [session, reset])

  const step = useCallback(() => {
    setPlaying(false)
    const due = stepOne(session, cursorRef.current)
    applyDue(due.events)
    setCur(due.cursor)
  }, [session, applyDue, setCur])

  // Emit one out-of-band event (approval resolution, stop) re-stamped to the run's next seq.
  const emit = useCallback((body: Record<string, unknown>): void => {
    const run = getRun(storeRef.current, runId)
    const ev = {
      runId,
      taskId: run?.taskId ?? `task-${scenarioId}`,
      workspaceId: run?.workspaceId ?? `ws-${scenarioId}`,
      seq: seqRef.current,
      at: new Date(START + cursorRef.current.elapsedMs).toISOString(),
      ...body,
    } as unknown as AgentEvent
    seqRef.current += 1
    commit(applyEvent(storeRef.current, ev))
  }, [runId, scenarioId, commit])

  const inject = useCallback((kind: InjectionKind): void => {
    const run = getRun(storeRef.current, runId)
    const base = {
      runId,
      taskId: run?.taskId ?? `task-${scenarioId}`,
      workspaceId: run?.workspaceId ?? `ws-${scenarioId}`,
      at: new Date(START + cursorRef.current.elapsedMs).toISOString(),
      nonce: nonceRef.current++,
      ...(run?.activeStepId ? { stepId: run.activeStepId } : {}),
    }
    const ev = { ...buildInjection(kind, base), seq: seqRef.current++ } as AgentEvent
    commit(applyEvent(storeRef.current, ev))
  }, [runId, scenarioId, commit])

  const resolveApproval = useCallback((approvalId: Id, decision: 'approved' | 'denied'): void => {
    emit({ type: 'approval.resolved', approvalId, decision })
  }, [emit])
  const stop = useCallback((): void => {
    setPlaying(false)
    emit({ type: 'run.stopped', by: 'user' })
  }, [emit])
  if (!open) return null
  const run = getRun(store, runId)
  const status = run?.status ?? 'idle'
  const progress = run ? runProgress(store, run) : 0
  const total = session.events.length
  const complete = isComplete(session, cursor)
  const meta = SCENARIO_META[scenarioId]

  return (
    <div className="ap-devpanel-root" role="dialog" aria-modal="false" aria-label="Mock runtime (dev)">
      <div className="ap-devpanel-bar">
        <span className="ap-devpanel-brand"><span className="ap-devpanel-dot" />Mock runtime</span>

        <label className="ap-devpanel-group">
          <span className="ap-devpanel-label">Scenario</span>
          <NativeSelect
            className="ap-devpanel-select"
            value={scenarioId}
            onChange={(e) => setScenarioId(e.target.value as ScenarioId)}
          >
            {SCENARIO_IDS.map((id) => <option key={id} value={id}>{SCENARIO_META[id].title}</option>)}
          </NativeSelect>
        </label>

        <div className="ap-devpanel-group">
          <button
            type="button"
            className="ap-devpanel-btn"
            data-variant="primary"
            onClick={() => (playing ? setPlaying(false) : play())}
            aria-label={playing ? 'Pause' : 'Play'}
          >
            {playing ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
            {playing ? 'Pause' : 'Play'}
          </button>
          <button type="button" className="ap-devpanel-btn" onClick={step} disabled={complete} aria-label="Step one event">
            <SkipForward size={14} aria-hidden="true" />Step
          </button>
          <button type="button" className="ap-devpanel-btn" onClick={reset} aria-label="Reset scenario">
            <RotateCcw size={14} aria-hidden="true" />Reset
          </button>
        </div>

        <label className="ap-devpanel-group">
          <span className="ap-devpanel-label">Speed</span>
          <NativeSelect className="ap-devpanel-select" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
            {REPLAY_SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
          </NativeSelect>
        </label>
        <div className="ap-devpanel-group">
          <span className="ap-devpanel-label">Inject</span>
          <button type="button" className="ap-devpanel-btn" onClick={() => inject('approval')}>Approval</button>
          <button type="button" className="ap-devpanel-btn" onClick={() => inject('question')}>Question</button>
          <button type="button" className="ap-devpanel-btn" data-variant="danger" onClick={() => inject('error')}>Error</button>
        </div>

        <span className="ap-devpanel-spacer" />

        <div className="ap-devpanel-readout" data-state={status}>
          <span>{cursor.applied}/{total}</span>
          <span className="ap-devpanel-progress"><i style={{ width: `${Math.round(progress * 100)}%` }} /></span>
          <b>{status}</b>
        </div>
        <span className="ap-devpanel-kbd">Ctrl+Alt+Shift+D</span>
        <button
          type="button"
          className="ap-devpanel-btn ap-devpanel-close"
          onClick={() => setOpen(false)}
          aria-label="Close mock runtime"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>

      <div className="ap-devpanel-stage">
        {run ? (
          <MissionControl
            store={store}
            runId={runId}
            objective={meta.title}
            modelLabel="Llama 3.1 8B, on-device"
            onPause={() => setPlaying(false)}
            onResume={play}
            onStop={stop}
            onApprove={(id) => resolveApproval(id, 'approved')}
            onDeny={(id) => resolveApproval(id, 'denied')}
          />
        ) : (
          <div className="ap-devpanel-empty">Press Play or Step to start “{meta.title}”.</div>
        )}
      </div>
    </div>
  )
}
