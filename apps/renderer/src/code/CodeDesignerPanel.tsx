/**
 * Session I — adaptive Designer sidebar (document discovery + honest capability).
 */

import { ExternalLink, LayoutTemplate, RefreshCw } from 'lucide-react'
import { useEffect } from 'react'
import type { en } from '../locales/en'
import { useCodeStore } from './code-store'
import { useDesignerStore } from './designer-store'

type LocalizedText = Record<keyof typeof en, string>

export function CodeDesignerPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const workspace = useCodeStore((state) => state.workspace)
  const capabilities = useDesignerStore((state) => state.capabilities)
  const loading = useDesignerStore((state) => state.capabilitiesLoading)
  const document = useDesignerStore((state) => state.document)
  const busy = useDesignerStore((state) => state.busy)
  const error = useDesignerStore((state) => state.error)
  const load = useDesignerStore((state) => state.loadCapabilities)
  const openPath = useDesignerStore((state) => state.openPath)
  const openOverlay = useDesignerStore((state) => state.openOverlay)

  useEffect(() => {
    if (workspace !== null) void load()
  }, [workspace?.path, load])

  return (
    <div className="code-designer-panel">
      <header className="code-panel-header">
        <h3><LayoutTemplate size={14} /> {text.codeDesigner}</h3>
        <button type="button" className="code-icon-button" title={text.codeDesignerRefresh} onClick={() => void load()} disabled={loading}>
          <RefreshCw size={13} className={loading ? 'code-spin' : undefined} />
        </button>
      </header>
      {error !== null && <p className="code-panel-note" role="alert">{error}</p>}
      {capabilities === null ? (
        <p className="code-panel-note">{loading ? text.codeDesignerDetecting : text.codeDesignerUnavailable}</p>
      ) : (
        <>
          <div className="code-designer-capability" data-framework={capabilities.framework ?? 'none'} data-level={capabilities.level}>
            <strong>{capabilities.framework === 'web-html' ? 'HTML / CSS' : text.codeDesignerUnsupported}</strong>
            <span>{capabilities.level === 'round-trip' ? text.codeDesignerRoundTrip : text.codeDesignerSourceOnly}</span>
            {capabilities.reason !== null && <p>{capabilities.reason}</p>}
          </div>
          {capabilities.documents.length > 0 && (
            <section className="code-designer-documents" aria-label={text.codeDesignerDocuments}>
              <span className="code-section-label">{text.codeDesignerDocuments}</span>
              <ul>
                {capabilities.documents.map((entry) => (
                  <li key={entry.path}>
                    <button
                      type="button"
                      className="code-designer-document"
                      data-document-path={entry.path}
                      data-active={document?.path === entry.path}
                      disabled={busy}
                      onClick={() => void openPath(entry.path)}
                    >
                      <LayoutTemplate size={13} />
                      <span>{entry.name}</span>
                      <em>{entry.path}</em>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {document !== null && (
            <button type="button" className="code-text-button code-designer-open" onClick={openOverlay}>
              <ExternalLink size={12} /> {text.codeDesignerOpen}
            </button>
          )}
          {capabilities.blockers.length > 0 && (
            <section className="code-designer-blockers" aria-label={text.codeDesignerBlockers}>
              <span className="code-section-label">{text.codeDesignerBlockers}</span>
              <ul>{capabilities.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}</ul>
            </section>
          )}
          <p className="code-panel-note">{text.codeDesignerSupportNote}</p>
        </>
      )}
    </div>
  )
}
