import { NativeSelect } from '../primitives/Select'
import { useState } from 'react'
import type { CodeFileInspection } from '@openassist/shared-contracts'

function bytes(size: number) {
  const unit = size >= 1048576 ? 1048576 : size >= 1024 ? 1024 : 1
  return (size / unit).toLocaleString(undefined, { maximumFractionDigits: 2 }) +
    (unit === 1 ? ' B' : unit === 1024 ? ' KiB' : ' MiB')
}
function delta(size: number) {
  return (size > 0 ? '+' : size < 0 ? '−' : '') + bytes(Math.abs(size))
}

export function AndroidPackageView({ current, path, previews }: {
  current: CodeFileInspection
  path: string
  previews: Record<string, string | CodeFileInspection>
}) {
  const [previous, setPrevious] = useState('')
  const data = current.archive
  if (!data?.ok) return <p role="alert">{data?.reason}</p>
  const choices = Object.keys(previews).filter(key => {
    const preview = previews[key]
    return key !== path && typeof preview === 'object' && preview.archive?.ok
  })
  const other = choices.includes(previous) ? previews[previous] : undefined
  const baseline = typeof other === 'object' && other.archive?.ok ? other : undefined
  const before = baseline?.archive?.ok ? baseline.archive.groups : []
  const groups = [...new Set([...data.groups, ...before].map(row => row.label))]
  return (
    <section className="sx-package-view" aria-label="Android package analysis">
      <header><strong>Android package</strong><span>{data.entries.toLocaleString()} files · {bytes(current.size)}</span></header>
      {choices.length ? <label>Compare with
        <NativeSelect aria-label="Compare with" value={baseline ? previous : ''} onChange={event => setPrevious(event.target.value)}>
          <option value="">No comparison</option>
          {choices.map(key => <option key={key} value={key}>{key}</option>)}
        </NativeSelect>
      </label> : <p>Open another APK or AAB in a second tab to compare sizes.</p>}
      {baseline && <p role="status">Package change {delta(current.size - baseline.size)} from {previous}</p>}
      <table aria-label="Size by category">
        <thead><tr><th>Contents</th><th>Files</th><th>Packed</th><th>Unpacked</th>{baseline && <th>Δ packed</th>}</tr></thead>
        <tbody>{groups.map(group => {
          const row = data.groups.find(item => item.label === group)
          const packed = row?.compressed ?? 0
          const change = packed - (before.find(item => item.label === group)?.compressed ?? 0)
          return <tr key={group}>
            <th scope="row">{group}<meter aria-label={group + ' share'} value={packed} max={Math.max(1, current.size)}/></th>
            <td>{row?.count ?? 0}</td><td>{bytes(packed)}</td><td>{bytes(row?.expanded ?? 0)}</td>
            {baseline && <td>{delta(change)}</td>}
          </tr>
        })}</tbody>
      </table>
      <p>Sizes come from the archive directory. Packed totals exclude signing and container overhead. Device download sizes can differ.</p>
      <details><summary>Largest files by packed size ({data.largest.length})</summary>
        <ol>{data.largest.map((row, i) => <li key={i}><bdi>{row.label}</bdi><span>{bytes(row.compressed)}</span></li>)}</ol>
      </details>
    </section>
  )
}
