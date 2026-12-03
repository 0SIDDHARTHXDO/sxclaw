// Model inspector (PRD §11.6): the right-hand panel for the selected model, three tabs — Details
// (identity, residency, context, size, load state, placement, speed, price), Capabilities (every
// capability with present/absent state), and Usage (measured speed and first-token latency). It
// closes on compact widths where it becomes a drawer. Presentational: all copy comes from the model.
import { useState } from 'react'
import { X, Check, Minus, Wrench, Eye, MonitorSmartphone, Brain, ScrollText, Zap, Clock } from 'lucide-react'
import { Tabs } from '../primitives/Tabs'
import { IconButton } from '../primitives/IconButton'
import { ResidencyGlyph } from '../aperture/ResidencyGlyph'
import {
  type ModelEntry, type ProviderEntry, type ModelCapability,
  MODEL_INSPECTOR_TABS, MODEL_INSPECTOR_TAB_LABEL, MODEL_RESIDENCY_LABEL, modelResidencyGlyph,
  CAPABILITY_ORDER, CAPABILITY_LABEL, contextWindowLabel, formatBytes, speedLabel, firstTokenLabel,
  priceRowLabel, placementBadgeLabel, placementMemoryLabel, LOAD_STATE_LABEL,
} from './modelsModel'

const CAP_ICON: Record<ModelCapability, React.ComponentType<{ size?: number }>> = {
  tools: Wrench, vision: Eye, 'computer-use': MonitorSmartphone, reasoning: Brain, 'long-context': ScrollText,
}

export interface ModelInspectorProps {
  model: ModelEntry | null
  provider?: ProviderEntry
  onClose?: () => void
}

function Row(props: { label: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="ap-mi-row">
      <span className="ap-mi-row-label t-mono-xs">{props.label}</span>
      <span className="ap-mi-row-value t-body-s">{props.children}</span>
    </div>
  )
}

// @APPEND-INSPECTOR
function DetailsPanel(props: { model: ModelEntry; provider: ProviderEntry | undefined }): React.JSX.Element {
  const { model, provider } = props
  const ftl = firstTokenLabel(model.speed)
  const price = priceRowLabel(model.price)
  return (
    <div className="ap-mi-panel">
      <Row label="Provider">{provider?.name ?? '—'}</Row>
      <Row label="Residency">
        <span className="ap-mi-residency">
          <ResidencyGlyph residency={modelResidencyGlyph(model.residency)} size={12} label={MODEL_RESIDENCY_LABEL[model.residency]} />
          {MODEL_RESIDENCY_LABEL[model.residency]}
        </span>
      </Row>
      {model.quant ? <Row label="Quantization">{model.quant}</Row> : null}
      <Row label="Context">{contextWindowLabel(model.contextTokens)}</Row>
      {model.sizeBytes !== undefined ? <Row label="Size on disk">{formatBytes(model.sizeBytes)}</Row> : null}
      {model.loadState ? <Row label="State">{LOAD_STATE_LABEL[model.loadState]}</Row> : null}
      {model.placement ? (
        <Row label="Placement">
          <span className="ap-mi-placement">
            <span>{placementBadgeLabel(model.placement)}</span>
            <span className="ap-mi-placement-mem t-mono-xs">{placementMemoryLabel(model.placement)}</span>
          </span>
        </Row>
      ) : null}
      <Row label="Speed">{speedLabel(model.speed)}</Row>
      {ftl ? <Row label="First token">{ftl}</Row> : null}
      {price ? <Row label="Price">{price}</Row> : null}
    </div>
  )
}

function CapabilitiesPanel(props: { model: ModelEntry }): React.JSX.Element {
  const { model } = props
  return (
    <ul className="ap-mi-caps" role="list">
      {CAPABILITY_ORDER.map((c) => {
        const has = model.capabilities.includes(c)
        const Icon = CAP_ICON[c]
        return (
          <li key={c} className={`ap-mi-cap${has ? ' is-on' : ' is-off'}`}>
            <Icon size={13} />
            <span className="ap-mi-cap-label t-body-s">{CAPABILITY_LABEL[c]}</span>
            {has ? <Check size={13} aria-label="supported" /> : <Minus size={13} aria-label="not supported" />}
          </li>
        )
      })}
    </ul>
  )
}

function UsagePanel(props: { model: ModelEntry }): React.JSX.Element {
  const { model } = props
  return (
    <div className="ap-mi-panel">
      <Row label="Throughput"><Zap size={12} aria-hidden /> {speedLabel(model.speed)}</Row>
      <Row label="First token"><Clock size={12} aria-hidden /> {firstTokenLabel(model.speed) ?? 'Not measured'}</Row>
      <p className="ap-mi-usage-note t-mono-xs">Usage is measured on this machine and stays local.</p>
    </div>
  )
}
// @APPEND-INSPECTOR-MAIN
export function ModelInspector(props: ModelInspectorProps): React.JSX.Element {
  const { model, provider, onClose } = props
  const [tab, setTab] = useState<string>('details')

  if (!model) {
    return (
      <aside className="ap-model-inspector is-empty" aria-label="Model details">
        <p className="ap-mi-empty t-body-s">Select a model to see its details.</p>
      </aside>
    )
  }

  const tabs = MODEL_INSPECTOR_TABS.map((id) => ({ id, label: MODEL_INSPECTOR_TAB_LABEL[id] }))
  return (
    <aside className="ap-model-inspector" aria-label={`${model.name} details`}>
      <header className="ap-mi-header">
        <span className="ap-mi-name t-label-m">{model.name}</span>
        {onClose ? (
          <IconButton label="Close details" icon={<X size={15} />} size="s" variant="ghost" onClick={onClose} />
        ) : null}
      </header>
      <Tabs
        tabs={tabs}
        value={tab}
        onChange={setTab}
        variant="underline"
        label="Model detail sections"
        renderPanel={(id) =>
          id === 'details' ? <DetailsPanel model={model} provider={provider} />
            : id === 'capabilities' ? <CapabilitiesPanel model={model} />
              : <UsagePanel model={model} />}
        className="ap-mi-tabs"
      />
    </aside>
  )
}

