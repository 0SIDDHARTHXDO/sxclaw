import { useMemo, useState } from 'react'
import type { Series } from './runtime-counters'
import { allocationWindow, gpuPasses, workerStats, retainedGroups, lockCycle, type Block } from './performance-analysis'
import './phase-two.css'

const decimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 })
const fmt = (n: number) => decimal.format(n)
const size = (n: number) => fmt(n) + ' B'
function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <small>{label}</small>
      <strong>{value}</strong>
    </div>
  )
}

export function AllocationAnalysis({ rows, at }: { rows: Block[]; at: number }) {
  const [from, start] = useState(0)
  const [to, end] = useState(100)
  const a = Math.floor(at * (from / 100)),
    b = Math.floor(at * (to / 100))
  const retained = useMemo(() => retainedGroups(rows, a, b), [rows, a, b])
  const diff = useMemo(() => allocationWindow(rows, a, b), [rows, a, b])
  return (
    <section className="sx-analysis" aria-label="Memory comparison">
      <div className="sx-analysis-head">
        <strong>Compare memory</strong>
        <small>
          {fmt(a)} – {fmt(b)} ns
        </small>
        <button
          onClick={() => {
            start(0)
            end(100)
          }}
        >
          Full range
        </button>
      </div>
      <div className="sx-analysis-range">
        <label>
          Start {from}%{' '}
          <input
            type="range"
            min={0}
            max={100}
            aria-label="Start percent"
            value={from}
            onChange={(e) => start(Math.min(to, Number(e.target.value)))}
          />
        </label>
        <label>
          End {to}%{' '}
          <input
            type="range"
            min={0}
            max={100}
            aria-label="End percent"
            value={to}
            onChange={(e) => end(Math.max(from, Number(e.target.value)))}
          />
        </label>
      </div>
      <div className="sx-stat-grid">
        <Metric label="Live at start" value={size(diff.initial)} />
        <Metric label="Live at end" value={size(diff.current)} />
        <Metric label="Net change" value={(diff.delta > 0 ? '+' : '') + size(diff.delta)} />
        <Metric label="Peak live" value={size(diff.peak)} />
        <Metric label="New and still live" value={size(diff.newLive)} />
        <Metric label="Released from start" value={size(diff.released)} />
        <Metric label="Allocated and released" value={size(diff.transient)} />
      </div>
      {retained.length > 0 && (
        <aside className="sx-risk" aria-label="Repeated retention">
          <strong>Repeated retention</strong>
          <p>
            New blocks from at least three quarters of this interval remain live. Compare again after idle to
            distinguish cache growth from a possible leak.
          </p>
          {retained.map((g) => (
            <div key={g.size}>
              {g.count} × {size(g.size)} · {size(g.bytes)} retained
            </div>
          ))}
        </aside>
      )}
      <details>
        <summary>
          {fmt(diff.count)} new live {diff.count === 1 ? 'block' : 'blocks'} · peak at {fmt(diff.peakTime)} ns
        </summary>
        <p>
          Largest new allocations still live at the end of this interval. Check their owners before concluding a leak.
        </p>
        {diff.largest.map((row) => (
          <div key={row.id}>
            #{row.id} · {size(row.size)} · allocated at {fmt(row.start)} ns
          </div>
        ))}
      </details>
    </section>
  )
}

export function CounterAnalysis({ rows, select }: { rows: Series[]; select: (key: string) => void }) {
  const [budget, setBudget] = useState('16.667')
  const [workerQuery, search] = useState('')
  const [visible, count] = useState(12)
  const gpu = useMemo(() => gpuPasses(rows, Number(budget)), [rows, budget])
  const workers = useMemo(() => workerStats(rows), [rows])
  const filtered = workers.filter((w) =>
    (w.id + ' ' + w.scope).toLowerCase().includes(workerQuery.trim().toLowerCase())
  )
  const hasGpu = rows.some((r) => r.name.endsWith('GPU elapsed (ms)'))
  const cycle = useMemo(() => lockCycle(rows), [rows])
  if (!hasGpu && !workers.length && !cycle.length) return null
  return (
    <>
      {cycle.length > 0 && (
        <section className="sx-analysis sx-risk" aria-label="Lock order warning">
          <strong>Potential deadlock · lock order cycle</strong>
          <p>
            These nested acquisitions form a cycle. Use a consistent order or acquire the locks together. Select a pair
            to see its samples.
          </p>
          {cycle.map((row) => (
            <button className="code-text-button" key={row.key} onClick={() => select(row.key)}>
              {row.tags}
            </button>
          ))}
          <small>IDs apply to this recording. Reuse of a mutex address can also create an apparent cycle.</small>
        </section>
      )}
      {hasGpu && (
        <section className="sx-analysis" aria-label="GPU pass analysis">
          <div className="sx-analysis-head">
            <strong>GPU pass timing</strong>
            <label>
              Budget per pass (ms){' '}
              <input type="number" min="0.001" step="any" value={budget} onChange={(e) => setBudget(e.target.value)} />
            </label>
          </div>
          <small>
            Sorted by P95. Each measurement covers the recorded pass. A full frame may contain several passes.
          </small>
          {!gpu.length && <p role="status">Use a positive budget and a recording with valid GPU timings.</p>}
          {gpu.slice(0, visible).map((pass) => (
            <article key={pass.key}>
              <div className="sx-analysis-head">
                <button onClick={() => select(pass.key)}>{pass.label.trim() || 'GPU pass'}</button>
                <span>
                  {pass.misses} of {pass.count} over budget
                </span>
              </div>
              <div className="sx-meter">
                <span
                  style={{ width: Math.min(100, (pass.p95 * 100) / Number(budget)) + '%' }}
                  data-over={pass.p95 > Number(budget)}
                />
              </div>
              <div className="sx-stat-grid">
                <Metric label="Median" value={fmt(pass.median) + ' ms'} />
                <Metric label="P95" value={fmt(pass.p95) + ' ms'} />
                <Metric label="P99" value={fmt(pass.p99) + ' ms'} />
                <Metric label={'Slowest · #' + pass.slowest} value={fmt(pass.worst) + ' ms'} />
              </div>
              <small>
                {pass.longest ? <>Overrun total {fmt(pass.excessMs)} ms · Longest streak from sample #{pass.longestStart} to #{pass.longestStart + pass.longest - 1}</> : 'All valid samples within budget'}
                {pass.count < 100 ? ' · Small sample, tail estimates are coarse.' : ''}
              </small>
            </article>
          ))}
          {gpu.length > visible && <button onClick={() => count(visible + 12)}>More passes</button>}
        </section>
      )}
      {!!workers.length && (
        <section className="sx-analysis" aria-label="Thread timing">
          <div className="sx-analysis-head">
            <strong>Worker and lock timing</strong>
            <input
              type="search"
              aria-label="Filter workers"
              placeholder="Thread or scope"
              value={workerQuery}
              onChange={(e) => search(e.target.value)}
            />
          </div>
          <small>
            {filtered.length} thread and scope pairs · Highest total wait first. Elapsed time includes scheduling
            delays.
          </small>
          {filtered.slice(0, visible).map((w) => (
            <article key={w.id + '/' + w.scope}>
              <strong>
                #{w.id} · {w.scope}
              </strong>
              <div className="sx-stat-grid">
                {!!w.work.count && (
                  <>
                    <Metric label="Scope total" value={fmt(w.work.total) + ' ms'} />
                    <Metric label="Scope P95" value={fmt(w.work.p95) + ' ms'} />
                  </>
                )}
                {!!w.wait.count && (
                  <>
                    <Metric label="Acquisitions" value={fmt(w.wait.count)} />
                    <Metric label="Wait total" value={fmt(w.wait.total) + ' ms'} />
                    <Metric label="Wait P95" value={fmt(w.wait.p95) + ' ms'} />
                  </>
                )}
                {!!w.held.count && <Metric label="Held total" value={fmt(w.held.total) + ' ms'} />}
              </div>
            </article>
          ))}
          {filtered.length > visible && <button onClick={() => count(visible + 12)}>More workers</button>}
        </section>
      )}
    </>
  )
}
