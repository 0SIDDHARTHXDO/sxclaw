/**
 * Session J — contributed webview sidebar host.
 *
 * The extension's HTML is served by its host's tokenised loopback server and rendered
 * in a sandboxed iframe without same-origin access. Messages cross a validated
 * postMessage boundary; the iframe never receives Node, preload or IDE IPC.
 */

import { AlertTriangle, RotateCw, ShieldAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ExtensionViewContribution, InstalledExtension } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { useCodeStore } from './code-store'
import { useExtensionsStore } from './extensions-store'

type LocalizedText = Record<keyof typeof en, string>

type WebviewState =
  | { readonly status: 'loading' }
  | { readonly status: 'needs-permission' }
  | { readonly status: 'error'; readonly message: string }
  | { readonly status: 'ready'; readonly url: string; readonly generation: number }

interface BridgeMessage {
  readonly source?: unknown
  readonly type?: unknown
  readonly payload?: unknown
}

export function CodeExtensionWebview({
  extension,
  view,
  text
}: {
  readonly extension: InstalledExtension
  readonly view: ExtensionViewContribution
  readonly text: LocalizedText
}): React.JSX.Element {
  const workspacePath = useCodeStore((state) => state.workspace?.path ?? null)
  const setSidebarTab = useCodeStore((state) => state.setSidebarTab)
  const ensureHost = useExtensionsStore((state) => state.ensureHost)
  const [state, setState] = useState<WebviewState>({ status: 'loading' })
  const [notice, setNotice] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  const [frameVersion, setFrameVersion] = useState(0)
  const frameRef = useRef<HTMLIFrameElement | null>(null)
  const loadedRef = useRef(false)
  const queueRef = useRef<unknown[]>([])
  const aliveRef = useRef(true)

  const declared = extension.permissions.declared.includes('webviews')
  const approved = extension.permissions.approved.includes('webviews')

  useEffect(() => {
    aliveRef.current = true
    loadedRef.current = false
    queueRef.current = []
    setState({ status: 'loading' })
    setNotice(null)
    if (!extension.enabled) {
      setState({ status: 'error', message: text.codeExtensionWebviewDisabled })
      return () => { aliveRef.current = false }
    }
    if (!declared) {
      setState({ status: 'needs-permission' })
      return () => { aliveRef.current = false }
    }
    if (!approved) {
      setState({ status: 'needs-permission' })
      return () => { aliveRef.current = false }
    }

    const stopEvents = window.desktopApi.extensions.onWebviewEvent((event) => {
      if (event.id !== extension.id || event.viewId !== view.id || !aliveRef.current) return
      if (event.type === 'closed') {
        setState({ status: 'error', message: text.codeExtensionWebviewDisposed })
        return
      }
      if (event.type === 'updated') {
        loadedRef.current = false
        setState((current) => current.status === 'ready'
          ? { status: 'ready', url: current.url, generation: event.generation }
          : current)
        setFrameVersion((value) => value + 1)
        return
      }
      const target = frameRef.current?.contentWindow
      if (target === null || target === undefined || !loadedRef.current) {
        if (queueRef.current.length < 20) queueRef.current.push(event.payload)
        return
      }
      target.postMessage({ source: 'sxclaw-webview-host', type: 'message', payload: event.payload }, '*')
    })

    void (async () => {
      const status = await ensureHost(extension.id, `onView:${view.id}`, useCodeStore.getState().activeRecentId)
      if (!aliveRef.current) return
      if (status === null || status.state !== 'running') {
        setState({ status: 'error', message: status?.error ?? text.codeExtensionWebviewHostFailed })
        return
      }
      const opened = await window.desktopApi.extensions.openWebview({ id: extension.id, viewId: view.id })
      if (!aliveRef.current) return
      if (!opened.ok) {
        setState({ status: 'error', message: `${opened.error.code}: ${opened.error.message}` })
        return
      }
      setState({ status: 'ready', url: opened.data.url, generation: opened.data.generation })
    })()

    const onMessage = (event: MessageEvent): void => {
      if (event.source !== frameRef.current?.contentWindow || !aliveRef.current) return
      const data = event.data as BridgeMessage | null
      if (data === null || typeof data !== 'object' || data.source !== 'sxclaw-webview') return
      if (data.type === 'external') {
        const raw = typeof data.payload === 'string' ? data.payload : ''
        setNotice(`${text.codeExtensionWebviewExternalBlocked} ${raw.slice(0, 160)}`)
        return
      }
      if (data.type !== 'message') return
      void window.desktopApi.extensions.postWebviewMessage({
        id: extension.id,
        viewId: view.id,
        payload: data.payload
      })
    }
    window.addEventListener('message', onMessage)

    return () => {
      aliveRef.current = false
      stopEvents()
      window.removeEventListener('message', onMessage)
      void window.desktopApi.extensions.closeWebview({ id: extension.id, viewId: view.id }).catch(() => undefined)
    }
    // The identity is the dependency; view objects are recreated by the container memo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extension.id, extension.enabled, extension.permissions.approved.join('|'), declared, approved, view.id, workspacePath, retry])

  if (state.status === 'needs-permission') {
    return (
      <div className="code-ext-view-state" data-state="needs-permission">
        <ShieldAlert size={15} aria-hidden="true" />
        <p>{text.codeExtensionWebviewNeedsPermission}</p>
        <button type="button" className="code-text-button" onClick={() => setSidebarTab('extensions')}>
          {text.codeExtensionViewReviewPermissions}
        </button>
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <div className="code-ext-view-state" data-state="error" role="alert">
        <AlertTriangle size={15} aria-hidden="true" />
        <p>{state.message}</p>
        <button type="button" className="code-text-button" onClick={() => setRetry((value) => value + 1)}>
          {text.codeExtensionWebviewRetry}
        </button>
      </div>
    )
  }
  if (state.status === 'loading') {
    return <div className="code-ext-view-state" data-state="loading" aria-busy="true">{text.codeExtensionWebviewLoading}</div>
  }

  const src = `${state.url}${state.url.includes('?') ? '&' : '?'}r=${frameVersion}`
  return (
    <div className="code-ext-webview" data-state="ready" data-view-id={view.id} data-extension-id={extension.id}>
      <iframe
        ref={frameRef}
        className="code-ext-webview-frame"
        title={view.name}
        src={src}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        allow=""
        onLoad={() => {
          loadedRef.current = true
          const target = frameRef.current?.contentWindow
          if (target === null || target === undefined) return
          for (const payload of queueRef.current.splice(0, queueRef.current.length)) {
            target.postMessage({ source: 'sxclaw-webview-host', type: 'message', payload }, '*')
          }
        }}
      />
      <div className="code-ext-webview-actions">
        <span>{text.codeExtensionWebviewIsolated}</span>
        <button type="button" className="code-ext-icon-button" title={text.codeExtensionWebviewReload} aria-label={text.codeExtensionWebviewReload} onClick={() => setFrameVersion((value) => value + 1)}>
          <RotateCw size={12} />
        </button>
      </div>
      {notice !== null && (
        <div className="code-ext-view-notice" role="status">
          <span>{notice}</span>
          <button type="button" className="code-text-button" onClick={() => setNotice(null)}>{text.codeExtensionDismissNotice}</button>
        </div>
      )}
    </div>
  )
}
