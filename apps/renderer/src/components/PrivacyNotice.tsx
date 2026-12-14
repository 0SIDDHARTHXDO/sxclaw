import { useRef } from 'react'
import { ShieldCheck, X } from 'lucide-react'
import notice from './privacy.json'
import './privacy-notice.css'

export function PrivacyNotice({ label, close }: { label: string; close: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  return <>
    <button type="button" className="privacy-trigger" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
      <ShieldCheck size={16} aria-hidden="true" />{label}
    </button>
    <dialog className="privacy-notice" ref={dialog} aria-label={label} lang="en">
      <header><strong>Privacy policy</strong>
        <button type="button" aria-label={close} onClick={() => dialog.current?.close()}><X size={18} /></button>
      </header>
      <article tabIndex={0}>
        <small>SXCLAW · {notice.date}</small>
        <p>{notice.intro}</p>
        {notice.sections.map(([title, body]) => <section key={title}><h3>{title}</h3><p>{body}</p></section>)}
        <p>{notice.contact}</p>
      </article>
    </dialog>
  </>
}
