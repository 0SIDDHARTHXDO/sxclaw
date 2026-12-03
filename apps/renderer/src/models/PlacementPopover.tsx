// Placement popover (PRD §11.6): the panel that decides where a local model runs. A segmented
// Auto / GPU / CPU control, a GPU-layer slider (live in GPU mode to force a split, mirrored and
// locked in Auto/CPU), a context-length select carrying per-step VRAM estimates, and an Advanced
// keep-loaded select — all narrated by a plain-language decision line built from the model helpers.
// Presentational: it computes placement via autoPlacement/placementDecisionLine and reports edits up.
import { useEffect } from 'react'
import { Cpu, Zap, ChevronDown } from 'lucide-react'
import { Slider } from '../primitives/Slider'
import { Select } from '../primitives/Select'
import {
  type PlacementMode, type KeepLoaded, type AutoPlacement,
  PLACEMENT_MODE_ORDER, PLACEMENT_MODE_LABEL, KEEP_LOADED_ORDER, KEEP_LOADED_LABEL,
  autoPlacement, placementDecisionLine, contextLengthOptions, contextWindowLabel,
} from './modelsModel'

export interface PlacementPopoverProps {
  open: boolean
  anchorRect?: { left: number; bottom: number; width: number } | null
  modelName: string
  totalLayers: number
  weightsGb: number
  kvGbPerKTok: number
  maxContextTokens: number
  freeVramGb: number
  hasGpu: boolean
  estTps?: number
  mode: PlacementMode
  gpuLayers: number
  contextTokens: number
  keepLoaded: KeepLoaded
  onChangeMode?: (mode: PlacementMode) => void
  onChangeLayers?: (layers: number) => void
  onChangeContext?: (tokens: number) => void
  onChangeKeepLoaded?: (keep: KeepLoaded) => void
  onClose?: () => void
}

const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n))
const pick = (v: string | string[]): string => (Array.isArray(v) ? v[0] ?? '' : v)

// @APPEND-PLACEMENT

export function PlacementPopover(props: PlacementPopoverProps): React.JSX.Element | null {
  const {
    open, anchorRect = null, modelName, totalLayers, weightsGb, kvGbPerKTok, maxContextTokens,
    freeVramGb, hasGpu, estTps, mode, gpuLayers, contextTokens, keepLoaded,
  } = props
  const { onChangeMode, onChangeLayers, onChangeContext, onChangeKeepLoaded, onClose } = props

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') onClose?.() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  const kvGb = (contextTokens / 1000) * kvGbPerKTok
  const effective: AutoPlacement =
    mode === 'auto'
      ? autoPlacement(weightsGb, kvGb, totalLayers, freeVramGb, hasGpu)
      : mode === 'cpu' || !hasGpu
        ? { onGpu: false, gpuLayers: 0, totalLayers }
        : { onGpu: gpuLayers > 0, gpuLayers: clamp(gpuLayers, 0, totalLayers), totalLayers }
  const decision = placementDecisionLine(effective, freeVramGb, estTps)
  const ctxOptions = contextLengthOptions(maxContextTokens, kvGbPerKTok)
  const sliderValue = mode === 'auto' ? effective.gpuLayers : clamp(gpuLayers, 0, totalLayers)
  const sliderDisabled = mode !== 'gpu' || !hasGpu
  const left = anchorRect ? anchorRect.left : 120
  const top = anchorRect ? anchorRect.bottom + 6 : 120

  return (
    <>
      <div className="ap-placement-backdrop" onClick={() => onClose?.()} aria-hidden />
      <div className="ap-placement-popover" role="dialog" aria-label={`Placement for ${modelName}`}
        style={{ position: 'fixed', left, top }}>
        <div className="ap-placement-head">
          <span className="ap-placement-title t-label-m">Placement</span>
          <span className="ap-placement-model t-mono-xs">{modelName}</span>
        </div>
        {/* @APPEND-PLACEMENT-BODY */}
        <div className="ap-placement-seg" role="radiogroup" aria-label="Placement mode">
          {PLACEMENT_MODE_ORDER.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              className={`ap-placement-seg-btn${mode === m ? ' is-active' : ''}`}
              disabled={m === 'gpu' && !hasGpu}
              onClick={() => onChangeMode?.(m)}
            >
              {m === 'cpu' ? <Cpu size={13} aria-hidden /> : m === 'gpu' ? <Zap size={13} aria-hidden /> : null}
              {PLACEMENT_MODE_LABEL[m]}
            </button>
          ))}
        </div>

        <div className="ap-placement-field">
          <span className="ap-placement-field-label t-mono-xs">GPU layers</span>
          <Slider
            value={sliderValue}
            min={0}
            max={totalLayers}
            step={1}
            disabled={sliderDisabled}
            aria-label="GPU layers on the GPU"
            formatValue={(v) => `${v} / ${totalLayers}`}
            onChange={(v) => onChangeLayers?.(clamp(Math.round(v), 0, totalLayers))}
            className="ap-placement-slider"
          />
        </div>

        <div className="ap-placement-field">
          <Select
            variant="field"
            size="s"
            label={`Context length (max ${contextWindowLabel(maxContextTokens)})`}
            options={ctxOptions.map((o) => ({ value: String(o.tokens), label: `${o.label} · ~${o.estGb.toFixed(1)} GB` }))}
            value={String(contextTokens)}
            onChange={(v) => onChangeContext?.(Number(pick(v)))}
            className="ap-placement-context"
          />
        </div>

        <p className="ap-placement-decision t-body-s" role="status">{decision}</p>

        <details className="ap-placement-advanced">
          <summary className="ap-placement-advanced-summary t-mono-xs">
            <ChevronDown size={12} aria-hidden /> Advanced
          </summary>
          <div className="ap-placement-field">
            <Select
              variant="field"
              size="s"
              label="Keep loaded"
              options={KEEP_LOADED_ORDER.map((k) => ({ value: k, label: KEEP_LOADED_LABEL[k] }))}
              value={keepLoaded}
              onChange={(v) => onChangeKeepLoaded?.(pick(v) as KeepLoaded)}
              className="ap-placement-keep"
            />
          </div>
        </details>
      </div>
    </>
  )
}
