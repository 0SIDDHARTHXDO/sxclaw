import { NativeSelect } from "../primitives/Select"
/**
 * Contributed configuration editor (Session F).
 *
 * Only keys the package declared are shown. Values are validated against the declared
 * type/enum/range BEFORE the IPC call, overrides are explicit (user or current
 * workspace), and Reset removes only the selected scope's override so the effective
 * default/user value shows through. A running host receives the new snapshot live.
 */

import { useCallback, useEffect, useState } from 'react'
import type {
  ExtensionConfigurationProperty,
  ExtensionConfiguration,
  InstalledExtension
} from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { fill } from '../fill-template'
import { useCodeStore } from './code-store'
import { validateConfigurationValue } from './extension-ui'

type LocalizedText = Record<keyof typeof en, string>
type Scope = 'user' | 'workspace'

function ConfigRow({
  extensionId,
  property,
  value,
  isOverride,
  scope,
  workspaceId,
  text,
  onChanged
}: {
  readonly extensionId: string
  readonly property: ExtensionConfigurationProperty
  readonly value: string | number | boolean | null
  readonly isOverride: boolean
  readonly scope: Scope
  readonly workspaceId: string | null
  readonly text: LocalizedText
  readonly onChanged: (configuration: ExtensionConfiguration) => void
}): React.JSX.Element {
  const [draft, setDraft] = useState(typeof value === 'string' || typeof value === 'number' ? String(value) : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    if (typeof value === 'string' || typeof value === 'number') setDraft(String(value))
  }, [value])

  const apply = async (next: string | number | boolean | null): Promise<void> => {
    const invalid = validateConfigurationValue(property, next)
    if (invalid !== null) {
      setError(fill(text.codeExtensionsConfigurationInvalid, { reason: invalid }))
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await window.desktopApi.extensions.setConfiguration({
        id: extensionId,
        key: property.key,
        value: next,
        workspaceId: scope === 'workspace' ? workspaceId : null
      })
      if (result.ok) {
        onChanged(result.data)
        setSaved(true)
        window.setTimeout(() => setSaved(false), 1_800)
      } else {
        setError(result.error.message)
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }

  const reset = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const result = await window.desktopApi.extensions.resetConfiguration({
        id: extensionId,
        key: property.key,
        workspaceId: scope === 'workspace' ? workspaceId : null
      })
      if (result.ok) onChanged(result.data)
      else setError(result.error.message)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }

  const label = property.title ?? property.key
  return (
    <li className="code-ext-config-row" data-config-key={property.key} data-override={isOverride}>
      <div className="code-ext-config-label">
        <label htmlFor={`ext-config-${property.key}`}>{label}</label>
        <code>{property.key}</code>
        {!isOverride && <em>{text.codeExtensionsConfigurationDefault}</em>}
        {property.description !== null && <p>{property.description}</p>}
      </div>
      <div className="code-ext-config-control">
        {property.type === 'boolean' ? (
          <input
            id={`ext-config-${property.key}`}
            type="checkbox"
            checked={value === true}
            disabled={busy}
            onChange={(event) => void apply(event.target.checked)}
          />
        ) : property.type === 'enum' ? (
          <NativeSelect
            id={`ext-config-${property.key}`}
            value={typeof value === 'string' ? value : ''}
            disabled={busy}
            onChange={(event) => void apply(event.target.value)}
          >
            {property.enum.map((option) => <option key={option} value={option}>{option}</option>)}
          </NativeSelect>
        ) : (
          <>
            <input
              id={`ext-config-${property.key}`}
              type={property.type === 'number' || property.type === 'integer' ? 'number' : 'text'}
              value={draft}
              disabled={busy}
              spellCheck={false}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  void apply(property.type === 'number' || property.type === 'integer' ? Number(draft) : draft)
                }
              }}
            />
            <button
              type="button"
              className="code-text-button"
              disabled={busy || draft === String(value)}
              onClick={() => void apply(property.type === 'number' || property.type === 'integer' ? Number(draft) : draft)}
            >
              {saved ? text.codeExtensionsConfigurationSaved : text.codeExtensionsConfigurationSave}
            </button>
          </>
        )}
        {isOverride && (
          <button type="button" className="code-text-button" disabled={busy} onClick={() => void reset()}>
            {text.codeExtensionsConfigurationReset}
          </button>
        )}
      </div>
      {error !== null && <p className="code-ext-config-error" role="alert">{error}</p>}
    </li>
  )
}

export function CodeExtensionConfiguration({
  extension,
  text
}: {
  readonly extension: InstalledExtension
  readonly text: LocalizedText
}): React.JSX.Element | null {
  const workspaceId = useCodeStore((state) => state.activeRecentId)
  const [scope, setScope] = useState<Scope>(workspaceId === null ? 'user' : 'workspace')
  const [configuration, setConfiguration] = useState<ExtensionConfiguration | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const properties = extension.contributions.configuration

  const effectiveScope: Scope = workspaceId === null ? 'user' : scope
  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    setError(null)
    try {
      const result = await window.desktopApi.extensions.getConfiguration({
        id: extension.id,
        workspaceId: effectiveScope === 'workspace' ? workspaceId : null
      })
      if (result.ok) setConfiguration(result.data)
      else setError(result.error.message)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setLoading(false)
    }
  }, [extension.id, effectiveScope, workspaceId])

  useEffect(() => {
    void load()
  }, [load])

  if (properties.length === 0) return null

  return (
    <section className="code-ext-config" aria-label={text.codeExtensionsConfigurationTitle}>
      <header className="code-ext-config-head">
        <h4>{text.codeExtensionsConfigurationTitle}</h4>
        <div className="code-ext-config-scope" role="group" aria-label={text.codeExtensionsConfigurationScope}>
          <button
            type="button"
            data-scope="workspace"
            data-active={effectiveScope === 'workspace'}
            aria-pressed={effectiveScope === 'workspace'}
            disabled={workspaceId === null}
            onClick={() => setScope('workspace')}
          >
            {text.codeExtensionsConfigurationScopeWorkspace}
          </button>
          <button
            type="button"
            data-scope="user"
            data-active={effectiveScope === 'user'}
            aria-pressed={effectiveScope === 'user'}
            onClick={() => setScope('user')}
          >
            {text.codeExtensionsConfigurationScopeUser}
          </button>
        </div>
      </header>
      {loading && configuration === null ? (
        <p className="code-ext-config-state" aria-busy="true">{text.codeExtensionsConfigurationLoading}</p>
      ) : error !== null && configuration === null ? (
        <p className="code-ext-config-state" role="alert">{error}</p>
      ) : configuration === null ? null : (
        <ul className="code-ext-config-list">
          {properties.map((property) => {
            const value = configuration.values[property.key] ?? property.default
            const isOverride = effectiveScope === 'workspace'
              ? configuration.workspace[property.key] !== undefined
              : configuration.user[property.key] !== undefined
            return (
              <ConfigRow
                key={property.key}
                extensionId={extension.id}
                property={property}
                value={value}
                isOverride={isOverride}
                scope={effectiveScope}
                workspaceId={workspaceId}
                text={text}
                onChanged={(next) => setConfiguration(next)}
              />
            )
          })}
        </ul>
      )}
    </section>
  )
}
