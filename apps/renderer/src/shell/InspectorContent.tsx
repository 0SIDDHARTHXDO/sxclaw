// Inspector content (PRD §4.7/§4.8) — the presentational renderer for a resolved InspectorBody.
// It stacks the body's blocks (definition rows, lists, prose, muted notes) with no logic of its own;
// what to show is decided by inspectorContentModel.inspectorBody(). Wired into the Inspector's
// renderTab so every contextual tab shows real content instead of the empty placeholder.
import type { InspectorBody, InspectorListItem } from './inspectorContentModel'

const TONE_CLASS: Record<NonNullable<InspectorListItem['tone']>, string> = {
  strike: 'is-strike',
  ok: 'is-ok',
  warn: 'is-warn',
  muted: 'is-muted',
}

export interface InspectorContentProps {
  body: InspectorBody
}

export function InspectorContent({ body }: InspectorContentProps): React.JSX.Element {
  return (
    <div className="ap-inspect">
      {body.blocks.map((block, i) => {
        switch (block.block) {
          case 'rows':
            return (
              <dl className="ap-inspect-rows" key={i}>
                {block.rows.map((r, j) => (
                  <div className="ap-inspect-row" key={j}>
                    <dt className="ap-inspect-row-label">{r.label}</dt>
                    <dd className={`ap-inspect-row-value${r.mono ? ' t-mono-xs' : ''}`}>{r.value}</dd>
                  </div>
                ))}
              </dl>
            )
          case 'list':
            return (
              <ul className="ap-inspect-list" key={i}>
                {block.items.map((it, j) => (
                  <li className={`ap-inspect-item${it.tone ? ` ${TONE_CLASS[it.tone]}` : ''}`} key={j}>
                    <span className="ap-inspect-item-primary">{it.primary}</span>
                    {it.secondary !== undefined ? (
                      <span className="ap-inspect-item-secondary t-mono-xs">{it.secondary}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )
          case 'prose':
            return (
              <p className="ap-inspect-prose" key={i}>
                {block.text}
              </p>
            )
          case 'note':
            return (
              <p className="ap-inspect-note" key={i} role="note">
                {block.text}
              </p>
            )
          default:
            return null
        }
      })}
    </div>
  )
}
