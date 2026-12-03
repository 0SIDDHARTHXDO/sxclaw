// Model Row (PRD §11.6, §13.25): a 52 px two-line row. Line 1 — a 2 px residency stripe, provider
// glyph + name + quant, capability chips (≤4 then "+N"), context window, and a speed read (tokens/sec
// + a 12-tick bar scaled to the fastest measured, plus first-token latency). Line 2 — for a local
// model, either the placement badge ("GPU, CUDA" / "Split: …") with its memory line, or the load
// state + its action; for a cloud model, the per-million price. Right edge: a "Default" label and the
// overflow menu. Presentational only — every string comes from modelsModel. Never says GPU on CPU.
import { Wrench, Eye, MonitorSmartphone, Brain, ScrollText, Cpu, Cloud, HardDrive, MoreHorizontal, Zap } from 'lucide-react'
import { Chip } from '../primitives/Chip'
import { Progress } from '../primitives/Progress'
import { Button } from '../primitives/Button'
import { IconButton } from '../primitives/IconButton'
import { ResidencyGlyph } from '../aperture/ResidencyGlyph'
import {
  type ModelEntry, type ProviderEntry, type ModelCapability, type LoadState,
  MODEL_RESIDENCY_LABEL, modelResidencyGlyph, visibleCapabilities, CAPABILITY_LABEL,
  contextWindowLabel, speedLabel, speedAccessibleLabel, firstTokenLabel, speedTickFraction,
  placementBadgeLabel, placementMemoryLabel, priceRowLabel, LOAD_STATE_LABEL, LOAD_STATE_TOKEN,
  loadStateAction, downloadFraction, downloadProgressLabel, SPEED_TICKS,
} from './modelsModel'

const CAPABILITY_ICON: Record<ModelCapability, React.ComponentType<{ size?: number }>> = {
  tools: Wrench, vision: Eye, 'computer-use': MonitorSmartphone, reasoning: Brain, 'long-context': ScrollText,
}

export interface ModelRowProps {
  model: ModelEntry
  provider: ProviderEntry
  fastestTps: number       // scales the 12-tick speed bar across the machine (§11.6)
  isDefault?: boolean
  selected?: boolean
  compact?: boolean        // <1280: price + chips wrap to a 2nd line
  dimmed?: boolean         // unreachable provider dims its rows to 60%
  onSelect?: () => void
  onPrimaryAction?: () => void   // load / download / unload / placement
  onOpenPlacement?: (rect: { left: number; bottom: number; width: number }) => void
  onOpenMenu?: (rect: { left: number; bottom: number; width: number }) => void
}
// The second line for a LOCAL model: placement badge + memory, or the load state + its action.
function LocalSecondLine(props: {
  model: ModelEntry
  onPrimaryAction: (() => void) | undefined
  onOpenPlacement: ((rect: { left: number; bottom: number; width: number }) => void) | undefined
}): React.JSX.Element {
  const { model, onPrimaryAction, onOpenPlacement } = props
  const state: LoadState = model.loadState ?? 'not-downloaded'
  const action = loadStateAction(state, model.sizeBytes)
  const showPlacement = (state === 'loaded' || state === 'generating') && model.placement
  const openPlacement = (e: React.MouseEvent<HTMLElement>): void => {
    e.stopPropagation()
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    onOpenPlacement?.({ left: r.left, bottom: r.bottom, width: r.width })
  }
  return (
    <div className="ap-model-row-line2">
      {showPlacement && model.placement ? (
        onOpenPlacement ? (
          <button type="button" className="ap-model-placement is-button" onClick={openPlacement}
            aria-label={`Change placement — ${placementBadgeLabel(model.placement)}`}>
            <Cpu size={12} aria-hidden />
            <span className="ap-model-placement-badge t-mono-s">{placementBadgeLabel(model.placement)}</span>
            <span className="ap-model-placement-mem t-mono-xs">{placementMemoryLabel(model.placement)}</span>
          </button>
        ) : (
          <span className="ap-model-placement">
            <Cpu size={12} aria-hidden />
            <span className="ap-model-placement-badge t-mono-s">{placementBadgeLabel(model.placement)}</span>
            <span className="ap-model-placement-mem t-mono-xs">{placementMemoryLabel(model.placement)}</span>
          </span>
        )
      ) : null}
      <span className="ap-model-load">
        <span className="ap-model-load-dot" style={{ background: LOAD_STATE_TOKEN[state] }} aria-hidden />
        <span className="ap-model-load-label t-body-s">{LOAD_STATE_LABEL[state]}</span>
        {state === 'downloading' ? (
          <>
            <Progress type="ticks" ticks={12} value={downloadFraction(model)} max={1} state="running"
              label={downloadProgressLabel(model)} className="ap-model-load-bar" />
            <span className="ap-model-load-sub t-mono-xs">{downloadProgressLabel(model)}</span>
          </>
        ) : null}
        {state === 'loading' || state === 'verifying' || state === 'unloading' ? (
          <Progress type="ticks" ticks={12} indeterminate state="running" className="ap-model-load-bar"
            label={LOAD_STATE_LABEL[state]} />
        ) : null}
      </span>
      {action ? (
        <Button variant="ghost" size="s" onClick={onPrimaryAction}>{action}</Button>
      ) : null}
    </div>
  )
}
// Provider glyph on line 1: an on-device runtime reads as a chip, cloud as a cloud, disk-backed local.
function providerGlyph(provider: ProviderEntry, model: ModelEntry): React.JSX.Element {
  if (provider.residency === 'on-device') {
    return model.loadState === 'on-disk' || model.loadState === 'not-downloaded'
      ? <HardDrive size={16} aria-hidden />
      : <Cpu size={16} aria-hidden />
  }
  return <Cloud size={16} aria-hidden />
}

// The speed read: tokens/sec p50, a 12-tick bar scaled to the fastest measured, first-token latency.
function SpeedRead(props: { model: ModelEntry; fastestTps: number }): React.JSX.Element {
  const { model, fastestTps } = props
  const measured = model.speed?.tokensPerSec !== undefined
  const isFastest = measured && model.speed?.tokensPerSec === fastestTps && fastestTps > 0
  const ftl = firstTokenLabel(model.speed)
  return (
    <span className="ap-model-speed" title={speedAccessibleLabel(model.speed, Boolean(isFastest))}>
      <Zap size={11} aria-hidden className="ap-model-speed-icon" />
      <span className={`ap-model-speed-value t-mono-s${measured ? '' : ' is-unmeasured'}`}>{speedLabel(model.speed)}</span>
      {measured ? (
        <Progress type="ticks" ticks={SPEED_TICKS} value={speedTickFraction(model.speed?.tokensPerSec, fastestTps)}
          max={1} state="complete" label={speedAccessibleLabel(model.speed, Boolean(isFastest))}
          className="ap-model-speed-bar" />
      ) : null}
      {ftl ? <span className="ap-model-speed-ftl t-mono-xs">{ftl}</span> : null}
    </span>
  )
}

export function ModelRow(props: ModelRowProps): React.JSX.Element {
  const { model, provider, fastestTps, isDefault = false, selected = false, compact = false, dimmed = false } = props
  const { onSelect, onPrimaryAction, onOpenMenu, onOpenPlacement } = props
  const caps = visibleCapabilities(model.capabilities)
  const isLocal = model.residency === 'on-device'
  const price = priceRowLabel(model.price)

  const openMenu = (e: React.MouseEvent<HTMLElement>): void => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    onOpenMenu?.({ left: r.left, bottom: r.bottom, width: r.width })
  }

  return (
    <div
      role="listitem"
      className={`ap-model-row${selected ? ' is-selected' : ''}${compact ? ' is-compact' : ''}${dimmed ? ' is-dimmed' : ''}`}
      tabIndex={0}
      aria-label={`${model.name}, ${MODEL_RESIDENCY_LABEL[model.residency]}`}
      onClick={onSelect}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onSelect?.() } }}
    >
      <span className="ap-model-stripe" data-residency={modelResidencyGlyph(model.residency)} aria-hidden />
      <div className="ap-model-main">
        <div className="ap-model-row-line1">
          <span className="ap-model-identity">
            <span className="ap-model-provider-glyph">{providerGlyph(provider, model)}</span>
            <span className="ap-model-name t-label-m">{model.name}</span>
            {model.quant ? <span className="ap-model-quant t-mono-xs">{model.quant}</span> : null}
            <ResidencyGlyph residency={modelResidencyGlyph(model.residency)} size={12} label={MODEL_RESIDENCY_LABEL[model.residency]} />
          </span>
          <span className="ap-model-caps">
            {caps.shown.map((c) => {
              const Icon = CAPABILITY_ICON[c]
              return <Chip key={c} variant="capability" label={CAPABILITY_LABEL[c]} glyph={<Icon size={11} />} />
            })}
            {caps.overflow > 0 ? <Chip variant="capability" label={`+${caps.overflow}`} /> : null}
          </span>
          <span className="ap-model-ctx t-mono-s" title="Context window">{contextWindowLabel(model.contextTokens)}</span>
          <SpeedRead model={model} fastestTps={fastestTps} />
          <span className="ap-model-right">
            {isDefault ? <span className="ap-model-default t-mono-xs">Default</span> : null}
            <IconButton label={`More actions for ${model.name}`} icon={<MoreHorizontal size={16} />} size="s" variant="ghost" onClick={openMenu} />
          </span>
        </div>
        {isLocal ? (
          <LocalSecondLine model={model} onPrimaryAction={onPrimaryAction} onOpenPlacement={onOpenPlacement} />
        ) : price ? (
          <div className="ap-model-row-line2">
            <span className="ap-model-price t-mono-s">{price}</span>
          </div>
        ) : <div className="ap-model-row-line2" />}
      </div>
    </div>
  )
}

