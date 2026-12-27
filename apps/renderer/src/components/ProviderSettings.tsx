import { gatewayProtocol, gatewayUrl, type GatewayProtocol } from './gateway-url'
import { ModelCapabilityCheck } from './ModelCapabilityCheck'
import { NativeSelect } from '../primitives/Select'
import type { ModelMetadata, Provider, ProviderKind, ModelReasoningCapabilities } from '@openassist/shared-contracts'
import { ReasoningOverride } from './ReasoningOverride'
import { Cloud, KeyRound, LoaderCircle, Monitor, Pencil, Plus, RefreshCw, ShieldCheck, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { opError, type OpError } from '../errors/opError'
import { providerErrorToSx, type ProviderOp } from './settingsErrorModel'
import { useDialogFocus } from '../useDialogFocus'
import { providerMonogram } from './provider-monogram'
import { fill } from '../fill-template'
import { uniqueProviderLabel } from '@openassist/shared-contracts'

type LocalizedText = Record<keyof typeof en, string>

function ModelVisibilityPicker({ text, provider, models, onSave }: {
  text: LocalizedText
  provider: Provider
  models: readonly { id: string; name: string }[]
  onSave: (ids: string[]) => Promise<void>
}): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [pending, setPending] = useState<string[] | null>(null)
  const saving = pending !== null
  const selected = new Set([provider.defaultModel, ...(pending ?? provider.visibleModels ?? [])])
  const count = models.filter(model => selected.has(model.id)).length
  const term = query.trim().toLowerCase()
  const matches = models.filter(model => model.name.toLowerCase().includes(term) || model.id.toLowerCase().includes(term))
  const save = async (ids: string[]): Promise<void> => {
    setPending(ids)
    try { await onSave(ids) } finally { setPending(null) }
  }
  const extras = models.filter(model => model.id !== provider.defaultModel)
  return (
    <details className="provider-model-visibility" onToggle={event => { if (!event.currentTarget.open) setQuery('') }}>
      <summary>
        <span>{text.provVisibleModels}</span>
        <strong>{count} / {models.length}</strong>
      </summary>
      <small>{text.provVisibleModelsHint}</small>
      <input type="search" className="provider-model-search" value={query} onChange={event => setQuery(event.target.value)}
        placeholder={text.provSearchModels} aria-label={text.provSearchModels} />
      <div className="provider-model-checks" role="group" aria-label={text.provVisibleModels} aria-busy={saving}>
        {matches.map(model => (
          <label key={model.id} title={model.id}>
            <input type="checkbox" checked={selected.has(model.id)} disabled={saving || model.id === provider.defaultModel}
              onChange={event => {
                const add = event.target.checked
                void save(extras.filter(item => item.id === model.id ? add : selected.has(item.id)).map(item => item.id))
              }} />
            <span>{model.name}{model.id !== model.name && <code>{model.id}</code>}</span>
            {model.id === provider.defaultModel && <em>{text.provPinnedDefault}</em>}
          </label>
        ))}
        {matches.length === 0 && <small>{text.provNoMatchingModels}</small>}
      </div>
      {extras.length > 0 && <button type="button" className="provider-model-show-all" disabled={saving}
        onClick={() => void save(count === models.length ? [] : extras.map(model => model.id))}>
        {count === models.length ? text.provResetVisibleModels : text.provShowAllModels}
      </button>}
    </details>
  )
}

const providerOptions: Array<{ kind: ProviderKind; label: string; labelKey?: keyof typeof en; needsKey: boolean; optionalKey?: boolean; baseUrl?: string }> = [
  { kind: 'openai', label: 'OpenAI', needsKey: true },
  { kind: 'anthropic', label: 'Anthropic', needsKey: true },
  { kind: 'google', label: 'Google Gemini', needsKey: true },
  { kind: 'openrouter', label: 'OpenRouter', needsKey: true },
  { kind: 'groq', label: 'Groq', needsKey: true },
  { kind: 'mistral', label: 'Mistral', needsKey: true },
  { kind: 'deepseek', label: 'DeepSeek', needsKey: true },
  { kind: 'local', label: 'Local API', labelKey: 'provProviderLocal', needsKey: false, optionalKey: true, baseUrl: 'http://127.0.0.1:1234/v1' },
  { kind: 'ollama', label: 'Ollama', needsKey: false, baseUrl: 'http://127.0.0.1:11434/v1' },
  { kind: 'custom', label: 'Custom endpoint', labelKey: 'provProviderCustom', needsKey: true }
]

export function ProviderSettings({ text }: { text: LocalizedText }): React.JSX.Element {
  // One announcement for every provider mutation. Model lists in other sections
  // (the CODE dock, the setup dialog's status line) listen to THIS event so a
  // newly connected provider appears there without a restart or a section flip.
  const announceProvidersChanged = (): void => {
    window.dispatchEvent(new Event('openassist:providers-changed'))
  }
  const optionLabel = (option: (typeof providerOptions)[number]): string =>
    option.labelKey ? text[option.labelKey] : option.label
  const [providers, setProviders] = useState<Provider[]>([])
  const [selected, setSelected] = useState<(typeof providerOptions)[number] | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [label, setLabel] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [protocol, setProtocol] = useState<GatewayProtocol>('chat/completions')
  const endpointUrl = selected?.kind === 'custom' || selected?.kind === 'local'
    ? gatewayUrl(baseUrl, protocol) : baseUrl.trim()
  const [apiKey, setApiKey] = useState('')
  const [defaultModel, setDefaultModel] = useState('')
  const [enabled, setEnabled] = useState(true)
  const [reasoningOverride, setReasoningOverride] = useState<ModelReasoningCapabilities | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<OpError<ProviderOp> | null>(null)
  const [switching, setSwitching] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [checkingProvider, setCheckingProvider] = useState<string | null>(null)
  const [connectionStatus, setConnectionStatus] = useState<Record<string, string>>({})
  const [connectionTone, setConnectionTone] = useState<Record<string, 'ok' | 'error'>>({})
  // Optional discovery lists models without claiming a successful generation.
  const [previewing, setPreviewing] = useState(false)
  const [previewStatus, setPreviewStatus] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null)
  const errorChrome = buildErrorChrome(text)
  const errorRecord = error === null ? null : providerErrorToSx(error, text)
  const [providerModels, setProviderModels] = useState<Record<string, ModelMetadata[]>>({})
  const dialogVersion = useRef(0)
  const previewVersion = useRef(0)
  const refreshVersion = useRef(0)
  const providerVersions = useRef<Record<string, number>>({})
  const [previewModels, setPreviewModels] = useState<ModelMetadata[]>([])
  const dialogRef = useRef<HTMLElement>(null)
  const closeDialog = (): void => {
    dialogVersion.current++
    previewVersion.current++
    setPreviewing(false)
    setPreviewModels([])
    setBusy(false)
    setSelected(null)
    setEditingId(null)
    setApiKey('')
    setDefaultModel('')
    setError(null)
    setPreviewStatus(null)
  }
  // The connect-provider dialog declares aria-modal; make it behave modally
  // (focus in on open, Tab trapped, Escape closes, focus restored on close).
  useDialogFocus(selected !== null, closeDialog, dialogRef)

  const refresh = async (): Promise<void> => {
    const version = ++refreshVersion.current
    let result
    try { result = await window.desktopApi.providers.list() }
    catch (cause) { if (version === refreshVersion.current) setError(opError('load', cause)); return }
    if (version !== refreshVersion.current) return
    if (result.ok) {
      setProviders(result.data)
      setProviderModels(Object.fromEntries(result.data.map(provider => [provider.id, provider.models])))
    } else setError(opError('load', result.error))
  }

  useEffect(() => {
    void refresh()
    const changed = (): void => { void refresh() }
    window.addEventListener('openassist:providers-changed', changed)
    return () => { refreshVersion.current++; dialogVersion.current++; previewVersion.current++; window.removeEventListener('openassist:providers-changed', changed) }
  }, [])
  useEffect(() => { previewVersion.current++; setPreviewStatus(null); setPreviewModels([]); setPreviewing(false) }, [selected, editingId, label, baseUrl, apiKey, protocol])

  const openSetup = (option: (typeof providerOptions)[number]): void => {
    dialogVersion.current++; previewVersion.current++; setPreviewModels([]); setPreviewing(false); setBusy(false)
    setSelected(option)
    setEditingId(null)
    setLabel(uniqueProviderLabel(optionLabel(option), providers))
    setProtocol('chat/completions')
    setBaseUrl(option.baseUrl ?? '')
    setApiKey('')
    setDefaultModel('')
    setEnabled(true)
    setReasoningOverride(null)
    setError(null)
    setPreviewStatus(null)
  }

  const openEdit = (provider: Provider): void => {
    dialogVersion.current++; previewVersion.current++; setPreviewModels([]); setPreviewing(false); setBusy(false)
    const option = providerOptions.find((candidate) => candidate.kind === provider.kind)
      ?? { kind: provider.kind, label: provider.label, needsKey: true }
    setSelected(option)
    setEditingId(provider.id)
    setLabel(provider.label)
    setProtocol(gatewayProtocol(provider.baseUrl ?? '') ?? 'chat/completions')
    setBaseUrl(provider.baseUrl ?? option.baseUrl ?? '')
    setApiKey('')
    setDefaultModel(provider.defaultModel ?? '')
    setEnabled(provider.enabled)
    setReasoningOverride(provider.reasoningCapabilities ?? null)
    setError(null)
    setPreviewStatus(null)
  }

  const save = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    if (!selected || busy) return
    const dialog = dialogVersion.current
    setBusy(true)
    setError(null)
    try {
      if (editingId) {
        providerVersions.current[editingId] = (providerVersions.current[editingId] ?? 0) + 1
        setCheckingProvider(current => current === editingId ? null : current)
        const result = await window.desktopApi.providers.update({
          id: editingId,
          label,
          ...(endpointUrl ? { baseUrl: endpointUrl } : {}),
          ...(apiKey ? { apiKey } : {}),
          ...(defaultModel.trim() ? { defaultModel: defaultModel.trim() } : {}),
          enabled,
          reasoningCapabilities: reasoningOverride
        })
        if (!result.ok) {
          if (dialog === dialogVersion.current) setError(opError('save', result.error))
          return
        }
        setProviders((current) => current.map((provider) => provider.id === editingId ? result.data : provider))
        // The server invalidates discovery when credentials/endpoint change.
        setProviderModels(current => ({ ...current, [editingId]: result.data.models }))
        announceProvidersChanged()
        if (dialog === dialogVersion.current) closeDialog()
        if (enabled) void discoverModels(editingId)
        return
      }
      const result = await window.desktopApi.providers.create({
        kind: selected.kind,
        label,
        ...(endpointUrl ? { baseUrl: endpointUrl } : {}),
        ...(apiKey ? { apiKey } : {}),
        ...(defaultModel.trim() ? { defaultModel: defaultModel.trim() } : {}),
        ...(reasoningOverride === null ? {} : { reasoningCapabilities: reasoningOverride })
      })
      if (!result.ok) {
        if (dialog === dialogVersion.current) setError(opError('save', result.error))
        return
      }
      setProviders((current) => [...current, result.data])
      announceProvidersChanged()
      if (dialog === dialogVersion.current) closeDialog()
      void discoverModels(result.data.id)
    } catch {
      if (dialog === dialogVersion.current) setError(opError('save', text.provValidateFailed))
    } finally {
      if (dialog === dialogVersion.current) setBusy(false)
    }
  }

  const discoverModels = async (id: string): Promise<void> => {
    const version = (providerVersions.current[id] ?? 0) + 1
    providerVersions.current[id] = version
    setCheckingProvider(id)
    setError(null)
    setConnectionStatus((current) => ({ ...current, [id]: text.provTesting }))
    setConnectionTone((current) => { const next = { ...current }; delete next[id]; return next })
    try {
      const result = await window.desktopApi.providers.discoverModels(id)
      if (providerVersions.current[id] !== version) return
      if (result.ok) {
        setProviderModels((current) => ({ ...current, [id]: result.data.models }))
        announceProvidersChanged()
        if (result.data.models.length === 0) {
          setConnectionStatus((current) => ({ ...current, [id]: text.provNoModels }))
          setConnectionTone((current) => ({ ...current, [id]: 'error' }))
        } else {
          const provider = providers.find((candidate) => candidate.id === id)
          const status = typeof provider?.defaultModel === 'string' && provider.defaultModel.length > 0
            ? fill(text.provReadyUsing, { model: provider.defaultModel })
            : fill(text.provModelsLoaded, { count: String(result.data.models.length), ms: String(Math.round(result.data.latencyMs)) })
          setConnectionStatus((current) => ({ ...current, [id]: status }))
          setConnectionTone((current) => {
            const next = { ...current }
            if (typeof provider?.defaultModel === 'string' && provider.defaultModel.length > 0) next[id] = 'ok'
            else delete next[id]
            return next
          })
        }
      } else {
        // A per-provider test status is a one-line row state, not a §31 card: it shows the
        // normalized specific cause (never the raw backend field, never a generic phrase).
        setConnectionStatus((current) => ({ ...current, [id]: result.error.message }))
        setConnectionTone((current) => ({ ...current, [id]: 'error' }))
      }
    } catch {
      if (providerVersions.current[id] !== version) return
      setConnectionStatus((current) => ({ ...current, [id]: text.provVerifyFailed }))
      setConnectionTone((current) => ({ ...current, [id]: 'error' }))
    } finally {
      setCheckingProvider(current => current === id && providerVersions.current[id] === version ? null : current)
    }
  }

  // Test connection BEFORE the provider is saved (or before changed credentials
  // are committed): lists the provider's REAL models through providers.preview —
  // nothing is persisted, and an edit that left the key blank reuses the stored one.
  const previewConnection = async (): Promise<void> => {
    if (!selected) return
    const version = ++previewVersion.current
    setPreviewing(true)
    setPreviewStatus(null)
    try {
      const result = await window.desktopApi.providers.preview({
        kind: selected.kind,
        label,
        ...(endpointUrl ? { baseUrl: endpointUrl } : {}),
        ...(apiKey ? { apiKey } : {}),
        ...(editingId ? { providerId: editingId } : {})
      })
      if (version !== previewVersion.current) return
      if (result.ok) {
        setPreviewModels(result.data.models)
        setPreviewStatus({
          text: result.data.models.length === 0
            ? text.provNoModels
            : fill(text.provModelsLoaded, { count: String(result.data.models.length), ms: String(Math.round(result.data.latencyMs)) }),
          tone: result.data.models.length === 0 ? 'error' : 'ok'
        })
      } else {
        setPreviewStatus({ text: result.error.message, tone: 'error' })
      }
    } catch {
      if (version === previewVersion.current) setPreviewStatus({ text: text.provVerifyFailed, tone: 'error' })
    } finally {
      if (version === previewVersion.current) setPreviewing(false)
    }
  }

  // Picking a model in the dropdown saves it as the default DIRECTLY — no verify
  // step, by product policy. The real chat/IDE turn is where a failing model
  // shows its real error, which is the feedback the user chose.
  const saveVisibleModels = async (id: string, visibleModels: string[]): Promise<void> => {
    try {
      const result = await window.desktopApi.providers.update({ id, visibleModels })
      if (!result.ok) { setError(opError('save', result.error)); return }
      setProviders(current => current.map(provider => provider.id === id ? result.data : provider))
      announceProvidersChanged()
    } catch (cause) { setError(opError('save', cause)) }
  }

  const selectDefaultModel = async (id: string, model: string): Promise<void> => {
    const version = (providerVersions.current[id] ?? 0) + 1
    providerVersions.current[id] = version
    setCheckingProvider(id)
    setConnectionStatus((current) => ({ ...current, [id]: text.provSaving }))
    setConnectionTone((current) => { const next = { ...current }; delete next[id]; return next })
    try {
      const result = await window.desktopApi.providers.setDefaultModel({ id, model })
      if (providerVersions.current[id] !== version) return
      if (!result.ok) {
        setConnectionStatus((current) => ({ ...current, [id]: result.error.message }))
        setConnectionTone((current) => ({ ...current, [id]: 'error' }))
        return
      }
      setProviders((current) => current.map((provider) => provider.id === id ? result.data : provider))
      announceProvidersChanged()
      setConnectionStatus((current) => ({
        ...current,
        [id]: fill(text.provReadyUsing, { model })
      }))
      setConnectionTone((current) => ({ ...current, [id]: 'ok' }))
    } catch {
      if (providerVersions.current[id] !== version) return
      setConnectionStatus((current) => ({ ...current, [id]: text.provVerifyFailed }))
      setConnectionTone((current) => ({ ...current, [id]: 'error' }))
    } finally {
      setCheckingProvider(current => current === id && providerVersions.current[id] === version ? null : current)
    }
  }

  const remove = async (id: string): Promise<void> => {
    if (confirmDelete !== id) {
      setConfirmDelete(id)
      return
    }
    providerVersions.current[id] = (providerVersions.current[id] ?? 0) + 1
    const result = await window.desktopApi.providers.delete(id)
    if (result.ok) {
      setProviders((current) => current.filter((provider) => provider.id !== id))
      announceProvidersChanged()
      setConfirmDelete(null)
    } else setError(opError('remove', result.error))
  }

  const toggleProvider = async (provider: Provider): Promise<void> => {
    setSwitching(provider.id)
    try {
      const result = await window.desktopApi.providers.update({ id: provider.id, enabled: !provider.enabled })
      if (!result.ok) { setError(opError('save', result.error)); return }
      setProviders(current => current.map(item => item.id === provider.id ? result.data : item))
      announceProvidersChanged()
    } catch (cause) {
      setError(opError('save', cause))
    } finally { setSwitching(null) }
  }

  return <>
    <section className="provider-catalog">
      <h3><Cloud size={15} /> {text.provSectionTitle}</h3>
      <p>{text.provSectionDesc}</p>
      {providers.length > 0 && <div className="configured-providers">{providers.map((provider) => {
        const models = providerModels[provider.id] ?? []
        const options = models.map((model) => ({ id: model.id, name: model.name }))
        const current = provider.defaultModel
        if (current && !options.some((option) => option.id === current)) options.unshift({ id: current, name: current })
        const selectedIds = new Set([current, ...(provider.visibleModels ?? [])])
        const status = connectionStatus[provider.id]
        const tone = connectionTone[provider.id]
        const statusText = !provider.enabled ? 'Off · models hidden' : status ?? (typeof provider.defaultModel === 'string' && provider.defaultModel.length > 0
          ? fill(text.provReadyUsing, { model: provider.defaultModel })
          : `${provider.configured ? text.provSecurelyConfigured : text.provKeyNotRequired} · ${provider.kind}`)
        const checking = checkingProvider === provider.id
        return <div key={provider.id} className="provider-row">
          <div className="provider-head">
            <span className="provider-avatar">{providerMonogram(provider.label)}</span>
            <span className="provider-meta">
              <strong>{provider.label}</strong>
              {/* The line truncates in the 360px panel; the title keeps the full status
                    (current model, or the last failure) readable on hover. */}
              <small data-tone={tone ?? (status ? undefined : 'idle')} title={statusText}>{statusText}</small>
            </span>
            <span className="provider-actions">
              <button type="button" className="provider-switch" role="switch" aria-label={provider.label} aria-checked={provider.enabled} disabled={switching !== null} onClick={() => void toggleProvider(provider)}><span aria-hidden="true" />{provider.enabled ? 'On' : 'Off'}</button>
              <button onClick={() => openEdit(provider)} title={fill(text.provEditAria, { label: provider.label })} aria-label={fill(text.provEditAria, { label: provider.label })}><Pencil size={13} /></button>
              <button onClick={() => void remove(provider.id)} data-confirm={confirmDelete === provider.id} aria-label={fill(text.provRemoveAria, { label: provider.label })}>{confirmDelete === provider.id ? text.provConfirm : <Trash2 size={13} />}</button>
            </span>
          </div>
          <div className="provider-tools">
            <button className="provider-test" onClick={() => void discoverModels(provider.id)} disabled={checking || !provider.enabled} title={'Fetch available models (optional)'} aria-label={fill(text.provTestConnAria, { label: provider.label })}>{checking ? <LoaderCircle size={13} className="spin" /> : <RefreshCw size={13} />}<span>{text.provFetchModels}</span></button>
            {provider.enabled && provider.defaultModel && <ModelCapabilityCheck key={provider.id + provider.defaultModel} id={provider.id} model={provider.defaultModel} saved={provider.verification} />}
          </div>
          {provider.enabled && options.length > 0 && <>
            <label className="provider-model">
              <span>{fill(text.provDefaultModelFor, { label: provider.label })}</span>
              <NativeSelect searchable value={provider.defaultModel ?? ''} onChange={event => void selectDefaultModel(provider.id, event.target.value)}>
                <option value="" disabled>{text.provSelectDefaultModel}</option>
                {options.map(model => <option key={model.id} value={model.id} data-search-only={!selectedIds.has(model.id)}>
                  {model.name === model.id ? model.name : model.name + ' · ' + model.id}
                </option>)}
              </NativeSelect>
            </label>
            <ModelVisibilityPicker text={text} provider={provider} models={options} onSave={ids => saveVisibleModels(provider.id, ids)} />
          </>}
        </div>
      })}</div>}
      <div className="provider-grid">
        {([false, true] as const).map(endpoint => (
          <div className="provider-family" key={String(endpoint)}>
            <h4>{endpoint ? text.provOwnEndpoint : text.provHostedServices}</h4>
            <div className="provider-choices">{providerOptions.filter(option =>
              (option.kind === 'local' || option.kind === 'ollama' || option.kind === 'custom') === endpoint
            ).map(provider => (
              <button type="button" key={provider.kind} onClick={() => openSetup(provider)}>
                <span className="provider-choice-icon" aria-hidden="true">{endpoint ? <Monitor size={15} /> : providerMonogram(optionLabel(provider))}</span>
                <span>{optionLabel(provider)}</span><Plus size={13} aria-hidden="true" />
              </button>
            ))}</div>
          </div>
        ))}
      </div>
      {errorRecord !== null && !selected && (
        <ErrorAnatomy key={`${errorRecord.what}\u0000${errorRecord.why}`} error={errorRecord} chrome={errorChrome} />
      )}
    </section>

    {selected && createPortal(<div className="modal-backdrop provider-connection-backdrop" role="presentation">
      <section className="provider-dialog provider-connection" role="dialog" aria-modal="true" aria-labelledby="provider-dialog-title" ref={dialogRef} tabIndex={-1}>
        <header><div><small>{editingId ? text.provEditEyebrow : text.provSetupEyebrow}</small><h2 id="provider-dialog-title">{fill(editingId ? text.provEditProvider : text.provConnect, { name: optionLabel(selected) })}</h2></div><button onClick={closeDialog} aria-label={text.provCloseDialog}><X size={17} /></button></header>
        <div className="security-note"><ShieldCheck size={17} /><span><strong>{text.provStoredOsEnc}</strong><small>{text.provStoredOsEncDesc}</small></span></div>
        <form onSubmit={(event) => void save(event)}>
          <label><span>{text.profDisplayName}</span><input value={label} onChange={(event) => setLabel(event.target.value)} required maxLength={80} /></label>
          {(selected.kind === 'custom' || selected.kind === 'local' || selected.kind === 'ollama') && <label><span>{text.provBaseUrl}</span><input type="url" value={baseUrl} onChange={(event) => {
            setBaseUrl(event.target.value)
            const detected = gatewayProtocol(event.target.value)
            if (detected) setProtocol(detected)
          }} required /></label>}
          {(selected.kind === 'custom' || selected.kind === 'local') && <>
            <label><span>API format</span><NativeSelect value={protocol} onChange={event => {
              const choice = event.target.value as GatewayProtocol
              setProtocol(choice)
              if (gatewayProtocol(baseUrl)) setBaseUrl(gatewayUrl(baseUrl, choice))
            }}>
              <option value="chat/completions">Chat Completions · Bearer</option>
              <option value="responses">OpenAI Responses · Bearer</option>
              <option value="messages">Anthropic Messages · x-api-key</option>
            </NativeSelect></label>
            <p className="provider-preview-status">{protocol === 'chat/completions'
              ? 'Paste your API base URL or the full chat endpoint.'
              : 'Paste the API root including any version prefix, or the full /' + protocol + ' URL.'}
              {' '}If model discovery is unavailable, enter the model ID below.</p>
          </>}
          {(selected.needsKey || selected.optionalKey) && <label><span>{text.provApiKey} {editingId ? text.provApiKeyOptional : (selected.optionalKey ? text.provApiKeyOptional : '')}</span><div className="key-input"><KeyRound size={15} /><input type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} required={selected.needsKey && !editingId} autoComplete="off" placeholder={editingId ? text.provApiKeyKeep : undefined} /></div></label>}
          {/* MANUAL MODEL ENTRY is back BY POLICY: there is no verification gate
              anymore (a configured model is usable immediately; the real turn
              surfaces the real error), so a user whose endpoint does not serve
              /models must still be able to type the model id and GO. */}
          <label><span>{text.provDefaultModelField}</span><input value={defaultModel} onChange={(event) => setDefaultModel(event.target.value)} placeholder={text.provDefaultModelPlaceholder} /></label>
          <ReasoningOverride value={reasoningOverride} onChange={setReasoningOverride} />
          {previewModels.length > 0 && <label><span>Fetched models</span><NativeSelect searchable value={defaultModel} onChange={event => setDefaultModel(event.target.value)}>
            <option value="">Choose a model or type one above</option>
            {defaultModel && !previewModels.some(model => model.id === defaultModel) && <option value={defaultModel}>{defaultModel}</option>}
            {previewModels.map(model => <option key={model.id} value={model.id}>{model.name}</option>)}
          </NativeSelect></label>}
          {editingId && <label className="provider-enabled"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /><span>{text.provEnabledLabel}</span></label>}
          {previewStatus !== null && <p className="provider-preview-status" data-tone={previewStatus.tone} role="status">{previewStatus.text}</p>}
          {errorRecord !== null && (
            <ErrorAnatomy key={`${errorRecord.what}\u0000${errorRecord.why}`} error={errorRecord} chrome={errorChrome} />
          )}
          <div className="dialog-actions">
            <button type="button" className="secondary-button" onClick={() => void previewConnection()} disabled={previewing || busy || !!(editingId && providers.find(item => item.id === editingId)?.enabled === false)} title={'Fetch available models (optional)'}>
              {previewing ? <LoaderCircle size={15} className="spin" /> : <RefreshCw size={15} />}
              <span>{previewing ? text.provTesting : 'Fetch models'}</span>
            </button>
            <button type="button" className="secondary-button" onClick={closeDialog}>{text.provCancel}</button>
            <button type="submit" className="primary-button" disabled={busy}>{busy ? <LoaderCircle size={15} className="spin" /> : <ShieldCheck size={15} />}{busy ? text.provSaving : (editingId ? text.provSaveChanges : text.skillSaveSecurely)}</button>
          </div>
        </form>
      </section>
    </div>, document.body)}
  </>
}
