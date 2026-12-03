import { NativeSelect } from "../primitives/Select"
/**
 * Saved run configuration dialog (E14.1 / E23 `run_configs`).
 *
 * A detected task is a PREFILL only. Nothing is stored until the user edits/confirms
 * this form and presses Save, so a manifest script never becomes a saved configuration
 * on its own. The command is stored as one program plus an argument array, and the
 * runner never joins them into a shell string.
 */

import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import type { CodeTask, EnvRunConfig, EnvRunConfigKind, EnvToolchain } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { useDialogFocus } from '../useDialogFocus'
import { useEnvironmentStore } from '../environment/environmentStore'

type LocalizedText = Record<keyof typeof en, string>
type SaveKind = Exclude<EnvRunConfigKind, 'debug'>

// Stable identity: useSyncExternalStore treats a fresh `?? []` array as a changed
// snapshot, which loops this dialog while the environment snapshot is still null.
const NO_TOOLCHAINS: readonly EnvToolchain[] = []

const parseArgs = (value: string): string[] =>
  value
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)

export function SavedRunConfigDialog({
  open,
  task,
  text,
  onClose,
  onSaved
}: {
  readonly open: boolean
  readonly task: CodeTask | null
  readonly text: LocalizedText
  readonly onClose: () => void
  readonly onSaved: (config: EnvRunConfig) => void
}): React.JSX.Element | null {
  const dialogRef = useRef<HTMLElement>(null)
  const [name, setName] = useState('')
  const [kind, setKind] = useState<SaveKind>('run')
  const [command, setCommand] = useState('')
  const [argsText, setArgsText] = useState('')
  const [cwd, setCwd] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** E14.1: toolchain ids the user chose to pin (only healthy/outdated ones are offered). */
  const [pinnedIds, setPinnedIds] = useState<ReadonlySet<string>>(() => new Set())
  // The real, probed toolchains from the shared environment snapshot; nothing is
  // offered for a tool that has not passed a probe.
  const toolchains = useEnvironmentStore((state) => state.snapshot?.toolchains ?? NO_TOOLCHAINS)

  useDialogFocus(open, onClose, dialogRef)

  // Opening for another task starts a clean form; a previous error never carries over.
  useEffect(() => {
    if (!open) return
    setName(task?.label ?? '')
    setKind('run')
    setCommand(task?.argv[0] ?? '')
    setArgsText(task === null ? '' : task.argv.slice(1).join('\n'))
    setCwd('')
    setError(null)
    setSaving(false)
    setPinnedIds(new Set())
  }, [open, task])

  if (!open || task === null) return null

  const args = parseArgs(argsText)
  const invalid = name.trim().length === 0 || command.trim().length === 0
  const preview = [command.trim(), ...args.map((arg) => (/\s/u.test(arg) ? JSON.stringify(arg) : arg))]
    .filter((part) => part.length > 0)
    .join(' ')
  // Only a probed runtime may be pinned; a broken or unverified one would make the
  // saved configuration unrunnable by design.
  const pinnable = toolchains.filter((toolchain) => toolchain.health === 'healthy' || toolchain.health === 'outdated')
  const togglePin = (id: string, next: boolean): void => {
    setPinnedIds((current) => {
      const updated = new Set(current)
      if (next) updated.add(id)
      else updated.delete(id)
      return updated
    })
  }

  const save = async (): Promise<void> => {
    if (invalid || saving) return
    setSaving(true)
    setError(null)
    try {
      const result = await window.desktopApi.env.saveRunConfig({
        name: name.trim(),
        kind,
        command: command.trim(),
        args,
        cwd: cwd.trim().length === 0 ? null : cwd.trim(),
        env: {},
        envFile: null,
        runtimePins: pinnable
          .filter((toolchain) => pinnedIds.has(toolchain.id))
          .map((toolchain) => ({ tool: toolchain.tool, toolchainId: toolchain.id }))
      })
      if (!result.ok) {
        setError(result.error.message)
        return
      }
      onSaved(result.data)
      onClose()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text.codeRunConfigSaveFailed)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="modal-backdrop env-pin-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !saving) onClose()
      }}
    >
      <section
        ref={dialogRef}
        className="provider-dialog code-run-config-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="code-run-config-title"
        tabIndex={-1}
      >
        <header>
          <div>
            <small>{text.codeRunConfigEyebrow}</small>
            <h2 id="code-run-config-title">{text.codeRunConfigDialogTitle}</h2>
          </div>
          <button type="button" aria-label={text.codeRunConfigCancel} onClick={onClose} disabled={saving}>
            <X size={15} aria-hidden="true" />
          </button>
        </header>

        <form
          className="code-run-config-body"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <p className="code-run-config-intro">{text.codeRunConfigBody}</p>

          <label className="code-run-config-field">
            <span>{text.codeRunConfigName}</span>
            <input
              value={name}
              maxLength={200}
              onChange={(event) => setName(event.target.value)}
              disabled={saving}
              autoFocus
            />
          </label>

          <label className="code-run-config-field">
            <span>{text.codeRunConfigKind}</span>
            <NativeSelect value={kind} onChange={(event) => setKind(event.target.value as SaveKind)} disabled={saving}>
              <option value="run">{text.codeRunConfigKindRun}</option>
              <option value="build">{text.codeRunConfigKindBuild}</option>
              <option value="test">{text.codeRunConfigKindTest}</option>
            </NativeSelect>
          </label>

          <label className="code-run-config-field">
            <span>{text.codeRunConfigCommand}</span>
            <input
              value={command}
              maxLength={2048}
              spellCheck={false}
              onChange={(event) => setCommand(event.target.value)}
              disabled={saving}
            />
          </label>

          <label className="code-run-config-field">
            <span>{text.codeRunConfigArgs}</span>
            <textarea
              value={argsText}
              rows={3}
              spellCheck={false}
              onChange={(event) => setArgsText(event.target.value)}
              disabled={saving}
            />
          </label>

          <label className="code-run-config-field">
            <span>{text.codeRunConfigCwd}</span>
            <input
              value={cwd}
              maxLength={2048}
              spellCheck={false}
              placeholder="${workspaceRoot}"
              onChange={(event) => setCwd(event.target.value)}
              disabled={saving}
            />
          </label>

          {pinnable.length > 0 && (
            <fieldset className="code-run-config-pins">
              <legend>{text.codeRunConfigPins}</legend>
              <p className="code-run-config-pins-hint">{text.codeRunConfigPinsHint}</p>
              <ul>
                {pinnable.map((toolchain) => (
                  <li key={toolchain.id}>
                    <label>
                      <input
                        type="checkbox"
                        checked={pinnedIds.has(toolchain.id)}
                        onChange={(event) => togglePin(toolchain.id, event.target.checked)}
                        disabled={saving}
                      />
                      <span>
                        <strong>{toolchain.tool}</strong>
                        {toolchain.version === null ? '' : ` ${toolchain.version}`}
                        <small>{toolchain.path}</small>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          )}

          <div className="code-run-config-preview" aria-live="polite">
            <span>{text.codeRunConfigPreview}</span>
            <code>{preview.length === 0 ? '—' : preview}</code>
          </div>

          <p className="code-run-config-scope">{text.codeRunConfigScope}</p>
          <p className="code-run-config-note">{text.codeRunConfigDebugNote}</p>

          {error !== null && (
            <div className="env-pin-error" role="alert">
              <strong>{text.codeRunConfigSaveFailed}</strong>
              <code>{error}</code>
            </div>
          )}

          <footer className="env-pin-actions code-run-config-actions">
            <button type="button" className="code-text-button" onClick={onClose} disabled={saving}>
              {text.codeRunConfigCancel}
            </button>
            <button type="submit" className="env-pin-primary" disabled={saving || invalid}>
              {saving ? text.codeRunConfigSaving : text.codeRunConfigSaveAction}
            </button>
          </footer>
        </form>
      </section>
    </div>
  )
}
