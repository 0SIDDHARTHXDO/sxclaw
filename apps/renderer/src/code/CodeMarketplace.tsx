import { NativeSelect } from "../primitives/Select"
/**
 * Session K — real extension marketplace workspace.
 *
 * Results, counts, versions, ratings and README/changelog/license text come from
 * the configured Open VSX-compatible registry. Publisher verification is shown as
 * unavailable rather than invented. Search results are windowed; details open in
 * a side panel; installation uses the production registry installer.
 */

import {
  ArrowLeft,
  Check,
  Download,
  ExternalLink,
  FolderOpen,
  LoaderCircle,
  Package,
  Search,
  ShieldAlert,
  ShieldCheck,
  Star,
  Store,
  X
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ExtensionCatalogDetail, InstalledExtension, OpenVsxExtension } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { fill } from '../fill-template'
import { useCodeStore } from './code-store'
import { useExtensionsStore } from './extensions-store'
import { useMarketplaceStore } from './marketplace-store'
import { primaryLanguage } from './workspace-profile'
import { renderMarkdown } from '../components/MessageMarkdown'

type LocalizedText = Record<keyof typeof en, string>

const ROW_HEIGHT = 66
// useSyncExternalStore compares snapshots by identity: a `?? []` literal would hand it
// a fresh array on every check and loop before the extensions state has loaded.
const NO_INSTALLED: readonly InstalledExtension[] = []
const CATEGORIES: readonly { id: string | null; label: string }[] = [
  { id: null, label: 'All' },
  { id: 'Programming Languages', label: 'Programming Languages' },
  { id: 'Themes', label: 'Themes' },
  { id: 'Snippets', label: 'Snippets' },
  { id: 'Formatters', label: 'Formatters' },
  { id: 'Linters', label: 'Linters' },
  { id: 'Debuggers', label: 'Debuggers' },
  { id: 'Other', label: 'Other' }
]

const formatCatalogDate = (value: string): string => {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

const installedId = (namespace: string, name: string): string => `${namespace}.${name}`.toLowerCase()

/** Remote Markdown is untrusted: remove embedded HTML rather than rendering it. */
const sanitizeCatalogMarkdown = (value: string): string => value
  .replace(/<script[\s\S]*?<\/script>/giu, '')
  .replace(/<style[\s\S]*?<\/style>/giu, '')
  .replace(/<[^>]*>/gu, '')

function Icon({ extension }: { extension: { namespace: string; name: string; iconUrl: string | null } }): React.JSX.Element {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  if (extension.iconUrl === null || failedUrl === extension.iconUrl) {
    return <span className="code-market-icon code-market-icon--fallback" aria-hidden="true"><Package size={18} /></span>
  }
  return <img key={extension.iconUrl} className="code-market-icon" src={extension.iconUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailedUrl(extension.iconUrl)} />
}

function ExternalButton({ url, label }: { url: string; label: string }): React.JSX.Element {
  return (
    <button
      type="button"
      className="code-market-link"
      onClick={() => void window.desktopApi.app.openExternal(url)}
      title={url}
    >
      {label} <ExternalLink size={10} aria-hidden="true" />
    </button>
  )
}

function DetailPanel({ detail, text }: { detail: ExtensionCatalogDetail; text: LocalizedText }): React.JSX.Element {
  const installed = useExtensionsStore((state) => state.state?.installed ?? NO_INSTALLED)
  const runtimeList = useExtensionsStore(state=>state.runtimePackages)
  const parents=useMarketplaceStore(state=>state.parents)
  const dependency=useMarketplaceStore(state=>state.openDependency)
  const extensionHosts = useExtensionsStore((state) => state.hosts)
  const installing = useMarketplaceStore((state) => state.installing)
  const reviewing = useMarketplaceStore((state) => state.reviewing)
  const review = useMarketplaceStore((state) => state.review)
  const reviewError = useMarketplaceStore((state) => state.reviewError)
  const notice = useMarketplaceStore((state) => state.installNotice)
  const reviewDetail = useMarketplaceStore((state) => state.reviewDetail)
  const confirmInstall = useMarketplaceStore((state) => state.confirmInstall)
  const cancelReview = useMarketplaceStore((state) => state.cancelReview)
  const openDetail = useMarketplaceStore((state) => state.openDetail)
  const setSidebarTab = useCodeStore((state) => state.setSidebarTab)
  const closeMarketplace = useMarketplaceStore((state) => state.closeMarketplace)
  const [tab, setTab] = useState<'readme' | 'changelog' | 'license'>('readme')
  const id = installedId(detail.namespace, detail.name)
  const current = installed.find((extension) => extension.id === id)
  const runtime = useExtensionsStore(state => state.runtimePackages.find(item => item.id.toLowerCase() === id))
  useEffect(() => setTab('readme'), [detail.namespace, detail.name, detail.version])
  const markdown = tab === 'readme' ? detail.readme : tab === 'changelog' ? detail.changelog : null

  return (
    <section className="code-market-detail" aria-label={text.codeMarketplaceDetail} data-namespace={detail.namespace} data-name={detail.name}>
      <header className="code-market-detail-head">
        <button type="button" className="code-icon-button" onClick={() => useMarketplaceStore.getState().closeDetail()} aria-label={text.codeMarketplaceBack} title={text.codeMarketplaceBack}>
          <ArrowLeft size={14} />
        </button>
        <Icon extension={detail} />
        <div>
          <h2>{detail.displayName ?? `${detail.namespace}.${detail.name}`}</h2>
          <p>{detail.namespace}.{detail.name} · {detail.version}</p>
        </div>
        <span className="code-market-source-chip">{detail.source}</span>
      </header>

      {detail.description !== null && <p className="code-market-description">{detail.description}</p>}
      <div className="code-market-facts">
        <span><Download size={11} /> {fill(text.codeMarketplaceDownloadCount, { count: detail.downloadCount.toLocaleString() })}</span>
        {detail.averageRating !== null && detail.reviewCount !== null && (
          <span><Star size={11} /> {fill(text.codeMarketplaceRating, { rating: detail.averageRating.toFixed(1), count: String(detail.reviewCount) })}</span>
        )}
        {detail.lastUpdated !== null && <span>{fill(text.codeMarketplaceLastUpdated, { when: formatCatalogDate(detail.lastUpdated) })}</span>}
        {detail.categories.map((category) => <span key={category} className="code-market-category">{category}</span>)}
      </div>

      <div className="code-market-trust">
        <div>
          <strong>{text.codeMarketplacePublisher}</strong>
          <span>{detail.namespace}</span>
        </div>
        <div>
          <strong>{text.codeMarketplacePublisherVerification}</strong>
          <span className="code-market-unverified"><ShieldAlert size={11} /> {text.codeMarketplaceVerificationUnavailable}</span>
        </div>
        <div>
          <strong>{text.codeMarketplaceSource}</strong>
          <span>Open VSX</span>
        </div>
        <div>
          <strong>{text.codeMarketplaceChecksum}</strong>
          <span className={detail.archiveSha256 === null ? 'code-market-missing' : 'code-market-ok'}>
            {detail.archiveSha256 === null ? text.codeMarketplaceChecksumMissing : text.codeMarketplaceChecksumPresent}
          </span>
        </div>
        <div>
          <strong>{text.codeMarketplaceCompatibilityReview}</strong>
          <span className={current === undefined ? 'code-market-missing' : current.status === 'verified-compatible' ? 'code-market-ok' : 'code-market-unverified'}>
            {runtime ? 'Workspace extension' : current === undefined ? 'Not reviewed' : current.status.replace(/-/gu, ' ')}
          </span>
        </div>
        <div>
          <strong>{text.codeMarketplacePermissionReview}</strong>
          <span className={current === undefined ? 'code-market-missing' : current.permissions.approved.length === current.permissions.declared.length ? 'code-market-ok' : 'code-market-unverified'}>
            {runtime ? 'Runs with your user account' : current === undefined ? 'Pending install review' : `${current.permissions.approved.length}/${current.permissions.declared.length} approved`}
          </span>
        </div>
        <div>
          <strong>{text.codeMarketplaceRuntimeActivation}</strong>
          <span className={current === undefined || extensionHosts[current.id]?.state !== 'running' ? 'code-market-missing' : 'code-market-ok'}>
            {runtime ? 'Installed · ' + runtime.version : current === undefined ? 'Not installed' : extensionHosts[current.id]?.state ?? 'not activated'}
          </span>
        </div>
      </div>

      <div className="code-market-buy">
        <label>
          {text.codeMarketplaceVersions}
          <NativeSelect
            value={detail.version}
            onChange={(event) => void openDetail({ namespace: detail.namespace, name: detail.name, version: event.target.value })}
          >
            {detail.versions.map((version) => <option key={version} value={version}>{version}</option>)}
          </NativeSelect>
        </label>
        {current === undefined && runtime?.version !== detail.version ? (
          <button type="button" className="code-primary-button" disabled={installing || reviewing || review !== null} onClick={() => void reviewDetail()}>
            {reviewing ? <LoaderCircle size={13} className="code-spin" /> : <Download size={13} />}
            {reviewing ? text.codeMarketplaceInstalling : text.codeMarketplaceReviewInstall}
          </button>
        ) : (
          <button
            type="button"
            className="code-secondary-button"
            onClick={() => {
              closeMarketplace()
              setSidebarTab('extensions')
            }}
          >
            <Check size={13} /> {text.codeMarketplaceInstalled}
          </button>
        )}
      </div>
      {reviewError !== null && <p className="code-market-notice" data-tone="error" role="alert">{reviewError}</p>}
      {review !== null && (
        <section className="code-market-review" aria-label={text.codeMarketplaceInstallReview}>
          <header>
            <strong>{text.codeMarketplaceInstallReview}</strong>
            <span>{review.namespace}.{review.name}@{review.version}</span>
          </header>
          <div className="code-market-review-facts">
            <span>{review.source}</span>
            <span>{review.compatibility}</span>
            <span>{review.sha256 === null ? text.codeMarketplaceChecksumMissing : text.codeMarketplaceChecksumPresent}</span>
          </div>
          {review.requirements && (
            <div className="code-runtime-check">
              <strong>Extension host check</strong>
              <span>Required API {review.requirements.engine ?? 'unspecified'} · Host {review.requirements.host ?? 'unknown'}</span>
              <span>{review.requirements.status === 'matches'
                ? 'Version matches. Activation still needs testing.'
                : 'Version compatibility could not be confirmed.'}</span>
              {review.requirements.notes?.map(note => <span key={note}>{note}</span>)}
              {review.requirements.proposed.length > 0 && <span>Experimental APIs may be unavailable.</span>}
              {([['Required extensions', review.requirements.dependencies], ['Extension pack', review.requirements.bundled],
                 ['Experimental APIs', review.requirements.proposed]] as const).map(([label, entries]) => entries.length > 0 && (
                <details key={label}>
                  <summary>{label} ({entries.length})</summary>
                  {entries.map(entry => {
                    if(label==='Experimental APIs')return <code key={entry}>{entry}</code>
                    const target=entry.toLowerCase()
                    const local=runtimeList.find(x=>x.id.toLowerCase()===target)
                    const standalone=installed.find(x=>x.id.toLowerCase()===target)
                    const seen=target===id || parents.some(p=>installedId(p.namespace,p.name)===target)
                    const valid=/^[a-zA-Z0-9][\w-]{0,99}\.[a-zA-Z0-9][\w.-]{0,99}$/u.test(entry)
                    return <div className="sx-dependency" key={entry}>
                      <code>{entry}</code>
                      <span>{local?'Workspace · '+local.version:standalone?'Local only':seen?'In this review':!valid?'Verify ID':parents.length>=16?'Return to parent':'Unverified'}</span>
                      {!seen&&valid&&parents.length<16&&<button type="button" disabled={installing}
                        aria-label={'Inspect '+entry} onClick={()=>void dependency(entry)}>Inspect</button>}
                    </div>
                  })}
                </details>
              ))}
              {review.requirements.limited && <span>Some manifest entries were omitted. Review the publisher’s package before installing.</span>}
            </div>
          )}
          <div>
            <strong>{review.tier === 'runtime' ? 'Workspace extension runtime' : text.codeMarketplaceDeclaredPermissions}</strong>
            {review.tier === 'runtime' ? <p>This package can run publisher code with your user account’s access in trusted projects. The extension host may install required dependencies or bundled extensions. Review the publisher before continuing.</p> : review.permissions.length === 0 ? <p>{text.codeMarketplaceNoPermissions}</p> : (
              <ul>{review.permissions.map((permission) => <li key={permission}><code>{permission}</code></li>)}</ul>
            )}
          </div>
          <div>
            <strong>{review.tier === 'runtime' ? 'Declared workspace features' : text.codeMarketplaceContributions}</strong>
            <p>
              {review.tier === 'runtime' ? (review.hostContributions?.join(' · ') || 'Check the publisher’s activation instructions.') : [
                review.contributions.viewsContainers.length > 0 ? `containers: ${review.contributions.viewsContainers.length}` : null,
                review.contributions.views.length > 0 ? `views: ${review.contributions.views.length}` : null,
                review.contributions.commands.length > 0 ? `commands: ${review.contributions.commands.length}` : null,
                review.contributions.configuration.length > 0 ? `settings: ${review.contributions.configuration.length}` : null,
                review.contributions.keybindings.length > 0 ? `keybindings: ${review.contributions.keybindings.length}` : null
              ].filter((entry): entry is string => entry !== null).join(' · ') || '—'}
            </p>
          </div>
          {review.unsupported.length > 0 && (
            <div>
              <strong>{text.codeMarketplaceUnsupportedCapabilities}</strong>
              <ul>{review.unsupported.map((entry) => <li key={entry}><code>{entry}</code></li>)}</ul>
            </div>
          )}
          <div className="code-market-review-actions">
            <button type="button" className="code-text-button" onClick={cancelReview} disabled={installing}>{text.codeMarketplaceCancelReview}</button>
            <button type="button" className="code-primary-button" onClick={() => void confirmInstall()} disabled={installing}>
              {installing ? <LoaderCircle size={13} className="code-spin" /> : <Download size={13} />}
              {installing ? text.codeMarketplaceInstalling : text.codeMarketplaceConfirmInstall}
            </button>
          </div>
        </section>
      )}
      <p className="code-market-note">{text.codeMarketplaceCompatibilityAfterInstall}</p>
      {current !== undefined && (
        <p className="code-market-note">
          {text.codeMarketplacePermissionsAfterInstall}
          <button
            type="button"
            className="code-market-link"
            onClick={() => {
              closeMarketplace()
              setSidebarTab('extensions')
            }}
          >
            {text.codeMarketplaceOpenExtensions}
          </button>
        </p>
      )}
      {notice !== null && <p className="code-market-notice" role="status">{notice}</p>}

      <div className="code-market-tabs" role="tablist" aria-label={text.codeMarketplaceDetail}>
        {(['readme', 'changelog', 'license'] as const).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            data-active={tab === id}
            disabled={id === 'readme' ? detail.readme === null : id === 'changelog' ? detail.changelog === null : detail.license === null}
            onClick={() => setTab(id)}
          >
            {id === 'readme' ? text.codeMarketplaceReadme : id === 'changelog' ? text.codeMarketplaceChangelog : text.codeMarketplaceLicense}
          </button>
        ))}
      </div>
      <div className="code-market-doc">
        {detail.repositoryUrl !== null && <ExternalButton url={detail.repositoryUrl} label="Repository" />}
        {detail.homepageUrl !== null && <ExternalButton url={detail.homepageUrl} label="Homepage" />}
        {tab === 'license' ? (
          detail.license === null ? <p className="code-market-muted">{text.codeMarketplaceNoReadme}</p>
            : <pre>{detail.license}</pre>
        ) : markdown === null ? (
          <p className="code-market-muted">{text.codeMarketplaceNoReadme}</p>
        ) : (
          <div className="code-market-markdown">{renderMarkdown(sanitizeCatalogMarkdown(markdown), { copy: text.copy, copied: text.copied })}</div>
        )}
      </div>
    </section>
  )
}

export function CodeMarketplace({ text }: { text: LocalizedText }): React.JSX.Element | null {
  const open = useMarketplaceStore((state) => state.open)
  const query = useMarketplaceStore((state) => state.query)
  const category = useMarketplaceStore((state) => state.category)
  const sortBy = useMarketplaceStore((state) => state.sortBy)
  const results = useMarketplaceStore((state) => state.results)
  const total = useMarketplaceStore((state) => state.total)
  const hasMore = useMarketplaceStore((state) => state.hasMore)
  const loading = useMarketplaceStore((state) => state.loading)
  const loadingMore = useMarketplaceStore((state) => state.loadingMore)
  const error = useMarketplaceStore((state) => state.error)
  const detail = useMarketplaceStore((state) => state.detail)
  const parent=useMarketplaceStore(state=>state.parents.at(-1))
  const back=useMarketplaceStore(state=>state.backToParent)
  const detailLoading = useMarketplaceStore((state) => state.detailLoading)
  const detailError = useMarketplaceStore((state) => state.detailError)
  const setQuery = useMarketplaceStore((state) => state.setQuery)
  const setCategory = useMarketplaceStore((state) => state.setCategory)
  const setSort = useMarketplaceStore((state) => state.setSort)
  const search = useMarketplaceStore((state) => state.search)
  const loadMore = useMarketplaceStore((state) => state.loadMore)
  const openDetail = useMarketplaceStore((state) => state.openDetail)
  const closeDetail = useMarketplaceStore((state) => state.closeDetail)
  const closeMarketplace = useMarketplaceStore((state) => state.closeMarketplace)
  const runtimePackages = useExtensionsStore(state => state.runtimePackages)
  const installed = useExtensionsStore((state) => state.state?.installed ?? NO_INSTALLED)
  const installingLocal = useExtensionsStore((state) => state.installing)
  const installingRegistry = useMarketplaceStore((state) => state.installing)
  const extensionHosts = useExtensionsStore((state) => state.hosts)
  const profile = useCodeStore((state) => state.profile)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(520)
  const listRef = useRef<HTMLDivElement | null>(null)
  const language = profile === null ? null : primaryLanguage(profile)

  useEffect(() => {
    if (!open || listRef.current === null) return
    const element = listRef.current
    const measure = (): void => setViewportHeight(element.clientHeight || 520)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        if (detail !== null) closeDetail()
        else closeMarketplace()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, detail, closeDetail, closeMarketplace])

  const range = useMemo(() => {
    const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 2)
    const count = Math.ceil(viewportHeight / ROW_HEIGHT) + 4
    return { start, end: Math.min(results.length, start + count) }
  }, [scrollTop, viewportHeight, results.length])

  if (!open) return null
  const installedSet = new Set([...installed.map(extension => extension.id), ...runtimePackages.map(item => item.id.toLowerCase())])

  return (
    <div className="code-marketplace" role="dialog" aria-modal="true" aria-label={text.codeMarketplace}>
      <header className="code-marketplace-head">
        <div>
          <small>Open VSX</small>
          <h1><Store size={17} /> {text.codeMarketplace}</h1>
        </div>
        <button type="button" className="code-extensions-install-vsix" disabled={installingLocal || installingRegistry} onClick={() => {
          closeMarketplace()
          useCodeStore.getState().setSidebarTab('extensions')
          void useExtensionsStore.getState().installVsix()
        }}><FolderOpen size={15} aria-hidden="true" />{text.codeExtensionsInstallVsix}</button>
        <button type="button" className="code-icon-button" aria-label={text.codeMarketplaceClose} title={text.codeMarketplaceClose} onClick={closeMarketplace}>
          <X size={15} />
        </button>
      </header>
      <p className="code-marketplace-hint">{text.codeMarketplaceHint}</p>

      <div className="code-marketplace-toolbar">
        <form
          className="code-market-search"
          onSubmit={(event) => {
            event.preventDefault()
            void search(true)
          }}
        >
          <Search size={13} aria-hidden="true" />
          <input
            aria-label={text.codeMarketplaceSearch}
            placeholder={text.codeMarketplaceSearch}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <button type="submit" className="code-primary-button">{text.codeMarketplaceSearch}</button>
        </form>
        <label className="code-market-sort">
          {text.codeMarketplaceSort}
          <NativeSelect value={sortBy} onChange={(event) => setSort(event.target.value as typeof sortBy)}>
            <option value="relevance">{text.codeMarketplaceRelevance}</option>
            <option value="downloads">{text.codeMarketplaceDownloads}</option>
            <option value="updated">{text.codeMarketplaceUpdated}</option>
            <option value="universal">{text.codeMarketplaceUniversal}</option>
            <option value="native">{text.codeMarketplaceNative}</option>
          </NativeSelect>
        </label>
        {language !== null && (
          <button
            type="button"
            className="code-market-project"
            onClick={() => {
              setQuery(language)
              void search(true)
            }}
          >
            {text.codeMarketplaceProjectMatch}: {language}
          </button>
        )}
      </div>

      <div className="code-market-categories" role="group" aria-label={text.codeMarketplaceSort}>
        {CATEGORIES.map((entry) => (
          <button
            key={entry.id ?? 'all'}
            type="button"
            data-active={category === entry.id}
            onClick={() => setCategory(entry.id)}
          >
            {entry.id === null ? text.codeMarketplaceAll : entry.label}
          </button>
        ))}
      </div>

      <div className="code-marketplace-body">
        <div className="code-market-results">
          <div className="code-market-results-head">
            <span>{fill(text.codeMarketplaceResults, { count: String(total) })}</span>
            {loading && <LoaderCircle size={12} className="code-spin" aria-label={text.codeMarketplaceSearch} />}
          </div>
          {error !== null && <div className="code-ext-view-state" data-state="error" role="alert"><p>{text.codeMarketplaceError} {error}</p></div>}
          <div
            ref={listRef}
            className="code-market-list"
            onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
          >
            {results.length === 0 && !loading ? (
              <p className="code-market-muted">{text.codeMarketplaceEmpty}</p>
            ) : (
              <div style={{ height: results.length * ROW_HEIGHT, position: 'relative' }}>
                {results.slice(range.start, range.end).map((extension, offset) => {
                  const index = range.start + offset
                  const isInstalled = installedSet.has(installedId(extension.namespace, extension.name))
                  return (
                    <button
                      type="button"
                      key={`${extension.namespace}.${extension.name}`}
                      className="code-market-row"
                      data-installed={isInstalled}
                      style={{ position: 'absolute', top: index * ROW_HEIGHT, left: 0, right: 0, height: ROW_HEIGHT }}
                      onClick={() => void openDetail(extension)}
                    >
                      <Icon extension={extension} />
                      <span className="code-market-row-main">
                        <strong>{extension.displayName ?? extension.name}</strong>
                        <small>{extension.namespace}.{extension.name} · v{extension.version}</small>
                        <span>{extension.description ?? ''}</span>
                      </span>
                      <span className="code-market-row-meta">
                        {extension.downloadCount > 0 && <small>{extension.downloadCount.toLocaleString()}↓</small>}
                        {isInstalled && <span className="code-market-installed"><Check size={10} /> {text.codeMarketplaceInstalled}</span>}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
          {!loading && !hasMore && total > 10_000 && results.length > 0 &&
            sortBy !== 'native' && sortBy !== 'universal' && (
              <p className="code-ext-view-state">{text.codeMarketplaceWindow}</p>
          )}
          {hasMore && (
            <button type="button" className="code-market-load-more" disabled={loadingMore} onClick={() => void loadMore()}>
              {loadingMore ? <LoaderCircle size={12} className="code-spin" /> : null} {text.codeMarketplaceLoadMore}
            </button>
          )}
        </div>

        <div className="code-market-detail-host">
          {parent&&<button className="code-text-button" type="button" onClick={()=>void back()}>← Back to {parent.namespace}.{parent.name} · {parent.version}</button>}
          {detailLoading && <div className="code-ext-view-state" data-state="loading" aria-busy="true">{text.codeMarketplaceDetail}…</div>}
          {detailError !== null && <div className="code-ext-view-state" data-state="error" role="alert"><p>{detailError}</p></div>}
          {detail !== null && !detailLoading && <DetailPanel detail={detail} text={text} />}
          {detail === null && !detailLoading && detailError === null && (
            <div className="code-market-detail-empty">
              <Package size={24} strokeWidth={1.3} />
              <p>{text.codeMarketplaceHint}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
