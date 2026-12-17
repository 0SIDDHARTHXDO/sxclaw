import { useMemo, useState } from 'react'
import { GitFork, Pin, RefreshCw } from 'lucide-react'
import type { DapSession } from '@openassist/shared-contracts'
import { useDebugStore } from './debug-store'
import './phase-two.css'

function displayValue(value: string | undefined) {
  if (value === undefined) return 'Out of scope'
  return value === '' ? 'Empty value' : value
}

export function ThreadInspector({
  session,
  frameId,
  onSelect
}: {
  session: DapSession
  frameId: number
  onSelect: () => void
}) {
  const inspect = useDebugStore((s) => s.inspectThreads)
  const busy = useDebugStore((s) => s.busy)
  const [filter, search] = useState('')
  const [baseline, pin] = useState<{
    thread: number | null
    name: string
    vars: Map<string, string>
  } | null>(null)
  const view = session.threadInspection
  const thread = view?.selected ?? session.lastStop?.threadId ?? null
  const frame = session.stackFrames.find((f) => f.id === frameId)
  // Some adapters expose expandable groups without a scalar display value.
  const vars = new Map(
    session.variables.map((v) => [v.name, v.value === '' && v.variablesReference > 0 ? 'Expandable group' : v.value])
  )
  const changed = baseline
    ? Array.from(new Set([...vars.keys(), ...baseline.vars.keys()])).filter(
        (name) => baseline.vars.get(name) !== vars.get(name)
      )
    : []
  const groups = useMemo(() => {
    const query = filter.trim().toLowerCase()
    const stacks = new Map(view?.stacks.map((s) => [s.id, s.frames]))
    const groups = new Map<string, { frames?: string[] | undefined; threads: DapSession['threads'] }>()
    for (const row of session.threads) {
      const frames = stacks.get(row.id)
      if (query && ![String(row.id), row.name, ...(frames ?? [])].join(' ').toLowerCase().includes(query)) continue
      const key = frames ? JSON.stringify(frames) : 'unscanned'
      const group = groups.get(key) ?? { frames, threads: [] }
      group.threads.push(row)
      groups.set(key, group)
    }
    return Array.from(groups.values()).sort((a, b) => b.threads.length - a.threads.length)
  }, [view, session.threads, filter])
  if (session.state !== 'stopped') return null
  return (
    <section className="sx-inspect" aria-label="Thread inspector">
      <div className="sx-inspect-tools">
        <button onClick={() => void inspect(session)} disabled={!!busy}>
          {view ? <RefreshCw size={14} /> : <GitFork size={14} />}
          {busy === 'threads' ? 'Reading…' : view ? 'Refresh stacks' : 'Inspect threads'}
        </button>
        <button
          disabled={!!busy || (!vars.size && !baseline)}
          onClick={() => pin(baseline ? null : { thread, name: frame?.name ?? 'Pause', vars })}
        >
          <Pin size={13} />
          {baseline ? 'Clear baseline' : 'Pin locals'}
        </button>
      </div>
      {baseline && (
        <details open className="sx-local-diff">
          <summary>
            {changed.length} changes from thread {baseline.thread ?? '–'} · {baseline.name}
          </summary>
          {changed.slice(0, 60).map((name) => (
            <div key={name}>
              <strong>{name}</strong>
              <del>{displayValue(baseline.vars.get(name))}</del>
              <ins>{displayValue(vars.get(name))}</ins>
            </div>
          ))}
          {changed.length > 60 && <p>Showing the first 60 changes.</p>}
        </details>
      )}
      {view && (
        <>
          <div className="sx-thread-summary">
            <strong>
              {view.total} {view.total === 1 ? 'thread' : 'threads'}
            </strong>
            <span>Inspecting #{thread ?? '–'}</span>
          </div>
          <input
            type="search"
            placeholder="Search threads or frames"
            aria-label="Search threads or frames"
            value={filter}
            onChange={(e) => search(e.target.value)}
          />
          <small>
            Grouped by up to 12 frames · {view.stacks.length} sampled
            {view.total > session.threads.length ? ' · first 100 threads shown' : ''}
          </small>
          {!view.canSelect && <p>Mixed debugging keeps the original stop selected.</p>}
          <div className="sx-thread-groups">
            {!groups.length && <p>No matching threads.</p>}
            {groups.map(({ frames, threads }) => (
              <article key={threads[0]!.id}>
                {frames?.length ? (
                  <details>
                    <summary>
                      {threads.length} × {frames[0]}
                    </summary>
                    {frames.slice(1).map((line, i) => (
                      <div key={i}>{line}</div>
                    ))}
                  </details>
                ) : (
                  <small>{frames ? 'Stack unavailable' : 'Outside sample'}</small>
                )}
                {threads.map((t) => (
                  <button
                    key={t.id}
                    aria-pressed={thread === t.id}
                    title={t.name}
                    disabled={!!busy || !view.canSelect || thread === t.id}
                    onClick={() =>
                      void inspect(session, t.id).then((ok) => {
                        if (ok) onSelect()
                      })
                    }
                  >
                    <span>#{t.id}</span>
                    {t.name}
                  </button>
                ))}
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
