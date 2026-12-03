/**
 * The one model-setup surface.
 *
 * Before this existed, three different "Set up a model" affordances pointed at
 * three different places: the Agent status card switched the right panel to
 * Settings (invisible when the panel was collapsed), the composer rendered the
 * label as a non-interactive <span> (a dead click), and the CODE dock printed
 * "add a provider in Settings" while standing in a section that has no Settings
 * panel at all. A user following any of them on a fresh install could not
 * connect a provider.
 *
 * This dialog is mounted once in the shell and raised by `openModelSetup()` in
 * the shell store, so Agent, CODE and every future section open the SAME
 * ProviderSettings form. It deliberately reuses the existing component instead
 * of re-implementing provider registration: one create/update path, one
 * validation path, one encrypted key store.
 *
 * It never claims a model is ready on its own — it reads the real provider list
 * and reports what the registry actually holds.
 */

import type { Provider } from '@openassist/shared-contracts'
import { Cpu, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { en } from '../locales/en'
import { useShellStore } from '../store'
import { useDialogFocus } from '../useDialogFocus'
import { ProviderSettings } from './ProviderSettings'

type LocalizedText = Record<keyof typeof en, string>

export function ModelSetupDialog({ text }: { text: LocalizedText }): React.JSX.Element | null {
  const open = useShellStore((state) => state.modelSetupOpen)
  const close = useShellStore((state) => state.closeModelSetup)
  const dialogRef = useRef<HTMLElement>(null)
  const [providers, setProviders] = useState<readonly Provider[]>([])

  useDialogFocus(open, close, dialogRef)

  // Read the registry while open so the footer reports a fact, not a guess. Any
  // save inside ProviderSettings dispatches `openassist:settings-changed`, and a
  // provider change also bumps `providers.list()`'s own event; re-reading on both
  // keeps this line honest after the user connects something.
  useEffect(() => {
    if (!open) return
    let alive = true
    let request = 0
    setProviders([])
    const read = (): void => {
      const version = ++request
      void window.desktopApi.providers.list().then((result) => {
        if (alive && version === request && result.ok) setProviders(result.data)
      }).catch(() => undefined)
    }
    read()
    const onChanged = (): void => read()
    window.addEventListener('openassist:providers-changed', onChanged)
    window.addEventListener('openassist:settings-changed', onChanged)
    return () => {
      alive = false
      window.removeEventListener('openassist:providers-changed', onChanged)
      window.removeEventListener('openassist:settings-changed', onChanged)
    }
  }, [open])

  if (!open) return null

  const configured = providers.filter((provider) => provider.enabled && provider.configured)
  const defaults = [...new Set(configured.map(provider => provider.defaultModel).filter(Boolean))]

  return (
    <div
      className="schedule-modal-backdrop model-setup-backdrop"
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget) close() }}
    >
      <section
        className="schedule-dialog model-setup-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="model-setup-title"
        ref={dialogRef}
        tabIndex={-1}
      >
        <header>
          <div>
            <small className="model-setup-eyebrow"><Cpu size={12} aria-hidden="true" /> AI</small>
            <h2 id="model-setup-title">{text.modelSetupTitle}</h2>
          </div>
          <button type="button" aria-label={text.modelSetupClose} onClick={close}>
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <p className="panel-description">{text.modelSetupIntro}</p>
        <p className="model-setup-status" role="status" aria-live="polite" data-ready={defaults.length > 0}>
          {configured.length === 0
            ? text.modelSetupNotReady
            : defaults.length === 0
              ? text.modelSetupPickModelNeeded
              : text.modelSetupReady}
        </p>
        <div className="model-setup-body">
          <ProviderSettings text={text} />
        </div>
        {defaults.length > 0 && (
          <footer className="model-setup-footer">
            <span>{text.provDefaultModelField}</span>
            <strong>{defaults.join(' · ')}</strong>
          </footer>
        )}
      </section>
    </div>
  )
}
