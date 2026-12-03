// Add-endpoint modal (PRD §11.6, 13.26): a 560 px dialog (width forced in CSS over the 520 px "m"
// preset) to register an OpenAI/Anthropic/Ollama/llama.cpp/LM Studio/vLLM endpoint. It detects
// residency and TLS from the URL, stores the key in the OS vault (never SQLite), runs a five-step
// connection test in sequence, and on success reveals the discovered models to import (first
// preselected). Test/Save gate on the model helpers; the run is stepped deterministically (no clocks).
import { useEffect, useRef, useState } from 'react'
import { Plus, X, Check, AlertTriangle, Loader, Circle, Zap, KeyRound } from 'lucide-react'
import { Modal } from '../primitives/Modal'
import { Button } from '../primitives/Button'
import { TextField } from '../primitives/TextField'
import { Select } from '../primitives/Select'
import { Checkbox } from '../primitives/Checkbox'
import { IconButton } from '../primitives/IconButton'
import { ResidencyGlyph } from '../aperture/ResidencyGlyph'
import {
  type EndpointDraft, type ApiStyle, type TestOutcome, type TestCheckState, type OsPlatform,
  API_STYLE_ORDER, API_STYLE_LABEL, API_STYLE_PLACEHOLDER, newEndpointDraft, canTestEndpoint,
  endpointNeedsKey, canSaveEndpoint, residencyFromUrl, secureCheckResult, keychainLabel,
  modelResidencyGlyph, MODEL_RESIDENCY_LABEL, TEST_CHECK_ORDER, TEST_CHECK_LABEL, testCheckStates,
  testRunComplete, testRunSucceeded, testCheckAccessibleLabel, TEST_CHECK_MIN_RUNNING_MS, preselectedDiscovered,
} from './modelsModel'

export interface AddEndpointModalProps {
  open: boolean
  platform: OsPlatform
  onClose: () => void
  onSave?: (draft: EndpointDraft, selectedModelIds: string[]) => void
}

// Sample models surfaced by a passing test, per API style — a UI stand-in for a real discovery call.
const SAMPLE_MODELS: Record<ApiStyle, readonly string[]> = {
  openai: ['gpt-4o', 'gpt-4o-mini', 'o3-mini'],
  anthropic: ['claude-opus-4-8', 'claude-sonnet-5', 'claude-haiku-4-5'],
  ollama: ['llama3.1:8b', 'qwen2.5:7b', 'phi3:mini'],
  llamacpp: ['default.gguf'],
  lmstudio: ['lmstudio-community/qwen2.5-7b'],
  vllm: ['served-model'],
}
const pick = (v: string | string[]): string => (Array.isArray(v) ? v[0] ?? '' : v)

const CHECK_ICON: Record<TestCheckState, React.ReactNode> = {
  pending: <Circle size={13} aria-hidden />,
  running: <Loader size={13} aria-hidden className="ap-spin" />,
  pass: <Check size={13} aria-hidden />,
  warn: <AlertTriangle size={13} aria-hidden />,
  fail: <X size={13} aria-hidden />,
}

// @APPEND-ENDPOINT
export function AddEndpointModal(props: AddEndpointModalProps): React.JSX.Element | null {
  const { open, platform, onClose, onSave } = props
  const [draft, setDraft] = useState<EndpointDraft>(newEndpointDraft)
  const [outcomes, setOutcomes] = useState<TestOutcome[]>([])
  const [running, setRunning] = useState(false)
  const [discovered, setDiscovered] = useState<string[] | null>(null)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const headerId = useRef(0)

  const resetTest = (): void => { setOutcomes([]); setRunning(false); setDiscovered(null); setSelected(new Set()) }
  const update = (patch: Partial<EndpointDraft>): void => { setDraft((d) => ({ ...d, ...patch })); resetTest() }

  // Fresh draft every time the modal opens.
  useEffect(() => {
    if (!open) return
    setDraft(newEndpointDraft()); headerId.current = 0
    setOutcomes([]); setRunning(false); setDiscovered(null); setSelected(new Set())
  }, [open])

  // The deterministic outcome the connection test will report for each check, in order.
  const testPlan = (d: EndpointDraft): TestOutcome[] =>
    TEST_CHECK_ORDER.map((check) => {
      if (check === 'secure') return secureCheckResult(d.baseUrl).state
      if (check === 'auth') return endpointNeedsKey(d) && !d.apiKey.trim() ? 'fail' : 'pass'
      return 'pass'
    })

  // Step the sequence one check at a time; reveal discovered models when every check passes.
  useEffect(() => {
    if (!running) return
    if (testRunComplete(outcomes, outcomes.length)) {
      setRunning(false)
      if (testRunSucceeded(outcomes)) {
        const models = SAMPLE_MODELS[draft.apiStyle] ?? []
        setDiscovered([...models])
        setSelected(preselectedDiscovered(models))
      }
      return
    }
    const plan = testPlan(draft)
    const t = setTimeout(() => {
      setOutcomes((o) => [...o, plan[o.length] ?? 'pass'])
    }, TEST_CHECK_MIN_RUNNING_MS)
    return () => clearTimeout(t)
  }, [running, outcomes, draft])

  const startTest = (): void => { if (canTestEndpoint(draft)) { resetTest(); setRunning(true) } }

  const needsKey = endpointNeedsKey(draft)
  const hasUrl = draft.baseUrl.trim().length > 0
  const residency = residencyFromUrl(draft.baseUrl)
  const secure = secureCheckResult(draft.baseUrl)
  const hasRun = running || outcomes.length > 0
  const stepIndex = running ? outcomes.length : TEST_CHECK_ORDER.length
  const states = testCheckStates(outcomes, stepIndex)
  const testPassed = discovered !== null
  const dirty = draft.name.trim() !== '' || hasUrl || draft.apiKey.trim() !== '' || draft.headers.length > 0

  const addHeader = (): void => {
    headerId.current += 1
    update({ headers: [...draft.headers, { id: `h${headerId.current}`, key: '', value: '' }] })
  }
  const setHeader = (id: string, patch: Partial<{ key: string; value: string }>): void =>
    update({ headers: draft.headers.map((h) => (h.id === id ? { ...h, ...patch } : h)) })
  const removeHeader = (id: string): void => update({ headers: draft.headers.filter((h) => h.id !== id) })
  const toggleModel = (id: string): void =>
    setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const handleSave = (): void => { if (canSaveEndpoint(draft, testPassed)) onSave?.(draft, [...selected]) }

  const footerLeft = (
    <Button variant="secondary" size="l" leadingIcon={<Zap size={14} />}
      disabled={!canTestEndpoint(draft) || running} onClick={startTest}>
      {running ? 'Testing…' : 'Test connection'}
    </Button>
  )
  const footer = (
    <>
      <Button variant="ghost" size="l" data-modal-cancel onClick={onClose}>Cancel</Button>
      <Button variant="primary" size="l" data-modal-primary
        disabled={!canSaveEndpoint(draft, testPassed)} onClick={handleSave}>Add endpoint</Button>
    </>
  )

  return (
    <Modal open={open} onClose={onClose} title="Add endpoint"
      description="Connect a cloud API or a model server on your machine or network."
      size="m" className="ap-add-endpoint-modal" dirty={dirty} footer={footer} footerLeft={footerLeft}>
      <div className="ap-endpoint-form">
        {/* @APPEND-ENDPOINT-3 */}
        <div className="ap-endpoint-grid">
          <TextField label="Name" value={draft.name} placeholder="e.g. Home Ollama"
            onChange={(v) => update({ name: v })} className="ap-endpoint-name" />
          <Select variant="field" label="API style"
            options={API_STYLE_ORDER.map((s) => ({ value: s, label: API_STYLE_LABEL[s] }))}
            value={draft.apiStyle} onChange={(v) => update({ apiStyle: pick(v) as ApiStyle })}
            className="ap-endpoint-style" />
        </div>

        <TextField label="Base URL" value={draft.baseUrl} placeholder={API_STYLE_PLACEHOLDER[draft.apiStyle]}
          onChange={(v) => update({ baseUrl: v })} className="ap-endpoint-url" />

        {hasUrl ? (
          <div className="ap-endpoint-residency" role="status">
            <ResidencyGlyph residency={modelResidencyGlyph(residency)} size={13} label={MODEL_RESIDENCY_LABEL[residency]} />
            <span className="ap-endpoint-residency-label t-mono-xs">{MODEL_RESIDENCY_LABEL[residency]}</span>
            {secure.note ? (
              <span className={`ap-endpoint-secure t-mono-xs${secure.state === 'warn' ? ' is-warn' : ' is-pass'}`}>
                {secure.state === 'warn' ? <AlertTriangle size={11} aria-hidden /> : <Check size={11} aria-hidden />}
                {secure.note}
              </span>
            ) : null}
          </div>
        ) : null}

        {needsKey ? (
          <div className="ap-endpoint-key">
            <TextField variant="password" label="API key" value={draft.apiKey}
              placeholder="sk-…" leadingIcon={<KeyRound size={14} />}
              onChange={(v) => update({ apiKey: v })} />
            <p className="ap-endpoint-keychain t-mono-xs">{keychainLabel(platform)}</p>
          </div>
        ) : null}

        <div className="ap-endpoint-headers">
          <div className="ap-endpoint-headers-top">
            <span className="ap-endpoint-headers-title t-mono-xs">Custom headers</span>
            <Button variant="ghost" size="s" leadingIcon={<Plus size={13} />} onClick={addHeader}>Add header</Button>
          </div>
          {draft.headers.map((h) => (
            <div key={h.id} className="ap-endpoint-header-row">
              <TextField variant="text" size="s" value={h.key} placeholder="Header"
                onChange={(v) => setHeader(h.id, { key: v })} className="ap-endpoint-header-key" />
              <TextField variant="text" size="s" value={h.value} placeholder="Value"
                onChange={(v) => setHeader(h.id, { value: v })} className="ap-endpoint-header-val" />
              <IconButton label={`Remove header ${h.key || ''}`} icon={<X size={13} />} size="s"
                variant="ghost" onClick={() => removeHeader(h.id)} />
            </div>
          ))}
        </div>
        {/* @APPEND-ENDPOINT-4 */}
        {hasRun ? (
          <ul className="ap-endpoint-checks" aria-label="Connection test">
            {TEST_CHECK_ORDER.map((check, i) => {
              const st: TestCheckState = states[i] ?? 'pending'
              const note = check === 'secure' ? secure.note : undefined
              return (
                <li key={check} className={`ap-endpoint-check is-${st}`}
                  aria-label={testCheckAccessibleLabel(check, st, note)}>
                  <span className="ap-endpoint-check-icon">{CHECK_ICON[st]}</span>
                  <span className="ap-endpoint-check-label t-body-s">{TEST_CHECK_LABEL[check]}</span>
                  {note ? <span className="ap-endpoint-check-note t-mono-xs">{note}</span> : null}
                </li>
              )
            })}
          </ul>
        ) : null}

        {discovered ? (
          <div className="ap-endpoint-discovered">
            <div className="ap-endpoint-discovered-top">
              <Check size={13} aria-hidden className="ap-endpoint-discovered-ok" />
              <span className="ap-endpoint-discovered-title t-label-m">{discovered.length} models found</span>
              <span className="ap-endpoint-discovered-hint t-mono-xs">Import the ones you want</span>
            </div>
            <ul className="ap-endpoint-discovered-list" role="list">
              {discovered.map((id) => (
                <li key={id} className="ap-endpoint-discovered-row" role="listitem">
                  <Checkbox checked={selected.has(id)} onChange={() => toggleModel(id)} label={id} />
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Modal>
  )
}
