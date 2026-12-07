import { useState } from 'react'
import { Copy } from 'lucide-react'
import { copyText } from '../copy-text'

export function CopyTextButton({ value }: { value: string }) {
  const [label, setLabel] = useState('Copy')
  return <button type="button" className="ide-copy-text" onBlur={() => setLabel('Copy')}
    onClick={() => void copyText(value).then(() => setLabel('Copied'), () => setLabel('Copy failed'))}>
    <Copy size={13} aria-hidden /> <span aria-live="polite">{label}</span>
  </button>
}
