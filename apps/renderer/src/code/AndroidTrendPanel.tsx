import { summarizeWindow, type SampleWindow } from './android-trends'
import './android-trends.css'

function signed(n: number | null, unit: string) {
  if (n === null) return 'Unavailable'
  const num = unit === 'MiB' ? n / 1024 : n
  if (num !== 0 && Math.abs(num) < 0.05)
    return unit === 'MiB' ? (n > 0 ? '+' : '') + n + ' KiB' : (num < 0 ? 'Down' : 'Up') + ' <0.05 pp'
  return (num > 0 ? '+' : '') + num.toFixed(1) + ' ' + unit
}

export function AndroidTrendPanel({
  history,
  reset,
  busy
}: {
  history: SampleWindow[]
  reset: () => void
  busy: boolean
}) {
  if (!history.length) return null
  return (
    <section className="sx-mobile-trends" aria-label="Performance trends">
      <header>
        <strong>Performance trends</strong>
        <button type="button" className="code-text-button" onClick={reset} disabled={busy}>
          Clear history
        </button>
      </header>
      {history.map((record) => {
        const first = record.points[0]!,
          last = record.points.at(-1)!
        const summary = summarizeWindow(record)
        const pss = record.points.map((p) => p.pss)
        const max = Math.max(1, ...pss.map((v) => v ?? 0))
        const frames = summary?.frameStats
        return (
          <article key={last.serial}>
            <div className="sx-trend-title">
              <b>{last.serial}</b>
              <span>
                {record.points.length} / 24 samples · {((last.capturedAt - first.capturedAt) / 1000).toFixed(1)} s
              </span>
            </div>
            {record.reset && <p role="status">{record.reset}</p>}
            {!summary ? (
              <p>Use the app, then measure again to compare CPU, memory and newly rendered frames.</p>
            ) : (
              <>
                <div className="sx-trend-grid">
                  <div>
                    Memory PSS<strong>{signed(summary.pss, 'MiB')}</strong>
                  </div>
                  <div>
                    CPU change<strong>{signed(summary.cpu, 'pp')}</strong>
                  </div>
                  <div>
                    Janky frames
                    <strong>
                      {frames
                        ? frames.late + ' / ' + frames.rendered + ' · ' + frames.percent.toFixed(1) + '%'
                        : 'No usable interval'}
                    </strong>
                  </div>
                </div>
                {pss.some((v) => v !== null) && (
                  <div
                    className="sx-trend-bars"
                    role="img"
                    aria-label={
                      'PSS in MiB, oldest first. ' +
                      pss.map((v) => (v == null ? 'unavailable' : (v / 1024).toFixed(1))).join(', ')
                    }
                  >
                    {pss.map((v, i) => (
                      <i
                        key={i}
                        title={v === null ? 'Unavailable' : (v / 1024).toFixed(1) + ' MiB'}
                        style={{ height: (v === null ? 0 : (100 * v) / max) + '%' }}
                      />
                    ))}
                  </div>
                )}
                <small>
                  PSS by sample · Java {signed(summary.java, 'MiB')} · Native {signed(summary.native, 'MiB')} · Graphics{' '}
                  {signed(summary.graphics, 'MiB')}
                </small>
                {summary.alerts.map((text) => (
                  <p className="sx-trend-warning" key={text}>
                    {text}
                  </p>
                ))}
              </>
            )}
          </article>
        )
      })}
      <small>
        Changes use the first and last samples. CPU is in percentage points. Warnings are investigation hints. Closing
        keeps up to 24 samples per device until you leave the preview.
      </small>
    </section>
  )
}
