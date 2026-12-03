// Local compute line (PRD §11.6): a 44 px instrument strip above the on-device section — GPU name,
// a live VRAM read with a 12-tick bar, the active backend, system RAM, and an idle/generating dot.
// With no supported GPU it reads "CPU only" and shows the plain-language CPU note instead of a bar.
// Presentational only: every string comes from localComputeReadout; the screen supplies the readout.
import { Cpu, MemoryStick } from 'lucide-react'
import { Progress } from '../primitives/Progress'
import { type LocalCompute, localComputeReadout, NO_GPU_NOTE, VRAM_TICKS, speedTickFraction } from './modelsModel'

export interface LocalComputeLineProps {
  compute: LocalCompute
  compact?: boolean
}

export function LocalComputeLine(props: LocalComputeLineProps): React.JSX.Element {
  const { compute, compact = false } = props
  const r = localComputeReadout(compute)
  const generating = compute.status === 'generating'
  return (
    <div
      className={`ap-compute-line${compact ? ' is-compact' : ''}${compute.hasGpu ? '' : ' is-cpu'}`}
      role="group"
      aria-label={compute.hasGpu
        ? `${r.gpuName}, VRAM ${r.vram}, ${r.backend}, RAM ${r.ram}, ${r.status}`
        : `CPU only, RAM ${r.ram}, ${r.status}`}
    >
      <span className="ap-compute-gpu">
        <Cpu size={13} aria-hidden className="ap-compute-gpu-icon" />
        <span className="ap-compute-gpu-name t-label-m">{r.gpuName}</span>
      </span>

      {compute.hasGpu ? (
        <span className="ap-compute-metric ap-compute-vram" title={`VRAM ${r.vram}`}>
          <span className="ap-compute-metric-label t-mono-xs">VRAM</span>
          <Progress
            type="ticks"
            ticks={VRAM_TICKS}
            value={speedTickFraction(compute.vramUsedGb, compute.vramTotalGb)}
            max={1}
            state={generating ? 'running' : 'complete'}
            label={`VRAM ${r.vram}`}
            className="ap-compute-vram-bar"
          />
          <span className="ap-compute-metric-value t-mono-s">{r.vram}</span>
        </span>
      ) : (
        <span className="ap-compute-note t-body-s">{NO_GPU_NOTE}</span>
      )}

      {compute.hasGpu ? (
        <span className="ap-compute-backend t-mono-xs" title="Active backend">{r.backend}</span>
      ) : null}

      <span className="ap-compute-metric ap-compute-ram" title={`System RAM ${r.ram}`}>
        <MemoryStick size={12} aria-hidden className="ap-compute-ram-icon" />
        <span className="ap-compute-metric-label t-mono-xs">RAM</span>
        <span className="ap-compute-metric-value t-mono-s">{r.ram}</span>
      </span>

      <span className={`ap-compute-status${generating ? ' is-generating' : ''}`}>
        <span className="ap-compute-status-dot" aria-hidden />
        <span className="ap-compute-status-label t-mono-xs">{r.status}</span>
      </span>
    </div>
  )
}
