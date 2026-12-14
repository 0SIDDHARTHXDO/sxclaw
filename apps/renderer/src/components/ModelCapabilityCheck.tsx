import { useState } from 'react'
import type { ProviderVerification } from '@openassist/shared-contracts'

export function ModelCapabilityCheck({ id, model, saved }: { id: string; model: string; saved?: ProviderVerification | undefined }): React.JSX.Element {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ProviderVerification | undefined>(saved?.modelId === model ? saved : undefined)
  const [error, setError] = useState('')
  async function check(): Promise<void> {
    setBusy(true)
    setError('')
    try {
      const response = await window.desktopApi.providers.verifyModel({id,model})
      if (response.ok) setResult(response.data)
      else setError(response.error.message)
    } catch { setError('Connection interrupted. Retry the model check.') }
    finally { setBusy(false) }
  }
  return <div className="model-capability-check">
    <button type="button" disabled={busy} onClick={() => void check()}>{busy ? 'Testing model…' : error || result?.checks ? 'Retest model capabilities' : 'Test model capabilities'}</button>
    {busy && <small role="status">Checking chat, a generated image and a harmless tool call…</small>}
    {error ? <p role="alert">{error}</p> : result?.checks && <p aria-live="polite" data-testid="model-check-result">Chat · Verified　 {result !== saved && <>First text · {Math.round(result.latencyMs)} ms　 </>}Screen reading · {result.checks.vision}　 Tool calling · {result.checks.tools}</p>}
  </div>
}
