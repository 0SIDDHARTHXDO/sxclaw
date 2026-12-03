import type { BrowserStatus, SearchProvider, SearchProviderKind } from '@openassist/shared-contracts'
import { Globe2, KeyRound, LoaderCircle, MonitorPlay, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { en } from '../locales/en'
import { ErrorAnatomy } from '../errors/ErrorAnatomy'
import { buildErrorChrome } from '../errors/errorStrings'
import { opError, type OpError } from '../errors/opError'
import { searchProviderErrorToSx, type SearchProviderOp } from './settingsErrorModel'
import { providerMonogram } from './provider-monogram'
import { fill } from '../fill-template'

type LocalizedText = Record<keyof typeof en, string>

const PROVIDERS: ReadonlyArray<{ kind: SearchProviderKind; label: string; hintKey: keyof typeof en }> = [
  { kind: 'brave', label: 'Brave Search', hintKey: 'srchHintBrave' },
  { kind: 'tavily', label: 'Tavily', hintKey: 'srchHintTavily' }
]

export function SearchProviderSettings({ text }: { text: LocalizedText }): React.JSX.Element {
  const [provider, setProvider] = useState<SearchProvider | null>(null)
  const [browser, setBrowser] = useState<BrowserStatus | null>(null)
  const [kind, setKind] = useState<SearchProviderKind>('brave')
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<OpError<SearchProviderOp> | null>(null)
  const errorChrome = buildErrorChrome(text)
  const errorRecord = error === null ? null : searchProviderErrorToSx(error, text)

  const refresh = async (): Promise<void> => {
    const [searchResult, browserResult] = await Promise.all([
      window.desktopApi.search.get(),
      window.desktopApi.browser.status()
    ])
    if (searchResult.ok) {
      setProvider(searchResult.data)
      if (searchResult.data.kind !== null) setKind(searchResult.data.kind)
    } else setError(opError('load', searchResult.error))
    if (browserResult.ok) setBrowser(browserResult.data)
  }

  useEffect(() => {
    void refresh()
  }, [])

  const save = async (): Promise<void> => {
    if (apiKey.trim().length === 0) return
    setBusy(true)
    setError(null)
    const result = await window.desktopApi.search.set({ kind, apiKey: apiKey.trim() })
    setBusy(false)
    if (!result.ok) {
      setError(opError('save', result.error))
      return
    }
    setApiKey('')
    setProvider(result.data)
  }

  const clear = async (): Promise<void> => {
    setBusy(true)
    const result = await window.desktopApi.search.clear()
    setBusy(false)
    if (result.ok) setProvider(result.data)
    else setError(opError('clear', result.error))
  }

  const closeBrowser = async (): Promise<void> => {
    const result = await window.desktopApi.browser.close()
    if (result.ok) setBrowser(result.data)
    else setError(opError('browser', result.error))
  }

  return (
    <section>
      <h3><Globe2 size={15} /> {text.srchTitle}</h3>
      <p>{text.srchDesc}</p>

      {provider?.configured === true ? (
        <div className="configured-providers">
          <div>
            <span className="provider-avatar">{providerMonogram(provider.kind)}</span>
            <span>
              <strong>{PROVIDERS.find((entry) => entry.kind === provider.kind)?.label ?? provider.kind}</strong>
              <small>{text.srchKeyStored}</small>
            </span>
            <div className="provider-actions">
              <button onClick={() => void clear()} disabled={busy} aria-label={text.srchRemoveAria}>
                <Trash2 size={13} />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="search-provider-form">
          <div className="provider-grid">
            {PROVIDERS.map((entry) => (
              <button
                key={entry.kind}
                type="button"
                data-active={kind === entry.kind}
                onClick={() => setKind(entry.kind)}
                title={text[entry.hintKey]}
              >
                <Globe2 size={13} />
                <span>{entry.label}</span>
              </button>
            ))}
          </div>
          <div className="key-input">
            <KeyRound size={13} />
            <input
              type="password"
              value={apiKey}
              placeholder={text.srchKeyPlaceholder}
              aria-label={text.srchKeyPlaceholder}
              onChange={(event) => setApiKey(event.target.value)}
            />
          </div>
          <button className="small-primary" onClick={() => void save()} disabled={busy || apiKey.trim().length === 0}>
            {busy ? <LoaderCircle size={13} className="spin" /> : <KeyRound size={13} />} {text.srchSaveKey}
          </button>
        </div>
      )}

      <div className="setting-row">
        <span>
          <strong>{text.srchBrowserEngine}</strong>
          <small>{browser?.engineLabel ?? 'Chromium (Playwright)'}</small>
        </span>
        <span className={browser?.sessionOpen === true ? 'warning-status' : 'disabled-badge'}>
          {browser?.sessionOpen === true ? fill(text.srchOpenUrl, { url: browser.currentUrl ?? '' }) : text.srchNoPage}
        </span>
      </div>
      {browser?.sessionOpen === true && (
        <button className="secondary-button" onClick={() => void closeBrowser()}>
          <MonitorPlay size={13} /> {text.srchCloseBrowser}
        </button>
      )}

      {errorRecord !== null && (
        <ErrorAnatomy
          key={`${errorRecord.what}\u0000${errorRecord.why}`}
          error={errorRecord}
          chrome={errorChrome}
        />
      )}
    </section>
  )
}
