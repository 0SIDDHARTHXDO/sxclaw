// Agent Test panel (PRD §11.7 Test): a compact Composer pinned to Ask mode that streams a
// deterministic Step Track — Reading, Checking capabilities, Planning, Running, Writing — one
// step at a time (AGENT_TEST_STEP_MS, no clocks). Docks as a 360 px right column at ≥1440 and
// becomes a tab below that. A run can be started from the button or driven by Ctrl+Enter (runSignal).
import { useEffect, useRef, useState } from 'react'
import { Check, Loader, Circle, Play, Sparkles } from 'lucide-react'
import { TextField } from '../primitives/TextField'
import { Button } from '../primitives/Button'
import {
  type AgentProfile, type AgentStepState, AGENT_TEST_STEPS, AGENT_TEST_STEP_MS,
  agentTestStepStates, agentTestComplete, agentTestStepLabel,
} from './agentsModel'

export interface AgentTestPanelProps {
  profile: AgentProfile
  /** Increment to start a run externally (Ctrl+Enter from the screen). */
  runSignal?: number
}

const STEP_ICON: Record<AgentStepState, React.ReactNode> = {
  pending: <Circle size={13} aria-hidden />,
  running: <Loader size={13} aria-hidden className="ap-spin" />,
  done: <Check size={13} aria-hidden />,
}

export function AgentTestPanel(props: AgentTestPanelProps): React.JSX.Element {
  const { profile, runSignal = 0 } = props
  const [prompt, setPrompt] = useState('')
  const [running, setRunning] = useState(false)
  const [stepIndex, setStepIndex] = useState(0)
  const lastSignal = useRef(runSignal)

  const start = (): void => {
    if (running || prompt.trim().length === 0) return
    setStepIndex(0); setRunning(true)
  }
  // @APPEND-TESTPANEL

  // External trigger (Ctrl+Enter): run when the signal advances.
  useEffect(() => {
    if (runSignal !== lastSignal.current) { lastSignal.current = runSignal; start() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runSignal])

  // Step the track one entry at a time, then settle.
  useEffect(() => {
    if (!running) return
    if (agentTestComplete(stepIndex)) { setRunning(false); return }
    const t = setTimeout(() => setStepIndex((i) => i + 1), AGENT_TEST_STEP_MS)
    return () => clearTimeout(t)
  }, [running, stepIndex])

  const states = agentTestStepStates(stepIndex)
  const done = !running && stepIndex >= AGENT_TEST_STEPS.length
  const hasRun = running || stepIndex > 0

  return (
    <div className="ap-agent-test">
      <div className="ap-agent-test-head">
        <span className="ap-agent-test-title t-label-m">Test</span>
        <span className="ap-agent-test-mode t-mono-xs"><Sparkles size={11} aria-hidden /> Ask mode</span>
      </div>
      <p className="ap-agent-test-hint t-body-s">
        Try a request the way you would in chat. {profile.name || 'This agent'} runs read-only here.
      </p>
      <div className="ap-agent-test-composer">
        <TextField
          variant="multiline" size="s" rows={3} value={prompt}
          placeholder="e.g. Summarise the latest three files in my Downloads folder"
          onChange={setPrompt}
        />
        <div className="ap-agent-test-actions">
          <Button variant="primary" size="s" leadingIcon={<Play size={13} />}
            disabled={running || prompt.trim().length === 0} onClick={start}>
            {running ? 'Running…' : 'Run test'}
          </Button>
        </div>
      </div>
      {hasRun ? (
        <ol className="ap-agent-test-track" aria-label="Test progress">
          {AGENT_TEST_STEPS.map((label, i) => {
            const st = states[i] ?? 'pending'
            return (
              <li key={label} className={`ap-agent-test-step is-${st}`} aria-label={agentTestStepLabel(i, st)}>
                <span className="ap-agent-test-step-icon">{STEP_ICON[st]}</span>
                <span className="ap-agent-test-step-label t-body-s">{label}</span>
              </li>
            )
          })}
        </ol>
      ) : null}
      {done ? (
        <div className="ap-agent-test-result" role="status">
          <Check size={13} aria-hidden className="ap-agent-test-result-ok" />
          <span className="t-body-s">Test complete. This agent could handle that request.</span>
        </div>
      ) : null}
    </div>
  )
}
