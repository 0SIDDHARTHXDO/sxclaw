/**
 * E6 first-run setup checklist — the machine tools screen, shown only when a real
 * probed check has something to fix. Every row is backed by a persisted probe row
 * (never discovery alone), skip leaves the app fully usable, and the surface is
 * reopenable from Settings → Environment. This build has no auto-install step for
 * machine tools, so the card says exactly that instead of offering a fake install.
 */

import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Check, Circle, RefreshCw } from 'lucide-react'
import type { en } from '../locales/en'
import { healthLabel, toolName } from './environmentModel'
import { useEnvironmentStore } from './environmentStore'
import { checklistRequiresSetup, setupChecklistRows } from './setupChecklist'

type LocalizedText = Record<keyof typeof en, string>

const DISMISS_KEY = 'sxclaw.setup.checklist.dismissed'

const wasDismissed = (): boolean => {
  try {
    return window.localStorage.getItem(DISMISS_KEY) === '1'
  } catch {
    return false
  }
}

const dismiss = (): void => {
  try {
    window.localStorage.setItem(DISMISS_KEY, '1')
  } catch {
    // A storage rejection only means the card may reappear; never a broken shell.
  }
}

export function FirstRunChecklist({ text }: { text: LocalizedText }): React.JSX.Element | null {
  const snapshot = useEnvironmentStore((state) => state.snapshot)
  const ensureRequested = useEnvironmentStore((state) => state.ensureRequested)
  const refresh = useEnvironmentStore((state) => state.refresh)
  const refreshing = useEnvironmentStore((state) => state.busy)
  const openEnvironment = useEnvironmentStore((state) => state.openEnvironment)
  const checklistNonce = useEnvironmentStore((state) => state.setupChecklistNonce)
  const [open, setOpen] = useState(false)
  const [dismissed, setDismissed] = useState(wasDismissed)

  const rows = useMemo(() => setupChecklistRows(snapshot?.toolchains ?? []), [snapshot])

  // Auto-open on first run ONLY when a probe-backed check is not green. A machine
  // with everything healthy never sees this card, and a dismissal is remembered.
  // Under automation (Playwright/E2E profiles are fresh every launch) the card never
  // auto-opens: navigator.webdriver is the standard automation signal, and dozens of
  // deterministic journeys must not each have to dismiss an onboarding modal.
  useEffect(() => {
    if (snapshot === null || !ensureRequested) return
    if (dismissed) return
    if (navigator.webdriver === true) return
    if (checklistRequiresSetup(rows)) setOpen(true)
  }, [snapshot, ensureRequested, dismissed, rows])

  // Settings → Environment reopens the card on demand.
  useEffect(() => {
    if (checklistNonce > 0) setOpen(true)
  }, [checklistNonce])

  if (!open) return null

  const close = (): void => {
    dismiss()
    setDismissed(true)
    setOpen(false)
  }

  return (
    <div className="modal-backdrop setup-checklist-backdrop" role="presentation">
      <section
        className="provider-dialog setup-checklist-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="setup-checklist-title"
        tabIndex={-1}
      >
        <header>
          <div>
            <small>{text.setupEyebrow}</small>
            <h2 id="setup-checklist-title">{text.setupChecklistTitle}</h2>
          </div>
        </header>
        <div className="setup-progress-body">
          <p className="setup-progress-note">{text.setupChecklistBody}</p>
          <ul className="setup-progress-steps" aria-label={text.setupChecklistTitle}>
            {rows.map((row) => (
              <li key={row.tool} data-state={row.present ? 'done' : row.health === 'missing' ? 'pending' : 'failed'}>
                <span className="setup-step-icon" aria-hidden="true">
                  {row.present ? (
                    <Check size={14} />
                  ) : row.health === 'missing' ? (
                    <Circle size={14} />
                  ) : (
                    <AlertTriangle size={14} />
                  )}
                </span>
                <span className="setup-step-label">
                  {toolName(row.tool, text)}
                  <small>
                    {row.present
                      ? [row.version ?? '—', row.path].filter((part) => part !== null).join(' · ')
                      : `${healthLabel(row.health, text)} · ${text.setupChecklistGuidance}`}
                  </small>
                </span>
              </li>
            ))}
          </ul>
          <p className="setup-progress-note">{text.setupChecklistScope}</p>
          <footer className="env-pin-actions setup-progress-actions">
            <button
              type="button"
              className="code-text-button"
              onClick={() => void refresh()}
              disabled={refreshing}
            >
              <RefreshCw size={12} className={refreshing ? 'setup-spin' : undefined} aria-hidden="true" />
              {refreshing ? text.setupChecklistChecking : text.setupChecklistRecheck}
            </button>
            <button type="button" className="code-text-button" onClick={() => { openEnvironment(); close() }}>
              {text.setupOpenEnvironment}
            </button>
            <button type="button" className="env-pin-primary" onClick={close}>
              {text.setupChecklistSkip}
            </button>
          </footer>
        </div>
      </section>
    </div>
  )
}
