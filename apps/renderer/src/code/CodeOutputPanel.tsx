import { copyText } from '../copy-text'
import { NativeSelect } from "../primitives/Select"
/**
 * Session J — extension Output channels rendered in the real bottom dock.
 * Every channel and line came from the extension host; nothing is synthesized.
 */

import { Copy, Radio } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { en } from '../locales/en'
import { useOutputStore } from './output-store'

type LocalizedText = Record<keyof typeof en, string>

export function CodeOutputPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const channels = useOutputStore((state) => state.channels)
  const order = useOutputStore((state) => state.order)
  const activeId = useOutputStore((state) => state.activeId)
  const select = useOutputStore((state) => state.select)
  const preRef = useRef<HTMLPreElement | null>(null)
  const active = activeId === null ? undefined : channels[activeId]

  useEffect(() => {
    const pre = preRef.current
    if (pre === null) return
    pre.scrollTop = pre.scrollHeight
  }, [active?.text, activeId])

  if (order.length === 0) {
    return <div className="code-output-empty">{text.codeOutputEmpty}</div>
  }

  return (
    <div className="code-output" data-channel-id={activeId ?? undefined}>
      <div className="code-output-head">
        <span className="code-output-icon" aria-hidden="true"><Radio size={12} /></span>
        <label className="code-output-select">
          <span className="visually-hidden">{text.codeOutputChannel}</span>
          <NativeSelect value={activeId ?? ''} onChange={(event) => select(event.target.value)}>
            {order.map((id) => {
              const channel = channels[id]
              if (channel === undefined) return null
              return <option key={id} value={id}>{channel.name}</option>
            })}
          </NativeSelect>
        </label>
        <span className="code-output-owner">{active?.extensionId}</span>
        <button
          type="button"
          className="code-icon-button"
          title={text.codeOutputCopy}
          aria-label={text.codeOutputCopy}
          disabled={active === undefined || active.text.length === 0}
          onClick={() => { if (active !== undefined) void copyText(active.text) }}
        >
          <Copy size={12} />
        </button>
      </div>
      <pre ref={preRef} className="code-output-body" tabIndex={0} aria-live="polite" aria-label={active?.name}>
        {active?.text ?? ''}
      </pre>
    </div>
  )
}
