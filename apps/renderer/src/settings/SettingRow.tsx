// One Settings row (PRD §11.9 point 4/5). Two lines — label + description — with the control on the
// right, chosen by SettingDef.kind. A 4 px volt dot marks a non-default value and a Reset reverts it;
// a "Relaunch" tag marks requiresRelaunch. Search terms are highlighted via splitHighlight. Special
// kinds render richer bodies: disk-usage draws 48-tick bars, gpu-report a copyable block, path a mono
// location + Change, info a read-only value. Toggles/selects/segmented/sliders/shortcuts apply
// instantly. No model logic here — every value + string comes from settingsModel.
import { useState } from 'react'
import { RotateCcw, Play, Copy, ChevronRight } from 'lucide-react'
import { Toggle } from '../primitives/Toggle'
import { Select } from '../primitives/Select'
import { Slider } from '../primitives/Slider'
import { Button } from '../primitives/Button'
import { IconButton } from '../primitives/IconButton'
import { Segmented } from './Segmented'
import { ShortcutRecorder } from './ShortcutRecorder'
import {
  type SettingDef, type SettingsValues, type SettingValue, type GpuReport, type DiskCategory,
  getBool, getString, getNumber, isNonDefault, splitHighlight,
  formatBytes, diskFillTicks, diskUsageTotal, DISK_BAR_TICKS, formatGpuReport, gpuTierLabel,
} from './settingsModel'

function Highlight({ text, query }: { text: string; query: string }): React.JSX.Element {
  return (
    <>
      {splitHighlight(text, query).map((p, i) => (
        p.hit ? <mark key={i} className="ap-set-hl">{p.text}</mark> : <span key={i}>{p.text}</span>
      ))}
    </>
  )
}
function DiskUsageView({ cats }: { cats: readonly DiskCategory[] }): React.JSX.Element {
  const total = diskUsageTotal(cats)
  return (
    <div className="ap-set-disk">
      {cats.map((c) => {
        const filled = diskFillTicks(c.bytes, total)
        return (
          <div key={c.id} className="ap-set-disk-row">
            <div className="ap-set-disk-head">
              <span className="ap-set-disk-label t-body-s">{c.label}</span>
              <span className="ap-set-disk-size t-mono-xs">{formatBytes(c.bytes)}</span>
            </div>
            <div className="ap-set-disk-bar" role="img" aria-label={`${c.label}: ${formatBytes(c.bytes)}`}>
              {Array.from({ length: DISK_BAR_TICKS }, (_, i) => (
                <span key={i} className={`ap-set-disk-tick${i < filled ? ' is-on' : ''}`} />
              ))}
            </div>
          </div>
        )
      })}
      <div className="ap-set-disk-total t-body-s">Total <strong>{formatBytes(total)}</strong></div>
    </div>
  )
}

function GpuReportView({ report }: { report: GpuReport }): React.JSX.Element {
  const [copied, setCopied] = useState(false)
  const copy = (): void => {
    try { void navigator.clipboard?.writeText(formatGpuReport(report)); setCopied(true) } catch { /* clipboard blocked */ }
  }
  const rows: [string, string][] = [
    ['Renderer', report.renderer], ['Compositing', report.compositing],
    ['WebGL2', report.webgl2 ? 'Available' : 'Unavailable'], ['Tier', gpuTierLabel(report.tier)],
  ]
  return (
    <div className="ap-set-gpu">
      <dl className="ap-set-gpu-grid">
        {rows.map(([k, v]) => (
          <div key={k} className="ap-set-gpu-item">
            <dt className="ap-set-gpu-key t-mono-xs">{k}</dt>
            <dd className="ap-set-gpu-val t-body-s">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="ap-set-gpu-reason t-body-s">{report.reason}</p>
      <Button variant="secondary" size="s" leadingIcon={<Copy size={13} aria-hidden />} success={copied}
        onSuccessEnd={() => setCopied(false)} onClick={copy}>Copy GPU report</Button>
    </div>
  )
}
export interface SettingRowProps {
  def: SettingDef
  values: SettingsValues
  query?: string
  gpuReport: GpuReport
  diskUsage: readonly DiskCategory[]
  onChange: (key: string, value: SettingValue) => void
  onReset: (key: string) => void
  onAction: (def: SettingDef) => void
  onPreviewSound: (cueId: string) => void
}

export function SettingRow(props: SettingRowProps): React.JSX.Element {
  const { def, values, onChange, onReset, onAction, onPreviewSound, gpuReport, diskUsage } = props
  const query = props.query ?? ''
  const nonDefault = isNonDefault(def, values)
  const wide = def.kind === 'disk-usage' || def.kind === 'gpu-report'

  const control = (): React.JSX.Element | null => {
    switch (def.kind) {
      case 'toggle': {
        const isCue = def.key.startsWith('sound.cue.')
        return (
          <div className="ap-set-toggle-wrap">
            {isCue && (
              <IconButton label={`Preview ${def.label}`} size="s" variant="ghost"
                icon={<Play size={14} aria-hidden />}
                onClick={() => onPreviewSound(def.key.slice('sound.cue.'.length))} />
            )}
            <Toggle checked={getBool(values, def)} onChange={(c) => onChange(def.key, c)} aria-label={def.label} />
          </div>
        )
      }
      case 'select':
        return (
          <Select options={def.options ? [...def.options] : []} value={getString(values, def)} size="s"
            label={def.label} onChange={(v) => { if (typeof v === 'string') onChange(def.key, v) }} />
        )
      case 'segmented':
        return (
          <Segmented options={def.options ?? []} value={getString(values, def)} aria-label={def.label}
            onChange={(v) => onChange(def.key, v)} />
        )
      case 'slider':
        return (
          <Slider value={getNumber(values, def)} min={def.min ?? 0} max={def.max ?? 100} step={def.step ?? 1}
            editable={false} aria-label={def.label} formatValue={(n) => `${n}${def.unit ?? ''}`}
            onChange={(n) => onChange(def.key, n)} />
        )
      case 'shortcut':
        return <ShortcutRecorder keys={getString(values, def)} label={def.label} onCapture={(c) => onChange(def.key, c)} />
      case 'action':
        return (
          <Button variant={def.danger ? 'danger' : 'secondary'} size="s" onClick={() => onAction(def)}>
            {def.action ?? 'Run'}
          </Button>
        )
      case 'link':
        return (
          <Button variant="link" size="s" trailingIcon={<ChevronRight size={14} aria-hidden />} onClick={() => onAction(def)}>
            {def.action ?? 'Open'}
          </Button>
        )
      case 'path':
        return (
          <div className="ap-set-path-wrap">
            <code className="ap-set-path t-mono-xs">{getString(values, def)}</code>
            <Button variant="secondary" size="s" onClick={() => onAction(def)}>Change…</Button>
          </div>
        )
      case 'info':
        return <span className="ap-set-info-val t-mono-xs">{getString(values, def)}</span>
      default:
        return null
    }
  }
  return (
    <div className={`ap-set-row${wide ? ' is-wide' : ''}`} data-kind={def.kind}>
      <div className="ap-set-row-text">
        <div className="ap-set-row-label-line">
          {nonDefault && <span className="ap-set-dot" title="Changed from default" aria-hidden />}
          <span className="ap-set-row-label t-body-m"><Highlight text={def.label} query={query} /></span>
          {def.requiresRelaunch && <span className="ap-set-relaunch-tag t-mono-xs">Relaunch</span>}
        </div>
        <p className="ap-set-row-desc t-body-s"><Highlight text={def.description} query={query} /></p>
        {def.kind === 'disk-usage' && <DiskUsageView cats={diskUsage} />}
        {def.kind === 'gpu-report' && <GpuReportView report={gpuReport} />}
      </div>
      <div className="ap-set-row-control">
        {nonDefault && (
          <IconButton label={`Reset ${def.label}`} size="s" variant="ghost" className="ap-set-reset"
            icon={<RotateCcw size={14} aria-hidden />} onClick={() => onReset(def.key)} />
        )}
        {control()}
      </div>
    </div>
  )
}
