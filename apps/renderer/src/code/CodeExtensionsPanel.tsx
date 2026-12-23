/**
 * Extensions sidebar (A25 §25).
 *
 * Installed state, lifecycle actions and Open VSX discovery. Workspace runtime
 * packages and declarative extensions share one installed inventory.
 */

import { NativeSelect } from '../primitives/Select'
import { useEffect, useState } from 'react'
import { useCodeStore } from './code-store'
import { hasRuntimeEntry, openRuntimeEntry, RuntimeTools } from './WorkspaceTools'
import { AlertTriangle, Check, Download, Package, Palette, Store, Play, Power, Search, ShieldCheck, Square, Trash2, X } from 'lucide-react'
import type { ExtensionHostStatus, ExtensionPermission } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { fill } from '../fill-template'
import { useExtensionsStore } from './extensions-store'
import { useMarketplaceStore } from './marketplace-store'
import { activeExtensionThemeId, setActiveExtensionTheme } from './extension-activation'
import { CodeExtensionConfiguration } from './CodeExtensionConfiguration'
import { extensionStatus } from './extension-ui'
import { useExtensionAsset } from './extension-assets'

function InstalledLogo({ id, path }: { id: string; path: string | null }): React.JSX.Element {
  const source = useExtensionAsset(id, path)
  return source === null ? <Package size={28} aria-hidden="true" /> : <img src={source} className="code-ext-installed-logo" width={36} height={36} alt="" />
}

type LocalizedText = Record<keyof typeof en, string>

function statusLabel(status: ReturnType<typeof extensionStatus>, text: LocalizedText): string {
  switch (status) {
    case 'verified-compatible': return text.codeExtensionStatusVerified
    case 'partially-compatible': return text.codeExtensionStatusPartial
    case 'installed-unsupported': return text.codeExtensionStatusUnsupported
    case 'disabled': return text.codeExtensionStatusDisabled
    case 'activation-failed': return text.codeExtensionStatusFailed
  }
}

const PERMISSION_COPY: Readonly<Record<ExtensionPermission, keyof typeof en>> = {
  commands: 'codeExtensionsPermissionCommands',
  notifications: 'codeExtensionsPermissionNotifications',
  'workspace-read': 'codeExtensionsPermissionWorkspaceRead',
  'workspace-edit': 'codeExtensionsPermissionWorkspaceEdit',
  'workspace-save': 'codeExtensionsPermissionWorkspaceSave',
  status: 'codeExtensionsPermissionStatus',
  views: 'codeExtensionsPermissionViews',
  configuration: 'codeExtensionsPermissionConfiguration',
  output: 'codeExtensionsPermissionOutput',
  ui: 'codeExtensionsPermissionUi',
  webviews: 'codeExtensionsPermissionWebviews',
  authentication: 'codeExtensionsPermissionAuthentication'
}

function PermissionReview({
  extension,
  host,
  text
}: {
  readonly extension: import('@openassist/shared-contracts').InstalledExtension
  readonly host: ExtensionHostStatus | null
  readonly text: LocalizedText
}): React.JSX.Element {
  const hostBusy = useExtensionsStore((store) => store.hostBusy)
  const commandResults = useExtensionsStore((store) => store.commandResults)
  const grantPermissions = useExtensionsStore((store) => store.grantPermissions)
  const activateHost = useExtensionsStore((store) => store.activateHost)
  const deactivateHost = useExtensionsStore((store) => store.deactivateHost)
  const runCommand = useExtensionsStore((store) => store.runCommand)
  const approved = extension.permissions.approved
  const declared = extension.permissions.declared
  // Present every declared permission for review; the user still has to click
  // Approve before any grant is stored or code is allowed to start.
  const [selected, setSelected] = useState<ExtensionPermission[]>(() => [...declared])
  useEffect(() => setSelected([...declared]), [extension.id, declared.join('|')])
  const allApproved = declared.every((permission) => approved.includes(permission))
  const running = host?.state === 'running'
  const failed = host?.state === 'failed'

  return (
    <div className="code-ext-tier1" data-host-state={host?.state ?? 'stopped'} data-extension-id={extension.id}>
      <p className="code-ext-tier1-note">
        <ShieldCheck size={11} aria-hidden="true" /> {text.codeExtensionsTier1Note}
      </p>
      {declared.length > 0 ? (
        <fieldset className="code-ext-permissions">
          <legend>{text.codeExtensionsPermissions}</legend>
          {declared.map((permission) => (
            <label key={permission} className="code-ext-permission-row" data-permission={permission} data-approved={approved.includes(permission)}>
              <input
                type="checkbox"
                checked={selected.includes(permission)}
                disabled={hostBusy || !extension.enabled || running}
                onChange={(event) => {
                  setSelected((current) => event.target.checked
                    ? [...current, permission]
                    : current.filter((entry) => entry !== permission))
                }}
              />
              <code>{permission}</code>
              <span>{text[PERMISSION_COPY[permission]]}</span>
            </label>
          ))}
          <div className="code-ext-permission-actions">
            <button
              type="button"
              disabled={hostBusy || !extension.enabled || running || selected.length === 0}
              onClick={() => void grantPermissions(extension.id, selected)}
            >
              {text.codeExtensionsApprovePermissions}
            </button>
            {approved.length > 0 && (
              <button type="button" disabled={hostBusy} onClick={() => void grantPermissions(extension.id, [])}>
                {text.codeExtensionsRevoke}
              </button>
            )}
          </div>
        </fieldset>
      ) : (
        <p className="code-ext-permissions-empty"><em>{text.codeExtensionsNoPermissions}</em></p>
      )}
      <div className="code-ext-tier1-actions">
        {running ? (
          <button type="button" disabled={hostBusy} onClick={() => void deactivateHost(extension.id)}>
            <Square size={12} aria-hidden="true" /> {text.codeExtensionsStop}
          </button>
        ) : (
          <button
            type="button"
            disabled={hostBusy || !extension.enabled || !allApproved}
            title={allApproved ? undefined : text.codeExtensionsApproveFirst}
            onClick={() => void activateHost(extension.id, 'manual')}
          >
            <Play size={12} aria-hidden="true" /> {text.codeExtensionsActivate}
          </button>
        )}
        {host !== null && (
          <span className="code-ext-host-state" data-state={host.state}>
            {host.state === 'running'
              ? text.codeExtensionsHostRunning
              : host.state === 'failed'
                ? text.codeExtensionsHostFailed
                : text.codeExtensionsHostStopped}
          </span>
        )}
      </div>
      {!allApproved && declared.length > 0 && <p className="code-ext-hint">{text.codeExtensionsApproveFirst}</p>}
      {failed && host?.error != null && <p className="code-ext-host-error" role="alert">{host.error}</p>}
      {running && host !== null && host.views.length > 0 && (
        <div className="code-ext-host-views">
          <span>{text.codeExtensionsViews}:</span>
          {host.views.map((view) => <code key={view.id}>{view.id}</code>)}
        </div>
      )}
      {host !== null && host.commands.length > 0 && (
        <div className="code-ext-commands">
          <span>{text.codeExtensionsCommands}:</span>
          {host.commands.map((command) => (
            <div key={command.id} className="code-ext-command" data-command={command.id}>
              <code>{command.id}</code>
              <button type="button" disabled={hostBusy || !running} onClick={() => void runCommand(command.id, { id: extension.id })}>
                {text.codeExtensionsRunCommand}
              </button>
              {commandResults[command.id] !== undefined && (
                <small className="code-ext-command-result">{commandResults[command.id]}</small>
              )}
            </div>
          ))}
        </div>
      )}
      {host !== null && host.messages.length > 0 && (
        <ul className="code-ext-host-messages" aria-label={text.codeExtensionsHostMessages}>
          {host.messages.slice(-4).map((message, index) => <li key={`${index}-${message}`}>{message}</li>)}
        </ul>
      )}
    </div>
  )
}

export function CodeExtensionsPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const workspacePath = useCodeStore(s => s.workspace?.path)
  const state = useExtensionsStore((store) => store.state)
  const loading = useExtensionsStore((store) => store.loading)
  const busyId = useExtensionsStore((store) => store.busyId)
  const installing = useExtensionsStore((store) => store.installing)
  const searchQuery = useExtensionsStore((store) => store.searchQuery)
  const searching = useExtensionsStore((store) => store.searching)
  const results = useExtensionsStore((store) => store.results)
  const searchPerformed = useExtensionsStore((store) => store.searchPerformed)
  const error = useExtensionsStore((store) => store.error)
  const load = useExtensionsStore((store) => store.load)
  const setQuery = useExtensionsStore((store) => store.setQuery)
  const search = useExtensionsStore((store) => store.search)
  const installVsix = useExtensionsStore((store) => store.installVsix)
  const installedLocalPackage = useExtensionsStore((store) => store.installedLocalPackage)
  const setEnabled = useExtensionsStore((store) => store.setEnabled)
  const uninstall = useExtensionsStore((store) => store.uninstall)
  const updates = useExtensionsStore((store) => store.updates)
  const checkingUpdates = useExtensionsStore((store) => store.checkingUpdates)
  const checkUpdates = useExtensionsStore((store) => store.checkUpdates)
  const updateReview = useExtensionsStore((store) => store.updateReview)
  const reviewingUpdate = useExtensionsStore((store) => store.reviewingUpdate)
  const reviewUpdate = useExtensionsStore((store) => store.reviewUpdate)
  const confirmReviewedUpdate = useExtensionsStore((store) => store.confirmReviewedUpdate)
  const cancelUpdateReview = useExtensionsStore((store) => store.cancelUpdateReview)
  const rollbackId = useExtensionsStore((store) => store.rollbackId)
  const rollbackUpdate = useExtensionsStore((store) => store.rollbackUpdate)
  const hosts = useExtensionsStore((store) => store.hosts)
  const subscribeHost = useExtensionsStore((store) => store.subscribeHost)
  const clearError = useExtensionsStore((store) => store.clearError)
  const [activeThemeId, setActiveThemeId] = useState<string | null>(activeExtensionThemeId())
  /** Discovery never installs directly: manifest/permission review is mandatory. */
  const reviewSearchResult = async (result: import('@openassist/shared-contracts').OpenVsxExtension): Promise<void> => {
    await useMarketplaceStore.getState().openMarketplace()
    await useMarketplaceStore.getState().openDetail(result)
  }

  useEffect(() => {
    if (useExtensionsStore.getState().state === null) void load()
  }, [load])

  // Live host status (activation, commands, notifications) while the panel is open.
  useEffect(() => subscribeHost(), [subscribeHost])

  // Keep the In-use marker honest after any lifecycle change or window reload.
  useEffect(() => {
    setActiveThemeId(activeExtensionThemeId())
  }, [state])

  const installedIds = new Set((state?.installed ?? []).map((extension) => extension.id.toLowerCase()))
  const packages = useExtensionsStore((store) => store.runtimePackages)
  const runtimeOnly = packages.filter(({ id }) => {
    const key = id.toLowerCase()
    if (installedIds.has(key)) return false
    installedIds.add(key)
    return true
  })

  return (
    <div className="code-extensions">
      <header className="code-extensions-header">
        <div>
          <small>{text.codeExtensions}</small>
          <h2>
            <Package size={15} aria-hidden="true" /> {text.codeExtensionsInstalledTitle}
          </h2>
        </div>
        <div className="code-extensions-header-actions">
          <button
            type="button"
            className="code-text-button code-open-marketplace"
            onClick={() => void useMarketplaceStore.getState().openMarketplace()}
          >
            <Store size={13} aria-hidden="true" /> {text.codeMarketplace}
          </button>
          <button
            type="button"
            className="code-text-button"
            onClick={() => void checkUpdates()}
            disabled={checkingUpdates}
          >
            {checkingUpdates ? text.codeExtensionsCheckingUpdates : text.codeExtensionsCheckUpdates}
          </button>
          <button
            type="button"
            className="code-extensions-install-vsix"
            onClick={() => void installVsix()}
            disabled={installing}
          >
            <Download size={13} aria-hidden="true" />
            {installing ? text.codeExtensionsInstalling : text.codeExtensionsInstallVsix}
          </button>
        </div>
      </header>
      {installedLocalPackage && <p role="status" className="code-ext-install-status"><Check size={15} aria-hidden="true" />{fill(text.codeExtensionsLocalInstalled, { name: installedLocalPackage })}</p>}
      <RuntimeTools key={workspacePath} />

      {error !== null && (
        <div className="code-ext-error" role="alert">
          <strong>{text.codeExtensionsErrorTitle}</strong>
          <code>{error.code}</code>
          <p>{error.message}</p>
          <button type="button" aria-label={text.codeExtensionsDismiss} onClick={clearError}>
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      )}

      <details className="code-ext-support">
        <summary>{text.codeMarketplaceCompatibilityReview}</summary>
        <p className="code-ext-note">{text.codeExtensionsTierNote}</p>
      </details>

      {updateReview !== null && (
        <section className="code-ext-update-review" data-testid="extension-update-review" aria-label={text.codeExtensionsUpdateReviewTitle}>
          <header>
            <strong>{text.codeExtensionsUpdateReviewTitle}</strong>
            <span>{fill(text.codeExtensionsUpdateFrom, { from: updateReview.previousVersion ?? '', to: updateReview.version })}</span>
          </header>
          <p>
            {updateReview.namespace}.{updateReview.name}@{updateReview.version} · {updateReview.compatibility}
          </p>
          <div>
            <strong>{text.codeExtensionsAddedPermissions}</strong>
            {updateReview.addedPermissions === undefined || updateReview.addedPermissions.length === 0
              ? <p>{text.codeExtensionsNoPermissionChanges}</p>
              : <code>{updateReview.addedPermissions.join(', ')}</code>}
          </div>
          {updateReview.removedPermissions !== undefined && updateReview.removedPermissions.length > 0 && (
            <div>
              <strong>{text.codeExtensionsRemovedPermissions}</strong>
              <code>{updateReview.removedPermissions.join(', ')}</code>
            </div>
          )}
          {updateReview.unsupported.length > 0 && (
            <div>
              <strong>{text.codeExtensionsUnsupportedApis}</strong>
              <code>{updateReview.unsupported.join(', ')}</code>
            </div>
          )}
          <div className="code-ext-update-actions">
            <button type="button" className="code-text-button" onClick={cancelUpdateReview} disabled={installing}>
              {text.codeExtensionsCancelUpdate}
            </button>
            <button type="button" className="code-primary-button" onClick={() => void confirmReviewedUpdate()} disabled={installing}>
              {installing ? text.codeExtensionsInstalling : text.codeExtensionsConfirmUpdate}
            </button>
          </div>
        </section>
      )}

      {rollbackId !== null && (
        <div className="code-ext-rollback" data-testid="extension-rollback">
          <span>{text.codeExtensionsRollbackAvailable}</span>
          <button type="button" className="code-text-button" onClick={() => void rollbackUpdate(rollbackId)} disabled={busyId !== null}>
            {text.codeExtensionsRollback}
          </button>
        </div>
      )}

      {loading && state === null ? (
        <div className="code-ext-empty" aria-busy="true">{text.codeExtensionsInstalling}</div>
      ) : installedIds.size === 0 ? (
        <div className="code-ext-empty">
          <Package size={15} aria-hidden="true" />
          <strong>{text.codeExtensionsEmpty}</strong>
          <p>{text.codeExtensionsEmptyHint}</p>
        </div>
      ) : (
        <ul className="code-ext-list" aria-label={text.codeExtensionsInstalledTitle}>
          {runtimeOnly.map((pkg) => (
            <li key={pkg.id} className="code-ext-card" data-extension-id={pkg.id}>
              <div className="code-ext-card-head">
                {pkg.icon ? <img className="sx-runtime-icon" alt="" src={pkg.icon} /> : <Package size={18} aria-hidden="true" />}
                <strong>{pkg.name}</strong>
                <span className="code-ext-version">{pkg.version}</span>
              </div>
              <div className="code-ext-badges">
                <span className="code-ext-source">{pkg.id}</span>
                {hasRuntimeEntry(pkg) && (
                  <button type="button" className="code-text-button" onClick={() => openRuntimeEntry(pkg)}>
                    {text.codeOpenFile}
                  </button>
                )}
              </div>
            </li>
          ))}
          {state?.installed.map((extension) => (
            <li key={extension.id} className="code-ext-card" data-extension-id={extension.id} data-enabled={extension.enabled}>
              <div className="code-ext-card-head">
                <InstalledLogo id={extension.id} path={extension.iconPath ?? null} />
                <strong>{extension.displayName ?? extension.id}</strong>
                <span className="code-ext-version">{extension.version}</span>
              </div>
              <div className="code-ext-badges">
                <span className="code-ext-source">
                  {extension.source === 'vsix' ? text.codeExtensionsVsixSource : text.codeExtensionsRegistrySource}
                </span>
                {extension.tier === 1 && <span className="code-ext-tier" data-tier="1">Tier 1</span>}
                <span className="code-ext-status" data-enabled={extension.enabled}>
                  {extension.enabled ? text.codeExtensionsEnabled : text.codeExtensionsDisabled}
                </span>
                <span
                  className="code-ext-compat"
                  data-status={extensionStatus(extension, hosts[extension.id] ?? null)}
                  title={extension.unsupported.length === 0 ? undefined : extension.unsupported.join(', ')}
                >
                  {extensionStatus(extension, hosts[extension.id] ?? null) === 'verified-compatible' ? (
                    <ShieldCheck size={11} aria-hidden="true" />
                  ) : (
                    <AlertTriangle size={11} aria-hidden="true" />
                  )}
                  {statusLabel(extensionStatus(extension, hosts[extension.id] ?? null), text)}
                </span>
              </div>
              {extension.tier === 1 && (
                <PermissionReview extension={extension} host={hosts[extension.id] ?? null} text={text} />
              )}
              {extension.description !== null && <p className="code-ext-description">{extension.description}</p>}
              <div className="code-ext-active">
                <span>{text.codeExtensionsActivated}</span>
                {extension.active.languages.length === 0 && extension.active.snippets === 0 && extension.active.grammars.length === 0 && extension.active.views.length === 0 && extension.active.commands.length === 0 && extension.active.configuration === 0 && extension.active.keybindings === 0 ? (
                  <em>{text.codeExtensionsNoContributions}</em>
                ) : (
                  <>
                    {extension.active.languages.length > 0 && (
                      <small>
                        {text.codeExtensionsLanguages}: {extension.active.languages.join(', ')}
                      </small>
                    )}
                    {extension.active.snippets > 0 && (
                      <small>{text.codeExtensionsSnippets}: {extension.active.snippets}</small>
                    )}
                    {extension.active.grammars.length > 0 && (
                      <small>{text.codeExtensionsGrammars}: {extension.active.grammars.length}</small>
                    )}
                    {extension.active.views.length > 0 && (
                      <small data-contribution="views">{text.codeExtensionsViews}: {extension.active.views.length}</small>
                    )}
                    {extension.active.commands.length > 0 && (
                      <small data-contribution="commands">{text.codeExtensionsCommands}: {extension.active.commands.length}</small>
                    )}
                    {extension.active.configuration > 0 && (
                      <small data-contribution="configuration">{text.codeExtensionsConfigurationTitle}: {extension.active.configuration}</small>
                    )}
                    {extension.active.keybindings > 0 && (
                      <small data-contribution="keybindings">{text.codeExtensionsKeybindings}: {extension.active.keybindings}</small>
                    )}
                  </>
                )}
              </div>
              <CodeExtensionConfiguration extension={extension} text={text} />
              {extension.active.themes.length > 0 && (
                <div className="code-ext-themes">
                  {extension.active.themes.length > 10 ? (
                    <NativeSelect
                      aria-label={text.codeExtensionsUseTheme}
                      style={{ width: '100%', minWidth: 0 }}
                      value={extension.active.themes.some(theme => theme.id === activeThemeId) ? activeThemeId ?? '' : ''}
                      onChange={event => {
                        const next = event.currentTarget.value || null
                        setActiveExtensionTheme(next)
                        setActiveThemeId(next)
                      }}
                    >
                      <option value="">{text.codeExtensionsUseTheme} · {extension.active.themes.length}</option>
                      {extension.active.themes.map(theme => <option key={theme.id} value={theme.id}>{theme.label}</option>)}
                    </NativeSelect>
                  ) : extension.active.themes.map((theme) => {
                    const inUse = activeThemeId === theme.id
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        data-in-use={inUse}
                        onClick={() => {
                          const next = inUse ? null : theme.id
                          setActiveExtensionTheme(next)
                          setActiveThemeId(next)
                        }}
                      >
                        <Palette size={12} aria-hidden="true" />
                        {inUse ? text.codeExtensionsThemeInUse : text.codeExtensionsUseTheme}
                        <em>{theme.label}</em>
                      </button>
                    )
                  })}
                </div>
              )}
              {extension.unsupported.length > 0 && (
                <p className="code-ext-unsupported">
                  {text.codeExtensionsUnsupported}: <code>{extension.unsupported.join(', ')}</code>
                </p>
              )}
              {(extension.capabilities.supported.length > 0 ||
                extension.capabilities.unsupported.length > 0 ||
                extension.capabilities.limitations.length > 0) && (
                <details className="code-ext-capabilities" data-supported={extension.capabilities.supported.length}>
                  <summary>{text.codeExtensionsCapabilities}</summary>
                  {extension.capabilities.supported.length > 0 && (
                    <div>
                      <strong>{text.codeExtensionsSupportedApis}</strong>
                      <code>{extension.capabilities.supported.join(', ')}</code>
                    </div>
                  )}
                  {extension.capabilities.unsupported.length > 0 && (
                    <div>
                      <strong>{text.codeExtensionsUnsupportedApis}</strong>
                      <code>{extension.capabilities.unsupported.join(', ')}</code>
                    </div>
                  )}
                  {extension.capabilities.limitations.length > 0 && (
                    <div>
                      <strong>{text.codeExtensionsLimitations}</strong>
                      <ul>{extension.capabilities.limitations.map((limitation) => <li key={limitation}>{limitation}</li>)}</ul>
                    </div>
                  )}
                </details>
              )}
              {updates[extension.id]?.updateAvailable === true && (
                <p className="code-ext-update">
                  <button
                    type="button"
                    disabled={busyId !== null || reviewingUpdate}
                    onClick={() => void reviewUpdate(extension.id)}
                  >
                    {reviewingUpdate
                      ? text.codeExtensionsReviewingUpdate
                      : fill(text.codeExtensionsUpdateAvailable, { version: updates[extension.id]!.latestVersion ?? '' })}
                  </button>
                </p>
              )}
              <div className="code-ext-actions">
                <button
                  type="button"
                  onClick={() => void setEnabled(extension.id, !extension.enabled)}
                  disabled={busyId !== null}
                >
                  <Power size={12} aria-hidden="true" />
                  {extension.enabled ? text.codeExtensionsDisable : text.codeExtensionsEnable}
                </button>
                <button
                  type="button"
                  className="code-ext-danger"
                  onClick={() => void uninstall(extension.id)}
                  disabled={busyId !== null}
                >
                  <Trash2 size={12} aria-hidden="true" />
                  {text.codeExtensionsUninstall}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <section className="code-ext-discover" aria-labelledby="code-ext-discover-title">
        <h3 id="code-ext-discover-title">
          <Search size={13} aria-hidden="true" /> {text.codeExtensionsDiscoverTitle}
        </h3>
        <form
          className="code-ext-search"
          onSubmit={(event) => {
            event.preventDefault()
            void search()
          }}
        >
          <input
            value={searchQuery}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={text.codeExtensionsSearchPlaceholder}
            aria-label={text.codeExtensionsSearchPlaceholder}
            maxLength={120}
          />
          <button type="submit" disabled={searching || searchQuery.trim().length === 0}>
            {searching ? text.codeExtensionsSearching : text.codeExtensionsSearchAction}
          </button>
        </form>
        <p className="code-ext-note">{text.codeExtensionsSearchHint}</p>

        {searchPerformed && results.length === 0 && !searching && (
          <div className="code-ext-empty">{text.codeExtensionsSearchEmpty}</div>
        )}
        {results.length > 0 && (
          <ul className="code-ext-list" aria-label={text.codeExtensionsDiscoverTitle}>
            {results.map((result) => {
              const id = `${result.namespace}.${result.name}`.toLowerCase()
              const already = installedIds.has(id)
              return (
                <li key={`${result.namespace}.${result.name}@${result.version}`} className="code-ext-card">
                  <div className="code-ext-card-head">
                    <strong>{result.displayName ?? `${result.namespace}.${result.name}`}</strong>
                    <span className="code-ext-version">{result.version}</span>
                  </div>
                  <div className="code-ext-badges">
                    <span className="code-ext-source">
                      {result.namespace}.{result.name}
                    </span>
                    <span className="code-ext-downloads">
                      {fill(text.codeExtensionsDownloads, { count: String(result.downloadCount) })}
                    </span>
                  </div>
                  {result.description !== null && <p className="code-ext-description">{result.description}</p>}
                  <div className="code-ext-actions">
                    <button
                      type="button"
                      onClick={() => void reviewSearchResult(result)}
                      disabled={installing || already}
                      title={already ? undefined : 'Open manifest and permission review before any install.'}
                    >
                      {already ? <Check size={12} aria-hidden="true" /> : <Download size={12} aria-hidden="true" />}
                      {already ? text.codeExtensionsInstalledBadge : installing ? text.codeExtensionsInstalling : text.codeExtensionsReview}
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
